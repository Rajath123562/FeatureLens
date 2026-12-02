export interface FailureContext {
  workflowId: string;
  failingAssertion?: {
    type: string;
    expected: string;
    actual: string;
    stepIndex: number;
  };
  stackTrace?: string;
  observedDependencies?: string[];
  changedFiles?: string[];
  failingRoute?: string;
  cleanControlPassed?: boolean;
}

export interface DiagnosisCandidate {
  filePath: string;
  score: number;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  reasons: string[];
}

export interface DiagnosisResult {
  workflowId: string;
  algorithmVersion: string;
  rankedCandidates: DiagnosisCandidate[];
  summary: string;
}

export class RootCauseAssistant {
  public static readonly ALGORITHM_VERSION = "2.0.0-rule-ordering";

  /**
   * Evaluates failing execution evidence and produces a deterministic, explainable ranking
   * of suspect source files in strict adherence to Spec 27 scoring rules.
   */
  public diagnose(context: FailureContext): DiagnosisResult {
    const candidateScores = new Map<string, { score: number; reasons: string[] }>();

    const addScore = (file: string, delta: number, reason: string) => {
      const norm = file.replace(/\\/g, "/");
      if (!candidateScores.has(norm)) {
        candidateScores.set(norm, { score: 0, reasons: [] });
      }
      const entry = candidateScores.get(norm)!;
      entry.score += delta;
      entry.reasons.push(`${reason} (${delta > 0 ? "+" + delta : delta})`);
    };

    const changedSet = new Set((context.changedFiles || []).map((f) => f.replace(/\\/g, "/")));

    // Rule 1: Direct exception stack frame (+6)
    if (context.stackTrace) {
      const frameMatches = context.stackTrace.matchAll(/at\s+.*?\((.*?):(\d+):(\d+)\)/g);
      for (const match of frameMatches) {
        const file = match[1];
        if (file && !file.includes("node_modules") && !file.startsWith("node:")) {
          addScore(file, 6, "Direct exception stack frame in failure trace");
        }
      }
    }

    // Rule 2: Observed execution dependency touched by git change (+4)
    if (context.observedDependencies) {
      for (const dep of context.observedDependencies) {
        const norm = dep.replace(/\\/g, "/");
        if (changedSet.has(norm)) {
          addScore(norm, 4, "Observed execution dependency modified in change set");
        }
      }
    }

    // Rule 3: Directly failing API route / backend span (+3)
    if (context.failingRoute) {
      addScore(context.failingRoute, 3, "Directly failing API route / backend span");
    }

    // Rule 4: Overlapping changed source range / direct file changed (+3)
    for (const changed of changedSet) {
      addScore(changed, 3, "Modified source file in current commit/diff");
    }

    // Rule 5: Contradictory clean control passed (-3)
    if (context.cleanControlPassed) {
      for (const [file, entry] of candidateScores.entries()) {
        if (!changedSet.has(file)) {
          entry.score -= 3;
          entry.reasons.push("Contradictory clean control passed (-3)");
        }
      }
    }

    // Sort descending by score
    const rankedCandidates: DiagnosisCandidate[] = Array.from(candidateScores.entries())
      .map(([filePath, { score, reasons }]) => ({
        filePath,
        score,
        confidence: (score >= 7 ? "HIGH" : score >= 4 ? "MEDIUM" : "LOW") as "HIGH" | "MEDIUM" | "LOW",
        reasons
      }))
      .sort((a, b) => b.score - a.score);

    const topCandidate = rankedCandidates[0];
    const summary = topCandidate
      ? `Top suspect: ${topCandidate.filePath} (Score: ${topCandidate.score}, Confidence: ${topCandidate.confidence})`
      : "No clear source candidate identified from available failure evidence";

    return {
      workflowId: context.workflowId,
      algorithmVersion: RootCauseAssistant.ALGORITHM_VERSION,
      rankedCandidates,
      summary
    };
  }
}
