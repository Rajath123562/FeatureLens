import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  DatabaseManager,
  MigrationManager,
  ProjectRepository,
  FeatureRepository,
  WorkflowRepository,
  SessionRepository,
  JobRepository,
  ArtifactStore,
} from "@featurelens/storage";
import { Workflow } from "@featurelens/core";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

describe("Database & Migrations (FL-12)", () => {
  let db: DatabaseManager;

  beforeEach(() => {
    db = new DatabaseManager({ inMemory: true });
  });

  afterEach(() => {
    db.close();
  });

  it("applies v1 migration successfully and verifies schema version", () => {
    const migrator = new MigrationManager(db);
    expect(migrator.getCurrentVersion()).toBe(0);

    migrator.migrate();
    expect(migrator.getCurrentVersion()).toBe(1);

    // Verify tables exist
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);
    expect(tableNames).toContain("meta");
    expect(tableNames).toContain("projects");
    expect(tableNames).toContain("features");
    expect(tableNames).toContain("workflow_versions");
    expect(tableNames).toContain("sessions");
    expect(tableNames).toContain("steps");
    expect(tableNames).toContain("graph_nodes");
    expect(tableNames).toContain("graph_edges");
    expect(tableNames).toContain("observations");
    expect(tableNames).toContain("runs");
    expect(tableNames).toContain("results");
    expect(tableNames).toContain("step_results");
    expect(tableNames).toContain("artifacts");
    expect(tableNames).toContain("approvals");
    expect(tableNames).toContain("jobs");
  });

  it("throws error when database schema is newer than application schema", () => {
    const migrator = new MigrationManager(db);
    migrator.migrate();

    db.prepare(
      "UPDATE meta SET value = '99' WHERE key = 'schema_version'",
    ).run();
    expect(() => migrator.migrate()).toThrow(/newer than application version/);
  });

  it("rolls back transaction on error", () => {
    const migrator = new MigrationManager(db);
    migrator.migrate();

    expect(() => {
      db.transaction(() => {
        db.prepare(
          "INSERT INTO projects (id, canonical_root, config_hash, created_at) VALUES ('p1', '/root', 'h1', 'now')",
        ).run();
        throw new Error("Intentional failure inside transaction");
      });
    }).toThrow("Intentional failure inside transaction");

    const row = db.prepare("SELECT * FROM projects WHERE id = 'p1'").get();
    expect(row).toBeUndefined();
  });

  it("enforces foreign key constraints", () => {
    const migrator = new MigrationManager(db);
    migrator.migrate();

    expect(() => {
      db.prepare(
        "INSERT INTO features (id, project_id, name, description, created_at) VALUES ('f1', 'nonexistent_project', 'feat', 'desc', 'now')",
      ).run();
    }).toThrow(/FOREIGN KEY constraint failed/);
  });
});

describe("Repositories (FL-12, FL-17)", () => {
  let db: DatabaseManager;

  beforeEach(() => {
    db = new DatabaseManager({ inMemory: true });
    new MigrationManager(db).migrate();
  });

  afterEach(() => {
    db.close();
  });

  it("manages project records", () => {
    const repo = new ProjectRepository(db);
    const p1 = repo.createOrGet("/path/to/project", "hash1");
    expect(p1.id).toBeDefined();
    expect(p1.canonical_root).toBe("/path/to/project");

    const p2 = repo.createOrGet("/path/to/project", "hash1");
    expect(p2.id).toBe(p1.id);

    repo.updateConfigHash(p1.id, "hash2");
    const updated = repo.getById(p1.id);
    expect(updated?.config_hash).toBe("hash2");
  });

  it("manages feature records and archiving", () => {
    const projectRepo = new ProjectRepository(db);
    const featureRepo = new FeatureRepository(db);

    const project = projectRepo.createOrGet("/my/proj", "cfg1");
    const feat = featureRepo.create(
      project.id,
      "Checkout",
      "Cart checkout flow",
    );
    expect(feat.id).toBeDefined();

    const activeList = featureRepo.listByProject(project.id);
    expect(activeList.length).toBe(1);

    featureRepo.archive(feat.id);
    const activeAfter = featureRepo.listByProject(project.id);
    expect(activeAfter.length).toBe(0);

    const allList = featureRepo.listByProject(project.id, true);
    expect(allList.length).toBe(1);
    expect(allList[0]?.archived_at).not.toBeNull();
  });

  it("saves workflow version, enforces canonical sha256 and approvals", () => {
    const projectRepo = new ProjectRepository(db);
    const featureRepo = new FeatureRepository(db);
    const workflowRepo = new WorkflowRepository(db);

    const project = projectRepo.createOrGet("/my/proj", "cfg1");
    const feat = featureRepo.create(project.id, "Login", "User login");

    const sampleWorkflow: Workflow = {
      schemaVersion: 1,
      id: "wf-1",
      featureId: feat.id,
      version: 1,
      name: "Login test",
      steps: [
        {
          id: "step-1",
          ordinal: 0,
          type: "goto",
          value: { literal: "/login" },
        },
        {
          id: "step-2",
          ordinal: 1,
          type: "assert",
          assertion: {
            type: "visible",
            target: { kind: "role", value: "button", text: "Submit" },
            expected: true,
          },
        },
      ],
      fixture: { id: "default" },
      required: true,
      declaredDependencies: ["src/Login.tsx"],
    };

    const v1 = workflowRepo.saveVersion({
      featureId: feat.id,
      version: 1,
      status: "approved",
      workflow: sampleWorkflow,
      approvedAt: new Date().toISOString(),
      approvalReason: "Initial approved baseline",
    });

    expect(v1.sha256).toBeDefined();
    expect(v1.status).toBe("approved");

    const latest = workflowRepo.getLatestApprovedVersion(feat.id);
    expect(latest?.version).toBe(1);
    expect(latest?.sha256).toBe(v1.sha256);

    workflowRepo.saveApproval({
      workflowVersionId: v1.id,
      reason: "Initial approval verified",
      previousHash: null,
      currentHash: v1.sha256,
      actorLabel: "developer",
    });

    const versions = workflowRepo.listVersions(feat.id);
    expect(versions.length).toBe(1);
  });

  it("recovers running jobs upon crash recovery as failed, never PASS (FL-13)", () => {
    const jobRepo = new JobRepository(db);

    jobRepo.createJob("job-1", "replay");
    jobRepo.createJob("job-2", "replay");
    jobRepo.updateJobState("job-1", "running");

    const recovered = jobRepo.recoverRunningJobs();
    expect(recovered).toBe(2);

    const j1 = jobRepo.getJob("job-1");
    expect(j1?.state).toBe("failed");
    expect(j1?.error_code).toBe("CRASH_RECOVERED");

    const j2 = jobRepo.getJob("job-2");
    expect(j2?.state).toBe("failed");
    expect(j2?.error_code).toBe("CRASH_RECOVERED");
  });
});

describe("ArtifactStore (FL-12, FL-21, FL-22)", () => {
  let tempDir: string;
  let store: ArtifactStore;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-artifact-test-"));
    store = new ArtifactStore(tempDir);
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("atomically saves artifact and computes sha256", () => {
    const info = store.saveArtifact({
      relativePath: "runs/run-1/report.json",
      content: JSON.stringify({ status: "PASS" }),
      mime: "application/json",
    });

    expect(info.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(fs.existsSync(info.absolutePath)).toBe(true);

    const content = store.readArtifact("runs/run-1/report.json");
    expect(JSON.parse(content.toString("utf8"))).toEqual({ status: "PASS" });
  });

  it("strictly rejects path traversal attempts (FL-21)", () => {
    expect(() => {
      store.resolveSafePath("../../etc/passwd");
    }).toThrow(/traversal/i);

    expect(() => {
      store.saveArtifact({
        relativePath: "../../../malicious.txt",
        content: "evil",
        mime: "text/plain",
      });
    }).toThrow(/traversal/i);
  });

  it("purges artifacts older than threshold without deleting newer files", () => {
    store.saveArtifact({
      relativePath: "old/data.txt",
      content: "old",
      mime: "text/plain",
    });

    store.saveArtifact({
      relativePath: "new/data.txt",
      content: "new",
      mime: "text/plain",
    });

    // Artificially change mtime of old file to 10 days ago
    const oldPath = store.resolveSafePath("old/data.txt");
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    fs.utimesSync(oldPath, tenDaysAgo, tenDaysAgo);

    const dryRunResult = store.purgeOlderThan(7, true);
    expect(dryRunResult.deletedCount).toBe(1);
    expect(fs.existsSync(oldPath)).toBe(true);

    const actualResult = store.purgeOlderThan(7, false);
    expect(actualResult.deletedCount).toBe(1);
    expect(fs.existsSync(oldPath)).toBe(false);
    expect(fs.existsSync(store.resolveSafePath("new/data.txt"))).toBe(true);
  });
});
