import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { runGitCommand } from "./git-diff.js";
import { assertSafeGitRef } from "./repair-arena.js";

export type TrialOutcome = "PASS" | "FAIL" | "UNTESTABLE" | "CANCELLED";

export interface BisectTrialRecord {
  commit: string;
  outcome: TrialOutcome;
  durationMs: number;
  reason?: string;
}

export interface TimeMachineResult {
  investigationId: string;
  goodRef: string;
  badRef: string;
  status: "FOUND_FIRST_BAD" | "INCONCLUSIVE" | "CANCELLED";
  firstBadCommit?: string;
  parentOfFirstBad?: string;
  trials: BisectTrialRecord[];
  reason: string;
}

/**
 * Bug Time Machine (U-22 / Spec 27): performs bounded isolated git-worktree
 * binary search between goodRef and badRef without modifying the primary checkout.
 */
export class BugTimeMachine {
  public async investigate(params: {
    repoRoot: string;
    goodRef: string;
    badRef: string;
    maxCommits?: number;
    signal?: AbortSignal;
    testCommitFn: (
      worktreeDir: string,
      commit: string,
    ) => Promise<TrialOutcome>;
  }): Promise<TimeMachineResult> {
    const investigationId = `tm-${crypto.randomBytes(6).toString("hex")}`;
    const maxCommits = Math.min(params.maxCommits ?? 20, 50);
    assertSafeGitRef(params.goodRef, "goodRef");
    assertSafeGitRef(params.badRef, "badRef");

    const revRes = await runGitCommand(
      [
        "rev-list",
        "--first-parent",
        "--reverse",
        `${params.goodRef}..${params.badRef}`,
        "--",
      ],
      params.repoRoot,
    );
    if (revRes.code !== 0) {
      return {
        investigationId,
        goodRef: params.goodRef,
        badRef: params.badRef,
        status: "INCONCLUSIVE",
        trials: [],
        reason: `Unable to enumerate commits between ${params.goodRef} and ${params.badRef}: ${revRes.stderr.trim()}`,
      };
    }

    const commits = revRes.stdout
      .toString("utf8")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, maxCommits);

    if (commits.length === 0) {
      return {
        investigationId,
        goodRef: params.goodRef,
        badRef: params.badRef,
        status: "INCONCLUSIVE",
        trials: [],
        reason: "Zero linear commits found between goodRef and badRef",
      };
    }

    const trials: BisectTrialRecord[] = [];
    let low = 0;
    let high = commits.length - 1;
    let firstBadIdx = -1;
    const untestableIndices = new Set<number>();

    const testWorktreeCommit = async (commit: string) => {
      const t0 = Date.now();
      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fl-tm-"));
      try {
        fs.chmodSync(tmpRoot, 0o700);
      } catch {
        // ignore
      }
      const wtDir = path.join(tmpRoot, "wt");

      let outcome: TrialOutcome = "UNTESTABLE";
      try {
        const wtRes = await runGitCommand(
          ["worktree", "add", "--detach", wtDir, commit],
          params.repoRoot,
        );
        if (wtRes.code === 0) {
          outcome = await params.testCommitFn(wtDir, commit);
        }
      } finally {
        await runGitCommand(
          ["worktree", "remove", "--force", wtDir],
          params.repoRoot,
        ).catch(() => {});
        try {
          if (fs.existsSync(tmpRoot))
            fs.rmSync(tmpRoot, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }

      trials.push({ commit, outcome, durationMs: Date.now() - t0 });
      return outcome;
    };

    const pickTestableIndex = (mid: number): number => {
      if (!untestableIndices.has(mid)) return mid;
      const span = Math.max(mid - low, high - mid);
      for (let d = 1; d <= span; d++) {
        if (mid + d <= high && !untestableIndices.has(mid + d)) return mid + d;
        if (mid - d >= low && !untestableIndices.has(mid - d)) return mid - d;
      }
      return -1;
    };

    while (low <= high) {
      if (params.signal?.aborted) {
        return {
          investigationId,
          goodRef: params.goodRef,
          badRef: params.badRef,
          status: "CANCELLED",
          trials,
          reason: "Investigation cancelled by caller signal",
        };
      }

      const mid = Math.floor((low + high) / 2);
      const targetIdx = pickTestableIndex(mid);
      if (targetIdx === -1) {
        if (firstBadIdx !== -1) break;
        return {
          investigationId,
          goodRef: params.goodRef,
          badRef: params.badRef,
          status: "INCONCLUSIVE",
          trials,
          reason: `All candidate commits in range [${low}..${high}] were untestable in isolated worktree`,
        };
      }

      const commit = commits[targetIdx]!;
      const outcome = await testWorktreeCommit(commit);

      if (outcome === "CANCELLED") {
        return {
          investigationId,
          goodRef: params.goodRef,
          badRef: params.badRef,
          status: "CANCELLED",
          trials,
          reason: "Trial aborted cleanly",
        };
      }
      if (outcome === "UNTESTABLE") {
        // Probe adjacent testable commits (mid+1, mid-1, ...) before declaring INCONCLUSIVE
        untestableIndices.add(targetIdx);
        continue;
      }
      if (outcome === "FAIL") {
        firstBadIdx = targetIdx;
        high = targetIdx - 1;
      } else {
        low = targetIdx + 1;
      }
    }

    if (firstBadIdx === -1) {
      return {
        investigationId,
        goodRef: params.goodRef,
        badRef: params.badRef,
        status: "INCONCLUSIVE",
        trials,
        reason: "No failing commit reproduced across evaluated range",
      };
    }

    const firstBadCommit = commits[firstBadIdx]!;
    const parentOfFirstBad =
      firstBadIdx > 0 ? commits[firstBadIdx - 1] : params.goodRef;

    return {
      investigationId,
      goodRef: params.goodRef,
      badRef: params.badRef,
      status: "FOUND_FIRST_BAD",
      firstBadCommit,
      parentOfFirstBad,
      trials,
      reason: `Pinpointed transition at ${firstBadCommit} after ${trials.length} isolated worktree trial(s)`,
    };
  }
}
