import { Workflow, canonicalWorkflowHash } from "@featurelens/core";
import { ApprovalRequest, BaselineRecord } from "./types.js";

export class BaselineApprovalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BaselineApprovalError";
  }
}

export class CandidateTamperedError extends BaselineApprovalError {
  constructor(
    public readonly expectedHash: string,
    public readonly actualHash: string,
  ) {
    super(
      `Candidate workflow was modified after validation run (expected hash ${expectedHash}, received ${actualHash})`,
    );
    this.name = "CandidateTamperedError";
  }
}

export class BaselineManager {
  private baselines = new Map<string, BaselineRecord[]>(); // workflowId -> versions list
  private idempotencyCache = new Map<string, BaselineRecord>(); // idempotencyKey -> record

  /**
   * Approves a validated workflow candidate and converts it to an immutable baseline.
   * Strict Spec Rules (FL-03, FL-17, Spec 20 B2):
   * 1. Requires at least 1 explicit assertion.
   * 2. Requires lastRunResult.status === "PASS". Failing candidates CANNOT be approved (no --force-pass).
   * 3. Candidate tampering check: workflowHash of approved workflow MUST match lastRunResult.workflowHash.
   * 4. Idempotency: duplicate request with same key returns existing record.
   * 5. Immutable version history: existing records are never modified, only superseded by version N+1.
   */
  public async approveBaseline(
    request: ApprovalRequest,
  ): Promise<BaselineRecord> {
    const { workflow, lastRunResult, reason, approvedBy, idempotencyKey } =
      request;

    // Idempotency check
    if (idempotencyKey && this.idempotencyCache.has(idempotencyKey)) {
      return this.idempotencyCache.get(idempotencyKey)!;
    }

    // Rule 1: Reason is mandatory
    if (!reason || reason.trim().length === 0) {
      throw new BaselineApprovalError("Approval requires an explicit reason");
    }

    // Rule 2: Must have at least 1 explicit assertion
    const hasAssertion = workflow.steps.some(
      (s) => s.type === "assert" || s.assertion,
    );
    if (!hasAssertion) {
      throw new BaselineApprovalError(
        "Workflow candidate has zero assertions; at least one assertion is mandatory for baseline protection",
      );
    }

    // Rule 3: Replay must have PASSED
    if (lastRunResult.status !== "PASS") {
      throw new BaselineApprovalError(
        `Cannot approve candidate with status '${lastRunResult.status}'; candidate must PASS replay before approval`,
      );
    }

    // Rule 4: Candidate tamper check (Spec 20 B2)
    const currentHash = canonicalWorkflowHash(workflow);
    if (lastRunResult.workflowHash !== currentHash) {
      throw new CandidateTamperedError(lastRunResult.workflowHash, currentHash);
    }

    const history = this.baselines.get(workflow.id) || [];
    const nextVersion =
      history.length > 0 ? history[history.length - 1]!.version + 1 : 1;

    // Mark previous latest version as superseded
    if (history.length > 0) {
      const prev = history[history.length - 1]!;
      prev.supersededBy = nextVersion;
    }

    const baselineRecord: BaselineRecord = {
      schemaVersion: 1,
      version: nextVersion,
      workflowId: workflow.id,
      workflowHash: currentHash,
      sourceFingerprint: request.sourceFingerprint || "clean-tree",
      configHash: request.configHash || "default-config",
      fixtureId: workflow.fixture.id,
      approvedAt: new Date().toISOString(),
      approvedBy,
      reason,
      workflowDefinition: JSON.parse(JSON.stringify(workflow)), // deep clone
    };

    history.push(baselineRecord);
    this.baselines.set(workflow.id, history);

    if (idempotencyKey) {
      this.idempotencyCache.set(idempotencyKey, baselineRecord);
    }

    return baselineRecord;
  }

  public getBaseline(
    workflowId: string,
    version?: number,
  ): BaselineRecord | null {
    const history = this.baselines.get(workflowId);
    if (!history || history.length === 0) return null;

    if (version !== undefined) {
      return history.find((b) => b.version === version) || null;
    }

    return history[history.length - 1] || null;
  }

  public getBaselineHistory(workflowId: string): BaselineRecord[] {
    const history = this.baselines.get(workflowId);
    return history ? [...history] : [];
  }
}
