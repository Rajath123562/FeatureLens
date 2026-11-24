import { Workflow, RiskLevel } from "@featurelens/core";
import { ChangedFile, WorkflowEvidenceMap, ImpactEvaluationItem, ImpactAnalysisResult } from "./types.js";
import { StaticDependencyGraph } from "./static-graph.js";

export interface RadarOptions {
  projectRoot: string;
  staticGraph?: StaticDependencyGraph;
}

export class ChangeImpactRadar {
  private staticGraph: StaticDependencyGraph;

  constructor(private options: RadarOptions) {
    this.staticGraph = options.staticGraph || new StaticDependencyGraph(options.projectRoot);
  }

  /**
   * Analyzes changed or proposed files against recorded workflow evidence maps.
   * Produces an explained, deterministic risk evaluation and smaller intelligent test selection.
   */
  public evaluateImpact(
    changedFiles: ChangedFile[],
    workflows: { workflow: Workflow; evidence: WorkflowEvidenceMap }[]
  ): ImpactAnalysisResult {
    const evaluations: ImpactEvaluationItem[] = [];
    const selectedWorkflows: Workflow[] = [];

    // Check if any global / build / lockfile files changed
    const globalPattern = /(package\.json|package-lock\.json|tsconfig\.json|vite\.config|featurelens\.config)/i;
    const hasGlobalChange = changedFiles.some((f) => globalPattern.test(f.path));

    let directCount = 0;
    let indirectCount = 0;
    let globalCount = 0;
    let unknownCount = 0;
    let noImpactCount = 0;

    const changedPaths = new Set(changedFiles.map((f) => f.path.replace(/\\/g, "/")));

    for (const { workflow, evidence } of workflows) {
      if (hasGlobalChange) {
        globalCount++;
        selectedWorkflows.push(workflow);
        evaluations.push({
          workflow,
          risk: "GLOBAL",
          selected: true,
          reason: "Global build configuration or package dependencies modified; conservative full replay required",
          matchedFiles: Array.from(changedPaths).filter((p) => globalPattern.test(p))
        });
        continue;
      }

      // 1. Direct file matches
      const observedNorm = evidence.observedFiles.map((f) => f.replace(/\\/g, "/"));
      const directMatches = observedNorm.filter((f) => changedPaths.has(f));

      if (directMatches.length > 0) {
        directCount++;
        selectedWorkflows.push(workflow);
        evaluations.push({
          workflow,
          risk: "DIRECT",
          selected: true,
          reason: `Direct modification to observed execution files: ${directMatches.join(", ")}`,
          matchedFiles: directMatches
        });
        continue;
      }

      // 2. Transitive / static import matches via reverse dependency graph
      let transitiveMatches: string[] = [];
      for (const changedPath of changedPaths) {
        for (const observedFile of observedNorm) {
          if (this.staticGraph.isImportedBy(changedPath, observedFile)) {
            transitiveMatches.push(`${changedPath} -> ${observedFile}`);
          }
        }
      }

      if (transitiveMatches.length > 0) {
        indirectCount++;
        selectedWorkflows.push(workflow);
        evaluations.push({
          workflow,
          risk: "INDIRECT",
          selected: true,
          reason: `Transitive dependency modified: ${transitiveMatches.join("; ")}`,
          matchedFiles: transitiveMatches
        });
        continue;
      }

      // 3. Incomplete evidence / unknown mapping -> conservative fallback
      if (evidence.incomplete) {
        unknownCount++;
        selectedWorkflows.push(workflow);
        evaluations.push({
          workflow,
          risk: "UNKNOWN",
          selected: true,
          reason: `Evidence incomplete: ${evidence.incompleteReason || "Missing full runtime trace"}`,
          matchedFiles: []
        });
        continue;
      }

      // 4. No impact detected
      noImpactCount++;
      evaluations.push({
        workflow,
        risk: "NO_KNOWN_IMPACT",
        selected: false,
        reason: "No direct or transitive relationship detected with modified paths",
        matchedFiles: []
      });
    }

    const isAllFallback = hasGlobalChange || (workflows.length > 0 && selectedWorkflows.length === workflows.length);

    return {
      selectedWorkflows,
      evaluations,
      isAllFallback,
      fallbackReason: hasGlobalChange ? "Global build/configuration changes detected" : undefined,
      summary: {
        totalWorkflows: workflows.length,
        selectedCount: selectedWorkflows.length,
        directCount,
        indirectCount,
        globalCount,
        unknownCount,
        noImpactCount
      }
    };
  }
}
