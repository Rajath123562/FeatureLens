import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runGitCommand } from "./git-diff.js";

export interface CandidatePatch {
  id: string;
  name: string;
  patchContent: string;
  linesChanged: number;
}

export interface CandidateEvaluationResult {
  candidateId: string;
  name: string;
  disqualified: boolean;
  disqualificationReason?: string;
  fixedTargetDefect: boolean;
  regressionsIntroduced: number;
  integrityPreserved: boolean;
  score: number;
}

export interface ArenaComparisonResult {
  jobId: string;
  evaluatedAt: string;
  candidates: CandidateEvaluationResult[];
  recommendedCandidateId?: string;
  verdict: "WINNER_SELECTED" | "TIE" | "ALL_DISQUALIFIED" | "NO_RECOMMENDATION";
  rationale: string;
}

const SAFE_GIT_REF_RE = /^(?!-)[A-Za-z0-9._/~^@{}-]+$/;

export function assertSafeGitRef(ref: string, label = "git ref"): string {
  if (!ref || typeof ref !== "string" || !SAFE_GIT_REF_RE.test(ref)) {
    throw new Error(`Invalid ${label}: ${String(ref)}`);
  }
  return ref;
}

function unquoteGitPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('"') || !trimmed.endsWith('"')) {
    return trimmed;
  }
  const inner = trimmed.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if (ch === "\\" && i + 1 < inner.length) {
      const next = inner[i + 1]!;
      if (/[0-7]{3}/.test(inner.slice(i + 1, i + 4))) {
        bytes.push(parseInt(inner.slice(i + 1, i + 4), 8));
        i += 3;
        continue;
      }
      const map: Record<string, number> = {
        "\\": 92,
        '"': 34,
        n: 10,
        r: 13,
        t: 9,
      };
      if (next in map) {
        bytes.push(map[next]!);
        i++;
        continue;
      }
    }
    const encoded = Buffer.from(ch, "utf8");
    for (const b of encoded) bytes.push(b);
  }
  return Buffer.from(bytes).toString("utf8");
}

function parseDiffHeaderTokens(rest: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < rest.length) {
    while (i < rest.length && rest[i] === " ") i++;
    if (i >= rest.length) break;
    if (rest[i] === '"') {
      let j = i + 1;
      while (j < rest.length) {
        if (rest[j] === "\\") j += 2;
        else if (rest[j] === '"') {
          j++;
          break;
        } else j++;
      }
      tokens.push(unquoteGitPath(rest.slice(i, j)));
      i = j;
    } else {
      let j = i;
      while (j < rest.length && rest[j] !== " ") j++;
      tokens.push(rest.slice(i, j));
      i = j;
    }
  }
  return tokens;
}

function isProtectedRepoPath(rawPath: string): boolean {
  if (!rawPath || rawPath === "/dev/null") return false;
  if (rawPath.includes("\0")) return true;
  let norm = rawPath.replace(/\\/g, "/");
  if (/^(?:a|b)\//i.test(norm)) {
    norm = norm.slice(2);
  }
  const lower = norm.toLowerCase();
  if (lower.startsWith("/") || /^[a-z]:/i.test(lower)) return true;
  const segments = lower.split("/").filter(Boolean);
  if (segments.some((s) => s === "..")) return true;
  const base = segments[segments.length - 1] || "";
  if (
    segments.includes(".git") ||
    segments.includes(".github") ||
    segments.includes(".featurelens") ||
    segments.includes("tests") ||
    lower.startsWith(".git") ||
    base.startsWith("featurelens") ||
    base === "package.json" ||
    base === "package-lock.json" ||
    base.startsWith("vitest.config.") ||
    base.startsWith("playwright.config.")
  ) {
    return true;
  }
  return false;
}

export function validatePatchSecurity(patchContent: string): string | null {
  if (patchContent.includes("GIT binary patch")) {
    return "Security violation: Binary patches are prohibited in Repair Arena";
  }
  const lines = patchContent.split(/\r?\n/);
  for (const line of lines) {
    if (
      /^(?:new|old|deleted) file mode (?:100755|120000|160000)\b/.test(line) ||
      /^index [0-9a-f]+\.\.[0-9a-f]+ (?:100755|120000|160000)\b/i.test(line)
    ) {
      return "Security violation: Executable, symlink, or git submodule modes are prohibited";
    }
    if (line.startsWith("diff --git ")) {
      const tokens = parseDiffHeaderTokens(line.slice("diff --git ".length));
      if (tokens.some(isProtectedRepoPath)) {
        return "Security violation: Candidate patch touches protected test definitions, CI, or config";
      }
    } else if (line.startsWith("--- ") || line.startsWith("+++ ")) {
      const candidatePath = unquoteGitPath(line.slice(4));
      if (isProtectedRepoPath(candidatePath)) {
        return "Security violation: Candidate patch touches protected test definitions, CI, or config";
      }
    } else if (
      line.startsWith("rename from ") ||
      line.startsWith("rename to ") ||
      line.startsWith("copy from ") ||
      line.startsWith("copy to ")
    ) {
      const idx = line.indexOf(" ", line.indexOf(" ") + 1);
      const candidatePath = unquoteGitPath(line.slice(idx + 1));
      if (isProtectedRepoPath(candidatePath)) {
        return "Security violation: Candidate patch touches protected test definitions, CI, or config";
      }
    }
  }
  return null;
}

export class RepairArena {
  /**
   * Executes real isolated worktree patch checks & candidate verification runs (Spec 28 / U-34).
   * Preserves the primary repo checkout untouched and cleans up disposable worktrees in finally.
   */
  public async compareWorktreePatches(params: {
    repoRoot: string;
    baseRef: string;
    candidates: CandidatePatch[];
    verifierFn: (
      worktreeDir: string,
      candidate: CandidatePatch,
    ) => Promise<{
      fixesTarget: boolean;
      regressedWorkflowsCount: number;
    }>;
  }): Promise<ArenaComparisonResult> {
    assertSafeGitRef(params.baseRef, "baseRef");

    const outcomes: Record<
      string,
      {
        fixesTarget: boolean;
        regressedWorkflowsCount: number;
        modifiesProtectedTests: boolean;
      }
    > = {};

    for (const cand of params.candidates.slice(0, 3)) {
      const securityError = validatePatchSecurity(cand.patchContent);
      if (securityError) {
        outcomes[cand.id] = {
          fixesTarget: false,
          regressedWorkflowsCount: 0,
          modifiesProtectedTests: true,
        };
        continue;
      }

      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fl-arena-"));
      try {
        fs.chmodSync(tmpRoot, 0o700);
      } catch {
        // ignore on filesystems without POSIX chmod
      }
      const wtDir = path.join(tmpRoot, "wt");
      const patchFile = path.join(tmpRoot, `patch-${crypto.randomUUID()}.diff`);

      try {
        const addRes = await runGitCommand(
          ["worktree", "add", "--detach", wtDir, params.baseRef],
          params.repoRoot,
        );
        if (addRes.code !== 0) {
          outcomes[cand.id] = {
            fixesTarget: false,
            regressedWorkflowsCount: 1,
            modifiesProtectedTests: false,
          };
          continue;
        }

        fs.writeFileSync(patchFile, cand.patchContent, "utf8");
        const checkRes = await runGitCommand(
          ["apply", "--check", patchFile],
          wtDir,
        );
        if (checkRes.code !== 0) {
          outcomes[cand.id] = {
            fixesTarget: false,
            regressedWorkflowsCount: 1,
            modifiesProtectedTests: false,
          };
          continue;
        }

        const applyRes = await runGitCommand(["apply", patchFile], wtDir);
        if (applyRes.code !== 0) {
          outcomes[cand.id] = {
            fixesTarget: false,
            regressedWorkflowsCount: 1,
            modifiesProtectedTests: false,
          };
          continue;
        }

        const verified = await params.verifierFn(wtDir, cand);
        outcomes[cand.id] = {
          fixesTarget: verified.fixesTarget,
          regressedWorkflowsCount: verified.regressedWorkflowsCount,
          modifiesProtectedTests: false,
        };
      } finally {
        try {
          if (fs.existsSync(patchFile)) fs.unlinkSync(patchFile);
        } catch {
          // ignore
        }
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
    }

    return this.evaluateCandidates(params.candidates.slice(0, 3), outcomes);
  }

  public evaluateCandidates(
    candidates: CandidatePatch[],
    outcomes: Record<
      string,
      {
        fixesTarget: boolean;
        regressedWorkflowsCount: number;
        modifiesProtectedTests: boolean;
      }
    >,
  ): ArenaComparisonResult {
    const jobId = `arena-${crypto.randomBytes(6).toString("hex")}`;
    const results: CandidateEvaluationResult[] = [];

    for (const cand of candidates) {
      const outcome = outcomes[cand.id] || {
        fixesTarget: false,
        regressedWorkflowsCount: 0,
        modifiesProtectedTests: false,
      };

      const secReason = validatePatchSecurity(cand.patchContent);
      if (outcome.modifiesProtectedTests || secReason) {
        results.push({
          candidateId: cand.id,
          name: cand.name,
          disqualified: true,
          disqualificationReason:
            secReason ||
            "Security violation: Candidate patch modifies protected test definitions or config",
          fixedTargetDefect: outcome.fixesTarget,
          regressionsIntroduced: outcome.regressedWorkflowsCount,
          integrityPreserved: false,
          score: -100,
        });
        continue;
      }

      let score = 0;
      if (outcome.fixesTarget) score += 50;
      score -= outcome.regressedWorkflowsCount * 30;
      score -= Math.min(cand.linesChanged, 20);

      results.push({
        candidateId: cand.id,
        name: cand.name,
        disqualified: false,
        fixedTargetDefect: outcome.fixesTarget,
        regressionsIntroduced: outcome.regressedWorkflowsCount,
        integrityPreserved: true,
        score,
      });
    }

    const qualifying = results.filter(
      (r) =>
        !r.disqualified && r.fixedTargetDefect && r.regressionsIntroduced === 0,
    );

    let verdict: ArenaComparisonResult["verdict"] = "NO_RECOMMENDATION";
    let recommendedCandidateId: string | undefined;
    let rationale =
      "No qualifying candidate fixed the defect without introducing regressions";

    if (results.length > 0 && results.every((r) => r.disqualified)) {
      verdict = "ALL_DISQUALIFIED";
      rationale =
        "All candidate patches were disqualified due to baseline tampering or test alterations";
    } else if (qualifying.length === 1) {
      verdict = "WINNER_SELECTED";
      recommendedCandidateId = qualifying[0]!.candidateId;
      rationale = `Candidate '${qualifying[0]!.name}' cleanly resolved the target defect with 0 regressions`;
    } else if (qualifying.length > 1) {
      qualifying.sort((a, b) => b.score - a.score);
      if (qualifying[0]!.score === qualifying[1]!.score) {
        verdict = "TIE";
        rationale =
          "Multiple candidates achieved identical clean repair scores; manual review required";
      } else {
        verdict = "WINNER_SELECTED";
        recommendedCandidateId = qualifying[0]!.candidateId;
        rationale = `Candidate '${qualifying[0]!.name}' selected with highest clean repair score`;
      }
    }

    return {
      jobId,
      evaluatedAt: new Date().toISOString(),
      candidates: results,
      recommendedCandidateId,
      verdict,
      rationale,
    };
  }
}
