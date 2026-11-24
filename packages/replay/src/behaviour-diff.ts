import crypto from "node:crypto";

export type DiffDomain = "DOM" | "VISUAL" | "NETWORK" | "DATABASE" | "PERFORMANCE" | "ACCESSIBILITY";
export type ChangeClassification = "ADDED" | "REMOVED" | "CHANGED" | "UNCHANGED" | "UNKNOWN" | "INCOMPARABLE";
export type DiffVerdict = "PASS" | "FAIL" | "UNVERIFIED" | "NOT_APPLICABLE";

export interface BehaviourObservation {
  domain: DiffDomain;
  key: string;
  value: unknown;
  metadata?: Record<string, unknown>;
}

export interface BehaviourSnapshot {
  schemaVersion: 1;
  id: string;
  workflowId: string;
  revision: string;
  observations: BehaviourObservation[];
  capturedAt: string;
  sha256?: string;
}

export interface DiffItem {
  id: string;
  domain: DiffDomain;
  key: string;
  previousValue?: unknown;
  currentValue?: unknown;
  change: ChangeClassification;
  verdict: DiffVerdict;
  reason: string;
}

export interface BehaviourDiffResult {
  fromSnapshotId: string;
  toSnapshotId: string;
  items: DiffItem[];
  summary: {
    total: number;
    unchanged: number;
    changed: number;
    added: number;
    removed: number;
    incomparable: number;
    passed: number;
    failed: number;
  };
}

export class BehaviourDiffEngine {
  public static readonly COMPARATOR_VERSION = "2.0.0-multidomain";

  /**
   * Computes multidomain behaviour difference between baseline and candidate snapshots.
   */
  public diff(baseline: BehaviourSnapshot, candidate: BehaviourSnapshot): BehaviourDiffResult {
    const items: DiffItem[] = [];

    const baseMap = new Map<string, BehaviourObservation>();
    for (const obs of baseline.observations) {
      baseMap.set(`${obs.domain}:${obs.key}`, obs);
    }

    const candMap = new Map<string, BehaviourObservation>();
    for (const obs of candidate.observations) {
      candMap.set(`${obs.domain}:${obs.key}`, obs);
    }

    const allKeys = new Set([...baseMap.keys(), ...candMap.keys()]);

    let unchangedCount = 0;
    let changedCount = 0;
    let addedCount = 0;
    let removedCount = 0;
    let incomparableCount = 0;
    let passedCount = 0;
    let failedCount = 0;

    for (const compoundKey of allKeys) {
      const base = baseMap.get(compoundKey);
      const cand = candMap.get(compoundKey);

      const [domainStr, ...keyParts] = compoundKey.split(":");
      const domain = domainStr as DiffDomain;
      const key = keyParts.join(":");

      const diffId = `diff-${crypto.randomBytes(6).toString("hex")}`;

      if (!base && cand) {
        // Newly added observation
        addedCount++;
        passedCount++;
        items.push({
          id: diffId,
          domain,
          key,
          previousValue: undefined,
          currentValue: cand.value,
          change: "ADDED",
          verdict: "PASS",
          reason: "New observation present in candidate execution"
        });
      } else if (base && !cand) {
        // Removed observation
        removedCount++;
        failedCount++;
        items.push({
          id: diffId,
          domain,
          key,
          previousValue: base.value,
          currentValue: undefined,
          change: "REMOVED",
          verdict: "FAIL",
          reason: "Expected baseline observation missing from candidate execution"
        });
      } else if (base && cand) {
        // Both present: compare values
        const baseJson = JSON.stringify(base.value);
        const candJson = JSON.stringify(cand.value);

        if (baseJson === candJson) {
          unchangedCount++;
          passedCount++;
          items.push({
            id: diffId,
            domain,
            key,
            previousValue: base.value,
            currentValue: cand.value,
            change: "UNCHANGED",
            verdict: "PASS",
            reason: "Observation identical to approved baseline"
          });
        } else {
          changedCount++;
          failedCount++;
          items.push({
            id: diffId,
            domain,
            key,
            previousValue: base.value,
            currentValue: cand.value,
            change: "CHANGED",
            verdict: "FAIL",
            reason: `Observation divergence: expected ${baseJson}, received ${candJson}`
          });
        }
      }
    }

    return {
      fromSnapshotId: baseline.id,
      toSnapshotId: candidate.id,
      items,
      summary: {
        total: items.length,
        unchanged: unchangedCount,
        changed: changedCount,
        added: addedCount,
        removed: removedCount,
        incomparable: incomparableCount,
        passed: passedCount,
        failed: failedCount
      }
    };
  }
}
