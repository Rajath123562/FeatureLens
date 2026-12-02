import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  FeatureLensConfigSchema,
  Workflow,
  canonicalWorkflowHash,
} from "@featurelens/core";
import { DatabaseManager } from "@featurelens/storage";
import {
  parseNulDelimitedDiff,
  parseNulDelimitedStatus,
  detectBaselineTampering,
  StaticDependencyGraph,
  BaselineWorkflowRecord,
} from "@featurelens/impact";
import { SafeZip, ZipEntry } from "@featurelens/report";

describe("Adversarial & Edge-Case Audit Suite (Section 8, FL-12, FL-18, FL-19, FL-21)", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-adversarial-test-"));
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });

  describe("Configuration & Schema Resilience", () => {
    it("safely rejects malformed JSON and schema mismatches in featurelens.config.json", () => {
      const malformedJson = "{ invalid: true, }";
      expect(() => JSON.parse(malformedJson)).toThrow();

      // Missing required baseUrl and schemaVersion
      const invalidConfig = {
        app: { name: "Broken" },
      };
      const parsed = FeatureLensConfigSchema.safeParse(invalidConfig);
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        const errors = parsed.error.issues.map((i) => i.path.join("."));
        expect(errors).toContain("schemaVersion");
      }
    });

    it("safely validates valid project configuration", () => {
      const validConfig = {
        schemaVersion: 1,
        app: {
          baseUrl: "http://127.0.0.1:8080",
          mode: "managed",
          allowedOrigins: ["http://127.0.0.1:8080"],
        },
        instrumentation: {
          frontend: "vite",
          backend: "express",
        },
        replay: {
          stepTimeoutMs: 5000,
          runTimeoutMs: 30000,
        },
        privacy: {
          retentionDays: 14,
          maxEvidenceMiB: 200,
          screenshots: "off",
        },
      };
      const parsed = FeatureLensConfigSchema.safeParse(validConfig);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.app.mode).toBe("managed");
      }
    });
  });

  describe("Database Corruption & Boundary Defenses", () => {
    it("handles corrupted non-sqlite file gracefully without unhandled process crash", () => {
      const corruptedPath = path.join(tempDir, "corrupted.sqlite");
      fs.writeFileSync(
        corruptedPath,
        "This is not a valid sqlite database header at all!",
      );

      expect(() => {
        const db = new DatabaseManager({ path: corruptedPath });
        db.prepare("SELECT 1;").get();
      }).toThrow();
    });

    it("verifies ACID rollback when transaction encounters unexpected failure", () => {
      const dbPath = path.join(tempDir, "tx-test.sqlite");
      const storage = new DatabaseManager({ path: dbPath });

      storage
        .prepare(
          `
        CREATE TABLE IF NOT EXISTS test_tbl (id TEXT PRIMARY KEY, val TEXT);
      `,
        )
        .run();

      // Verify that throwing inside transaction rolls back changes
      expect(() => {
        storage.transaction(() => {
          storage
            .prepare("INSERT INTO test_tbl VALUES (?, ?)")
            .run("rollback-1", "initial");
          throw new Error("Simulated intentional failure during transaction");
        });
      }).toThrow("Simulated intentional failure during transaction");

      // Verify row was not committed
      const row = storage
        .prepare("SELECT * FROM test_tbl WHERE id = ?")
        .get("rollback-1");
      expect(row).toBeUndefined();
      storage.close();
    });
  });

  describe("Unicode & Space-Containing Path Normalization", () => {
    it("correctly handles Windows paths with spaces, special characters, and Unicode", () => {
      const graph = new StaticDependencyGraph(tempDir);
      const complexRelPath =
        "src/components/My Spaced Dir/unicode_🚀_component.tsx";
      const fullDir = path.join(tempDir, "src/components/My Spaced Dir");
      fs.mkdirSync(fullDir, { recursive: true });

      const fullFile = path.join(tempDir, complexRelPath);
      fs.writeFileSync(fullFile, "export const Rocket = () => null;");

      const node = graph.addFile(complexRelPath);
      expect(node.filePath).toBe(
        "src/components/My Spaced Dir/unicode_🚀_component.tsx",
      );
      expect(graph.getNode(complexRelPath)).toBeDefined();
    });

    it("parses NUL-delimited diffs containing paths with spaces and Unicode symbols", () => {
      const raw = Buffer.from(
        "M\0src/spaced dir/file 1.ts\0A\0src/unicode_🚀_rocket.ts\0R100\0src/old file.ts\0src/new file with spaces.ts\0",
        "utf8",
      );
      const changes = parseNulDelimitedDiff(raw);
      expect(changes.length).toBe(3);
      expect(changes[0].path).toBe("src/spaced dir/file 1.ts");
      expect(changes[1].path).toBe("src/unicode_🚀_rocket.ts");
      expect(changes[2].path).toBe("src/new file with spaces.ts");
      expect(changes[2].oldPath).toBe("src/old file.ts");
    });
  });

  describe("Archive Traversal & Zip Slip Defenses", () => {
    it("rejects path traversal attempts in zip archives (Zip Slip attack)", () => {
      // Create raw zip bytes with a path traversal entry
      const maliciousEntries: ZipEntry[] = [
        { name: "../../etc/passwd", data: Buffer.from("root:x:0:0:...") },
      ];
      const packed = SafeZip.pack(maliciousEntries);

      expect(() => {
        SafeZip.unpack(packed);
      }).toThrow(/path traversal/i);
    });

    it("rejects absolute paths and drive letters in zip archives", () => {
      const maliciousEntries: ZipEntry[] = [
        { name: "C:/Windows/system.ini", data: Buffer.from("malicious") },
      ];
      const packed = SafeZip.pack(maliciousEntries);

      expect(() => {
        SafeZip.unpack(packed);
      }).toThrow(/traversal/i);
    });
  });

  describe("Baseline Tampering & Manipulation Defenses", () => {
    const originalWorkflow: Workflow = {
      schemaVersion: 1,
      id: "wf-protected",
      featureId: "feat-auth",
      version: 1,
      name: "Authentication Flow",
      fixture: { id: "fix-auth" },
      required: true,
      declaredDependencies: [],
      steps: [
        { id: "s1", ordinal: 0, type: "goto", value: { literal: "/login" } },
        {
          id: "s2",
          ordinal: 1,
          type: "assert",
          assertion: { type: "text_equals", expected: "Welcome Back" },
        },
      ],
    };

    const trustedBaseline: BaselineWorkflowRecord = {
      workflowId: originalWorkflow.id,
      workflowHash: canonicalWorkflowHash(originalWorkflow),
      workflowDefinition: originalWorkflow,
    };

    it("detects when assertion type is weakened from text_equals to text_contains", () => {
      const weakenedWorkflow: Workflow = {
        ...originalWorkflow,
        steps: [
          { id: "s1", ordinal: 0, type: "goto", value: { literal: "/login" } },
          {
            id: "s2",
            ordinal: 1,
            type: "assert",
            assertion: { type: "text_contains", expected: "Welcome" }, // Weakened!
          },
        ],
      };

      const result = detectBaselineTampering(
        [weakenedWorkflow],
        [trustedBaseline],
      );
      expect(result.intact).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
      expect(
        result.violations.some((v) => v.type === "ASSERTION_MODIFIED"),
      ).toBe(true);
    });

    it("detects when a protected workflow assertion is deleted or omitted", () => {
      const deletedStepWorkflow: Workflow = {
        ...originalWorkflow,
        steps: [
          { id: "s1", ordinal: 0, type: "goto", value: { literal: "/login" } },
          // Assertion deleted!
        ],
      };

      const result = detectBaselineTampering(
        [deletedStepWorkflow],
        [trustedBaseline],
      );
      expect(result.intact).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
    });

    it("detects when an entire approved workflow is missing from current candidate set", () => {
      const result = detectBaselineTampering([], [trustedBaseline]);
      expect(result.intact).toBe(false);
      expect(result.violations.length).toBe(1);
      expect(result.violations[0].type).toBe("WORKFLOW_DELETED");
    });
  });
});
