import { Workflow } from "@featurelens/core";
import {
  ChangedFile,
  WorkflowEvidenceMap,
  ImpactEvaluationItem,
  ImpactAnalysisResult,
} from "./types.js";
import { StaticDependencyGraph } from "./static-graph.js";

export interface RadarOptions {
  projectRoot: string;
  staticGraph?: StaticDependencyGraph;
}

export class ChangeImpactRadar {
  private staticGraph: StaticDependencyGraph;

  constructor(private options: RadarOptions) {
    this.staticGraph =
      options.staticGraph || new StaticDependencyGraph(options.projectRoot);
  }

  /**
   * Analyzes changed or proposed files against recorded workflow evidence maps.
   * Produces an explained, deterministic risk evaluation and conservative test selection.
   */
  public evaluateImpact(
    changedFiles: ChangedFile[],
    workflows: { workflow: Workflow; evidence: WorkflowEvidenceMap }[],
  ): ImpactAnalysisResult {
    const evaluations: ImpactEvaluationItem[] = [];
    const selectedWorkflows: Workflow[] = [];

    const globalPattern =
      /(?:^|\/)(?:package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb|tsconfig(?:\.[^/]+)?\.json|vite\.config\.[^/]+|featurelens\.config\.json|migrations\/)/i;
    const hasGlobalChange = changedFiles.some((f) =>
      globalPattern.test(f.path.replace(/\\/g, "/")),
    );

    let directCount = 0;
    let indirectCount = 0;
    let globalCount = 0;
    let unknownCount = 0;
    let noImpactCount = 0;

    const changedPaths = new Set<string>();
    for (const f of changedFiles) {
      changedPaths.add(f.path.replace(/\\/g, "/"));
      if (f.oldPath) {
        changedPaths.add(f.oldPath.replace(/\\/g, "/"));
      }
    }

    for (const { workflow, evidence } of workflows) {
      if (hasGlobalChange) {
        globalCount++;
        selectedWorkflows.push(workflow);
        evaluations.push({
          workflow,
          risk: "GLOBAL",
          selected: true,
          reason:
            "Global build configuration or package dependencies modified; conservative full replay required",
          matchedFiles: Array.from(changedPaths).filter((p) =>
            globalPattern.test(p),
          ),
        });
        continue;
      }

      const observedNorm = evidence.observedFiles.map((f) =>
        f.replace(/\\/g, "/"),
      );
      const directMatches = observedNorm.filter((f) => changedPaths.has(f));

      if (directMatches.length > 0) {
        directCount++;
        selectedWorkflows.push(workflow);
        evaluations.push({
          workflow,
          risk: "DIRECT",
          selected: true,
          reason: `Direct modification to observed execution files: ${directMatches.join(", ")}`,
          matchedFiles: directMatches,
        });
        continue;
      }

      const transitiveMatches: string[] = [];
      let hasUnknownDynamic = false;
      for (const observedFile of observedNorm) {
        const node = this.staticGraph.getNode(observedFile);
        if (node?.hasDynamicImport) {
          hasUnknownDynamic = true;
        }
        for (const changedPath of changedPaths) {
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
          matchedFiles: transitiveMatches,
        });
        continue;
      }

      if (
        evidence.incomplete ||
        observedNorm.length === 0 ||
        hasUnknownDynamic
      ) {
        unknownCount++;
        selectedWorkflows.push(workflow);
        const reason = evidence.incomplete
          ? `Evidence incomplete: ${evidence.incompleteReason || "Missing full runtime trace"}`
          : hasUnknownDynamic
            ? "Unresolvable dynamic import in observed module; conservative fallback selection"
            : "Zero observed source mappings recorded for workflow; conservative selection";
        evaluations.push({
          workflow,
          risk: "UNKNOWN",
          selected: true,
          reason,
          matchedFiles: [],
        });
        continue;
      }

      noImpactCount++;
      evaluations.push({
        workflow,
        risk: "NO_KNOWN_IMPACT",
        selected: false,
        reason:
          "No direct or transitive relationship detected with modified paths",
        matchedFiles: [],
      });
    }

    const isAllFallback =
      hasGlobalChange ||
      (unknownCount > 0 && selectedWorkflows.length === workflows.length);

    return {
      selectedWorkflows,
      evaluations,
      isAllFallback,
      fallbackReason: hasGlobalChange
        ? "Global build/configuration changes detected"
        : isAllFallback
          ? "Incomplete or dynamic mappings forced conservative full selection"
          : undefined,
      summary: {
        totalWorkflows: workflows.length,
        selectedCount: selectedWorkflows.length,
        directCount,
        indirectCount,
        globalCount,
        unknownCount,
        noImpactCount,
      },
    };
  }
}
