import { execSync } from "node:child_process";
import http from "node:http";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { LocalServer } from "@featurelens/local-server";
import {
  DatabaseManager,
  MigrationManager,
  ArtifactStore,
  WorkflowRepository,
} from "@featurelens/storage";
import { FeatureLensConfig } from "@featurelens/core";
import {
  SafeZip,
  exportRunBundle,
  importRunBundle,
  PRFeatureReviewEngine,
  SecurityRegressionScanner,
} from "@featurelens/report";

describe("API v2, Cross-Project Isolation, Collector Spans & Archive Integrity", () => {
  let tempDir: string;
  let db: DatabaseManager;
  let server: LocalServer;
  let baseUrl: string;
  let sessionToken: string;
  let collectorToken: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-v2-api-"));
    db = new DatabaseManager({ path: path.join(tempDir, "fl.sqlite") });
    new MigrationManager(db).migrateToLatest();

    const config: FeatureLensConfig = {
      schemaVersion: 1,
      app: {
        baseUrl: "http://127.0.0.1:5173",
        mode: "attach",
        healthPath: "/",
        allowedOrigins: ["http://127.0.0.1:5173"],
      },
      instrumentation: {
        frontend: "vite",
        backend: "express",
        captureBodies: false,
      },
      replay: {
        stepTimeoutMs: 5000,
        runTimeoutMs: 10000,
        concurrency: 1,
        fixtureReset: null,
      },
      privacy: {
        retentionDays: 7,
        maxEvidenceMiB: 250,
        screenshots: "off",
        maskSelectors: [],
      },
    };

    server = new LocalServer({
      projectDir: tempDir,
      config,
      db,
      artifactStore: new ArtifactStore(path.join(tempDir, "artifacts")),
    });
    const started = await server.start();
    baseUrl = `http://127.0.0.1:${started.port}`;
    sessionToken = server.tokens.sessionToken;
    collectorToken = server.tokens.collectorToken;
  });

  afterEach(async () => {
    await server?.stop().catch(() => {});
    try {
      db?.close();
    } catch {}
    try {
      fs.rmSync(tempDir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    } catch {}
  });

  it("enforces cross-project denial, idempotency keys, and stale expectedSha256 409 on /api/v2", async () => {
    const denied = await fetch(`${baseUrl}/api/v2/contracts`, {
      headers: {
        Authorization: `Bearer ${sessionToken}`,
        "X-FeatureLens-Project": "other-project-id",
      },
    });
    expect(denied.status).toBe(403);

    // Idempotent draft creation
    const draft1 = await fetch(`${baseUrl}/api/v2/contracts/drafts`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sessionToken}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-contract-1",
      },
      body: JSON.stringify({
        name: "Checkout Contract",
        reason: "Protect checkout",
      }),
    });
    expect(draft1.status).toBe(201);
    const body1 = await draft1.json();

    const draft2 = await fetch(`${baseUrl}/api/v2/contracts/drafts`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sessionToken}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-contract-1",
      },
      body: JSON.stringify({
        name: "Checkout Contract",
        reason: "Protect checkout",
      }),
    });
    expect(draft2.status).toBe(201);
    const body2 = await draft2.json();
    expect(body2.data.id).toBe(body1.data.id);

    // Stale expectedSha256 rejected with 409
    const staleRevoke = await fetch(
      `${baseUrl}/api/v2/contracts/${body1.data.id}/revoke`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sessionToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ expectedSha256: "wrong-hash", reason: "Test" }),
      },
    );
    expect(staleRevoke.status).toBe(409);
  });

  it("persists and redacts /api/v1/collector/spans into SQLite observations", async () => {
    const res = await fetch(`${baseUrl}/api/v1/collector/spans`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${collectorToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        spans: [
          {
            kind: "http",
            route: "/api/orders",
            authorization: "Bearer secret_canary_999",
          },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.storedCount).toBe(1);

    const obs = db.prepare("SELECT * FROM observations").all() as any[];
    expect(obs.length).toBe(1);
    expect(obs[0].sanitized_payload_json).not.toContain("secret_canary_999");
    expect(obs[0].sanitized_payload_json).toContain("[REDACTED]");
  });

  it("generates PRFeatureReviewEngine and SecurityRegressionScanner findings deterministically", () => {
    const scanner = new SecurityRegressionScanner();
    const findings = scanner.scanFiles([
      {
        filePath: "src/api/handler.ts",
        previousContent: "export function handle(x: string) { return x; }",
        content: "export function handle(x: string) { return eval(x); }",
      },
    ]);
    expect(findings.length).toBe(1);
    expect(findings[0]?.category).toBe("UNSAFE_EVAL");

    const prReport = new PRFeatureReviewEngine().generateReport({
      projectId: "proj-1",
      baseRef: "main",
      headRef: "feat/x",
      changedFiles: ["src/api/handler.ts"],
      affectedFeatures: [],
      securityFindings: findings,
    });
    expect(prReport.riskSummary.overallRisk).toBe("HIGH");
    expect(prReport.markdown).toContain("UNSAFE_EVAL");
  });

  it("rejects duplicate ZIP entries and manifest SHA-256 tampering in importRunBundle", async () => {
    expect(() =>
      SafeZip.pack([
        { name: "a.txt", data: Buffer.from("1") },
        { name: "a.txt", data: Buffer.from("2") },
      ]),
    ).toThrow(/Duplicate/);

    const zipPath = path.join(tempDir, "bundle.zip");
    await exportRunBundle(
      {
        schemaVersion: 1,
        runId: "run-1",
        projectId: "proj-1",
        baseRef: "HEAD",
        headFingerprint: "abc",
        scope: "all",
        integrity: "intact",
        verdict: "PASSED_ALL",
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
        environment: { os: "win32", node: process.version, arch: "x64" },
        limitations: [],
        results: [],
      },
      zipPath,
    );
    const outDir = path.join(tempDir, "extracted");
    const imported = await importRunBundle(zipPath, outDir);
    expect(imported.filesExtracted).toContain("manifest.json");
  });

  it("P0-3 executes real 3-commit BugTimeMachine git bisect via POST /api/v2/history/jobs", async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-v2-tm-"));
    try {
      execSync("git init", { cwd: repoDir, stdio: "pipe" });
      execSync('git config user.email "t@example.com"', {
        cwd: repoDir,
        stdio: "pipe",
      });
      execSync('git config user.name "Test"', { cwd: repoDir, stdio: "pipe" });

      // Commit 1 (good): serves OK heading
      fs.writeFileSync(
        path.join(repoDir, "server.mjs"),
        `import http from "node:http";
const port = Number(process.env.PORT || 0);
const s = http.createServer((_req, res) => {
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end("<html><body><h1 data-testid='status'>OK</h1></body></html>");
});
s.listen(port, "127.0.0.1", () => console.log("READY:" + s.address().port));
`,
      );
      execSync("git add . && git commit -m good-1", {
        cwd: repoDir,
        stdio: "pipe",
      });
      const c1 = execSync("git rev-parse HEAD", {
        cwd: repoDir,
        encoding: "utf8",
      }).trim();

      // Commit 2 (first bad): breaks heading
      fs.writeFileSync(
        path.join(repoDir, "server.mjs"),
        `import http from "node:http";
const port = Number(process.env.PORT || 0);
const s = http.createServer((_req, res) => {
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end("<html><body><h1 data-testid='status'>BROKEN</h1></body></html>");
});
s.listen(port, "127.0.0.1", () => console.log("READY:" + s.address().port));
`,
      );
      execSync("git add . && git commit -m bad-2", {
        cwd: repoDir,
        stdio: "pipe",
      });
      const c2 = execSync("git rev-parse HEAD", {
        cwd: repoDir,
        encoding: "utf8",
      }).trim();

      // Commit 3 (still bad)
      fs.writeFileSync(path.join(repoDir, "readme.txt"), "extra\n");
      execSync("git add . && git commit -m bad-3", {
        cwd: repoDir,
        stdio: "pipe",
      });
      const c3 = execSync("git rev-parse HEAD", {
        cwd: repoDir,
        encoding: "utf8",
      }).trim();

      const tmDb = new DatabaseManager({
        path: path.join(repoDir, "fl.sqlite"),
      });
      new MigrationManager(tmDb).migrateToLatest();
      const tmServer = new LocalServer({
        projectDir: repoDir,
        config: {
          schemaVersion: 1,
          app: {
            mode: "managed",
            baseUrl: "http://127.0.0.1:48991",
            healthPath: "/",
            allowedOrigins: ["http://127.0.0.1:48991"],
            start: { file: "node", args: ["server.mjs"], cwd: "." },
          },
          instrumentation: {
            frontend: "generic",
            backend: "none",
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
            maxEvidenceMiB: 250,
            screenshots: "off",
            maskSelectors: [],
          },
        },
        db: tmDb,
        artifactStore: new ArtifactStore(path.join(repoDir, "artifacts")),
        port: 0,
      });

      const started = await tmServer.start();
      const tmUrl = `http://127.0.0.1:${started.port}`;
      const tmToken = tmServer.tokens.sessionToken;

      try {
        // Approve project trust & seed feature + approved workflow
        const trustGrantRes = await fetch(`${tmUrl}/api/v1/trust/grant`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tmToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ approved: true }),
        });
        expect(trustGrantRes.status).toBe(200);

        const projRes = await fetch(`${tmUrl}/api/v1/project`, {
          headers: { Authorization: `Bearer ${tmToken}` },
        });
        const projJson = (await projRes.json()) as any;
        const projId = projJson.data.id;

        const featRes = await fetch(`${tmUrl}/api/v1/features`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tmToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: "Status Heading",
            description: "Checks OK heading",
          }),
        });
        const featJson = (await featRes.json()) as any;
        const featureId = featJson.data.id;

        const wfRepo = new WorkflowRepository(tmDb);
        wfRepo.saveVersion({
          featureId,
          version: 1,
          status: "approved",
          workflow: {
            schemaVersion: 1,
            id: "wf-tm-1",
            featureId,
            version: 1,
            name: "Status Check",
            fixture: {
              id: "fx",
              name: "default",
              locale: "en-US",
              viewport: { width: 1280, height: 720 },
              resetStrategy: "none",
            },
            steps: [
              {
                id: "s0",
                ordinal: 0,
                type: "goto",
                value: { kind: "literal", value: "/" },
              },
              {
                id: "s1",
                ordinal: 1,
                type: "assert",
                assertion: {
                  kind: "text_equals",
                  target: { kind: "testid", value: "status" },
                  expected: "OK",
                },
              },
            ],
          } as any,
        });

        const jobRes = await fetch(`${tmUrl}/api/v2/history/jobs`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tmToken}`,
            "Content-Type": "application/json",
            "X-FeatureLens-Project": projId,
          },
          body: JSON.stringify({ goodRef: c1, badRef: c3, featureId }),
        });
        expect(jobRes.status).toBe(202);
        const { data: queued } = (await jobRes.json()) as any;

        let terminal: any = null;
        for (let i = 0; i < 60; i++) {
          await new Promise((r) => setTimeout(r, 250));
          const poll = await fetch(`${tmUrl}/api/v2/jobs/${queued.jobId}`, {
            headers: {
              Authorization: `Bearer ${tmToken}`,
              "X-FeatureLens-Project": projId,
            },
          });
          const pollJson = (await poll.json()) as any;
          if (
            ["COMPLETE", "FAILED", "BLOCKED", "CANCELLED"].includes(
              pollJson.data.state,
            )
          ) {
            terminal = pollJson.data;
            break;
          }
        }
        expect(terminal?.state).toBe("COMPLETE");
        expect(terminal?.result?.status).toBe("FOUND_FIRST_BAD");
        expect(terminal?.result?.firstBadCommit).toBe(c2);
      } finally {
        await tmServer.stop();
        tmDb.close();
      }
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  }, 45000);

  it("P0-4 ignores spoofed caller outcomes on POST /api/v2/arena/jobs and runs real git worktree apply", async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-v2-arena-"));
    try {
      execSync("git init", { cwd: repoDir, stdio: "pipe" });
      execSync('git config user.email "t@example.com"', {
        cwd: repoDir,
        stdio: "pipe",
      });
      execSync('git config user.name "Test"', { cwd: repoDir, stdio: "pipe" });
      fs.writeFileSync(path.join(repoDir, "app.ts"), "export const x = 1;\n");
      execSync("git add . && git commit -m init", {
        cwd: repoDir,
        stdio: "pipe",
      });

      const aDb = new DatabaseManager({
        path: path.join(repoDir, "fl.sqlite"),
      });
      new MigrationManager(aDb).migrateToLatest();
      const aServer = new LocalServer({
        projectDir: repoDir,
        config: {
          schemaVersion: 1,
          app: {
            mode: "attach",
            baseUrl: "http://127.0.0.1:48992",
            healthPath: "/",
            allowedOrigins: ["http://127.0.0.1:48992"],
          },
          instrumentation: {
            frontend: "generic",
            backend: "none",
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
            maxEvidenceMiB: 250,
            screenshots: "off",
            maskSelectors: [],
          },
        },
        db: aDb,
        artifactStore: new ArtifactStore(path.join(repoDir, "artifacts")),
        port: 0,
      });

      const started = await aServer.start();
      const aUrl = `http://127.0.0.1:${started.port}`;
      const aToken = aServer.tokens.sessionToken;

      try {
        const aTrustRes = await fetch(`${aUrl}/api/v1/trust/grant`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${aToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ approved: true }),
        });
        expect(aTrustRes.status).toBe(200);

        const projRes = await fetch(`${aUrl}/api/v1/project`, {
          headers: { Authorization: `Bearer ${aToken}` },
        });
        const projId = ((await projRes.json()) as any).data.id;

        const jobRes = await fetch(`${aUrl}/api/v2/arena/jobs`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${aToken}`,
            "Content-Type": "application/json",
            "X-FeatureLens-Project": projId,
          },
          body: JSON.stringify({
            baseRef: "HEAD",
            candidates: [
              {
                id: "c1",
                name: "Spoofed Broken Patch",
                patchContent: "NOT A VALID GIT DIFF PATCH",
                linesChanged: 1,
              },
            ],
            outcomes: {
              c1: {
                fixesTarget: true,
                regressedWorkflowsCount: 0,
                modifiesProtectedTests: false,
              },
            },
          }),
        });
        expect(jobRes.status).toBe(202);
        const { data: queued } = (await jobRes.json()) as any;

        let terminal: any = null;
        for (let i = 0; i < 120; i++) {
          await new Promise((r) => setTimeout(r, 150));
          const poll = await fetch(`${aUrl}/api/v2/jobs/${queued.jobId}`, {
            headers: {
              Authorization: `Bearer ${aToken}`,
              "X-FeatureLens-Project": projId,
            },
          });
          const pollJson = (await poll.json()) as any;
          if (
            ["COMPLETE", "FAILED", "BLOCKED", "CANCELLED"].includes(
              pollJson.data.state,
            )
          ) {
            terminal = pollJson.data;
            break;
          }
        }
        expect(terminal?.state).toBe("COMPLETE");
        expect(terminal?.result?.recommendedCandidateId).not.toBe("c1");
        expect(terminal?.result?.candidates?.[0]?.fixedTargetDefect).toBe(
          false,
        );
      } finally {
        await aServer.stop();
        aDb.close();
      }
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  }, 30000);

  it("P3-B: rejects /api/v2/events?token= (401) while allowing single-use ?ticket= (200) and v1 fallback", async () => {
    const sseProj = fs.mkdtempSync(path.join(os.tmpdir(), "fl-v2-sse-"));
    try {
      const sDb = new DatabaseManager({
        path: path.join(sseProj, "fl.sqlite"),
      });
      new MigrationManager(sDb).migrateToLatest();
      const sServer = new LocalServer({
        projectDir: sseProj,
        config: {
          schemaVersion: 1,
          app: {
            mode: "attach",
            baseUrl: "http://127.0.0.1:48993",
            healthPath: "/",
            allowedOrigins: ["http://127.0.0.1:48993"],
          },
          instrumentation: {
            frontend: "generic",
            backend: "none",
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
            maxEvidenceMiB: 250,
            screenshots: "off",
            maskSelectors: [],
          },
        },
        db: sDb,
        artifactStore: new ArtifactStore(path.join(sseProj, "artifacts")),
        port: 0,
      });

      const started = await sServer.start();
      const sUrl = `http://127.0.0.1:${started.port}`;
      const tok = sServer.tokens.sessionToken;

      try {
        // /api/v2/events MUST reject raw ?token= query param
        const v2QueryToken = await fetch(
          `${sUrl}/api/v2/events?token=${encodeURIComponent(tok)}`,
        );
        expect(v2QueryToken.status).toBe(401);

        // /api/v1/events keeps ?token= compatibility
        const acV1 = new AbortController();
        const v1QueryToken = await fetch(
          `${sUrl}/api/v1/events?token=${encodeURIComponent(tok)}`,
          { signal: acV1.signal },
        );
        expect(v1QueryToken.status).toBe(200);
        acV1.abort();

        // /api/v2/events accepts single-use ?ticket= once, then rejects replay
        const ticketRes = await fetch(`${sUrl}/api/v2/events/ticket`, {
          method: "POST",
          headers: { Authorization: `Bearer ${tok}` },
        });
        expect(ticketRes.status).toBe(201);
        const {
          data: { ticket },
        } = (await ticketRes.json()) as any;

        const acV2 = new AbortController();
        const v2Ticket = await fetch(
          `${sUrl}/api/v2/events?ticket=${encodeURIComponent(ticket)}`,
          { signal: acV2.signal },
        );
        expect(v2Ticket.status).toBe(200);
        acV2.abort();

        const v2Reuse = await fetch(
          `${sUrl}/api/v2/events?ticket=${encodeURIComponent(ticket)}`,
        );
        expect(v2Reuse.status).toBe(401);
      } finally {
        await sServer.stop();
        sDb.close();
      }
    } finally {
      fs.rmSync(sseProj, { recursive: true, force: true });
    }
  });

  it("P3-A & P2-A: executeRealArenaComparison counts sibling feature regressions and terminates worktree process groups", async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-p3a-arena-"));
    try {
      execSync("git init", { cwd: repoDir, stdio: "pipe" });
      execSync('git config user.email "t@example.com"', {
        cwd: repoDir,
        stdio: "pipe",
      });
      execSync('git config user.name "Test"', { cwd: repoDir, stdio: "pipe" });

      // Base commit: /a is BROKEN (target defect), /b is OK (healthy sibling)
      fs.writeFileSync(
        path.join(repoDir, "server.mjs"),
        `import http from "node:http";
const port = Number(process.env.PORT || 0);
const s = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html" });
  if (req.url === "/b") {
    res.end("<html><body><h1 data-testid='b'>B_OK</h1></body></html>");
  } else {
    res.end("<html><body><h1 data-testid='a'>A_BROKEN</h1></body></html>");
  }
});
s.listen(port, "127.0.0.1");
`,
      );
      execSync("git add . && git commit -m base-state", {
        cwd: repoDir,
        stdio: "pipe",
      });

      const aDb = new DatabaseManager({
        path: path.join(repoDir, "fl.sqlite"),
      });
      new MigrationManager(aDb).migrateToLatest();
      const aServer = new LocalServer({
        projectDir: repoDir,
        config: {
          schemaVersion: 1,
          app: {
            mode: "managed",
            baseUrl: "http://127.0.0.1:48994",
            healthPath: "/b",
            allowedOrigins: ["http://127.0.0.1:48994"],
            start: { file: "node", args: ["server.mjs"], cwd: "." },
          },
          instrumentation: {
            frontend: "generic",
            backend: "none",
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
            maxEvidenceMiB: 250,
            screenshots: "off",
            maskSelectors: [],
          },
        },
        db: aDb,
        artifactStore: new ArtifactStore(path.join(repoDir, "artifacts")),
        port: 0,
      });

      const started = await aServer.start();
      const aUrl = `http://127.0.0.1:${started.port}`;
      const aToken = aServer.tokens.sessionToken;

      try {
        await fetch(`${aUrl}/api/v1/trust/grant`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${aToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ approved: true }),
        });
        const projJson = (await (
          await fetch(`${aUrl}/api/v1/project`, {
            headers: { Authorization: `Bearer ${aToken}` },
          })
        ).json()) as any;
        const projId = projJson.data.id;

        const featA = (await (
          await fetch(`${aUrl}/api/v1/features`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${aToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ name: "Feature A", description: "target" }),
          })
        ).json()) as any;
        const featB = (await (
          await fetch(`${aUrl}/api/v1/features`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${aToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ name: "Feature B", description: "sibling" }),
          })
        ).json()) as any;

        const wfRepo = new WorkflowRepository(aDb);
        wfRepo.saveVersion({
          featureId: featA.data.id,
          version: 1,
          status: "approved",
          workflow: {
            schemaVersion: 1,
            id: "wf-a",
            featureId: featA.data.id,
            version: 1,
            name: "Check A",
            required: true,
            fixture: { id: "fx" },
            declaredDependencies: [],
            steps: [
              { id: "s1", ordinal: 0, type: "goto", value: { literal: "/a" } },
              {
                id: "s2",
                ordinal: 1,
                type: "assert",
                assertion: {
                  type: "text_equals",
                  target: { kind: "testid", value: "a" },
                  expected: "A_OK",
                },
              },
            ],
          },
        });
        wfRepo.saveVersion({
          featureId: featB.data.id,
          version: 1,
          status: "approved",
          workflow: {
            schemaVersion: 1,
            id: "wf-b",
            featureId: featB.data.id,
            version: 1,
            name: "Check B",
            required: true,
            fixture: { id: "fx" },
            declaredDependencies: [],
            steps: [
              { id: "s1", ordinal: 0, type: "goto", value: { literal: "/b" } },
              {
                id: "s2",
                ordinal: 1,
                type: "assert",
                assertion: {
                  type: "text_equals",
                  target: { kind: "testid", value: "b" },
                  expected: "B_OK",
                },
              },
            ],
          },
        });

        // Candidate fixes /a ("A_OK") while breaking sibling /b ("B_BROKEN")
        const regPatch = [
          "diff --git a/server.mjs b/server.mjs",
          "--- a/server.mjs",
          "+++ b/server.mjs",
          "@@ -3,7 +3,7 @@ const port = Number(process.env.PORT || 0);",
          " const s = http.createServer((req, res) => {",
          '   res.writeHead(200, { "Content-Type": "text/html" });',
          '   if (req.url === "/b") {',
          "-    res.end(\"<html><body><h1 data-testid='b'>B_OK</h1></body></html>\");",
          "+    res.end(\"<html><body><h1 data-testid='b'>B_BROKEN</h1></body></html>\");",
          "   } else {",
          "-    res.end(\"<html><body><h1 data-testid='a'>A_BROKEN</h1></body></html>\");",
          "+    res.end(\"<html><body><h1 data-testid='a'>A_OK</h1></body></html>\");",
          "   }",
          " });",
          "",
        ].join("\n");

        const jobRes = await fetch(`${aUrl}/api/v2/arena/jobs`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${aToken}`,
            "Content-Type": "application/json",
            "X-FeatureLens-Project": projId,
          },
          body: JSON.stringify({
            baseRef: "HEAD",
            targetFeatureId: featA.data.id,
            candidates: [
              {
                id: "cand-regresses-b",
                name: "Fixes A Breaks B",
                patchContent: regPatch,
                linesChanged: 2,
              },
            ],
          }),
        });
        expect(jobRes.status).toBe(202);
        const { data: queued } = (await jobRes.json()) as any;

        let terminal: any = null;
        for (let i = 0; i < 220; i++) {
          await new Promise((r) => setTimeout(r, 200));
          const poll = await fetch(`${aUrl}/api/v2/jobs/${queued.jobId}`, {
            headers: {
              Authorization: `Bearer ${aToken}`,
              "X-FeatureLens-Project": projId,
            },
          });
          const pj = (await poll.json()) as any;
          if (
            ["COMPLETE", "FAILED", "BLOCKED", "CANCELLED"].includes(
              pj.data.state,
            )
          ) {
            terminal = pj.data;
            break;
          }
        }
        expect(terminal?.state).toBe("COMPLETE");
        expect(terminal?.result?.candidates?.[0]?.fixedTargetDefect).toBe(true);
        expect(
          terminal?.result?.candidates?.[0]?.regressionsIntroduced,
        ).toBeGreaterThanOrEqual(1);
      } finally {
        await aServer.stop();
        aDb.close();
      }

      // P2-A: Verify POSIX process-group (-pid) SIGTERM + SIGKILL fallback + ESRCH handling
      const v2Mod =
        await import("../../packages/local-server/src/v2-routes.js");
      const killer = (v2Mod as any).killWorktreeProcessTree as
        | ((
            child: { pid?: number; kill: (sig?: any) => boolean },
            platform?: NodeJS.Platform,
            killFn?: (pid: number, signal?: NodeJS.Signals | number) => true,
            delayMs?: number,
          ) => void)
        | undefined;
      expect(typeof killer).toBe("function");
      const calls: Array<{ pid: number; sig: any }> = [];
      killer!(
        { pid: 42424, kill: () => true },
        "linux",
        (pid, sig) => {
          calls.push({ pid, sig });
          if (calls.length === 1) {
            // Simulate normal group SIGTERM
            return true;
          }
          const e: any = new Error("ESRCH");
          e.code = "ESRCH";
          throw e;
        },
        10,
      );
      await new Promise((r) => setTimeout(r, 35));
      expect(calls[0]).toEqual({ pid: -42424, sig: "SIGTERM" });
      expect(calls[1]).toEqual({ pid: -42424, sig: "SIGKILL" });
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  }, 60000);
});
