import crypto from "node:crypto";
import { DiffItem } from "./behaviour-diff.js";

export type ContractStatus = "DRAFT" | "APPROVED" | "REVOKED";

export interface AllowedChange {
  kind: "feature" | "route" | "ui";
  ref: string;
  domains: string[]; // e.g. ["visual", "DOM"]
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
  reason?: string;
  status: ContractStatus;
  sha256?: string;
  approvedAt?: string;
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
  /**
   * Computes canonical SHA-256 hash of a change contract.
   */
  public static computeHash(contract: Omit<ChangeContract, "sha256" | "approvedAt" | "actor" | "status">): string {
    const canonical = JSON.stringify({
      schemaVersion: contract.schemaVersion,
      id: contract.id,
      version: contract.version,
      baseRevision: contract.baseRevision,
      task: contract.task,
      allowedChanges: contract.allowedChanges,
      protected: contract.protected,
      reason: contract.reason
    });
    return crypto.createHash("sha256").update(canonical).digest("hex");
  }

  /**
   * Approves a draft contract, computing its immutable hash signature.
   */
  public approve(draft: ChangeContract, actor: string, reason: string): ChangeContract {
    const sha256 = ChangeContractManager.computeHash(draft);
    return {
      ...draft,
      status: "APPROVED",
      sha256,
      approvedAt: new Date().toISOString(),
      actor,
      reason
    };
  }

  /**
   * Evaluates observed behaviour diff items against an approved change contract.
   */
  public evaluateDiff(contract: ChangeContract, diffItems: DiffItem[]): ContractEvaluationResult {
    const violations: string[] = [];
    const allowedChangesDetected: string[] = [];

    if (contract.status !== "APPROVED") {
      return {
        contractId: contract.id,
        version: contract.version,
        verdict: "FAIL",
        violations: [`Contract ${contract.id} is in status ${contract.status}, not APPROVED`],
        allowedChangesDetected: []
      };
    }

    for (const item of diffItems) {
      if (item.change === "UNCHANGED") continue;

      // Check if this change matches any allowed change definition
      const isAllowed = contract.allowedChanges.some((allowed) => {
        return allowed.domains.includes(item.domain.toLowerCase()) || allowed.domains.includes(item.domain);
      });

      if (isAllowed && item.verdict !== "FAIL") {
        allowedChangesDetected.push(`[${item.domain}] ${item.key}: Allowed by contract rule`);
      } else if (item.verdict === "FAIL") {
        violations.push(`[${item.domain}] ${item.key}: Protected behavior regression detected (${item.reason})`);
      } else {
        violations.push(`[${item.domain}] ${item.key}: Unplanned domain modification outside contract scope`);
      }
    }

    const verdict = violations.length > 0 ? "FAIL" : "PASS";

    return {
      contractId: contract.id,
      version: contract.version,
      verdict,
      violations,
      allowedChangesDetected
    };
  }
}
