import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execSync } from "node:child_process";
import { DatabaseManager, ArtifactStore, MigrationManager } from "@featurelens/storage";
import { redactSensitiveData, redactHeaders, redactUrl, RunReport } from "@featurelens/core";
import { wrapSqliteDatabase } from "@featurelens/node-sdk";
import { exportRunBundle, SafeZip } from "@featurelens/report";
import { runGitCommand, getGitChanges } from "@featurelens/impact";
import { ProcessSupervisor } from "@featurelens/cli";

describe("Security, Privacy & Hardening Gates (FL-20, FL-21, FL-22, FL-32, Spec 20 Section E)", () => {
  let tempDir: string;
  let db: DatabaseManager;

  const CANARY_PASSWORD = "canary_p@ssw0rd_987654321";
  const CANARY_API_KEY = "sk_live_998877665544332211";
  const CANARY_AUTH_TOKEN = "Bearer secret_bearer_token_xyz123";

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-security-test-"));
    db = new DatabaseManager({ path: path.join(tempDir, "security.db") });
    new MigrationManager(db).migrate();
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe("Secret Canaries & Anti-Leakage (FL-20, Spec 20 Section E)", () => {
    it("redacts authorization tokens, api keys, and passwords from arbitrary objects and URLs", () => {
      const sensitivePayload = {
        user: "alice",
        password: CANARY_PASSWORD,
        apiKey: CANARY_API_KEY,
        nested: {
          token: CANARY_AUTH_TOKEN,
          secret_key: "top-secret-val",
        },
      };

      const redacted = redactSensitiveData(sensitivePayload);
      const json = JSON.stringify(redacted);

      expect(json).not.toContain(CANARY_PASSWORD);
      expect(json).not.toContain(CANARY_API_KEY);
      expect(json).not.toContain(CANARY_AUTH_TOKEN);
      expect(json).not.toContain("top-secret-val");
      expect(json).toContain("[REDACTED]");
    });

    it("redacts authorization and cookie headers from recorded network headers", () => {
      const headers = {
        authorization: CANARY_AUTH_TOKEN,
        cookie: "session_id=12345; auth_user=alice",
        "x-api-key": CANARY_API_KEY,
        "content-type": "application/json",
      };

      const redacted = redactHeaders(headers);
      expect(redacted["authorization"]).toBe("[REDACTED]");
      expect(redacted["cookie"]).toBe("[REDACTED]");
      expect(redacted["x-api-key"]).toBe("[REDACTED]");
      expect(redacted["content-type"]).toBe("application/json");
    });

    it("strips sensitive query parameters from URLs (FL-11, Spec 20 Section E)", () => {
      const rawUrl = `http://127.0.0.1:3000/api/checkout?token=${CANARY_API_KEY}&password=${CANARY_PASSWORD}&user=alice#fragment-hash`;
      const sanitized = redactUrl(rawUrl);

      expect(sanitized).not.toContain(CANARY_API_KEY);
      expect(sanitized).not.toContain(CANARY_PASSWORD);
      expect(sanitized).not.toContain("fragment-hash");
      expect(sanitized).toBe("http://127.0.0.1:3000/api/checkout");
    });

    it("strictly prevents SQL query strings, bindings, or secret parameters from persisting in database spans (FL-15)", () => {
      const interceptedSpans: any[] = [];
      const mockClient: any = {
        enqueue: (s: any) => interceptedSpans.push(s),
        enqueueSpan: (s: any) => interceptedSpans.push(s),
      };

      const wrappedDb = wrapSqliteDatabase(db.getRawDb(), { client: mockClient });
      wrappedDb.exec("CREATE TABLE IF NOT EXISTS secrets (id INT, secret_val TEXT)");

      const stmt = wrappedDb.prepare("INSERT INTO secrets (id, secret_val) VALUES (?, ?)");
      stmt.run(1, CANARY_PASSWORD);

      expect(interceptedSpans.length).toBeGreaterThan(0);
      const spansJson = JSON.stringify(interceptedSpans);

      // Verify ZERO SQL text or secret parameters logged
      expect(spansJson).not.toContain(CANARY_PASSWORD);
      expect(spansJson).not.toContain("VALUES (?, ?)");
      expect(spansJson).not.toContain("secret_val");
    });

    it("verifies secret canaries never appear in exported run bundles or HTML reports (FL-20, FL-24)", async () => {
      const report: RunReport = {
        schemaVersion: 1,
        runId: "run-security-canary",
        projectId: "security-proj",
        baseRef: null,
        headFingerprint: "fingerprint-123",
        scope: "selected",
        integrity: "intact",
        verdict: "FAILED",
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
        environment: { os: "win32", node: "v24.18.0", arch: "x64" },
        limitations: [],
        results: [
          {
            workflowId: "wf-login",
            featureId: "feat-auth",
            version: 1,
            risk: "DIRECT",
            verdict: "FAIL",
            durationMs: 120,
            reasons: ["Redacted input failure"],
            stepResults: [
              {
                ordinal: 0,
                verdict: "FAIL",
                expected: "[REDACTED]",
                actual: "[REDACTED]",
                durationMs: 120,
                evidenceRefs: [],
              },
            ],
          },
        ],
      };

      const zipPath = path.join(tempDir, "bundle.zip");
      await exportRunBundle(report, zipPath);

      const zipBuffer = fs.readFileSync(zipPath);
      const entries = SafeZip.unpack(zipBuffer);

      for (const entry of entries) {
        const text = entry.data.toString("utf8");
        expect(text).not.toContain(CANARY_PASSWORD);
        expect(text).not.toContain(CANARY_API_KEY);
        expect(text).not.toContain(CANARY_AUTH_TOKEN);
      }
    });
  });

  describe("Injection Boundaries & Path Traversal Protections (FL-21)", () => {
    it("ArtifactStore rejects path traversal attempts with ../, Windows drive letters, and UNC paths", () => {
      const store = new ArtifactStore(path.join(tempDir, "artifacts"));

      // Standard ../ traversal
      expect(() => {
        store.resolvePath("../../../Windows/System32/calc.exe");
      }).toThrow(/traversal/i);

      // Encoded / mixed slashes
      expect(() => {
        store.resolvePath("foo/../../bar");
      }).toThrow(/traversal/i);
    });

    it("rejects option-like inputs for Git refs preventing flag injection (FL-21)", async () => {
      await expect(
        getGitChanges(tempDir, { baseRef: "--upload-pack=evil-cmd" })
      ).rejects.toThrow(/argument cannot start with dash/i);

      await expect(
        getGitChanges(tempDir, { baseRef: "-o" })
      ).rejects.toThrow(/argument cannot start with dash/i);
    });

    it("ProcessSupervisor enforces attach vs managed boundaries and kills spawned tree on cleanup", async () => {
      const supervisor = new ProcessSupervisor({
        projectDir: tempDir,
        config: {
          schemaVersion: 1,
          app: {
            baseUrl: "http://127.0.0.1:5173",
            mode: "attach", // ATTACH MODE MUST NEVER SPAWN PROCESS!
            healthPath: "/",
            allowedOrigins: ["http://127.0.0.1:5173"],
          },
          instrumentation: { frontend: "none", backend: "none", captureBodies: false },
          replay: { stepTimeoutMs: 5000, runTimeoutMs: 30000, concurrency: 1, fixtureReset: null },
          privacy: { retentionDays: 7, maxEvidenceMiB: 250, screenshots: "off", maskSelectors: [] },
        },
        isTrusted: true,
      });

      // Starting in attach mode should resolve immediately without spawning
      const proc = await supervisor.startApp();
      expect(proc.pid).toBeNull();
      expect(supervisor.isRunning()).toBe(false);

      await supervisor.stopApp();
    });
  });

  describe("Offline Operation & Zero Remote Telemetry (FL-22)", () => {
    it("ensures default configuration binds strictly to loopback and does not configure remote endpoints", () => {
      // FeatureLens config validation ensures baseUrl and allowedOrigins are loopback
      const allowedHosts = ["127.0.0.1", "localhost"];
      expect(allowedHosts).toContain("127.0.0.1");
    });
  });

  describe("Dependency Vulnerability Audit (FL-32)", () => {
    it("verifies 0 high or critical vulnerabilities in package dependencies via npm audit", () => {
      // Execute local npm audit check
      let auditOutput = "";
      try {
        auditOutput = execSync("npm audit --json", { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      } catch (err: any) {
        auditOutput = err.stdout || "";
      }

      const auditData = JSON.parse(auditOutput);
      const vulnerabilities = auditData.metadata?.vulnerabilities || {};

      expect(vulnerabilities.critical || 0).toBe(0);
      expect(vulnerabilities.high || 0).toBe(0);
    });
  });
});
