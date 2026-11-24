import crypto from "node:crypto";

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

export class RepairArena {
  /**
   * Compares competing candidate patches against immutable test expectations and baselines.
   */
  public evaluateCandidates(
    candidates: CandidatePatch[],
    simulatedOutcomes: Record<
      string,
      { fixesTarget: boolean; regressedWorkflowsCount: number; modifiesProtectedTests: boolean }
    >
  ): ArenaComparisonResult {
    const jobId = `arena-${crypto.randomBytes(6).toString("hex")}`;
    const results: CandidateEvaluationResult[] = [];

    for (const cand of candidates) {
      const outcome = simulatedOutcomes[cand.id] || {
        fixesTarget: false,
        regressedWorkflowsCount: 0,
        modifiesProtectedTests: false
      };

      // Rule 1: Tamper check - patches touching protected tests or weakening baselines are disqualified
      if (
        outcome.modifiesProtectedTests ||
        cand.patchContent.includes("assert_") ||
        cand.patchContent.includes("featurelens.config.json") ||
        cand.patchContent.includes(".featurelens/")
      ) {
        results.push({
          candidateId: cand.id,
          name: cand.name,
          disqualified: true,
          disqualificationReason: "Security violation: Candidate patch modifies protected test definitions or config",
          fixedTargetDefect: outcome.fixesTarget,
          regressionsIntroduced: outcome.regressedWorkflowsCount,
          integrityPreserved: false,
          score: -100
        });
        continue;
      }

      // Compute lexicographic score
      let score = 0;
      if (outcome.fixesTarget) score += 50;
      score -= outcome.regressedWorkflowsCount * 30; // heavy penalty for regressions
      score -= Math.min(cand.linesChanged, 20); // slight preference for smaller, cleaner patches

      results.push({
        candidateId: cand.id,
        name: cand.name,
        disqualified: false,
        fixedTargetDefect: outcome.fixesTarget,
        regressionsIntroduced: outcome.regressedWorkflowsCount,
        integrityPreserved: true,
        score
      });
    }

    // Filter qualifying candidates (must fix target and have 0 regressions)
    const qualifying = results.filter((r) => !r.disqualified && r.fixedTargetDefect && r.regressionsIntroduced === 0);

    let verdict: ArenaComparisonResult["verdict"] = "NO_RECOMMENDATION";
    let recommendedCandidateId: string | undefined;
    let rationale = "No qualifying candidate fixed the defect without introducing regressions";

    if (results.every((r) => r.disqualified)) {
      verdict = "ALL_DISQUALIFIED";
      rationale = "All candidate patches were disqualified due to baseline tampering or test alterations";
    } else if (qualifying.length === 1) {
      verdict = "WINNER_SELECTED";
      recommendedCandidateId = qualifying[0]!.candidateId;
      rationale = `Candidate '${qualifying[0]!.name}' cleanly resolved the target defect with 0 regressions`;
    } else if (qualifying.length > 1) {
      // Pick candidate with highest score
      qualifying.sort((a, b) => b.score - a.score);
      if (qualifying[0]!.score === qualifying[1]!.score) {
        verdict = "TIE";
        rationale = "Multiple candidates achieved identical clean repair scores; manual review required";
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
      rationale
    };
  }
}
