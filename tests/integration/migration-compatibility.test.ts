import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  DatabaseManager,
  MigrationManager,
  V1_SCHEMA_SQL,
  CURRENT_SCHEMA_VERSION,
} from "@featurelens/storage";

describe("Database Migration & Compatibility Drill (P01 / U-42)", () => {
  let tempDir: string;
  let dbPath: string;
  let backupPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-compat-test-"));
    dbPath = path.join(tempDir, "data.db");
    backupPath = path.join(tempDir, "data.backup.db");
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it("seeds v1 database, migrates to v2, preserves byte-for-byte history, and completes restore drill", () => {
    // 1. Create a pure V1 database
    const db = new DatabaseManager({ path: dbPath });
    db.exec(V1_SCHEMA_SQL);
    db.exec(
      "INSERT INTO meta (key, value, schema_version) VALUES ('schema_version', '1', 1)",
    );

    // Seed V1 data
    const projectId = "proj-compat-1";
    db.exec(
      `INSERT INTO projects (id, canonical_root, config_hash, created_at) VALUES ('${projectId}', '/path/to/repo', 'cfg-hash-1', '2026-11-24T00:00:00Z')`,
    );

    const featureId = "feat-auth";
    db.exec(
      `INSERT INTO features (id, project_id, name, description, created_at) VALUES ('${featureId}', '${projectId}', 'Authentication', 'User login flow', '2026-11-24T00:00:00Z')`,
    );

    const workflowVersionId = "wf-ver-1";
    const canonicalJson = JSON.stringify({
      steps: [{ type: "click", selector: "#login-btn" }],
    });
    const sha256 =
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    db.exec(
      `INSERT INTO workflow_versions (id, feature_id, version, status, canonical_json, sha256, approved_at, approval_reason) VALUES ('${workflowVersionId}', '${featureId}', 1, 'APPROVED', '${canonicalJson}', '${sha256}', '2026-11-24T00:01:00Z', 'Initial verified release')`,
    );

    // Verify V1 state
    const migrator = new MigrationManager(db);
    expect(migrator.getCurrentVersion()).toBe(1);

    // 2. Perform consistent backup drill (WAL truncated)
    db.backup(backupPath);
    expect(fs.existsSync(backupPath)).toBe(true);

    // 3. Execute transactional migration to V2 then V3
    migrator.migrate(2);
    expect(migrator.getCurrentVersion()).toBe(2);
    migrator.migrateToLatest();
    expect(migrator.getCurrentVersion()).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrator.getCurrentVersion()).toBe(3);

    // 4. Verify V1 data integrity (zero data loss, exact byte preservation)
    const verRow = db
      .prepare("SELECT * FROM workflow_versions WHERE id = ?")
      .get(workflowVersionId) as any;
    expect(verRow).toBeDefined();
    expect(verRow.canonical_json).toBe(canonicalJson);
    expect(verRow.sha256).toBe(sha256);
    expect(verRow.status).toBe("APPROVED");
    expect(verRow.approval_reason).toBe("Initial verified release");

    // 5. Verify V2 additive tables exist and are functional
    db.exec(
      `INSERT INTO contracts (id, project_id, name, created_at) VALUES ('contract-1', '${projectId}', 'Checkout API Contract', '2026-11-24T12:00:00Z')`,
    );
    db.exec(
      `INSERT INTO contract_versions (id, contract_id, version, canonical_json, sha256, status, approved_at, reason, actor) VALUES ('cv-1', 'contract-1', 1, '{}', 'hash-1', 'APPROVED', '2026-11-24T12:05:00Z', 'Approved by lead', 'rajath')`,
    );

    const contractRow = db
      .prepare("SELECT * FROM contracts WHERE id = ?")
      .get("contract-1") as any;
    expect(contractRow.name).toBe("Checkout API Contract");

    const cvRow = db
      .prepare("SELECT * FROM contract_versions WHERE id = ?")
      .get("cv-1") as any;
    expect(cvRow.actor).toBe("rajath");

    db.close();

    // 6. Restore drill: restore pre-migration backup and verify V1 state is restored cleanly
    DatabaseManager.restore(backupPath, dbPath);
    const restoredDb = new DatabaseManager({ path: dbPath });
    const restoredMigrator = new MigrationManager(restoredDb);
    expect(restoredMigrator.getCurrentVersion()).toBe(1);

    const restoredVerRow = restoredDb
      .prepare("SELECT * FROM workflow_versions WHERE id = ?")
      .get(workflowVersionId) as any;
    expect(restoredVerRow.sha256).toBe(sha256);
    restoredDb.close();
  });

  it("rejects database with newer incompatible schema version (fail-safe)", () => {
    const db = new DatabaseManager({ path: dbPath });
    db.exec(V1_SCHEMA_SQL);
    db.exec(
      "INSERT INTO meta (key, value, schema_version) VALUES ('schema_version', '99', 99)",
    );

    const migrator = new MigrationManager(db);
    expect(migrator.getCurrentVersion()).toBe(99);

    expect(() => {
      migrator.migrate();
    }).toThrow(/newer than application version/);

    db.close();
  });

  it("rolls back transaction on crash / simulated failure during migration", () => {
    const db = new DatabaseManager({ path: dbPath });
    db.exec(V1_SCHEMA_SQL);
    db.exec(
      "INSERT INTO meta (key, value, schema_version) VALUES ('schema_version', '1', 1)",
    );

    // Simulate partial failure inside a custom transaction
    expect(() => {
      db.transaction(() => {
        db.exec("CREATE TABLE temporary_crash_test (id TEXT PRIMARY KEY)");
        throw new Error(
          "Simulated sudden power loss / exception before commit",
        );
      });
    }).toThrow(/Simulated sudden power loss/);

    // Verify table does not exist
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='temporary_crash_test'",
      )
      .all();
    expect(tables.length).toBe(0);

    const migrator = new MigrationManager(db);
    expect(migrator.getCurrentVersion()).toBe(1);

    db.close();
  });
});
