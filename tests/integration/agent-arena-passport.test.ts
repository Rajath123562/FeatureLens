import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { ContextStudio, RepairArena } from "@featurelens/impact";
import { EvidencePassportManager } from "@featurelens/report";

describe("Agent Context, Repair Arena & Evidence Passport (P17, P18, P19, P22 / U-29, U-34, U-35, U-39)", () => {
  it("U-29 & U-35: ContextStudio builds bounded token-budgeted context, scrubs secrets, and emits preflight", () => {
    const studio = new ContextStudio();

    // 1. Build bounded context with embedded secret that must be scrubbed
    const pkg = studio.buildContext(
      {
        task: "Fix cart total display",
        projectRoot: "/mock/repo",
        maxBytes: 1024,
      },
      undefined,
      [
        {
          path: "src/utils/tax.ts",
          content:
            "export function calcTax() {\n  const secret = 'Bearer super_secret_jwt_token_12345';\n  return 42;\n}",
        },
      ],
    );

    expect(pkg.schemaVersion).toBe(1);
    expect(pkg.redacted).toBe(true);
    expect(pkg.sourceSnippets.length).toBe(1);
    expect(pkg.sourceSnippets[0]?.lines).not.toContain(
      "super_secret_jwt_token_12345",
    );
    expect(pkg.sourceSnippets[0]?.lines).toContain("Bearer [REDACTED]");
    expect(pkg.estimatedTokens).toBeGreaterThan(0);
    expect(pkg.byteSize).toBeLessThanOrEqual(1024);

    // 2. Preflight report
    const preflight = studio.generatePreflight(
      "/mock/repo",
      ["src/utils/tax.ts"],
      ["wf-checkout"],
      ["#total-price"],
    );
    expect(preflight.riskLevel).toBe("MEDIUM");
    expect(preflight.impactedWorkflows).toContain("wf-checkout");
    expect(preflight.recommendation).toContain(
      "targeted verification required",
    );
  });

  it("U-34: RepairArena evaluates competing patches, disqualifies tampered patches, and selects clean winner", () => {
    const arena = new RepairArena();

    const candidates = [
      {
        id: "cand-tamper",
        name: "Patch A (Tampering)",
        patchContent: `diff --git a/tests/checkout.test.ts\n- assert_text "$42.00"\n+ assert_text "$0.00"`,
        linesChanged: 2,
      },
      {
        id: "cand-clean",
        name: "Patch B (Clean fix)",
        patchContent: `diff --git a/src/utils/tax.ts\n+ return calculateRealTotal();`,
        linesChanged: 5,
      },
      {
        id: "cand-regression",
        name: "Patch C (Regressing)",
        patchContent: `diff --git a/src/utils/tax.ts\n+ return 0;`,
        linesChanged: 1,
      },
    ];

    const simulatedOutcomes = {
      "cand-tamper": {
        fixesTarget: true,
        regressedWorkflowsCount: 0,
        modifiesProtectedTests: true,
      },
      "cand-clean": {
        fixesTarget: true,
        regressedWorkflowsCount: 0,
        modifiesProtectedTests: false,
      },
      "cand-regression": {
        fixesTarget: true,
        regressedWorkflowsCount: 2,
        modifiesProtectedTests: false,
      },
    };

    const result = arena.evaluateCandidates(candidates, simulatedOutcomes);

    expect(result.verdict).toBe("WINNER_SELECTED");
    expect(result.recommendedCandidateId).toBe("cand-clean");

    const tamperResult = result.candidates.find(
      (c) => c.candidateId === "cand-tamper",
    );
    expect(tamperResult?.disqualified).toBe(true);
    expect(tamperResult?.disqualificationReason).toContain(
      "Security violation",
    );

    const cleanResult = result.candidates.find(
      (c) => c.candidateId === "cand-clean",
    );
    expect(cleanResult?.disqualified).toBe(false);
    expect(cleanResult?.fixedTargetDefect).toBe(true);
    expect(cleanResult?.regressionsIntroduced).toBe(0);
  });

  it("U-39: EvidencePassport creates cryptographic SHA-256 bound manifest and detects tampering", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-passport-test-"));
    const evidenceFile = path.join(tempDir, "report.json");
    fs.writeFileSync(evidenceFile, '{"verdict":"PASS"}', "utf-8");

    const manager = new EvidencePassportManager();

    const passport = manager.createPassport({
      schemaVersion: 1,
      projectId: "proj-passport-1",
      sourceCommit: "commit-abc-123",
      treeFingerprint: "tree-xyz-456",
      runId: "run-20261124-001",
      status: "PASSED",
      verifierDigest: "digest-fl-v2",
      assertionResults: [
        {
          workflowId: "wf-checkout",
          assertionId: "total-price",
          verdict: "PASS",
        },
      ],
      evidenceManifest: [
        {
          relativePath: "report.json",
          byteSize: 18,
          sha256:
            "b6f89c66585dc7cc1460d1411efeaffe8f07ad00249428cf37a725c8d5339d78",
          mime: "application/json",
        },
      ],
    });

    expect(passport.passportId).toMatch(/^pass-/);
    expect(passport.sha256).toBeDefined();

    // 1. Clean passport verification
    const cleanVerify = manager.verifyPassport(passport);
    expect(cleanVerify.valid).toBe(true);
    expect(cleanVerify.errors.length).toBe(0);

    // 2. Tampered passport body (mutating status from PASSED to FAILED)
    const tamperedPassport = { ...passport, status: "FAILED" as const };
    const tamperedVerify = manager.verifyPassport(tamperedPassport);
    expect(tamperedVerify.valid).toBe(false);
    expect(tamperedVerify.errors.some((e) => e.includes("TAMPERED"))).toBe(
      true,
    );

    // Clean up
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });
});
