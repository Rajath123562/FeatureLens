import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { LivingArchitectureGraph } from "@featurelens/impact";
import { DatabaseManager, MigrationManager } from "@featurelens/storage";

describe("Living Architecture Graph & Click-to-Code (P02, P03 / U-01, U-02, U-06, U-07, U-08)", () => {
  let tempDir: string;
  let dbPath: string;
  let db: DatabaseManager;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-graph-test-"));
    dbPath = path.join(tempDir, "data.db");
    db = new DatabaseManager({ path: dbPath });
    const migrator = new MigrationManager(db);
    migrator.migrateToLatest();

    // Create a mock project structure
    fs.mkdirSync(path.join(tempDir, "src", "components"), { recursive: true });
    fs.mkdirSync(path.join(tempDir, "src", "api"), { recursive: true });

    // Mock component file
    fs.writeFileSync(
      path.join(tempDir, "src", "components", "CheckoutButton.tsx"),
      `import React from "react";\nexport function CheckoutButton() {\n  return <button>Confirm Purchase</button>;\n}\n`,
      "utf-8",
    );

    // Mock Express router file
    fs.writeFileSync(
      path.join(tempDir, "src", "api", "orders.ts"),
      `import express from "express";\nconst router = express.Router();\nrouter.post("/api/checkout", (req, res) => res.json({ status: "ok" }));\n`,
      "utf-8",
    );
  });

  afterEach(() => {
    db.close();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it("U-01: Deep Click-to-Code resolves original path/line, rejects path traversal and stale files", () => {
    const graph = new LivingArchitectureGraph("proj-test-1", tempDir);

    // 1. Valid marker
    const validResult = graph.resolveClickToCode(
      "src/components/CheckoutButton.tsx:3:10",
    );
    expect(validResult.provenance).toBe("OBSERVED");
    expect(validResult.filePath).toBe("src/components/CheckoutButton.tsx");
    expect(validResult.line).toBe(3);
    expect(validResult.snippet).toContain("Confirm Purchase");
    expect(validResult.isStale).toBe(false);

    // 2. Path traversal / escape security rejection
    const traversalResult = graph.resolveClickToCode("../../etc/passwd:1:1");
    expect(traversalResult.provenance).toBe("UNKNOWN");
    expect(traversalResult.error).toContain("escapes project root");

    // 3. Stale / non-existent file
    const staleResult = graph.resolveClickToCode(
      "src/components/DeletedComponent.tsx:1:1",
    );
    expect(staleResult.provenance).toBe("UNKNOWN");
    expect(staleResult.isStale).toBe(true);
    expect(staleResult.error).toContain("does not exist");
  });

  it("U-02 & U-06: Living Graph persists across snapshots and restores entities & relations", () => {
    // Seed project in DB for foreign key
    db.exec(
      `INSERT INTO projects (id, canonical_root, config_hash, created_at) VALUES ('proj-test-1', '${tempDir.replace(/\\/g, "/")}', 'cfg-hash', '2026-11-24T00:00:00Z')`,
    );

    const graph = new LivingArchitectureGraph("proj-test-1", tempDir);

    // Add entities and relations
    graph.addEntity("UI_CONTROL", "Confirm Purchase Button", {
      provenance: "OBSERVED",
    });
    graph.addEntity("ROUTE", "POST /api/checkout", { provenance: "OBSERVED" });
    graph.addEntity("DB_ENTITY", "orders_table", { provenance: "OBSERVED" });

    graph.addRelation(
      { kind: "UI_CONTROL", stableKey: "Confirm Purchase Button" },
      { kind: "ROUTE", stableKey: "POST /api/checkout" },
      "HTTP_OBSERVED",
      "OBSERVED",
    );

    graph.addRelation(
      { kind: "ROUTE", stableKey: "POST /api/checkout" },
      { kind: "DB_ENTITY", stableKey: "orders_table" },
      "DB_OBSERVED",
      "OBSERVED",
    );

    // Save snapshot to database
    const snapshotId = graph.saveSnapshot(
      db,
      "commit-hash-abc",
      "adapter-vite-express",
    );
    expect(snapshotId).toMatch(/^snap-/);

    // Create a new graph instance and load snapshot
    const restoredGraph = new LivingArchitectureGraph("proj-test-1", tempDir);
    restoredGraph.loadSnapshot(db, snapshotId);

    expect(restoredGraph.getAllEntities().length).toBe(3);
    expect(restoredGraph.getAllRelations().length).toBe(2);

    const btn = restoredGraph.getEntity(
      "UI_CONTROL",
      "Confirm Purchase Button",
    );
    expect(btn).toBeDefined();

    const route = restoredGraph.getEntity("ROUTE", "POST /api/checkout");
    expect(route).toBeDefined();
  });

  it("U-07: Generates deterministic architecture documentation matching living graph", () => {
    const graph = new LivingArchitectureGraph("proj-test-1", tempDir);
    graph.addEntity("SERVICE", "OrderService");
    graph.addEntity("ROUTE", "POST /api/checkout");
    graph.addRelation(
      { kind: "ROUTE", stableKey: "POST /api/checkout" },
      { kind: "SERVICE", stableKey: "OrderService" },
      "CONTAINS",
      "OBSERVED",
    );

    const docs = graph.generateArchitectureDocs("git-rev-123");
    expect(docs).toContain("# Application Architecture & Dependency Graph");
    expect(docs).toContain("**Total Entities**: 2");
    expect(docs).toContain("**Total Observed Relations**: 1");
    expect(docs).toContain(
      "`POST /api/checkout` --[CONTAINS]--> `OrderService`",
    );
  });

  it("U-08: Candidate discovery finds unverified routes and buttons without marking PASS", () => {
    const graph = new LivingArchitectureGraph("proj-test-1", tempDir);
    const candidates = graph.discoverCandidates();

    expect(candidates.length).toBeGreaterThanOrEqual(2);

    const routeCandidate = candidates.find(
      (c) => c.kind === "ROUTE" && c.identifier === "POST /api/checkout",
    );
    expect(routeCandidate).toBeDefined();
    expect(routeCandidate?.status).toBe("UNVERIFIED");

    const btnCandidate = candidates.find(
      (c) =>
        c.kind === "UI_CONTROL" && c.identifier.includes("Confirm Purchase"),
    );
    expect(btnCandidate).toBeDefined();
    expect(btnCandidate?.status).toBe("UNVERIFIED");
  });
});
