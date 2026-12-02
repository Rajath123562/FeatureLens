import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { LocalServer } from "@featurelens/local-server";
import {
  DatabaseManager,
  MigrationManager,
  ArtifactStore,
} from "@featurelens/storage";
import { FeatureLensConfig } from "@featurelens/core";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

describe("Local Server & Security (FL-13, FL-23)", () => {
  let server: LocalServer;
  let db: DatabaseManager;
  let artifactStore: ArtifactStore;
  let tempDir: string;
  let baseUrl: string;
  let port: number;

  const sampleConfig: FeatureLensConfig = {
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

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-server-test-"));
    db = new DatabaseManager({ inMemory: true });
    new MigrationManager(db).migrate();
    artifactStore = new ArtifactStore(path.join(tempDir, "artifacts"));

    server = new LocalServer({
      projectDir: tempDir,
      config: sampleConfig,
      db,
      artifactStore,
    });

    const res = await server.start();
    port = res.port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    await server.stop();
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function makeRequest(
    options: http.RequestOptions,
    body?: string,
  ): Promise<{
    statusCode: number;
    headers: http.IncomingHttpHeaders;
    data: string;
  }> {
    return new Promise((resolve, reject) => {
      let responded = false;
      const req = http.request(
        { ...options, host: "127.0.0.1", port },
        (res) => {
          responded = true;
          let data = "";
          res.on("data", (chunk) => {
            data += chunk;
          });
          res.on("end", () => {
            resolve({
              statusCode: res.statusCode || 0,
              headers: res.headers,
              data,
            });
          });
        },
      );
      req.on("error", (err) => {
        if (!responded) {
          reject(err);
        }
      });
      if (body) {
        req.write(body);
      }
      req.end();
    });
  }

  it("serves unauthenticated /health endpoint", async () => {
    const res = await makeRequest({ path: "/health", method: "GET" });
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.data);
    expect(json.status).toBe("ok");
    expect(json.uptime).toBeTypeOf("number");
  });

  it("protects /api/v1/ endpoints with bearer token (FL-13)", async () => {
    // 1. Missing token -> 401
    const unauth = await makeRequest({
      path: "/api/v1/project",
      method: "GET",
    });
    expect(unauth.statusCode).toBe(401);

    // 2. Wrong token -> 401
    const wrongAuth = await makeRequest({
      path: "/api/v1/project",
      method: "GET",
      headers: { Authorization: "Bearer wrong-token-12345" },
    });
    expect(wrongAuth.statusCode).toBe(401);

    // 3. Valid session token -> 200
    const valid = await makeRequest({
      path: "/api/v1/project",
      method: "GET",
      headers: { Authorization: `Bearer ${server.tokens.sessionToken}` },
    });
    expect(valid.statusCode).toBe(200);
    const json = JSON.parse(valid.data);
    expect(json.data.projectDir).toBe(tempDir);
  });

  it("blocks hostile Host header against DNS rebinding (FL-23)", async () => {
    const res = await makeRequest({
      path: "/api/v1/project",
      method: "GET",
      headers: {
        Host: "evil-rebinding.attacker.com",
        Authorization: `Bearer ${server.tokens.sessionToken}`,
      },
    });
    expect(res.statusCode).toBe(403);
    const json = JSON.parse(res.data);
    expect(json.error.code).toBe("HOSTILE_HOST");
  });

  it("blocks hostile Origin on mutation requests against CSRF (FL-23)", async () => {
    const res = await makeRequest(
      {
        path: "/api/v1/features",
        method: "POST",
        headers: {
          Origin: "http://attacker-site.com",
          Authorization: `Bearer ${server.tokens.sessionToken}`,
          "Content-Type": "application/json",
        },
      },
      JSON.stringify({ name: "Malicious Feature" }),
    );

    expect(res.statusCode).toBe(403);
    const json = JSON.parse(res.data);
    expect(json.error.code).toBe("HOSTILE_ORIGIN");
  });

  it("rejects oversized payloads (> 1 MiB) with 413 (FL-23)", async () => {
    const hugeData = "x".repeat(1.5 * 1024 * 1024); // 1.5 MiB
    const res = await makeRequest(
      {
        path: "/api/v1/features",
        method: "POST",
        headers: {
          Authorization: `Bearer ${server.tokens.sessionToken}`,
          "Content-Type": "application/json",
        },
      },
      JSON.stringify({ name: hugeData }),
    );

    expect(res.statusCode).toBe(413);
  });

  it("authenticates backend collector spans with separate capability token", async () => {
    // 1. With session token -> 401
    const failRes = await makeRequest(
      {
        path: "/api/v1/collector/spans",
        method: "POST",
        headers: {
          Authorization: `Bearer ${server.tokens.sessionToken}`,
          "Content-Type": "application/json",
        },
      },
      JSON.stringify({ spans: [] }),
    );
    expect(failRes.statusCode).toBe(401);

    // 2. With collector token -> 200
    const okRes = await makeRequest(
      {
        path: "/api/v1/collector/spans",
        method: "POST",
        headers: {
          Authorization: `Bearer ${server.tokens.collectorToken}`,
          "Content-Type": "application/json",
        },
      },
      JSON.stringify({ spans: [] }),
    );
    expect(okRes.statusCode).toBe(200);
  });
});
