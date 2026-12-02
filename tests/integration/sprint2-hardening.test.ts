import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { execSync } from "node:child_process";
import {
  DatabaseManager,
  MigrationManager,
  ArtifactStore,
  WorkflowRepository,
  CURRENT_SCHEMA_VERSION,
} from "@featurelens/storage";
import { LocalServer } from "@featurelens/local-server";
import { FeatureLensConfig } from "@featurelens/core";

describe("Sprint 2 P1 Hardening Suite (P1-1..P1-5, P1-9, P1-11)", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-s2-hard-"));
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      });
    } catch {
      // ignore Windows handle cleanup delay
    }
  });

  function makeConfig(baseUrl = "http://127.0.0.1:48995"): FeatureLensConfig {
    return {
      schemaVersion: 1,
      app: {
        mode: "attach",
        baseUrl,
        healthPath: "/",
        allowedOrigins: [baseUrl],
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
    };
  }

  it("P1-1 & P1-3: persists v2 jobs and idempotency keys across server restart, recovers crashed jobs as INCOMPLETE, and enforces project isolation on v1 & v2", async () => {
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(3);

    const dbPath = path.join(tempDir, "fl.sqlite");
    const db1 = new DatabaseManager({ path: dbPath });
    new MigrationManager(db1).migrateToLatest();

    const config = makeConfig();
    const s1 = new LocalServer({
      projectDir: tempDir,
      config,
      db: db1,
      artifactStore: new ArtifactStore(path.join(tempDir, "artifacts")),
      port: 0,
    });
    const st1 = await s1.start();
    const u1 = `http://127.0.0.1:${st1.port}`;
    const tok1 = s1.tokens.sessionToken;

    let createdJobId = "";
    let projectId = "";
    try {
      const projRes = await fetch(`${u1}/api/v1/project`, {
        headers: { Authorization: `Bearer ${tok1}` },
      });
      projectId = ((await projRes.json()) as any).data.id;

      // Cross-project check on BOTH /api/v1/* and /api/v2/*
      const badV1 = await fetch(`${u1}/api/v1/features`, {
        headers: {
          Authorization: `Bearer ${tok1}`,
          "X-FeatureLens-Project": "other-project-id",
        },
      });
      expect(badV1.status).toBe(403);

      const badV2 = await fetch(`${u1}/api/v2/contracts`, {
        headers: {
          Authorization: `Bearer ${tok1}`,
          "X-FeatureLens-Project": "other-project-id",
        },
      });
      expect(badV2.status).toBe(403);

      // Enqueue idempotent snapshot & create an in-progress DB job to simulate crash recovery
      const snapJob = await fetch(`${u1}/api/v2/contracts/drafts`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tok1}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "idem-restart-1",
          "X-FeatureLens-Project": projectId,
        },
        body: JSON.stringify({ name: "Restart Durable Contract" }),
      });
      expect(snapJob.status).toBe(201);

      // Create an active job in DB (simulating mid-flight crash before shutdown)
      createdJobId = "job-crash-sim-1";
      db1
        .prepare(
          "INSERT INTO jobs (id, project_id, kind, state, started_at) VALUES (?, ?, 'arena', 'running', ?)",
        )
        .run(createdJobId, projectId, new Date().toISOString());

      // Seed a foreign-project job to verify /api/v1/jobs/:id & /api/v2/jobs/:id isolation
      db1
        .prepare(
          "INSERT INTO projects (id, canonical_root, config_hash, created_at) VALUES ('foreign-p', '/foreign', 'fh', ?)",
        )
        .run(new Date().toISOString());
      db1
        .prepare(
          "INSERT INTO jobs (id, project_id, kind, state, started_at) VALUES ('foreign-job-1', 'foreign-p', 'replay', 'completed', ?)",
        )
        .run(new Date().toISOString());
    } finally {
      await s1.stop();
      db1.close();
    }

    // Restart server on the same SQLite DB
    const db2 = new DatabaseManager({ path: dbPath });
    const s2 = new LocalServer({
      projectDir: tempDir,
      config,
      db: db2,
      artifactStore: new ArtifactStore(path.join(tempDir, "artifacts")),
      port: 0,
    });
    const st2 = await s2.start();
    const u2 = `http://127.0.0.1:${st2.port}`;
    const tok2 = s2.tokens.sessionToken;

    try {
      // GET /api/v2/jobs collection route must exist and return recovered job
      const listRes = await fetch(`${u2}/api/v2/jobs`, {
        headers: {
          Authorization: `Bearer ${tok2}`,
          "X-FeatureLens-Project": projectId,
        },
      });
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as any;
      expect(listJson.data.items.some((j: any) => j.id === createdJobId)).toBe(
        true,
      );

      // Crashed job must be INCOMPLETE with CRASH_RECOVERED on /api/v2/jobs/:id
      const crashedRes = await fetch(`${u2}/api/v2/jobs/${createdJobId}`, {
        headers: {
          Authorization: `Bearer ${tok2}`,
          "X-FeatureLens-Project": projectId,
        },
      });
      expect(crashedRes.status).toBe(200);
      const crashedJson = (await crashedRes.json()) as any;
      expect(crashedJson.data.state).toBe("INCOMPLETE");

      // Idempotency key must survive restart without creating a duplicate contract
      const replayRes = await fetch(`${u2}/api/v2/contracts/drafts`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tok2}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "idem-restart-1",
          "X-FeatureLens-Project": projectId,
        },
        body: JSON.stringify({ name: "Should Not Duplicate" }),
      });
      const replayJson = (await replayRes.json()) as any;
      expect(replayJson.data.task).toBe("Restart Durable Contract");

      // Foreign job must return 404 on BOTH v1 and v2
      const f1 = await fetch(`${u2}/api/v1/jobs/foreign-job-1`, {
        headers: { Authorization: `Bearer ${tok2}` },
      });
      expect(f1.status).toBe(404);
      const f2 = await fetch(`${u2}/api/v2/jobs/foreign-job-1`, {
        headers: { Authorization: `Bearer ${tok2}` },
      });
      expect(f2.status).toBe(404);
    } finally {
      await s2.stop();
      db2.close();
    }
  });

  it("P1-2: atomically handles concurrent contract approval & recomputes sha256", async () => {
    const db = new DatabaseManager({ path: path.join(tempDir, "fl.sqlite") });
    new MigrationManager(db).migrateToLatest();
    const config = makeConfig();
    const server = new LocalServer({
      projectDir: tempDir,
      config,
      db,
      artifactStore: new ArtifactStore(path.join(tempDir, "artifacts")),
      port: 0,
    });
    const st = await server.start();
    const base = `http://127.0.0.1:${st.port}`;
    const tok = server.tokens.sessionToken;

    try {
      await fetch(`${base}/api/v1/trust/grant`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tok}` },
      });

      const draftRes = await fetch(`${base}/api/v2/contracts/drafts`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tok}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "Atomic Test" }),
      });
      const draft = ((await draftRes.json()) as any).data;

      const [r1, r2] = await Promise.all([
        fetch(`${base}/api/v2/contracts/${draft.id}/approve`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tok}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ expectedSha256: draft.sha256, reason: "a1" }),
        }),
        fetch(`${base}/api/v2/contracts/${draft.id}/approve`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tok}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ expectedSha256: draft.sha256, reason: "a2" }),
        }),
      ]);

      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([200, 409]);

      const winner = r1.status === 200 ? r1 : r2;
      const winJson = (await winner.json()) as any;
      expect(winJson.data.sha256).toBeTruthy();
      expect(winJson.data.sha256).not.toBe(draft.sha256);
    } finally {
      await server.stop();
      db.close();
    }
  });

  it("P1-4, P1-5 & P1-9: enforces same-port CSRF, IPv6 Host, security headers, single-use SSE tickets, disconnect safety, and loopback-only SSRF guard", async () => {
    const db = new DatabaseManager({ path: path.join(tempDir, "fl.sqlite") });
    new MigrationManager(db).migrateToLatest();
    const config = makeConfig();
    const server = new LocalServer({
      projectDir: tempDir,
      config,
      db,
      artifactStore: new ArtifactStore(path.join(tempDir, "artifacts")),
      port: 0,
    });
    const st = await server.start();
    const base = `http://127.0.0.1:${st.port}`;
    const tok = server.tokens.sessionToken;

    try {
      // 1. Different-port CSRF origin rejected (403 HOSTILE_ORIGIN)
      const csrfRes = await fetch(`${base}/api/v1/features`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tok}`,
          "Content-Type": "application/json",
          Origin: "http://127.0.0.1:9999",
        },
        body: JSON.stringify({ name: "CSRF Blocked" }),
      });
      expect(csrfRes.status).toBe(403);

      // 2. Security headers & IPv6 Host via raw http.request
      const ipv6Res = await new Promise<{
        status: number;
        headers: http.IncomingHttpHeaders;
      }>((resolve, reject) => {
        const req = http.request(
          {
            hostname: "127.0.0.1",
            port: st.port,
            path: "/api/v1/health",
            method: "GET",
            headers: { Host: `[::1]:${st.port}` },
          },
          (res) => {
            res.resume();
            res.on("end", () =>
              resolve({ status: res.statusCode ?? 0, headers: res.headers }),
            );
          },
        );
        req.on("error", reject);
        req.end();
      });
      expect(ipv6Res.status).toBe(200);
      expect(ipv6Res.headers["x-content-type-options"]).toBe("nosniff");
      expect(ipv6Res.headers["x-frame-options"]).toBe("DENY");

      // 3. Single-use SSE ticket + abrupt disconnect safety
      const tickRes = await fetch(`${base}/api/v2/events/ticket`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tok}` },
      });
      expect(tickRes.status).toBe(201);
      const ticket = ((await tickRes.json()) as any).data.ticket;
      expect(typeof ticket).toBe("string");

      const ctrl = new AbortController();
      const sseRes = await fetch(
        `${base}/api/v1/events?ticket=${encodeURIComponent(ticket)}`,
        {
          signal: ctrl.signal,
        },
      );
      expect(sseRes.status).toBe(200);
      ctrl.abort();
      await new Promise((r) => setTimeout(r, 50));

      // Trigger broadcast after abrupt client disconnect
      server.broadcastEvent("test_after_abort", { ok: true });
      const healthAfter = await fetch(`${base}/api/v1/health`);
      expect(healthAfter.status).toBe(200);

      // Reusing same ticket must fail 401
      const reuseRes = await fetch(
        `${base}/api/v1/events?ticket=${encodeURIComponent(ticket)}`,
      );
      expect(reuseRes.status).toBe(401);

      // 4. P1-9 Non-loopback SSRF baseUrl rejected on POST /api/v1/settings
      const ssrfRes = await fetch(`${base}/api/v1/settings`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tok}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          app: { baseUrl: "http://169.254.169.254/latest/meta-data" },
        }),
      });
      expect(ssrfRes.status).toBe(400);
    } finally {
      await server.stop();
      db.close();
    }
  });

  it("P1-11: POST /api/v1/runs/start with scope='selected' executes only impact-selected features", async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-s2-sel-"));
    const appServer = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<html><body><h1 data-testid='ok'>Ready</h1></body></html>");
    });
    await new Promise<void>((r) => appServer.listen(0, "127.0.0.1", () => r()));
    const appPort = (appServer.address() as any).port;
    const appUrl = `http://127.0.0.1:${appPort}`;

    try {
      execSync("git init", { cwd: repoDir, stdio: "pipe" });
      execSync('git config user.email "t@example.com"', {
        cwd: repoDir,
        stdio: "pipe",
      });
      execSync('git config user.name "Test"', { cwd: repoDir, stdio: "pipe" });
      fs.mkdirSync(path.join(repoDir, "src"), { recursive: true });
      fs.writeFileSync(path.join(repoDir, "src/a.ts"), "export const a = 1;\n");
      fs.writeFileSync(path.join(repoDir, "src/b.ts"), "export const b = 1;\n");
      execSync("git add . && git commit -m c1", {
        cwd: repoDir,
        stdio: "pipe",
      });
      const baseRef = execSync("git rev-parse HEAD", {
        cwd: repoDir,
        encoding: "utf8",
      }).trim();

      // Modify ONLY src/a.ts in working tree
      fs.writeFileSync(path.join(repoDir, "src/a.ts"), "export const a = 2;\n");

      const db = new DatabaseManager({ path: path.join(repoDir, "fl.sqlite") });
      new MigrationManager(db).migrateToLatest();
      const server = new LocalServer({
        projectDir: repoDir,
        config: makeConfig(appUrl),
        db,
        artifactStore: new ArtifactStore(path.join(repoDir, "artifacts")),
        port: 0,
      });
      const st = await server.start();
      const base = `http://127.0.0.1:${st.port}`;
      const tok = server.tokens.sessionToken;

      try {
        await fetch(`${base}/api/v1/trust/grant`, {
          method: "POST",
          headers: { Authorization: `Bearer ${tok}` },
        });
        const pRes = await fetch(`${base}/api/v1/project`, {
          headers: { Authorization: `Bearer ${tok}` },
        });
        const projId = ((await pRes.json()) as any).data.id;

        const createFeature = async (name: string) => {
          const r = await fetch(`${base}/api/v1/features`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${tok}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ name, description: name }),
          });
          return ((await r.json()) as any).data.id as string;
        };

        const fA = await createFeature("Feature A");
        const fB = await createFeature("Feature B");

        const wfRepo = new WorkflowRepository(db);
        const mkWf = (
          id: string,
          featureId: string,
          name: string,
          observedFiles: string[],
        ) => ({
          schemaVersion: 1 as const,
          id,
          featureId,
          version: 1,
          name,
          observedFiles,
          fixture: {
            id: "fx",
            name: "default",
            locale: "en-US",
            viewport: { width: 1280, height: 720 },
            resetStrategy: "none" as const,
          },
          steps: [
            {
              id: "s0",
              ordinal: 0,
              type: "goto" as const,
              value: { literal: "/" },
            },
            {
              id: "s1",
              ordinal: 1,
              type: "assert" as const,
              assertion: {
                type: "text_equals" as const,
                target: { kind: "testid" as const, value: "ok" },
                expected: "Ready",
              },
            },
          ],
        });

        wfRepo.saveVersion({
          featureId: fA,
          version: 1,
          status: "approved",
          workflow: mkWf("wf-sel-a", fA, "WF A", ["src/a.ts"]),
        });
        wfRepo.saveVersion({
          featureId: fB,
          version: 1,
          status: "approved",
          workflow: mkWf("wf-sel-b", fB, "WF B", ["src/b.ts"]),
        });

        const runRes = await fetch(`${base}/api/v1/runs/start`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tok}`,
            "Content-Type": "application/json",
            "X-FeatureLens-Project": projId,
          },
          body: JSON.stringify({ scope: "selected", baseRef }),
        });
        expect(runRes.status).toBe(201);
        const runJson = (await runRes.json()) as any;
        expect(runJson.data.executedCount).toBe(1);
        expect(runJson.data.passed).toBe(1);
      } finally {
        await server.stop();
        db.close();
      }
    } finally {
      await new Promise<void>((r) => appServer.close(() => r()));
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  }, 30000);
});
