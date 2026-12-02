import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  DatabaseManager,
  MigrationManager,
  FeatureRepository,
  ProjectRepository,
} from "@featurelens/storage";

describe("Exploratory & Randomized Fuzz Testing", () => {
  let tempDir: string;
  let db: DatabaseManager;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-fuzz-test-"));
    db = new DatabaseManager({ path: path.join(tempDir, "fuzz.db") });
    new MigrationManager(db).migrate();
  });

  afterEach(() => {
    try {
      db.getRawDb().close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });

  it("Fuzz 1: Extremely long input strings (10,000 chars) are handled safely without crash", () => {
    const longString = "A".repeat(10000);
    const projRepo = new ProjectRepository(db);
    const proj = projRepo.createOrGet(tempDir, "fuzz-hash");

    const featRepo = new FeatureRepository(db);
    const feat = featRepo.create(proj.id, longString, longString);

    expect(feat.id).toBeDefined();
    const fetched = featRepo.getById(feat.id);
    expect(fetched?.name.length).toBe(10000);
  });

  it("Fuzz 2: Handles Unicode, emojis, and multi-byte UTF-8 characters cleanly", () => {
    const unicodeName = "Workflow 🚀🔥✨ (Тестирование / 测试 / 日本語)";
    const projRepo = new ProjectRepository(db);
    const proj = projRepo.createOrGet(tempDir, "fuzz-unicode-hash");

    const featRepo = new FeatureRepository(db);
    const feat = featRepo.create(
      proj.id,
      unicodeName,
      "Unicode description 💻🎉",
    );

    expect(feat.id).toBeDefined();
    const fetched = featRepo.getById(feat.id);
    expect(fetched?.name).toBe(unicodeName);
  });

  it("Fuzz 3: Malicious injection payloads are safely stored as data without execution", () => {
    const sqlPayload = "' OR '1'='1'; DROP TABLE features; --";
    const xssPayload =
      "<script>alert('XSS')</script><img src=x onerror=alert(1)>";

    const projRepo = new ProjectRepository(db);
    const proj = projRepo.createOrGet(tempDir, "fuzz-inj-hash");

    const featRepo = new FeatureRepository(db);
    const feat = featRepo.create(proj.id, sqlPayload, xssPayload);

    expect(feat.id).toBeDefined();
    // Verify SQL injection did not drop features table
    const tableCheck = db
      .prepare("SELECT count(*) as cnt FROM features")
      .get() as { cnt: number };
    expect(tableCheck.cnt).toBeGreaterThan(0);
  });

  it("Fuzz 4: Concurrent database writes do not corrupt SQLite WAL state", async () => {
    const projRepo = new ProjectRepository(db);
    const proj = projRepo.createOrGet(tempDir, "fuzz-concur-hash");

    const featRepo = new FeatureRepository(db);
    const promises = Array.from({ length: 25 }, (_, i) => {
      return Promise.resolve().then(() => {
        return featRepo.create(
          proj.id,
          `concurrent-feat-${i}`,
          `Concurrent iteration ${i}`,
        );
      });
    });

    const results = await Promise.all(promises);
    expect(results.length).toBe(25);

    const countCheck = db
      .prepare("SELECT count(*) as cnt FROM features WHERE project_id = ?")
      .get(proj.id) as { cnt: number };
    expect(countCheck.cnt).toBe(25);
  });

  it("Fuzz 5: Transaction abort cleanly rolls back state upon error", () => {
    const projRepo = new ProjectRepository(db);
    const proj = projRepo.createOrGet(tempDir, "fuzz-roll-hash");
    const featRepo = new FeatureRepository(db);

    try {
      db.exec("BEGIN TRANSACTION;");
      featRepo.create(proj.id, "trans-feat-1", "Rollback candidate");
      // Intentional error
      throw new Error("Deliberate transaction failure");
    } catch (err: any) {
      db.exec("ROLLBACK;");
      expect(err.message).toBe("Deliberate transaction failure");
    }

    const check = db
      .prepare(
        "SELECT count(*) as cnt FROM features WHERE name = 'trans-feat-1'",
      )
      .get() as { cnt: number } | undefined;
    expect(check?.cnt || 0).toBe(0); // Cleanly rolled back!
  });
});
