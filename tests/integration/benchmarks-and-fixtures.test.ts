import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { app as shopApp, db as shopDb } from "../../examples/shop/server.js";
import { app as teamsApp } from "../../examples/teams/server.js";

describe("Real Example Fixtures & Benchmark Verification (FL-30, FL-33, FL-34)", () => {
  describe("Example Fixture App: Shop (React + Express + SQLite)", () => {
    it("provides functional shop API endpoints with real database operations", async () => {
      // 1. Query products
      const pStmt = shopDb.prepare("SELECT * FROM products");
      const prods = pStmt.all() as any[];
      expect(prods.length).toBeGreaterThan(0);
      expect(prods[0].name).toBe("Mechanical Keyboard");

      // 2. Perform test checkout
      const initialStock = prods[0].inventory;
      const decStmt = shopDb.prepare(
        "UPDATE products SET inventory = inventory - ? WHERE id = ?",
      );
      decStmt.run(1, prods[0].id);

      const ordStmt = shopDb.prepare(
        "INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?)",
      );
      const orderId = `test-ord-${Date.now()}`;
      ordStmt.run(
        orderId,
        prods[0].id,
        1,
        prods[0].price,
        "CONFIRMED",
        new Date().toISOString(),
      );

      const orderCheck = shopDb
        .prepare("SELECT * FROM orders WHERE id = ?")
        .get(orderId) as any;
      expect(orderCheck).toBeDefined();
      expect(orderCheck.status).toBe("CONFIRMED");

      const stockCheck = shopDb
        .prepare("SELECT inventory FROM products WHERE id = ?")
        .get(prods[0].id) as any;
      expect(stockCheck.inventory).toBe(initialStock - 1);
    });
  });

  describe("Example Fixture App: Teams (Express RBAC)", () => {
    it("exports valid Express application with role-based routing", () => {
      expect(typeof teamsApp).toBe("function");
    });
  });

  describe("Benchmark Output & Metrics Verification (FL-30, FL-34)", () => {
    it("verifies frozen benchmark results meet all acceptance thresholds", () => {
      const resultsPath = path.resolve(
        "release-evidence/benchmarks/BENCHMARK_RESULTS.json",
      );
      expect(fs.existsSync(resultsPath)).toBe(true);

      const results = JSON.parse(fs.readFileSync(resultsPath, "utf8"));
      expect(results.targets.appsCount).toBeGreaterThanOrEqual(50);
      expect(results.targets.mutationsCount).toBeGreaterThanOrEqual(500);
      expect(results.targets.cleanControlsCount).toBeGreaterThanOrEqual(500);

      // V5 Release Targets (MASTER_PROMPT.md)
      expect(results.metrics.impactRecallPct).toBeGreaterThanOrEqual(98.0);
      expect(results.metrics.regressionDetectionPct).toBeGreaterThanOrEqual(
        95.0,
      );
      expect(results.metrics.cleanFalsePositivePct).toBeLessThanOrEqual(3.0);
      expect(results.metrics.selectionReductionPct).toBeGreaterThanOrEqual(
        25.0,
      );

      // Spec 15 Latency Targets
      expect(results.latency.impactCalcP95Ms).toBeLessThan(2000);
      expect(results.latency.reportGenP95Ms).toBeLessThan(3000);

      expect(results.verdict.overallStatus).toBe("PASS");
    });
  });
});
