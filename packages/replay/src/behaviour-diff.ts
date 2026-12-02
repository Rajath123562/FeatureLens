import crypto from "node:crypto";
import { canonicalJsonStringify } from "@featurelens/core";

export type DiffDomain =
  "DOM" | "VISUAL" | "NETWORK" | "DATABASE" | "PERFORMANCE" | "ACCESSIBILITY";
export type ChangeClassification =
  "ADDED" | "REMOVED" | "CHANGED" | "UNCHANGED" | "UNKNOWN" | "INCOMPARABLE";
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
  fixtureHash?: string;
  environmentHash?: string;
  viewport?: { width: number; height: number };
  locale?: string;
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
  comparable: boolean;
  incomparableReason?: string;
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
  public static readonly COMPARATOR_VERSION = "2.1.0-multidomain";

  private checkComparability(
    baseline: BehaviourSnapshot,
    candidate: BehaviourSnapshot,
  ): string | null {
    if (baseline.workflowId !== candidate.workflowId) {
      return `Workflow mismatch: ${baseline.workflowId} vs ${candidate.workflowId}`;
    }
    if (
      baseline.fixtureHash &&
      candidate.fixtureHash &&
      baseline.fixtureHash !== candidate.fixtureHash
    ) {
      return `Fixture hash mismatch: ${baseline.fixtureHash} vs ${candidate.fixtureHash}`;
    }
    if (
      baseline.viewport &&
      candidate.viewport &&
      (baseline.viewport.width !== candidate.viewport.width ||
        baseline.viewport.height !== candidate.viewport.height)
    ) {
      return `Viewport mismatch: ${baseline.viewport.width}x${baseline.viewport.height} vs ${candidate.viewport.width}x${candidate.viewport.height}`;
    }
    if (
      baseline.locale &&
      candidate.locale &&
      baseline.locale !== candidate.locale
    ) {
      return `Locale mismatch: ${baseline.locale} vs ${candidate.locale}`;
    }
    return null;
  }

  public diff(
    baseline: BehaviourSnapshot,
    candidate: BehaviourSnapshot,
  ): BehaviourDiffResult {
    const incomparableReason = this.checkComparability(baseline, candidate);
    const items: DiffItem[] = [];

    if (incomparableReason) {
      const domain: DiffDomain = "DOM";
      items.push({
        id: `diff-${crypto.randomBytes(6).toString("hex")}`,
        domain,
        key: "snapshot-comparability",
        previousValue: {
          workflowId: baseline.workflowId,
          viewport: baseline.viewport,
          locale: baseline.locale,
        },
        currentValue: {
          workflowId: candidate.workflowId,
          viewport: candidate.viewport,
          locale: candidate.locale,
        },
        change: "INCOMPARABLE",
        verdict: "UNVERIFIED",
        reason: incomparableReason,
      });
      return {
        fromSnapshotId: baseline.id,
        toSnapshotId: candidate.id,
        comparable: false,
        incomparableReason,
        items,
        summary: {
          total: 1,
          unchanged: 0,
          changed: 0,
          added: 0,
          removed: 0,
          incomparable: 1,
          passed: 0,
          failed: 0,
        },
      };
    }

    const baseMap = new Map<string, BehaviourObservation>();
    for (const obs of baseline.observations) {
      baseMap.set(`${obs.domain}:${obs.key}`, obs);
    }

    const candMap = new Map<string, BehaviourObservation>();
    for (const obs of candidate.observations) {
      candMap.set(`${obs.domain}:${obs.key}`, obs);
    }

    const allKeys = Array.from(
      new Set([...baseMap.keys(), ...candMap.keys()]),
    ).sort();

    let unchangedCount = 0;
    let changedCount = 0;
    let addedCount = 0;
    let removedCount = 0;
    const incomparableCount = 0;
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
          reason: "New observation present in candidate execution",
        });
      } else if (base && !cand) {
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
          reason:
            "Expected baseline observation missing from candidate execution",
        });
      } else if (base && cand) {
        const baseJson = canonicalJsonStringify(base.value);
        const candJson = canonicalJsonStringify(cand.value);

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
            reason: "Observation identical to approved baseline",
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
            reason: `Observation divergence: expected ${baseJson}, received ${candJson}`,
          });
        }
      }
    }

    return {
      fromSnapshotId: baseline.id,
      toSnapshotId: candidate.id,
      comparable: true,
      items,
      summary: {
        total: items.length,
        unchanged: unchangedCount,
        changed: changedCount,
        added: addedCount,
        removed: removedCount,
        incomparable: incomparableCount,
        passed: passedCount,
        failed: failedCount,
      },
    };
  }
}
