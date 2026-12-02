import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { execSync, spawn } from "node:child_process";
import {
  FeatureLensConfigSchema,
  FeatureLensConfig,
  Workflow,
  computeCanonicalHash,
} from "@featurelens/core";
import {
  DatabaseManager,
  MigrationManager,
  ProjectRepository,
  FeatureRepository,
  WorkflowRepository,
  RunRepository,
  ArtifactStore,
  resolveProjectDbPath,
} from "@featurelens/storage";
import { LocalServer } from "@featurelens/local-server";
import { computeConfigFingerprint } from "./trust.js";

export interface DemoLaunchOptions {
  port?: number;
  noBrowser?: boolean;
  noWait?: boolean;
  json?: boolean;
  projectDir?: string;
}

function findBundledShopDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), "examples/shop"),
    path.resolve(import.meta.dirname, "../../../examples/shop"),
    path.resolve(import.meta.dirname, "../../../../examples/shop"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "featurelens.config.json"))) {
      return dir;
    }
  }
  return null;
}

function copyDirClean(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".featurelens" ||
      entry.name === ".git"
    ) {
      continue;
    }
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirClean(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

async function startDemoShopTargetServer(): Promise<{
  server: http.Server;
  url: string;
}> {
  const shopHtml = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Example Shop — FeatureLens Demo</title></head>
  <body>
    <main>
      <h1 data-testid="shop-title">Example Shop</h1>
      <p data-testid="cart-total">Total: $120</p>
      <button data-testid="checkout-btn" type="button">Checkout</button>
      <div data-testid="order-status">Ready</div>
    </main>
    <script>
      document.querySelector('[data-testid="checkout-btn"]').addEventListener('click', () => {
        // Intentional 1-line demo regression: total displays wrong discount amount
        document.querySelector('[data-testid="order-status"]').textContent = 'Error: Discount mismatch ($99 vs $120)';
      });
    </script>
  </body>
</html>`;

  const srv = http.createServer((req, res) => {
    const pathname = (req.url || "/").split("?")[0];
    if (pathname === "/" || pathname === "/shop") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(shopHtml);
      return;
    }
    if (pathname === "/api/products") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify([
          {
            id: "prod-1",
            name: "Mechanical Keyboard",
            price: 120,
            inventory: 15,
          },
        ]),
      );
      return;
    }
    res.writeHead(404);
    res.end("Not Found");
  });

  await new Promise<void>((resolve) =>
    srv.listen(0, "127.0.0.1", () => resolve()),
  );
  const port = (srv.address() as { port: number }).port;
  return { server: srv, url: `http://127.0.0.1:${port}` };
}

function launchSystemBrowser(safeUrl: string): void {
  const parsed = new URL(safeUrl);
  if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
    return;
  }
  const child =
    process.platform === "win32"
      ? spawn("rundll32", ["url.dll,FileProtocolHandler", parsed.toString()], {
          shell: false,
          detached: true,
          stdio: "ignore",
        })
      : process.platform === "darwin"
        ? spawn("open", [parsed.toString()], {
            shell: false,
            detached: true,
            stdio: "ignore",
          })
        : spawn("xdg-open", [parsed.toString()], {
            shell: false,
            detached: true,
            stdio: "ignore",
          });
  child.unref();
}

export async function runDemoCommand(options: DemoLaunchOptions): Promise<{
  demoDir: string;
  port: number;
  url: string;
  radarUrl: string;
  graphUrl: string;
  arenaUrl: string;
  targetUrl: string;
  featureId: string;
  regressedRunId: string;
}> {
  const bundledShop = findBundledShopDir();
  if (!bundledShop) {
    throw new Error(
      "Could not locate bundled examples/shop directory for featurelens demo.",
    );
  }

  const demoDir = options.projectDir
    ? path.resolve(options.projectDir)
    : fs.mkdtempSync(path.join(os.tmpdir(), "fl-demo-shop-"));
  try {
    fs.chmodSync(demoDir, 0o700);
  } catch {
    // Windows best-effort
  }

  copyDirClean(bundledShop, demoDir);

  // Initialize isolated git repository with clean baseline commit + intentional 1-line regression
  try {
    execSync("git init", { cwd: demoDir, stdio: "pipe" });
    execSync('git config user.email "demo@featurelens.local"', {
      cwd: demoDir,
      stdio: "pipe",
    });
    execSync('git config user.name "FeatureLens Demo"', {
      cwd: demoDir,
      stdio: "pipe",
    });
    execSync(
      'git add . && git commit -m "feat(shop): baseline checkout flow"',
      {
        cwd: demoDir,
        stdio: "pipe",
      },
    );

    const appTsxPath = path.join(demoDir, "src", "App.tsx");
    if (fs.existsSync(appTsxPath)) {
      const orig = fs.readFileSync(appTsxPath, "utf8");
      const injected = orig.replace(
        "quantity: cart.quantity,",
        "quantity: cart.quantity + 1, // DEMO REGRESSION: off-by-one quantity",
      );
      fs.writeFileSync(
        appTsxPath,
        injected === orig ? `${orig}\n// DEMO REGRESSION\n` : injected,
        "utf8",
      );
    }
  } catch {
    // git optional fallback if unavailable
  }

  const target = await startDemoShopTargetServer();
  const config: FeatureLensConfig = FeatureLensConfigSchema.parse({
    schemaVersion: 1,
    app: {
      mode: "attach",
      baseUrl: target.url,
      healthPath: "/",
      allowedOrigins: [target.url],
    },
    instrumentation: {
      frontend: "vite",
      backend: "express",
      captureBodies: false,
    },
    replay: {
      stepTimeoutMs: 5000,
      runTimeoutMs: 30000,
      concurrency: 1,
      fixtureReset: null,
    },
    privacy: {
      retentionDays: 7,
      maxEvidenceMiB: 100,
      screenshots: "off",
      maskSelectors: [],
    },
  });

  fs.writeFileSync(
    path.join(demoDir, "featurelens.config.json"),
    JSON.stringify(config, null, 2),
    "utf8",
  );

  const flDir = path.join(demoDir, ".featurelens");
  fs.mkdirSync(flDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(
    path.join(flDir, "trust.json"),
    JSON.stringify(
      {
        schemaVersion: 1,
        projectRoot: path.resolve(demoDir),
        configFingerprint: computeConfigFingerprint(config),
        approvedAt: new Date().toISOString(),
        approvedBy: "cli-demo",
      },
      null,
      2,
    ),
    { encoding: "utf8", mode: 0o600 },
  );

  const db = new DatabaseManager({ path: resolveProjectDbPath(demoDir) });
  new MigrationManager(db).migrateToLatest();

  let featureId = "";
  let regressedRunId = "";

  try {
    const projectRepo = new ProjectRepository(db);
    const featureRepo = new FeatureRepository(db);
    const workflowRepo = new WorkflowRepository(db);
    const runRepo = new RunRepository(db);

    const project = projectRepo.createOrGet(
      demoDir,
      computeCanonicalHash(config),
    );
    const checkoutFeat = featureRepo.create(
      project.id,
      "[DEMO FIXTURE] Checkout & Order Confirmation",
      "Verify product checkout updates inventory and renders confirmed order total.",
    );
    featureId = checkoutFeat.id;

    const wf: Workflow & { observedFiles: string[] } = {
      schemaVersion: 1,
      id: "wf-demo-checkout",
      featureId: checkoutFeat.id,
      version: 1,
      name: "Checkout Flow",
      observedFiles: ["src/App.tsx", "server.ts"],
      required: true,
      declaredDependencies: [],
      fixture: {
        id: "demo-shop",
        locale: "en-US",
        viewport: { width: 1280, height: 720 },
      },
      steps: [
        { id: "s1", ordinal: 0, type: "goto", value: { literal: "/" } },
        {
          id: "s2",
          ordinal: 1,
          type: "click",
          locator: { kind: "testid", value: "checkout-btn" },
        },
        {
          id: "s3",
          ordinal: 2,
          type: "assert",
          assertion: {
            type: "text_equals",
            target: { kind: "testid", value: "order-status" },
            expected: "Order Confirmed",
          },
        },
      ],
    };

    const savedWf = workflowRepo.saveVersion({
      featureId: checkoutFeat.id,
      version: 1,
      status: "approved",
      workflow: wf,
      approvedAt: new Date().toISOString(),
      approvalReason: "Seeded demo baseline",
    });

    const baseRun = runRepo.createRun({
      projectId: project.id,
      baseRef: "HEAD",
      headFingerprint: "demo-base-01",
      mode: "all",
      integrityStatus: "intact",
    });
    runRepo.updateRunStatus(baseRun.id, "PASSED_ALL");

    const regRun = runRepo.createRun({
      projectId: project.id,
      baseRef: "HEAD",
      headFingerprint: "demo-reg-02",
      mode: "selected",
      integrityStatus: "intact",
    });
    runRepo.recordResult(regRun.id, savedWf.id, {
      workflowId: wf.id,
      featureId: checkoutFeat.id,
      version: 1,
      risk: "DIRECT",
      verdict: "FAIL",
      durationMs: 248,
      reasons: [
        "Text mismatch on [data-testid='order-status']: expected 'Order Confirmed', got 'Error: Discount mismatch ($99 vs $120)'",
      ],
      stepResults: [
        { ordinal: 0, verdict: "PASS", durationMs: 42, evidenceRefs: [] },
        { ordinal: 1, verdict: "PASS", durationMs: 31, evidenceRefs: [] },
        {
          ordinal: 2,
          verdict: "FAIL",
          durationMs: 175,
          expected: "Order Confirmed",
          actual: "Error: Discount mismatch ($99 vs $120)",
          evidenceRefs: [],
        },
      ],
    });
    runRepo.updateRunStatus(regRun.id, "FAILED");
    regressedRunId = regRun.id;

    const server = new LocalServer({
      projectDir: demoDir,
      config,
      db,
      artifactStore: new ArtifactStore(path.join(flDir, "artifacts")),
      port: options.port ?? 0,
    });
    const started = await server.start();
    const base = `http://127.0.0.1:${started.port}`;
    const tokSuffix = `token=${server.tokens.sessionToken}`;
    const radarUrl = `${base}/impact-radar#${tokSuffix}`;
    const graphUrl = `${base}/graph#${tokSuffix}`;
    const arenaUrl = `${base}/repair-arena#${tokSuffix}`;

    if (options.noWait) {
      await server.stop();
      await new Promise<void>((r) => target.server.close(() => r()));
      db.close();
      return {
        demoDir,
        port: started.port,
        url: radarUrl,
        radarUrl,
        graphUrl,
        arenaUrl,
        targetUrl: target.url,
        featureId,
        regressedRunId,
      };
    }

    if (!options.json) {
      console.log("\n======================================================");
      console.log("  FeatureLens Interactive Shop Demo Running");
      console.log(`  P06 Git Impact Radar: ${radarUrl}`);
      console.log(`  P03 Architecture Map: ${graphUrl}`);
      console.log(`  P14 Repair Arena:     ${arenaUrl}`);
      console.log(`  Demo Workspace:       ${demoDir}`);
      console.log("======================================================\n");
    }

    if (!options.noBrowser) {
      launchSystemBrowser(radarUrl);
    }

    process.once("SIGINT", async () => {
      await server.stop().catch(() => {});
      await new Promise<void>((r) => target.server.close(() => r()));
      try {
        db.close();
      } catch {}
      process.exit(0);
    });

    await new Promise(() => {});
    return {
      demoDir,
      port: started.port,
      url: radarUrl,
      radarUrl,
      graphUrl,
      arenaUrl,
      targetUrl: target.url,
      featureId,
      regressedRunId,
    };
  } catch (err) {
    await new Promise<void>((r) => target.server.close(() => r()));
    try {
      db.close();
    } catch {}
    throw err;
  }
}
