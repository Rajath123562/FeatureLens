import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  DatabaseManager,
  MigrationManager,
  ProjectRepository,
  FeatureRepository,
} from "@featurelens/storage";
import { StaticDependencyGraph } from "@featurelens/impact";

describe("Stress & Stability Testing", () => {
  let tempDir: string;
  let db: DatabaseManager;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-stress-test-"));
    db = new DatabaseManager({ path: path.join(tempDir, "stress.db") });
    new MigrationManager(db).migrate();
  });

  afterEach(() => {
    try {
      db.getRawDb().close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });

  it("Stress 1: 50 consecutive records execute without unbounded memory leaks", () => {
    const projRepo = new ProjectRepository(db);
    const proj = projRepo.createOrGet(tempDir, "stress-hash");
    const featRepo = new FeatureRepository(db);

    // Initial memory baseline
    if (global.gc) global.gc();
    const initialHeap = process.memoryUsage().heapUsed;

    for (let i = 0; i < 50; i++) {
      featRepo.create(
        proj.id,
        `stress-feat-${i}`,
        `Feature description iteration ${i}`,
      );
    }

    if (global.gc) global.gc();
    const finalHeap = process.memoryUsage().heapUsed;
    const heapDeltaMiB = (finalHeap - initialHeap) / (1024 * 1024);

    // Verify heap growth is bounded (< 25 MiB delta for 50 records)
    expect(heapDeltaMiB).toBeLessThan(25);

    const totalFeatures = db
      .prepare("SELECT count(*) as cnt FROM features WHERE project_id = ?")
      .get(proj.id) as { cnt: number };
    expect(totalFeatures.cnt).toBe(50);
  });

  it("Stress 2: Traverses large AST dependency graph (500 nodes, 1000 edges) within latency budget", () => {
    const graph = new StaticDependencyGraph(process.cwd());

    // Construct a synthetic 500-node graph
    for (let i = 0; i < 500; i++) {
      const from = `src/module_${i}.ts`;
      const to1 = `src/module_${(i + 1) % 500}.ts`;
      const to2 = `src/module_${(i + 7) % 500}.ts`;
      graph.addDependency(from, to1);
      graph.addDependency(from, to2);
    }

    const start = performance.now();
    // Traverse blast radius from module_0
    const importers = graph.getTransitiveImporters("src/module_0.ts");
    const durationMs = performance.now() - start;

    expect(importers.size).toBeGreaterThan(0);
    // Spec 15 budget: AST blast radius calculation <= 500ms
    expect(durationMs).toBeLessThan(250);
  });

  it("Stress 3: Rapid sequential database connections avoid file descriptor exhaustion", () => {
    for (let i = 0; i < 20; i++) {
      const iterationDb = new DatabaseManager({
        path: path.join(tempDir, `fd_test_${i}.db`),
      });
      iterationDb.exec(
        "CREATE TABLE test (id INTEGER PRIMARY KEY, name TEXT);",
      );
      iterationDb.exec("INSERT INTO test (name) VALUES ('sample');");
      const row = iterationDb
        .prepare("SELECT name FROM test WHERE id = 1")
        .get() as { name: string };
      expect(row.name).toBe("sample");
      iterationDb.getRawDb().close();
    }
  });
});
