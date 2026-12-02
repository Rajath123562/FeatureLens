import crypto from "node:crypto";
import { canonicalJsonStringify } from "@featurelens/core";
import { DiffItem } from "./behaviour-diff.js";

export type ContractStatus = "DRAFT" | "APPROVED" | "REVOKED";

export interface AllowedChange {
  kind: "feature" | "route" | "ui";
  ref: string;
  domains: string[];
}

export interface ProtectedConstraint {
  workflowId: string;
  versionHash: string;
  assertionIds: string[];
}

export interface ChangeContract {
  schemaVersion: 1;
  id: string;
  version: number;
  baseRevision: string;
  task: string;
  allowedChanges: AllowedChange[];
  protected: ProtectedConstraint[];
  fixtureHash?: string;
  pathPolicies?: Array<{ mode: "review" | "deny"; pattern: string }>;
  reason?: string;
  status: ContractStatus;
  sha256?: string;
  approvedAt?: string;
  revokedAt?: string;
  actor?: string;
}

export interface ContractEvaluationResult {
  contractId: string;
  version: number;
  verdict: "PASS" | "FAIL" | "REVIEW_REQUIRED";
  violations: string[];
  allowedChangesDetected: string[];
}

export class ChangeContractManager {
  public static computeHash(
    contract: Omit<
      ChangeContract,
      "sha256" | "approvedAt" | "revokedAt" | "actor" | "status"
    >,
  ): string {
    const canonical = canonicalJsonStringify({
      schemaVersion: contract.schemaVersion,
      id: contract.id,
      version: contract.version,
      baseRevision: contract.baseRevision,
      task: contract.task,
      allowedChanges: contract.allowedChanges,
      protected: contract.protected,
      fixtureHash: contract.fixtureHash,
      pathPolicies: contract.pathPolicies,
    });
    return crypto.createHash("sha256").update(canonical).digest("hex");
  }

  public approve(
    draft: ChangeContract,
    actor: string,
    reason: string,
    expectedHash?: string,
  ): ChangeContract {
    if (draft.status === "REVOKED") {
      throw new Error(
        `Contract '${draft.id}' is REVOKED and cannot be re-approved; create a new version instead`,
      );
    }
    const sha256 = ChangeContractManager.computeHash(draft);
    if (expectedHash && expectedHash !== sha256) {
      throw new Error(
        `Optimistic concurrency mismatch for contract '${draft.id}': expected ${expectedHash}, actual ${sha256}`,
      );
    }
    return {
      ...draft,
      status: "APPROVED",
      sha256,
      approvedAt: new Date().toISOString(),
      actor,
      reason,
    };
  }

  public revoke(
    approved: ChangeContract,
    actor: string,
    reason: string,
  ): ChangeContract {
    if (approved.status !== "APPROVED") {
      throw new Error(
        `Only APPROVED contracts can be revoked (current: ${approved.status})`,
      );
    }
    return {
      ...approved,
      status: "REVOKED",
      revokedAt: new Date().toISOString(),
      actor,
      reason,
    };
  }

  public evaluateDiff(
    contract: ChangeContract,
    diffItems: DiffItem[],
  ): ContractEvaluationResult {
    const violations: string[] = [];
    const allowedChangesDetected: string[] = [];

    if (contract.status !== "APPROVED") {
      return {
        contractId: contract.id,
        version: contract.version,
        verdict: "FAIL",
        violations: [
          `Contract ${contract.id} is in status ${contract.status}, not APPROVED`,
        ],
        allowedChangesDetected: [],
      };
    }

    const expectedSha = ChangeContractManager.computeHash(contract);
    if (contract.sha256 && contract.sha256 !== expectedSha) {
      return {
        contractId: contract.id,
        version: contract.version,
        verdict: "FAIL",
        violations: [
          `Contract integrity violation: stored sha256 (${contract.sha256}) does not match body (${expectedSha})`,
        ],
        allowedChangesDetected: [],
      };
    }

    const protectedAssertionIds = new Set(
      contract.protected.flatMap((p) => p.assertionIds),
    );

    for (const item of diffItems) {
      if (item.change === "UNCHANGED") continue;

      if (protectedAssertionIds.has(item.key)) {
        violations.push(
          `[${item.domain}] ${item.key}: Explicit protected invariant violated (${item.reason})`,
        );
        continue;
      }

      const isAllowed = contract.allowedChanges.some((allowed) => {
        const domainMatch =
          allowed.domains.includes(item.domain.toLowerCase()) ||
          allowed.domains.includes(item.domain);
        const refMatch =
          !allowed.ref ||
          allowed.ref === "*" ||
          item.key.includes(allowed.ref) ||
          allowed.kind === "ui" ||
          allowed.kind === "feature";
        return domainMatch && refMatch;
      });

      if (isAllowed && item.verdict !== "FAIL") {
        allowedChangesDetected.push(
          `[${item.domain}] ${item.key}: Allowed by contract rule`,
        );
      } else if (item.verdict === "FAIL") {
        violations.push(
          `[${item.domain}] ${item.key}: Protected behavior regression detected (${item.reason})`,
        );
      } else {
        violations.push(
          `[${item.domain}] ${item.key}: Unplanned domain modification outside contract scope`,
        );
      }
    }

    const verdict = violations.length > 0 ? "FAIL" : "PASS";

    return {
      contractId: contract.id,
      version: contract.version,
      verdict,
      violations,
      allowedChangesDetected,
    };
  }
}
