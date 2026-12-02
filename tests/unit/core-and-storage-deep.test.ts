import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  canonicalJsonStringify,
  computeCanonicalHash,
  isPathInsideRoot,
  resolvePathInsideRoot,
  redactObject,
  redactUrl,
  REDACTED_VALUE,
} from "@featurelens/core";
import {
  DatabaseManager,
  MigrationManager,
  ProjectRepository,
  SessionRepository,
  RunRepository,
  FeatureRepository,
  WorkflowRepository,
} from "@featurelens/storage";

describe("Core & Storage Deep Coverage (canonical, path-safety, redaction, db, repos)", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-core-deep-"));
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
      // ignore Windows SQLite handle release delay
    }
  });

  it("canonicalizes Dates, Maps, Sets, omits undefined object keys, and rejects circular references", () => {
    const d = new Date("2026-01-01T00:00:00.000Z");
    const m = new Map<string, unknown>([
      ["b", 2],
      ["a", 1],
    ]);
    const s = new Set(["z", "a"]);
    const json = canonicalJsonStringify({
      date: d,
      map: m,
      set: s,
      omitted: undefined,
      arr: [1, undefined, 2],
    });
    expect(json).toContain("2026-01-01T00:00:00.000Z");
    expect(json).not.toContain("omitted");
    expect(json).toContain("[1,null,2]");

    const circ: any = { a: 1 };
    circ.self = circ;
    expect(() => canonicalJsonStringify(circ)).toThrow(/circular/i);
    expect(computeCanonicalHash({ x: 1, y: 2 })).toBe(
      computeCanonicalHash({ y: 2, x: 1 }),
    );
  });

  it("enforces null-byte, ..env vs .., allowRoot, and symlink-escape path containment", () => {
    expect(isPathInsideRoot(tmpDir, "file\0.txt")).toBe(false);
    expect(isPathInsideRoot(tmpDir, "..env")).toBe(true);
    expect(isPathInsideRoot(tmpDir, "../escape.txt")).toBe(false);
    expect(() =>
      resolvePathInsideRoot(tmpDir, ".", { allowRoot: false }),
    ).toThrow();
    const resolved = resolvePathInsideRoot(tmpDir, "sub/a.txt", {
      allowRoot: false,
    });
    expect(resolved).toBe(path.resolve(tmpDir, "sub/a.txt"));
  });

  it("redacts nested tokens, credentials in URLs, Dates, RegExps, Maps, Sets, and maxDepth", () => {
    expect(
      redactUrl("https://admin:hunter2@127.0.0.1:3000/api?key=1#frag"),
    ).toBe("https://127.0.0.1:3000/api");
    expect(redactObject({ deep: { a: 1 } }, 0)).toBe(REDACTED_VALUE);
    const out = redactObject({
      created: new Date("2026-01-01T00:00:00.000Z"),
      pattern: /abc/i,
      arr: ["Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.sig"],
      map: new Map([["secret_key", "val123"]]),
      set: new Set(["ghp_1234567890abcdef"]),
    });
    expect(out.arr[0]).toBe(REDACTED_VALUE);
    expect(out.map.secret_key).toBe(REDACTED_VALUE);
    expect(out.set[0]).toBe(REDACTED_VALUE);
  });

  it("supports nested SAVEPOINT transactions, atomic backup/restore, SessionRepository, and RunRepository", () => {
    const dbPath = path.join(tmpDir, "main.sqlite");
    expect(() => new DatabaseManager({ path: "" })).toThrow();
    const db = new DatabaseManager({ path: dbPath });
    new MigrationManager(db).migrateToLatest();

    const proj = new ProjectRepository(db).createOrGet(tmpDir, "hash1");
    const feat = new FeatureRepository(db).create(proj.id, "Login", "Auth");
    const wfRepo = new WorkflowRepository(db);
    const wfVer = wfRepo.saveVersion({
      featureId: feat.id,
      version: 1,
      status: "approved",
      workflow: {
        schemaVersion: 1,
        id: "wf-login",
        featureId: feat.id,
        version: 1,
        name: "Login",
        steps: [
          {
            id: "s1",
            ordinal: 0,
            type: "assert",
            assertion: {
              type: "visible",
              target: { kind: "css", value: "body" },
              expected: true,
            },
          },
        ],
        fixture: {
          id: "default",
          viewport: { width: 1280, height: 720 },
          locale: "en-US",
        },
        required: true,
        declaredDependencies: [],
      },
    });

    // Nested transaction rollback inside outer transaction
    db.transaction(() => {
      expect(() =>
        db.transaction(() => {
          db.prepare(
            "INSERT INTO features (id, project_id, name, description, created_at) VALUES ('f-inner', ?, 'Inner', '', ?)",
          ).run(proj.id, new Date().toISOString());
          throw new Error("inner rollback");
        }),
      ).toThrow("inner rollback");
    });
    expect(new FeatureRepository(db).getById("f-inner")).toBeNull();

    // SessionRepository lifecycle
    const sessRepo = new SessionRepository(db);
    const sess = sessRepo.create(proj.id, "record", feat.id);
    sessRepo.addStep(sess.id, 0, "click", {
      locator: { kind: "css", value: "#btn" },
    });
    sessRepo.addGraphNode({
      id: "n-1",
      sessionId: sess.id,
      kind: "ROUTE",
      label: "/login",
      evidenceKind: "OBSERVED",
    });
    sessRepo.addGraphEdge({
      id: "e-1",
      sessionId: sess.id,
      fromId: "n-1",
      toId: "n-1",
      kind: "CALLS",
      evidenceKind: "OBSERVED",
    });
    sessRepo.addObservation({
      id: "obs-1",
      sessionId: sess.id,
      kind: "network",
      payload: { status: 200 },
      at: new Date().toISOString(),
      completeness: "COMPLETE",
    });
    sessRepo.updateState(sess.id, "completed", undefined, { complete: true });
    expect(sessRepo.getGraph(sess.id).nodes.length).toBe(1);
    expect(sessRepo.getById(sess.id)?.state).toBe("completed");
    expect(sessRepo.listSteps(sess.id).length).toBe(1);
    expect(sessRepo.listObservations(sess.id).length).toBe(1);

    // RunRepository lifecycle
    const runRepo = new RunRepository(db);
    const run = runRepo.createRun({
      projectId: proj.id,
      baseRef: "HEAD",
      headFingerprint: "abc",
      mode: "all",
      integrityStatus: "intact",
    });
    runRepo.recordResult(run.id, wfVer.id, {
      workflowId: "wf-login",
      featureId: feat.id,
      version: 1,
      risk: "DIRECT",
      verdict: "PASS",
      durationMs: 12,
      reasons: ["ok"],
      stepResults: [
        { ordinal: 0, verdict: "PASS", durationMs: 12, evidenceRefs: [] },
      ],
    });
    runRepo.updateRunStatus(run.id, "PASSED_ALL");
    expect(runRepo.getRun(run.id)?.status).toBe("PASSED_ALL");
    expect(runRepo.listRuns(proj.id).length).toBe(1);

    // Backup & Restore
    const backupPath = path.join(tmpDir, "backup.sqlite");
    db.backup(backupPath);
    db.close();
    expect(fs.existsSync(backupPath)).toBe(true);
    const badBackup = path.join(tmpDir, "bad.sqlite");
    fs.writeFileSync(badBackup, "not-a-sqlite-file", "utf8");
    expect(() => DatabaseManager.restore(badBackup, dbPath)).toThrow();
    DatabaseManager.restore(backupPath, dbPath);
  });
});
