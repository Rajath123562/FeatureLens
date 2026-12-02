import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import http from "node:http";
import { execSync } from "node:child_process";
import { PassThrough } from "node:stream";
import {
  DatabaseManager,
  MigrationManager,
  ArtifactStore,
  resolveProjectDbPath,
} from "@featurelens/storage";
import { FeatureLensConfigSchema } from "@featurelens/core";
import { EvidencePassportManager } from "@featurelens/report";
import { ReplayRunner } from "@featurelens/replay";
import { BugTimeMachine } from "@featurelens/impact";
import { LocalServer } from "@featurelens/local-server";
import { McpServer } from "@featurelens/mcp";
import { runCli } from "../../packages/cli/src/cli.js";
import {
  createDefaultAdapterRegistry,
  nextjsAppAdapter,
  fastifyHonoAdapter,
  postgresAdapter,
} from "@featurelens/adapter-contract";

describe("Sprint 3 Backend P2/P3 Hardening Suite (P2-1..P2-5, P3-3, P3-4)", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-s3-be-"));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      });
    } catch {
      // ignore Windows lock delay
    }
  });

  it("P2-1: signs and verifies Ed25519 passports, rejects missing key on signed passports, and enforces isFile()", () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
    const pubPem = publicKey
      .export({ type: "spki", format: "pem" })
      .toString("utf8");
    const privPem = privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString("utf8");

    const evDir = path.join(tmpDir, "ev");
    fs.mkdirSync(evDir, { recursive: true });
    const evBytes = Buffer.from('{"ok":true}');
    fs.writeFileSync(path.join(evDir, "run.json"), evBytes);
    const evSha = crypto.createHash("sha256").update(evBytes).digest("hex");

    const mgr = new EvidencePassportManager();
    const passport = mgr.createPassport(
      {
        schemaVersion: 1,
        projectId: "proj-1",
        sourceCommit: "abc",
        treeFingerprint: "tree-1",
        runId: "run-1",
        status: "PASSED",
        verifierDigest: "v1",
        assertionResults: [],
        evidenceManifest: [
          {
            relativePath: "run.json",
            byteSize: evBytes.length,
            sha256: evSha,
            mime: "application/json",
          },
        ],
      },
      {
        ed25519PrivateKeyPem: privPem,
        ed25519PublicKeyPem: pubPem,
        kid: "ci-key-1",
      },
    );

    expect(passport.alg).toBe("ed25519");
    expect(passport.kid).toBe("ci-key-1");
    expect(passport.publicKeyPem).toBe(pubPem);

    const ok = mgr.verifyPassport(passport, evDir, {
      ed25519PublicKeyPem: pubPem,
    });
    expect(ok.valid).toBe(true);

    // Omitting public key must fail rather than silently ignoring signature
    const noKey = mgr.verifyPassport(passport, evDir);
    expect(noKey.valid).toBe(false);
    expect(noKey.errors.join("\n")).toMatch(/public key was omitted/i);

    // Non-regular directory entry in manifest path must fail isFile() guard
    fs.mkdirSync(path.join(evDir, "subdir"), { recursive: true });
    const dirPassport = mgr.createPassport({
      schemaVersion: 1,
      projectId: "proj-1",
      sourceCommit: "abc",
      treeFingerprint: "tree-1",
      runId: "run-1",
      status: "PASSED",
      verifierDigest: "v1",
      assertionResults: [],
      evidenceManifest: [
        {
          relativePath: "subdir",
          byteSize: 0,
          sha256: evSha,
          mime: "application/octet-stream",
        },
      ],
    });
    const dirVerify = mgr.verifyPassport(dirPassport, evDir);
    expect(dirVerify.valid).toBe(false);
    expect(dirVerify.errors.join("\n")).toMatch(/not a regular file/i);
  });

  it("P2-2: enforces deterministic clock and PRNG seed in hermetic replay mode", async () => {
    const srv = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(
        `<!doctype html><html><body>
          <div id="clock" data-testid="clock"></div>
          <script>
            const iso = new Date().toISOString();
            const r = Math.random().toFixed(6);
            document.getElementById('clock').textContent = iso + '|' + r;
          </script>
        </body></html>`,
      );
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const port = (srv.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const runner = new ReplayRunner();
    try {
      const wf = {
        schemaVersion: 1 as const,
        id: "wf-herm",
        featureId: "f-herm",
        version: 1,
        name: "Hermetic Check",
        fixture: { id: "fx" },
        required: true,
        declaredDependencies: [],
        steps: [
          {
            id: "s1",
            ordinal: 0,
            type: "goto" as const,
            value: { literal: "/" },
          },
          {
            id: "s2",
            ordinal: 1,
            type: "assert" as const,
            assertion: {
              type: "text_contains" as const,
              target: { kind: "testid" as const, value: "clock" },
              expected: "2026-06-15T12:00:00.000Z|",
            },
          },
        ],
      };

      const r1 = await runner.runWorkflow(wf, {
        baseUrl,
        hermetic: { fixedIsoTime: "2026-06-15T12:00:00.000Z", prngSeed: 42 },
      });
      const r2 = await runner.runWorkflow(wf, {
        baseUrl,
        hermetic: { fixedIsoTime: "2026-06-15T12:00:00.000Z", prngSeed: 42 },
      });
      expect(r1.status).toBe("PASS");
      expect(r2.status).toBe("PASS");
      expect(r1.stepResults[1]?.actual).toBe(r2.stepResults[1]?.actual);
    } finally {
      await runner.close();
      await new Promise<void>((r) => srv.close(() => r()));
    }
  }, 30000);

  it("P2-3: BugTimeMachine probes adjacent commits on UNTESTABLE instead of aborting bisect", async () => {
    const repo = path.join(tmpDir, "repo");
    fs.mkdirSync(repo, { recursive: true });
    execSync("git init", { cwd: repo, stdio: "pipe" });
    execSync('git config user.email "t@example.com"', {
      cwd: repo,
      stdio: "pipe",
    });
    execSync('git config user.name "Test"', { cwd: repo, stdio: "pipe" });

    const commitShas: string[] = [];
    for (let i = 0; i < 4; i++) {
      fs.writeFileSync(path.join(repo, "ver.txt"), `v${i}\n`);
      execSync("git add . && git commit -m c" + i, {
        cwd: repo,
        stdio: "pipe",
      });
      commitShas.push(
        execSync("git rev-parse HEAD", { cwd: repo, encoding: "utf8" }).trim(),
      );
    }

    const tm = new BugTimeMachine();
    const res = await tm.investigate({
      repoRoot: repo,
      goodRef: commitShas[0]!,
      badRef: commitShas[3]!,
      testCommitFn: async (wtDir) => {
        const ver = fs.readFileSync(path.join(wtDir, "ver.txt"), "utf8").trim();
        if (ver === "v2") return "UNTESTABLE";
        if (ver === "v3") return "FAIL";
        return "PASS";
      },
    });

    expect(res.status).toBe("FOUND_FIRST_BAD");
    expect(res.firstBadCommit).toBe(commitShas[3]);
    expect(res.trials.some((t) => t.outcome === "UNTESTABLE")).toBe(true);
  }, 30000);

  it("P2-4: resolveProjectDbPath validates SQLite magic header before atomic rename", () => {
    const flDir = path.join(tmpDir, ".featurelens");
    fs.mkdirSync(flDir, { recursive: true });
    const legacy = path.join(flDir, "featurelens.db");
    fs.writeFileSync(legacy, "not a sqlite binary at all");
    expect(() => resolveProjectDbPath(tmpDir)).toThrow(/SQLite magic header/);

    // Valid SQLite db migrates cleanly via atomic temp copy + rename
    fs.unlinkSync(legacy);
    const db = new DatabaseManager({ path: legacy });
    new MigrationManager(db).migrateToLatest();
    db.close();

    const canonical = resolveProjectDbPath(tmpDir);
    expect(fs.existsSync(canonical)).toBe(true);
    expect(canonical.endsWith("featurelens.sqlite")).toBe(true);
  });

  it("P2-5: MCP server enforces 1 MiB line cap, validates JSON-RPC 2.0, and serializes dispatch", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const lines: string[] = [];
    output.on("data", (buf) => {
      for (const l of buf.toString("utf8").split("\n")) {
        if (l.trim()) lines.push(l.trim());
      }
    });

    const db = new DatabaseManager({ path: path.join(tmpDir, "mcp.sqlite") });
    new MigrationManager(db).migrateToLatest();
    const config = FeatureLensConfigSchema.parse({
      schemaVersion: 1,
      app: {
        mode: "attach",
        baseUrl: "http://127.0.0.1:4100",
        healthPath: "/",
        allowedOrigins: ["http://127.0.0.1:4100"],
      },
      instrumentation: {},
      replay: {},
      privacy: {},
    });
    const mcp = new McpServer(
      {
        projectDir: tmpDir,
        db,
        isTrusted: true,
      },
      input,
      output,
    );
    mcp.start();

    // 1. Missing jsonrpc:"2.0" rejected with -32600
    input.write(JSON.stringify({ id: 1, method: "initialize" }) + "\n");
    // 2. Oversized > 1 MiB line rejected with -32600
    input.write("x".repeat(1024 * 1024 + 32) + "\n");
    // 3. Valid tools/list still processes after errors
    input.write(
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n",
    );

    await new Promise((r) => setTimeout(r, 80));
    mcp.stop();
    db.close();

    expect(lines.length).toBe(3);
    expect(JSON.parse(lines[0]!).error.code).toBe(-32600);
    expect(JSON.parse(lines[1]!).error.code).toBe(-32600);
    expect(JSON.parse(lines[2]!).result.tools.length).toBeGreaterThan(0);
  });

  it("P3-3 & P3-4: LocalServer exposes bound actualPort and built-in adapters cover Next.js, Fastify/Hono, PostgreSQL", async () => {
    const db = new DatabaseManager({ path: path.join(tmpDir, "mcp.sqlite") });
    new MigrationManager(db).migrateToLatest();
    const srv = new LocalServer({
      projectDir: tmpDir,
      config: FeatureLensConfigSchema.parse({
        schemaVersion: 1,
        app: {
          mode: "attach",
          baseUrl: "http://127.0.0.1:4100",
          healthPath: "/",
          allowedOrigins: ["http://127.0.0.1:4100"],
        },
        instrumentation: {},
        replay: {},
        privacy: {},
      }),
      db,
      artifactStore: new ArtifactStore(path.join(tmpDir, "art")),
      port: 0,
    });
    const { port } = await srv.start();
    expect(port).toBeGreaterThan(0);
    expect(srv.actualPort).toBe(port);
    expect(srv.port).toBe(port);
    await srv.stop();
    db.close();

    const registry = createDefaultAdapterRegistry();
    expect(registry.list().length).toBe(7);
    expect(
      registry.detectBest({ packageJson: { dependencies: { next: "15.0.0" } } })
        ?.id,
    ).toBe(nextjsAppAdapter.id);
    expect(
      registry.detectBest({
        packageJson: { dependencies: { fastify: "5.0.0" } },
      })?.id,
    ).toBe(fastifyHonoAdapter.id);
    expect(
      registry.detectBest({ packageJson: { dependencies: { pg: "8.13.0" } } })
        ?.id,
    ).toBe(postgresAdapter.id);
  });

  it("CLI demo & mcp: featurelens demo boots shop with seeded regression and returns deep-linked Workbench URLs", async () => {
    const demoDir = path.join(tmpDir, "shop-demo");
    const exitCode = await runCli([
      "demo",
      "--project",
      demoDir,
      "--no-browser",
      "--no-wait",
      "--json",
    ]);
    expect(exitCode).toBe(0);
    expect(fs.existsSync(path.join(demoDir, "featurelens.config.json"))).toBe(
      true,
    );
    expect(
      fs.existsSync(path.join(demoDir, ".featurelens/featurelens.sqlite")),
    ).toBe(true);

    const mcpExit = await runCli(["mcp", "--project", demoDir, "--no-wait"]);
    expect(mcpExit).toBe(0);
  });
});
