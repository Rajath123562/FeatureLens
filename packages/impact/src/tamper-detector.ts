import { Workflow, canonicalWorkflowHash } from "@featurelens/core";
import { TamperDetectionResult, TamperViolation } from "./types.js";

export interface BaselineWorkflowRecord {
  workflowId: string;
  workflowHash: string;
  workflowDefinition: Workflow;
}

/**
 * Detects tampering or illegitimate modifications against approved baselines (FL-19, Spec 20 Section C).
 * Verifies:
 * - No deleted/removed protected workflows.
 * - No weakened or removed assertions.
 * - No modified locators or skipped steps.
 * - No fixture viewport/locale alteration.
 * - Exact canonical workflowHash match.
 */
export function detectBaselineTampering(
  currentWorkflows: Workflow[],
  trustedBaselines: BaselineWorkflowRecord[],
): TamperDetectionResult {
  const violations: TamperViolation[] = [];
  const currentMap = new Map(currentWorkflows.map((w) => [w.id, w]));

  for (const baseline of trustedBaselines) {
    const current = currentMap.get(baseline.workflowId);

    // 1. Check for removed/deleted workflow
    if (!current) {
      violations.push({
        type: "WORKFLOW_DELETED",
        workflowId: baseline.workflowId,
        details: `Protected workflow '${baseline.workflowId}' was deleted or omitted from working set`,
      });
      continue;
    }

    const currentHash = canonicalWorkflowHash(current);

    // If hashes match exactly, definition is untouched
    if (currentHash === baseline.workflowHash) {
      continue;
    }

    const baseWf = baseline.workflowDefinition;

    // 2. Check for fixture changes
    if (
      baseWf.fixture.id !== current.fixture.id ||
      baseWf.fixture.locale !== current.fixture.locale ||
      JSON.stringify(baseWf.fixture.viewport) !==
        JSON.stringify(current.fixture.viewport)
    ) {
      violations.push({
        type: "FIXTURE_MODIFIED",
        workflowId: current.id,
        details: "Workflow fixture definition (viewport/locale/id) was altered",
      });
    }

    // 3. Check for modified/deleted steps or assertions
    const baseAssertions = baseWf.steps.filter(
      (s) => s.type === "assert" || s.assertion,
    );
    const currentAssertions = current.steps.filter(
      (s) => s.type === "assert" || s.assertion,
    );

    if (currentAssertions.length < baseAssertions.length) {
      violations.push({
        type: "ASSERTION_MODIFIED",
        workflowId: current.id,
        details: `Assertion count reduced from ${baseAssertions.length} to ${currentAssertions.length} (weakened protection)`,
      });
    }

    // Compare individual assertions
    for (
      let i = 0;
      i < Math.min(baseAssertions.length, currentAssertions.length);
      i++
    ) {
      const baseAssert = baseAssertions[i]!.assertion;
      const currAssert = currentAssertions[i]!.assertion;
      if (JSON.stringify(baseAssert) !== JSON.stringify(currAssert)) {
        violations.push({
          type: "ASSERTION_MODIFIED",
          workflowId: current.id,
          details: `Assertion at index ${i} was altered: expected ${JSON.stringify(baseAssert)}, got ${JSON.stringify(currAssert)}`,
        });
      }
    }

    // Check step modifications
    if (baseWf.steps.length !== current.steps.length) {
      violations.push({
        type: "STEP_MODIFIED",
        workflowId: current.id,
        details: `Step count changed from ${baseWf.steps.length} to ${current.steps.length}`,
      });
    }

    // Generic hash mismatch if no specific rule caught it
    if (
      violations.length === 0 ||
      !violations.some((v) => v.workflowId === current.id)
    ) {
      violations.push({
        type: "HASH_MISMATCH",
        workflowId: current.id,
        details: `Canonical workflow hash mismatch: expected ${baseline.workflowHash}, got ${currentHash}`,
      });
    }
  }

  return {
    intact: violations.length === 0,
    violations,
  };
}
