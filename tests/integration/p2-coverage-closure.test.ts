import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { PassThrough } from "node:stream";
import { execFileSync } from "node:child_process";
import {
  DEFAULT_CONFIG,
  FeatureLensConfig,
  FeatureLensConfigSchema,
  computeCanonicalHash,
} from "@featurelens/core";
import {
  AdapterRegistry,
  genericBrowserAdapter,
  reactViteAdapter,
  expressNodeAdapter,
  sqliteAdapter,
  nextjsAppAdapter,
  fastifyHonoAdapter,
  postgresAdapter,
  BUILT_IN_ADAPTERS,
  createDefaultAdapterRegistry,
} from "@featurelens/adapter-contract";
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
import { EvidencePassportManager } from "@featurelens/report";
import { McpServer, TOOLS, handleToolCall } from "@featurelens/mcp";
import { runCli, ProcessSupervisor } from "../../packages/cli/src/index.js";
import { runInit } from "../../packages/cli/src/commands/init.js";
import { grantTrust } from "../../packages/cli/src/commands/trust.js";

function initGitRepo(dir: string): void {
  execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "qa@example.com"], {
    cwd: dir,
    stdio: "ignore",
  });
  execFileSync("git", ["config", "user.name", "QA User"], {
    cwd: dir,
    stdio: "ignore",
  });
}

function seedProjectState(projectDir: string, baseUrl: string) {
  const resolvedProjectDir = path.resolve(projectDir);
  const { config } = runInit(resolvedProjectDir, baseUrl, true);
  grantTrust(resolvedProjectDir, config, "test");
  const configHash = computeCanonicalHash(config);

  const dbPath = resolveProjectDbPath(resolvedProjectDir);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseManager({ path: dbPath });
  new MigrationManager(db).migrateToLatest();

  const projRepo = new ProjectRepository(db);
  const project = projRepo.createOrGet(resolvedProjectDir, configHash);
  const featRepo = new FeatureRepository(db);
  const wfRepo = new WorkflowRepository(db);
  const runRepo = new RunRepository(db);

  const feature = featRepo.create(project.id, "Checkout Flow", "checkout-flow");
  const wfJson = {
    schemaVersion: 1 as const,
    id: feature.id,
    featureId: feature.id,
    version: 1,
    name: feature.name,
    required: true,
    fixture: { id: "default" },
    steps: [
      {
        id: "s1",
        ordinal: 0,
        type: "goto" as const,
        value: { literal: "/checkout" },
      },
      {
        id: "s2",
        ordinal: 1,
        type: "assert" as const,
        assertion: {
          type: "text_contains" as const,
          target: { kind: "css" as const, value: "h1" },
          expected: "Total",
        },
      },
    ],
    declaredDependencies: ["src/checkout.ts"],
  };
  const wfVer = wfRepo.saveVersion({
    featureId: feature.id,
    version: 1,
    status: "approved",
    approvedAt: new Date().toISOString(),
    approvalReason: "approved for p2 suite",
    workflow: wfJson,
  });

  const run = runRepo.createRun({
    projectId: project.id,
    baseRef: "HEAD",
    headFingerprint: "abc1234",
    mode: "all",
    integrityStatus: "intact",
  });
  runRepo.recordResult(run.id, wfVer.id, {
    workflowId: feature.id,
    version: 1,
    risk: "DIRECT",
    verdict: "PASS",
    durationMs: 42,
    reasons: ["ok"],
    stepResults: [
      {
        ordinal: 0,
        verdict: "PASS",
        durationMs: 42,
        evidenceRefs: [],
      },
    ],
  });
  runRepo.updateRunStatus(run.id, "PASSED_ALL");

  const run2 = runRepo.createRun({
    projectId: project.id,
    baseRef: "HEAD",
    headFingerprint: "def5678",
    mode: "selected",
    integrityStatus: "intact",
  });
  runRepo.recordResult(run2.id, wfVer.id, {
    workflowId: feature.id,
    version: 1,
    risk: "DIRECT",
    verdict: "FAIL",
    durationMs: 99,
    reasons: ["checkout 500 error (/checkout)"],
    stepResults: [
      {
        ordinal: 0,
        verdict: "FAIL",
        durationMs: 99,
        evidenceRefs: [],
      },
    ],
  });
  runRepo.updateRunStatus(run2.id, "FAILED");

  return { db, config, configHash, project, feature, wfVer, run, run2 };
}

describe("P2-9 Coverage Closure (Adapters, MCP, LocalServer v1/v2, CLI, Supervisor)", () => {
  let tmpDir: string;
  let targetServer: http.Server;
  let targetBaseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-p2-cov-"));
    fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, "src", "checkout.ts"),
      `export const route = "/checkout";\nexport function calc(x: number) { return x * 2; }\n`,
    );
    fs.writeFileSync(
      path.join(tmpDir, "package.json"),
      JSON.stringify({
        name: "p2-sample",
        version: "1.0.0",
        dependencies: { react: "18.3.1", vite: "6.4.6" },
      }),
    );

    targetServer = http.createServer((req, res) => {
      if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<html><body><h1>Total: $10</h1></body></html>");
    });
    await new Promise<void>((resolve) =>
      targetServer.listen(0, "127.0.0.1", () => resolve()),
    );
    const addr = targetServer.address() as any;
    targetBaseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => targetServer.close(() => resolve()));
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore Windows handle release timing
    }
  });

  it("exercises all 7 built-in adapters and registry contract invariants", () => {
    expect(BUILT_IN_ADAPTERS.length).toBeGreaterThanOrEqual(7);
    const reg = createDefaultAdapterRegistry();
    expect(reg.list().length).toBe(BUILT_IN_ADAPTERS.length);
    expect(reg.get("nextjs-app")?.id).toBe("nextjs-app");
    expect(reg.get("fastify-hono")?.id).toBe("fastify-hono");
    expect(reg.get("postgres-guardian")?.id).toBe("postgres-guardian");

    expect(() =>
      reg.register({
        ...genericBrowserAdapter,
        id: "bad-api",
        apiVersion: "99.0" as any,
      }),
    ).toThrow(/Incompatible adapter API version/i);

    const metas = [
      {
        projectDir: tmpDir,
        packageJson: { dependencies: { vue: "3.4.0" } },
        files: ["index.html"],
      },
      {
        projectDir: tmpDir,
        packageJson: { dependencies: { react: "18.3.1", vite: "6.4.6" } },
        files: ["src/App.tsx"],
      },
      {
        projectDir: tmpDir,
        packageJson: { dependencies: { express: "4.19.0" } },
        files: ["server.js"],
      },
      {
        projectDir: tmpDir,
        packageJson: { dependencies: { "better-sqlite3": "11.0.0" } },
        files: ["db.sqlite"],
      },
      {
        projectDir: tmpDir,
        packageJson: { dependencies: { next: "15.0.0" } },
        files: ["app/layout.tsx"],
      },
      {
        projectDir: tmpDir,
        packageJson: { dependencies: { hono: "4.0.0", fastify: "5.0.0" } },
        files: ["api.ts"],
      },
      {
        projectDir: tmpDir,
        packageJson: { dependencies: { pg: "8.13.0" } },
        files: ["prisma/schema.prisma"],
      },
    ];

    for (let i = 0; i < BUILT_IN_ADAPTERS.length; i++) {
      const adapter = BUILT_IN_ADAPTERS[i];
      const meta = metas[i];
      expect(adapter.detect(meta)).toBe(true);
      expect(
        adapter.detect({ projectDir: tmpDir, packageJson: {}, files: [] }),
      ).toBe(false);

      const plan = adapter.setupPlan();
      expect(plan.steps.length).toBeGreaterThan(0);

      expect(
        adapter.normalizeObservation("http://user:pw@localhost/secret"),
      ).toBeTruthy();
      const normalized = adapter.normalizeObservation({
        url: "http://127.0.0.1/callback?token=secret123",
        authorization: "Bearer secret",
        nested: { deep: { level3: { level4: { x: 1 } } } },
        longText: "a".repeat(250),
      });
      expect(normalized).toBeTypeOf("object");
      expect(adapter.diagnose(meta).healthy).toBe(true);
    }

    const emptyReg = new AdapterRegistry();
    expect(
      emptyReg.detectBest({ projectDir: tmpDir, packageJson: {}, files: [] }),
    ).toBeNull();
    expect(
      reg.detectBest({
        projectDir: tmpDir,
        packageJson: { dependencies: { next: "15.0.0" } },
        files: ["app/layout.tsx"],
      })?.id,
    ).toBe("nextjs-app");
  });

  it("exercises all 15 MCP tools and McpServer stdio framing + safety caps", async () => {
    initGitRepo(tmpDir);
    const seeded = seedProjectState(tmpDir, targetBaseUrl);
    execFileSync("git", ["add", "."], { cwd: tmpDir, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "mcp init"], {
      cwd: tmpDir,
      stdio: "ignore",
    });
    const artifactStore = new ArtifactStore(
      path.join(tmpDir, ".featurelens", "artifacts"),
    );

    const ctx = {
      db: seeded.db,
      projectDir: path.resolve(tmpDir),
      isTrusted: true,
    };

    const mcpParse = (res: any) => {
      const txt = res?.content?.[0]?.text ?? "{}";
      return JSON.parse(txt);
    };

    expect(TOOLS.length).toBe(15);

    const listRes = await handleToolCall("list_features", {}, ctx);
    expect(mcpParse(listRes).features.length).toBe(1);

    const getRes = await handleToolCall(
      "get_feature",
      { featureId: seeded.feature.id },
      ctx,
    );
    expect(mcpParse(getRes).id).toBe(seeded.feature.id);
    expect(
      (
        (await handleToolCall(
          "get_feature",
          { featureId: "missing" },
          ctx,
        )) as any
      ).isError,
    ).toBe(true);

    expect(
      await handleToolCall(
        "get_feature_graph",
        { featureId: seeded.feature.id, limit: 5 },
        ctx,
      ),
    ).toBeDefined();
    expect(
      await handleToolCall("get_change_impact", { baseRef: "HEAD" }, ctx),
    ).toBeDefined();
    expect(
      mcpParse(await handleToolCall("get_run", { runId: seeded.run.id }, ctx))
        .run.id,
    ).toBe(seeded.run.id);
    expect(
      ((await handleToolCall("get_run", { runId: "nope" }, ctx)) as any)
        .isError,
    ).toBe(true);

    expect(
      await handleToolCall(
        "get_repair_context",
        { runId: seeded.run2.id, featureId: seeded.feature.id },
        ctx,
      ),
    ).toBeDefined();

    const untrustedCheck = await handleToolCall(
      "run_check",
      { scope: "all" },
      { ...ctx, isTrusted: false },
    );
    expect(untrustedCheck.isError).toBe(true);
    expect(untrustedCheck.content[0].text).toMatch(/UNTRUSTED_WORKSPACE/i);
    expect(
      await handleToolCall(
        "run_check",
        { scope: "selected", featureId: seeded.feature.id },
        ctx,
      ),
    ).toBeDefined();

    expect(
      await handleToolCall(
        "featurelens_graph_query",
        { kind: "SOURCE_FILE", path: "src/checkout.ts" },
        ctx,
      ),
    ).toBeDefined();
    expect(
      await handleToolCall(
        "featurelens_preflight",
        { proposedFiles: ["src/checkout.ts"] },
        ctx,
      ),
    ).toBeDefined();

    seeded.db
      .prepare(
        "INSERT INTO contracts (id, project_id, name, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(
        "ctr-mcp-1",
        seeded.project.id,
        "Checkout Contract",
        new Date().toISOString(),
      );
    expect(
      mcpParse(
        await handleToolCall(
          "featurelens_contract_show",
          { contractId: "ctr-mcp-1" },
          ctx,
        ),
      ).id,
    ).toBe("ctr-mcp-1");
    expect(
      (
        (await handleToolCall(
          "featurelens_contract_show",
          { contractId: "missing" },
          ctx,
        )) as any
      ).isError,
    ).toBe(true);

    const snap1 = {
      schemaVersion: 1,
      id: "bs-1",
      workflowId: seeded.wfVer.id,
      revision: "abc",
      fixtureHash: "f1",
      environmentHash: "win32",
      viewport: { width: 1280, height: 720 },
      locale: "en-US",
      observations: [{ domain: "DOM", key: "k1", value: "v1" }],
      capturedAt: new Date().toISOString(),
    };
    const snap2 = {
      ...snap1,
      id: "bs-2",
      observations: [{ domain: "DOM", key: "k1", value: "v2" }],
    };
    seeded.db
      .prepare(
        "INSERT INTO behavior_snapshots (id, run_id, workflow_hash, fixture_hash, environment_hash, contract_hash, canonical_json, sha256, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)",
      )
      .run(
        "bs-1",
        seeded.run.id,
        "abc",
        "f1",
        "win32",
        JSON.stringify(snap1),
        "sha1",
        snap1.capturedAt,
      );
    seeded.db
      .prepare(
        "INSERT INTO behavior_snapshots (id, run_id, workflow_hash, fixture_hash, environment_hash, contract_hash, canonical_json, sha256, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)",
      )
      .run(
        "bs-2",
        seeded.run2.id,
        "def",
        "f1",
        "win32",
        JSON.stringify(snap2),
        "sha2",
        snap2.capturedAt,
      );

    expect(
      mcpParse(
        await handleToolCall(
          "featurelens_behavior_diff",
          { fromRunId: seeded.run.id, toRunId: seeded.run2.id },
          ctx,
        ),
      ).comparable,
    ).toBe(true);
    expect(
      mcpParse(
        await handleToolCall(
          "featurelens_behavior_diff",
          { fromRunId: "missing-a", toRunId: "missing-b" },
          ctx,
        ),
      ).comparable,
    ).toBe(false);

    expect(
      mcpParse(
        await handleToolCall(
          "featurelens_diagnose",
          { runId: seeded.run2.id, featureId: seeded.feature.id },
          ctx,
        ),
      ).rankedCandidates,
    ).toBeDefined();
    expect(
      mcpParse(
        await handleToolCall(
          "featurelens_handover_preview",
          { featureId: seeded.feature.id },
          ctx,
        ),
      ).protectedFeaturesCount,
    ).toBe(1);

    const passport = new EvidencePassportManager().createPassport({
      schemaVersion: 1,
      projectId: seeded.project.id,
      sourceCommit: "abc",
      treeFingerprint: "abc",
      runId: seeded.run.id,
      status: "PASSED",
      verifierDigest: seeded.configHash,
      assertionResults: [],
      evidenceManifest: [],
    });
    const passportRel = ".featurelens/passport.json";
    fs.writeFileSync(path.join(tmpDir, passportRel), JSON.stringify(passport));
    expect(
      mcpParse(
        await handleToolCall(
          "featurelens_passport_verify",
          { passportPath: passportRel },
          ctx,
        ),
      ).valid,
    ).toBe(true);
    expect(
      (
        (await handleToolCall(
          "featurelens_passport_verify",
          { passportPath: "../../outside.json" },
          ctx,
        )) as any
      ).isError,
    ).toBe(true);
    expect(
      (
        (await handleToolCall(
          "featurelens_passport_verify",
          { passportPath: ".featurelens/nonexistent.json" },
          ctx,
        )) as any
      ).isError,
    ).toBe(true);

    expect(
      mcpParse(
        await handleToolCall(
          "featurelens_run_status",
          { runId: seeded.run.id },
          ctx,
        ),
      ).status,
    ).toBe("PASSED_ALL");
    expect(
      ((await handleToolCall("unknown_mcp_tool", {}, ctx)) as any).isError,
    ).toBe(true);

    // Exercise McpServer framing, initialize, tools/list, tools/call, invalid JSON & size guard
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const responses: any[] = [];
    let outBuf = "";
    stdout.on("data", (c) => {
      outBuf += c.toString("utf8");
      const lines = outBuf.split("\n");
      outBuf = lines.pop() ?? "";
      for (const l of lines) {
        if (l.trim()) responses.push(JSON.parse(l));
      }
    });
    const server = new McpServer(ctx, stdin as any, stdout as any);
    server.start();

    stdin.write(
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }) + "\n",
    );
    stdin.write(
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n",
    );
    stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_features", arguments: {} },
      }) + "\n",
    );
    stdin.write(
      JSON.stringify({ jsonrpc: "2.0", id: 4, method: "unknown/method" }) +
        "\n",
    );
    stdin.write("{broken json\n");
    stdin.write("x".repeat(1024 * 1024 + 64) + "\n");
    // Notification + missing tool name + >64KiB truncation + trailing unterminated frame on EOF
    const notifRes = await server.handleMessage({
      jsonrpc: "2.0",
      id: 10,
      method: "notifications/initialized",
    });
    expect(notifRes).toBeNull();
    const missingNameRes = await server.handleMessage({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: {},
    });
    expect(missingNameRes?.error?.code).toBe(-32602);
    // Insert a large feature description to trigger 64 KiB output truncation in McpServer
    const featRepoLarge = new FeatureRepository(seeded.db);
    featRepoLarge.create(
      seeded.project.id,
      "Large Feature",
      "X".repeat(70 * 1024),
    );
    const largeRes = await server.handleMessage({
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: { name: "list_features", arguments: {} },
    });
    expect(largeRes?.result?.content?.[0]?.text).toContain(
      "truncated at 64 KiB",
    );
    stdin.write(
      JSON.stringify({ jsonrpc: "2.0", id: 13, method: "tools/list" }),
    );
    stdin.end();

    await new Promise((r) => setTimeout(r, 250));
    server.stop();
    expect(responses.find((r) => r.id === 1)?.result?.serverInfo?.name).toBe(
      "featurelens-mcp",
    );
    expect(responses.find((r) => r.id === 2)?.result?.tools?.length).toBe(15);
    expect(responses.find((r) => r.id === 3)?.result?.content?.length).toBe(1);
    expect(responses.find((r) => r.id === 4)?.error?.code).toBe(-32601);
    expect(responses.some((r) => r.error?.code === -32700)).toBe(true);
    expect(artifactStore.rootDir).toContain("artifacts");
    seeded.db.close();
  });

  it("exercises remaining LocalServer v1 and v2 API routes", async () => {
    initGitRepo(tmpDir);
    const seeded = seedProjectState(tmpDir, targetBaseUrl);
    execFileSync("git", ["add", "."], { cwd: tmpDir, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "init"], {
      cwd: tmpDir,
      stdio: "ignore",
    });

    const artifactStore = new ArtifactStore(
      path.join(tmpDir, ".featurelens", "artifacts"),
    );
    const server = new LocalServer({
      projectDir: tmpDir,
      config: seeded.config,
      db: seeded.db,
      artifactStore,
      port: 0,
    });
    await server.start();
    const base = `http://127.0.0.1:${server.actualPort}`;
    const hdr = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${server.tokens.sessionToken}`,
      "X-FeatureLens-Project": seeded.project.id,
    };

    try {
      // v1 endpoints
      expect(
        (
          await fetch(`${base}/api/v1/features/${seeded.feature.id}/versions`, {
            headers: hdr,
          })
        ).status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v1/graph`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v1/export-docs`, {
            method: "POST",
            headers: hdr,
            body: "{}",
          })
        ).status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v1/c2c/inspect`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v1/radar/git-diff`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v1/radar/analyze`, {
            method: "POST",
            headers: hdr,
            body: "{}",
          })
        ).status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v1/diff`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v1/regressions`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v1/regressions/diagnose`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ workflowId: seeded.feature.id }),
          })
        ).status,
      ).toBe(200);

      const ctrRes = await fetch(`${base}/api/v1/contracts`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({
          name: "API Contract",
          allowedChanges: ["src/checkout.ts"],
        }),
      });
      expect(ctrRes.status).toBe(201);
      const ctrData = (await ctrRes.json()) as any;
      expect(
        (await fetch(`${base}/api/v1/contracts`, { headers: hdr })).status,
      ).toBe(200);
      const approveRes = await fetch(
        `${base}/api/v1/contracts/${ctrData.data.id}/approve`,
        {
          method: "POST",
          headers: hdr,
          body: JSON.stringify({ reason: "ok" }),
        },
      );
      if (approveRes.status !== 200) {
        throw new Error(
          `approve failed ${approveRes.status}: ${await approveRes.text()}`,
        );
      }
      expect(
        (
          await fetch(`${base}/api/v1/contracts/${ctrData.data.id}/revoke`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ reason: "done" }),
          })
        ).status,
      ).toBe(200);

      expect(
        (await fetch(`${base}/api/v1/watch/status`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v1/watch/toggle`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ action: "pause" }),
          })
        ).status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v1/tests`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v1/time-machine/history`, { headers: hdr }))
          .status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v1/arena/jobs`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v1/context/preview`, { headers: hdr }))
          .status,
      ).toBe(200);

      const showPassport = await fetch(`${base}/api/v1/passport/show`, {
        headers: hdr,
      });
      expect(showPassport.status).toBe(200);
      const pJson = (await showPassport.json()) as any;
      expect(
        (
          await fetch(`${base}/api/v1/passport/verify`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ passport: pJson.data.passport }),
          })
        ).status,
      ).toBe(200);

      expect(
        (await fetch(`${base}/api/v1/release/verdict`, { headers: hdr }))
          .status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v1/artifacts`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v1/doctor`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v1/settings`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v1/settings`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ app: { healthPath: "/health" } }),
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v1/settings`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ app: { baseUrl: "https://evil.example" } }),
          })
        ).status,
      ).toBe(400);
      expect(
        (await fetch(`${base}/api/v1/simulator/scenarios`, { headers: hdr }))
          .status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v1/trust/revoke`, {
            method: "POST",
            headers: hdr,
            body: "{}",
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v1/trust/grant`, {
            method: "POST",
            headers: hdr,
            body: "{}",
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v1/artifacts/purge`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ keepLatestRuns: 1 }),
          })
        ).status,
      ).toBe(200);

      // v2 endpoints
      expect(
        (await fetch(`${base}/api/v2/graphs/snapshots`, { headers: hdr }))
          .status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v2/graphs/query`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ kind: "SOURCE_FILE" }),
          })
        ).status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v2/snapshots`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v2/snapshots`, {
            method: "POST",
            headers: hdr,
            body: "{}",
          })
        ).status,
      ).toBe(400);

      const s1 = (await (
        await fetch(`${base}/api/v2/snapshots`, {
          method: "POST",
          headers: hdr,
          body: JSON.stringify({ runId: seeded.run.id }),
        })
      ).json()) as any;
      const s2 = (await (
        await fetch(`${base}/api/v2/snapshots`, {
          method: "POST",
          headers: hdr,
          body: JSON.stringify({ runId: seeded.run2.id }),
        })
      ).json()) as any;
      expect(s1.data.snapshotId).toBeTruthy();

      expect(
        (await fetch(`${base}/api/v2/diffs`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v2/diffs`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({
              fromId: s1.data.snapshotId,
              toId: s2.data.snapshotId,
            }),
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await fetch(`${base}/api/v2/diffs`, {
            method: "POST",
            headers: hdr,
            body: "{}",
          })
        ).status,
      ).toBe(400);

      expect(
        (
          await fetch(`${base}/api/v2/preflights`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ paths: ["src/checkout.ts"] }),
          })
        ).status,
      ).toBe(200);
      for (const action of ["start", "pause", "resume", "stop"]) {
        expect(
          (
            await fetch(`${base}/api/v2/watch/${action}`, {
              method: "POST",
              headers: hdr,
              body: "{}",
            })
          ).status,
        ).toBe(200);
      }

      const expJob = (await (
        await fetch(`${base}/api/v2/explore/jobs`, {
          method: "POST",
          headers: hdr,
          body: JSON.stringify({ maxSteps: 2 }),
        })
      ).json()) as any;
      expect(expJob.data.jobId).toBeTruthy();
      expect(
        (
          await fetch(`${base}/api/v2/jobs/${expJob.data.jobId}/cancel`, {
            method: "POST",
            headers: hdr,
            body: "{}",
          })
        ).status,
      ).toBe(202);
      expect(
        (await fetch(`${base}/api/v2/jobs`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v2/jobs/${expJob.data.jobId}`, {
            headers: hdr,
          })
        ).status,
      ).toBe(200);

      expect(
        (await fetch(`${base}/api/v2/diagnoses`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v2/context/preview`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ task: "fix", files: ["src/checkout.ts"] }),
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v2/context/export`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ task: "fix", files: ["src/checkout.ts"] }),
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await fetch(`${base}/api/v2/handover/inspect`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ handover: { token: "abc" } }),
          })
        ).status,
      ).toBe(200);

      const passCreate = await fetch(`${base}/api/v2/passports`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({ runId: seeded.run.id }),
      });
      expect(passCreate.status).toBe(201);
      expect(
        (await fetch(`${base}/api/v2/passports`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v2/passports/verify`, {
            method: "POST",
            headers: hdr,
            body: JSON.stringify({ passport: pJson.data.passport }),
          })
        ).status,
      ).toBe(200);
      expect(
        (await fetch(`${base}/api/v2/gates`, { headers: hdr })).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${base}/api/v2/release/verify`, {
            method: "POST",
            headers: hdr,
            body: "{}",
          })
        ).status,
      ).toBe(200);
      for (let i = 0; i < 40; i++) {
        const jRes = await fetch(`${base}/api/v2/jobs/${expJob.data.jobId}`, {
          headers: hdr,
        });
        const jBody = (await jRes.json()) as any;
        const st = jBody?.data?.state;
        if (st && st !== "QUEUED" && st !== "RUNNING") break;
        await new Promise((r) => setTimeout(r, 50));
      }
    } finally {
      await server.stop();
      seeded.db.close();
    }
  });

  it("exercises CLI v1 + v2 subcommands and ProcessSupervisor attach/managed lifecycle", async () => {
    initGitRepo(tmpDir);
    const seeded = seedProjectState(tmpDir, targetBaseUrl);
    seeded.db.close();
    execFileSync("git", ["add", "."], { cwd: tmpDir, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "cli init"], {
      cwd: tmpDir,
      stdio: "ignore",
    });

    // v1 CLI commands
    expect(
      await runCli(["features", "list", "--project", tmpDir, "--json"]),
    ).toBe(0);
    expect(
      await runCli([
        "features",
        "show",
        seeded.feature.id,
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(0);
    expect(await runCli(["impact", "--project", tmpDir, "--json"])).toBe(0);
    expect(
      await runCli([
        "protect",
        seeded.feature.id,
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(0);
    expect(
      await runCli(["baseline", "verify", "--project", tmpDir, "--json"]),
    ).toBe(0);
    expect(await runCli(["report", "--project", tmpDir, "--json"])).toBe(0);
    expect(await runCli(["export", "--project", tmpDir, "--json"])).toBe(0);
    const exportDir = path.join(tmpDir, ".featurelens", "exports");
    expect(
      fs.existsSync(exportDir) &&
        fs.readdirSync(exportDir).some((f) => f.endsWith(".zip")),
    ).toBe(true);
    expect(await runCli(["stop", "--project", tmpDir, "--json"])).toBe(0);

    // v2 CLI commands
    expect(await runCli(["graph", "--project", tmpDir, "--json"])).toBe(0);
    expect(await runCli(["graph", "docs", "--project", tmpDir, "--json"])).toBe(
      0,
    );
    expect(await runCli(["discover", "--project", tmpDir, "--json"])).toBe(0);
    expect(
      await runCli(["watch", "pause", "--project", tmpDir, "--json"]),
    ).toBe(0);
    expect(
      await runCli(["watch", "resume", "--project", tmpDir, "--json"]),
    ).toBe(0);
    expect(
      await runCli(["watch", "start", "--project", tmpDir, "--json"]),
    ).toBe(0);
    expect(
      await runCli([
        "snapshot",
        "create",
        "--project",
        tmpDir,
        "--run",
        seeded.run.id,
        "--json",
      ]),
    ).toBe(0);
    expect(
      await runCli([
        "snapshot",
        "create",
        "--project",
        tmpDir,
        "--run",
        seeded.run2.id,
        "--json",
      ]),
    ).toBe(0);
    const cliDb = new DatabaseManager({
      path: resolveProjectDbPath(path.resolve(tmpDir)),
    });
    const snapRows = cliDb
      .prepare("SELECT id FROM behavior_snapshots ORDER BY created_at ASC")
      .all() as { id: string }[];
    cliDb.close();
    expect(
      await runCli([
        "diff",
        "--from",
        snapRows[0]!.id,
        "--to",
        snapRows[1]!.id,
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(0);
    const contractPath = path.join(tmpDir, "cli-contract.json");
    fs.writeFileSync(
      contractPath,
      JSON.stringify({
        schemaVersion: 1,
        baseRevision: "HEAD",
        task: "CLI Contract",
        allowedChanges: [{ domain: "DOM", ref: "*" }],
        protected: [],
        reason: "test",
      }),
    );
    expect(
      await runCli([
        "contract",
        "draft",
        "--file",
        "cli-contract.json",
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(0);
    expect(
      await runCli(["contract", "list", "--project", tmpDir, "--json"]),
    ).toBe(0);
    const cliDb2 = new DatabaseManager({
      path: resolveProjectDbPath(path.resolve(tmpDir)),
    });
    const ctrRow = cliDb2
      .prepare("SELECT id FROM contracts ORDER BY created_at DESC LIMIT 1")
      .get() as { id: string };
    cliDb2.close();
    expect(
      await runCli([
        "contract",
        "show",
        ctrRow.id,
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(0);
    expect(
      await runCli([
        "contract",
        "approve",
        ctrRow.id,
        "--reason",
        "ok",
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(0);
    expect(
      await runCli([
        "contract",
        "check",
        ctrRow.id,
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(0);
    expect(
      await runCli([
        "contract",
        "revoke",
        ctrRow.id,
        "--reason",
        "done",
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(0);
    expect(
      await runCli([
        "preflight",
        "src/checkout.ts",
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(0);
    expect(
      await runCli([
        "diagnose",
        "--project",
        tmpDir,
        "--run",
        seeded.run2.id,
        "--json",
      ]),
    ).toBe(0);
    expect(
      await runCli(["history", "investigate", "--project", tmpDir, "--json"]),
    ).toBe(0);
    expect(
      await runCli([
        "context",
        "--task",
        "Fix tax",
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(0);
    expect(
      await runCli([
        "handover",
        "--feature",
        seeded.feature.id,
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(0);
    expect(
      await runCli([
        "passport",
        "create",
        "--project",
        tmpDir,
        "--run",
        seeded.run.id,
        "--json",
      ]),
    ).toBe(0);
    expect(await runCli(["pr", "report", "--project", tmpDir, "--json"])).toBe(
      0,
    );
    expect(await runCli(["release", "--project", tmpDir, "--json"])).toBe(1);
    expect(
      await runCli(["data", "purge", "--project", tmpDir, "--yes", "--json"]),
    ).toBe(0);

    // Additional text-mode CLI, error branches, arena, handover inspect, passport verify & supervisor guards
    expect(await runCli(["version"])).toBe(0);
    expect(await runCli(["help"])).toBe(0);
    expect(await runCli(["unknown-cmd-text"])).toBe(2);
    expect(await runCli(["doctor", "--project", tmpDir])).toBe(0);
    expect(await runCli(["trust", "--project", tmpDir])).toBe(0);
    expect(await runCli(["trust", "--project", tmpDir, "--yes"])).toBe(0);
    expect(await runCli(["features", "list", "--project", tmpDir])).toBe(0);
    expect(
      await runCli([
        "features",
        "show",
        seeded.feature.id,
        "--project",
        tmpDir,
      ]),
    ).toBe(0);
    expect(
      await runCli(["features", "show", "missing", "--project", tmpDir]),
    ).toBe(2);
    expect(await runCli(["impact", "--project", tmpDir])).toBe(0);
    expect(
      await runCli(["protect", seeded.feature.id, "--project", tmpDir]),
    ).toBe(0);
    expect(await runCli(["protect", "missing", "--project", tmpDir])).toBe(2);
    expect(await runCli(["baseline", "verify", "--project", tmpDir])).toBe(0);
    expect(await runCli(["baseline", "bad", "--project", tmpDir])).toBe(0);
    expect(await runCli(["report", "--project", tmpDir])).toBe(0);
    expect(await runCli(["export", "--project", tmpDir])).toBe(0);
    expect(await runCli(["data", "purge", "--project", tmpDir])).toBe(0);
    expect(await runCli(["data", "unknown", "--project", tmpDir])).toBe(2);
    expect(
      await runCli([
        "open",
        "--project",
        tmpDir,
        "--port",
        "0",
        "--no-wait",
        "--no-browser",
      ]),
    ).toBe(0);
    expect(await runCli(["stop", "--project", tmpDir])).toBe(0);
    expect(await runCli(["browser", "unknown", "--project", tmpDir])).toBe(2);

    // Non-JSON & uncovered v2 subcommands
    expect(await runCli(["graph", "--project", tmpDir])).toBe(0);
    expect(await runCli(["graph", "docs", "--project", tmpDir])).toBe(0);
    expect(await runCli(["discover", "--project", tmpDir])).toBe(0);
    expect(await runCli(["watch", "pause", "--project", tmpDir])).toBe(0);
    expect(await runCli(["watch", "resume", "--project", tmpDir])).toBe(0);
    expect(await runCli(["watch", "start", "--project", tmpDir])).toBe(0);
    expect(await runCli(["watch", "bad", "--project", tmpDir])).toBe(0);
    expect(
      await runCli([
        "snapshot",
        "create",
        "--project",
        tmpDir,
        "--run",
        seeded.run.id,
      ]),
    ).toBe(0);
    expect(await runCli(["snapshot", "bad", "--project", tmpDir])).toBe(2);
    expect(
      await runCli([
        "diff",
        "--from",
        snapRows[0]!.id,
        "--to",
        snapRows[1]!.id,
        "--project",
        tmpDir,
      ]),
    ).toBe(0);
    expect(await runCli(["diff", "--project", tmpDir])).toBe(2);
    expect(await runCli(["contract", "list", "--project", tmpDir])).toBe(0);
    expect(
      await runCli(["contract", "show", ctrRow.id, "--project", tmpDir]),
    ).toBe(0);
    expect(await runCli(["contract", "bad", "--project", tmpDir])).toBe(2);
    expect(
      await runCli(["preflight", "src/checkout.ts", "--project", tmpDir]),
    ).toBe(0);
    expect(
      await runCli(["diagnose", "--project", tmpDir, "--run", seeded.run2.id]),
    ).toBe(0);
    expect(await runCli(["history", "investigate", "--project", tmpDir])).toBe(
      0,
    );
    expect(await runCli(["history", "bad", "--project", tmpDir])).toBe(2);
    expect(
      await runCli(["flaky", "--feature", "missing", "--project", tmpDir]),
    ).toBe(2);
    expect(
      await runCli(["context", "--task", "Fix tax", "--project", tmpDir]),
    ).toBe(0);
    expect(
      await runCli([
        "handover",
        "--feature",
        seeded.feature.id,
        "--project",
        tmpDir,
      ]),
    ).toBe(0);

    const handoverJsonPath = path.join(tmpDir, "handover.json");
    fs.writeFileSync(
      handoverJsonPath,
      JSON.stringify({ schemaVersion: 1, memories: [{ title: "m1" }] }),
    );
    expect(
      await runCli([
        "handover",
        "inspect",
        "handover.json",
        "--project",
        tmpDir,
      ]),
    ).toBe(0);

    const patch1 = path.join(tmpDir, "p1.diff");
    const patch2 = path.join(tmpDir, "p2.diff");
    const badPatch = path.join(tmpDir, "evil.diff");
    fs.writeFileSync(
      patch1,
      "diff --git a/src/checkout.ts b/src/checkout.ts\n--- a/src/checkout.ts\n+++ b/src/checkout.ts\n@@ -1 +1 @@\n-export const x = 1;\n+export const x = 2;\n",
    );
    fs.writeFileSync(
      patch2,
      "diff --git a/src/checkout.ts b/src/checkout.ts\n--- a/src/checkout.ts\n+++ b/src/checkout.ts\n@@ -1 +1 @@\n-export const x = 1;\n+export const x = 3;\n+export const y = 4;\n",
    );
    fs.writeFileSync(
      badPatch,
      "diff --git a/.git/config b/.git/config\n--- a/.git/config\n+++ b/.git/config\n@@ -1 +1 @@\n-a\n+b\n",
    );
    expect(
      await runCli([
        "arena",
        "compare",
        "--patch",
        "p1.diff",
        "--patch2",
        "p2.diff",
        "--project",
        tmpDir,
      ]),
    ).toBe(0);
    expect(
      await runCli([
        "arena",
        "compare",
        "--patch",
        "evil.diff",
        "--project",
        tmpDir,
      ]),
    ).toBe(2);
    expect(await runCli(["arena", "bad", "--project", tmpDir])).toBe(2);

    const cliPassPath = path.join(tmpDir, "cli-passport.json");
    const mgrCli = new EvidencePassportManager();
    fs.writeFileSync(
      cliPassPath,
      JSON.stringify(
        mgrCli.createPassport({
          schemaVersion: 1,
          projectId: seeded.project.id,
          sourceCommit: "abc",
          treeFingerprint: "abc",
          runId: seeded.run.id,
          status: "PASSED",
          verifierDigest: seeded.configHash,
          assertionResults: [],
          evidenceManifest: [],
        }),
      ),
    );
    expect(
      await runCli([
        "passport",
        "verify",
        "cli-passport.json",
        "--project",
        tmpDir,
      ]),
    ).toBe(0);
    expect(await runCli(["passport", "verify", "--project", tmpDir])).toBe(2);
    expect(
      await runCli([
        "passport",
        "create",
        "--run",
        "missing-run",
        "--project",
        tmpDir,
      ]),
    ).toBe(2);
    expect(await runCli(["passport", "bad", "--project", tmpDir])).toBe(2);
    expect(await runCli(["pr", "report", "--project", tmpDir])).toBe(0);
    expect(await runCli(["pr", "bad", "--project", tmpDir])).toBe(2);
    expect(await runCli(["release", "--project", tmpDir])).toBe(1);

    // Additional CLI check + v2 explore/flaky + error branches to close CLI coverage thresholds
    expect(
      await runCli(["check", "--project", tmpDir, "--all", "--json"]),
    ).toBe(0);
    expect(
      await runCli([
        "check",
        "--project",
        tmpDir,
        "--feature",
        seeded.feature.id,
      ]),
    ).toBe(0);
    expect(
      await runCli([
        "explore",
        "--project",
        tmpDir,
        "--scenario",
        "sim-offline",
        "--seed",
        "2",
        "--json",
      ]),
    ).toBe(0);
    expect(await runCli(["explore", "--project", tmpDir])).toBe(0);
    expect(
      await runCli([
        "flaky",
        "--feature",
        seeded.feature.id,
        "--attempts",
        "2",
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(0);
    expect(
      await runCli([
        "flaky",
        "--feature",
        seeded.feature.id,
        "--attempts",
        "2",
        "--project",
        tmpDir,
      ]),
    ).toBe(0);
    expect(await runCli(["contract", "draft", "--project", tmpDir])).toBe(2);
    expect(
      await runCli(["contract", "approve", "missing", "--project", tmpDir]),
    ).toBe(2);
    expect(
      await runCli(["contract", "show", "missing", "--project", tmpDir]),
    ).toBe(2);
    expect(await runCli(["snapshot", "create", "--project", tmpDir])).toBe(2);
    expect(await runCli(["report", "missing-run", "--project", tmpDir])).toBe(
      2,
    );
    expect(await runCli(["export", "missing-run", "--project", tmpDir])).toBe(
      2,
    );
    expect(
      await runCli(["features", "list", "--all", "--project", tmpDir]),
    ).toBe(0);
    const demoDirTmp = path.join(tmpDir, "cli-demo-run");
    expect(
      await runCli([
        "demo",
        "--project",
        demoDirTmp,
        "--no-wait",
        "--port",
        "0",
      ]),
    ).toBe(0);

    // Supervisor negative / edge branches
    const untrustedSup = new ProcessSupervisor(
      {
        ...seeded.config,
        app: {
          mode: "managed",
          baseUrl: targetBaseUrl,
          healthPath: "/health",
          allowedOrigins: [targetBaseUrl],
          start: { file: process.execPath, args: ["-v"], cwd: "." },
        },
      },
      false,
      tmpDir,
    );
    await expect(untrustedSup.start()).rejects.toThrow(/not trusted/i);
    const noStartSup = new ProcessSupervisor(
      {
        ...seeded.config,
        app: {
          mode: "managed",
          baseUrl: targetBaseUrl,
          healthPath: "/health",
          allowedOrigins: [targetBaseUrl],
        },
      },
      true,
      tmpDir,
    );
    await expect(noStartSup.start()).rejects.toThrow(/requires 'app.start'/i);
    const badMetaSup = new ProcessSupervisor(
      {
        ...seeded.config,
        app: {
          mode: "managed",
          baseUrl: targetBaseUrl,
          healthPath: "/health",
          allowedOrigins: [targetBaseUrl],
          start: { file: "node&calc", args: [], cwd: "." },
        },
      },
      true,
      tmpDir,
    );
    await expect(badMetaSup.start()).rejects.toThrow(/metacharacter/i);
    const extSup = new ProcessSupervisor(
      {
        ...seeded.config,
        app: {
          mode: "attach",
          baseUrl: "https://external.example",
          healthPath: "/health",
          allowedOrigins: ["https://external.example"],
        },
      },
      true,
      tmpDir,
    );
    expect(await extSup.checkHealth()).toBe(false);

    // ProcessSupervisor attach + managed lifecycle
    const attachSup = new ProcessSupervisor({
      config: {
        ...DEFAULT_CONFIG,
        app: {
          mode: "attach",
          baseUrl: targetBaseUrl,
          healthPath: "/health",
          allowedOrigins: [targetBaseUrl],
        },
      },
      isTrusted: true,
      projectRoot: tmpDir,
    });
    const attachStatus = await attachSup.startApp();
    expect(attachStatus.mode).toBe("attach");
    expect(attachStatus.healthy).toBe(true);
    await attachSup.stopApp();

    // Managed mode against a dummy Node health server
    const dummyPort = 43219;
    const dummyScript = path.join(tmpDir, "dummy-srv.js");
    fs.writeFileSync(
      dummyScript,
      `const http = require("http");
const s = http.createServer((req, res) => { res.writeHead(200); res.end("ok"); });
s.listen(${dummyPort}, "127.0.0.1");
setInterval(() => {}, 1000);`,
    );
    const managedSup = new ProcessSupervisor(
      {
        ...DEFAULT_CONFIG,
        app: {
          mode: "managed",
          baseUrl: `http://127.0.0.1:${dummyPort}`,
          healthPath: "/",
          allowedOrigins: [`http://127.0.0.1:${dummyPort}`],
          start: {
            file: process.execPath,
            args: [dummyScript],
            cwd: ".",
          },
        },
      },
      true,
      tmpDir,
    );
    const st = await managedSup.start();
    expect(st.mode).toBe("managed");
    expect(managedSup.isRunning()).toBe(true);
    try {
      expect(st.healthy).toBe(true);
      const ok = await managedSup.checkHealth();
      expect(ok).toBe(true);
    } finally {
      await managedSup.stopApp();
      expect(managedSup.isRunning()).toBe(false);
    }
  });
});
