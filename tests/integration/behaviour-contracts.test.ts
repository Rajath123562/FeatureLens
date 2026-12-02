import { describe, it, expect } from "vitest";
import {
  BehaviourDiffEngine,
  ChangeContractManager,
  ApiContractGuardian,
  DbContractGuardian,
  BehaviourSnapshot,
  ChangeContract,
  ApiContractSchema,
  DbSchemaSnapshot,
} from "@featurelens/replay";

describe("Behaviour Diff, Change Contracts & Guardians (P09, P10, P11 / U-11, U-12, U-15, U-16)", () => {
  it("U-11: Multidomain Behaviour Diff compares DOM, network, and database observations", () => {
    const engine = new BehaviourDiffEngine();

    const baseline: BehaviourSnapshot = {
      schemaVersion: 1,
      id: "snap-base",
      workflowId: "wf-checkout",
      revision: "rev-base",
      capturedAt: "2026-11-24T12:00:00Z",
      observations: [
        { domain: "DOM", key: "#total-price", value: "$42.00" },
        { domain: "NETWORK", key: "POST /api/orders", value: { status: 200 } },
        { domain: "DATABASE", key: "orders.count", value: 1 },
      ],
    };

    const candidate: BehaviourSnapshot = {
      schemaVersion: 1,
      id: "snap-cand",
      workflowId: "wf-checkout",
      revision: "rev-cand",
      capturedAt: "2026-11-24T12:10:00Z",
      observations: [
        { domain: "DOM", key: "#total-price", value: "$0.00" }, // Diverged: CHANGED / FAIL
        { domain: "NETWORK", key: "POST /api/orders", value: { status: 200 } }, // UNCHANGED / PASS
        { domain: "DATABASE", key: "orders.count", value: 1 }, // UNCHANGED / PASS
        { domain: "VISUAL", key: "receipt-banner", value: "hash-new-banner" }, // ADDED / PASS
      ],
    };

    const result = engine.diff(baseline, candidate);

    expect(result.summary.total).toBe(4);
    expect(result.summary.unchanged).toBe(2);
    expect(result.summary.changed).toBe(1);
    expect(result.summary.added).toBe(1);
    expect(result.summary.failed).toBe(1);

    const priceDiff = result.items.find((i) => i.key === "#total-price");
    expect(priceDiff?.change).toBe("CHANGED");
    expect(priceDiff?.verdict).toBe("FAIL");
    expect(priceDiff?.previousValue).toBe("$42.00");
    expect(priceDiff?.currentValue).toBe("$0.00");
  });

  it("U-12: Change Contracts approve planned UI changes and fail on unplanned regressions", () => {
    const manager = new ChangeContractManager();

    const draft: ChangeContract = {
      schemaVersion: 1,
      id: "cc-checkout-ui",
      version: 1,
      baseRevision: "rev-base",
      task: "Restyle checkout receipt banner",
      status: "DRAFT",
      allowedChanges: [
        { kind: "feature", ref: "checkout", domains: ["visual"] },
      ],
      protected: [
        {
          workflowId: "wf-checkout",
          versionHash: "hash-base",
          assertionIds: ["#total-price"],
        },
      ],
      reason: "Approved layout modernisation",
    };

    // 1. Approve contract
    const approved = manager.approve(
      draft,
      "lead-engineer",
      "Validated UX mockups",
    );
    expect(approved.status).toBe("APPROVED");
    expect(approved.sha256).toBeDefined();

    // 2. Case A: Only allowed visual change occurs -> PASS
    const cleanDiffResult = manager.evaluateDiff(approved, [
      {
        id: "d1",
        domain: "VISUAL",
        key: "banner-layout",
        change: "CHANGED",
        verdict: "PASS",
        reason: "Visual layout restyled",
      },
    ]);
    expect(cleanDiffResult.verdict).toBe("PASS");
    expect(cleanDiffResult.violations.length).toBe(0);

    // 3. Case B: Unplanned regression on DOM logic occurs -> FAIL
    const regressedDiffResult = manager.evaluateDiff(approved, [
      {
        id: "d1",
        domain: "VISUAL",
        key: "banner-layout",
        change: "CHANGED",
        verdict: "PASS",
        reason: "Visual layout restyled",
      },
      {
        id: "d2",
        domain: "DOM",
        key: "#total-price",
        change: "CHANGED",
        verdict: "FAIL",
        reason: "Assertion expected $42.00, got $0.00",
      },
    ]);
    expect(regressedDiffResult.verdict).toBe("FAIL");
    expect(regressedDiffResult.violations.length).toBeGreaterThan(0);
  });

  it("U-15: API Contract Guardian detects breaking changes and accepts additive fields", () => {
    const guardian = new ApiContractGuardian();

    const contract: ApiContractSchema = {
      method: "POST",
      route: "/api/checkout",
      expectedStatus: 200,
      responseFields: [
        { name: "orderId", type: "string", required: true },
        { name: "total", type: "number", required: true },
        { name: "currency", type: "string", required: false },
      ],
    };

    // Case 1: Clean response matching contract
    const cleanRes = guardian.evaluateResponse(contract, 200, {
      orderId: "ord-123",
      total: 42.0,
      currency: "USD",
    });
    expect(cleanRes.verdict).toBe("PASS");
    expect(cleanRes.violations.length).toBe(0);

    // Case 2: Additive non-breaking field (e.g. trackingId) -> PASS
    const additiveRes = guardian.evaluateResponse(contract, 200, {
      orderId: "ord-123",
      total: 42.0,
      trackingId: "trk-999", // Additive field
    });
    expect(additiveRes.verdict).toBe("PASS");
    expect(additiveRes.additiveFields).toContain("trackingId");

    // Case 3: Breaking change: missing required field (orderId) -> FAIL
    const missingFieldRes = guardian.evaluateResponse(contract, 200, {
      total: 42.0,
    });
    expect(missingFieldRes.verdict).toBe("FAIL");
    expect(
      missingFieldRes.violations.some((v) => v.type === "MISSING_REQUIRED"),
    ).toBe(true);

    // Case 4: Breaking change: type altered (total: string instead of number) -> FAIL
    const typeMismatchRes = guardian.evaluateResponse(contract, 200, {
      orderId: "ord-123",
      total: "42.00", // String instead of number
    });
    expect(typeMismatchRes.verdict).toBe("FAIL");
    expect(
      typeMismatchRes.violations.some((v) => v.type === "TYPE_MISMATCH"),
    ).toBe(true);

    // Case 5: Breaking change: unexpected 500 status -> FAIL
    const statusErrorRes = guardian.evaluateResponse(contract, 500, {});
    expect(statusErrorRes.verdict).toBe("FAIL");
    expect(
      statusErrorRes.violations.some((v) => v.type === "UNEXPECTED_STATUS"),
    ).toBe(true);
  });

  it("U-16: Database Contract Guardian prevents destructive column drops and breaking type mutations", () => {
    const guardian = new DbContractGuardian();

    const baseline: DbSchemaSnapshot = {
      tables: [
        {
          name: "orders",
          columns: [
            { name: "id", type: "TEXT", nullable: false, hasDefault: false },
            { name: "total", type: "REAL", nullable: false, hasDefault: true },
            {
              name: "user_id",
              type: "TEXT",
              nullable: false,
              hasDefault: false,
            },
          ],
        },
      ],
    };

    // Case 1: Additive safe migration (adding nullable status column) -> PASS
    const additiveCandidate: DbSchemaSnapshot = {
      tables: [
        {
          name: "orders",
          columns: [
            { name: "id", type: "TEXT", nullable: false, hasDefault: false },
            { name: "total", type: "REAL", nullable: false, hasDefault: true },
            {
              name: "user_id",
              type: "TEXT",
              nullable: false,
              hasDefault: false,
            },
            { name: "notes", type: "TEXT", nullable: true, hasDefault: false }, // Safe nullable column
          ],
        },
      ],
    };
    const cleanMigration = guardian.evaluateMigration(
      baseline,
      additiveCandidate,
    );
    expect(cleanMigration.verdict).toBe("PASS");
    expect(cleanMigration.additiveChanges.length).toBe(1);

    // Case 2: Breaking migration: dropped user_id column -> FAIL
    const droppedColCandidate: DbSchemaSnapshot = {
      tables: [
        {
          name: "orders",
          columns: [
            { name: "id", type: "TEXT", nullable: false, hasDefault: false },
            { name: "total", type: "REAL", nullable: false, hasDefault: true },
            // user_id dropped!
          ],
        },
      ],
    };
    const breakingColDrop = guardian.evaluateMigration(
      baseline,
      droppedColCandidate,
    );
    expect(breakingColDrop.verdict).toBe("FAIL");
    expect(
      breakingColDrop.violations.some((v) => v.type === "DROPPED_COLUMN"),
    ).toBe(true);

    // Case 3: Breaking migration: adding NOT NULL column without DEFAULT -> FAIL
    const nonNullNoDefaultCandidate: DbSchemaSnapshot = {
      tables: [
        {
          name: "orders",
          columns: [
            { name: "id", type: "TEXT", nullable: false, hasDefault: false },
            { name: "total", type: "REAL", nullable: false, hasDefault: true },
            {
              name: "user_id",
              type: "TEXT",
              nullable: false,
              hasDefault: false,
            },
            {
              name: "tax_code",
              type: "TEXT",
              nullable: false,
              hasDefault: false,
            }, // Breaking!
          ],
        },
      ],
    };
    const breakingNonNull = guardian.evaluateMigration(
      baseline,
      nonNullNoDefaultCandidate,
    );
    expect(breakingNonNull.verdict).toBe("FAIL");
    expect(
      breakingNonNull.violations.some((v) => v.type === "NON_NULL_NO_DEFAULT"),
    ).toBe(true);
  });
});
