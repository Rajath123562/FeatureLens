import { Workflow, RiskLevel } from "@featurelens/core";
import {
  ChangedFile,
  WorkflowEvidenceMap,
  ImpactAnalysisResult,
  ImpactEvaluationItem,
} from "./types.js";
import { StaticDependencyGraph } from "./static-graph.js";

const GLOBAL_TRIGGER_PATTERNS = [
  /^package\.json$/,
  /^package-lock\.json$/,
  /^pnpm-lock\.yaml$/,
  /^yarn\.lock$/,
  /^tsconfig(\..+)?\.json$/,
  /^featurelens\.config\.json$/,
  /^vite\.config\.[jt]s$/,
  /^migrations\//,
];

function isGlobalTrigger(filePath: string): boolean {
  return GLOBAL_TRIGGER_PATTERNS.some((pattern) => pattern.test(filePath));
}

export interface RiskClassifierOptions {
  changedFiles: ChangedFile[];
  workflows: Workflow[];
  evidenceMaps: Map<string, WorkflowEvidenceMap>; // workflowId -> evidence
  staticGraph?: StaticDependencyGraph;
}

/**
 * Evaluates impact of changed files against recorded workflows.
 * Strict Spec 07 and Spec 20 Normative Rules:
 * - GLOBAL: changes to package.json, lockfile, tsconfig, featurelens config -> selects all workflows.
 * - UNKNOWN: missing graph/evidence, unresolved dynamic imports, HMR stale sources -> fails open to selecting all.
 * - DIRECT: changed file was directly observed in the workflow's recorded runtime trace -> selects workflow.
 * - INDIRECT: changed file is transitively imported by an observed source in the workflow -> selects workflow.
 * - NO_KNOWN_IMPACT: unselected workflows are marked with NO_KNOWN_IMPACT and NOT_RUN (NEVER "Safe").
 */
export function classifyImpact(
  options: RiskClassifierOptions,
): ImpactAnalysisResult {
  const { changedFiles, workflows, evidenceMaps, staticGraph } = options;

  const evaluations: ImpactEvaluationItem[] = [];
  let isAllFallback = false;
  let fallbackReason: string | undefined;

  // 1. Check for GLOBAL changes (e.g. package.json, lockfiles, global config)
  const globalChangedFiles = changedFiles.filter((f) =>
    isGlobalTrigger(f.path),
  );
  if (globalChangedFiles.length > 0) {
    isAllFallback = true;
    fallbackReason = `Global dependency/config modified: ${globalChangedFiles.map((f) => f.path).join(", ")}`;
  }

  // 2. Evaluate each workflow
  for (const wf of workflows) {
    if (isAllFallback) {
      evaluations.push({
        workflow: wf,
        risk: "GLOBAL",
        selected: true,
        reason: fallbackReason || "Global fallback triggered",
        matchedFiles: globalChangedFiles.map((f) => f.path),
      });
      continue;
    }

    const evidence = evidenceMaps.get(wf.id);

    // If evidence is missing or flagged incomplete -> UNKNOWN -> fallback to select
    if (
      !evidence ||
      evidence.incomplete ||
      !evidence.observedFiles ||
      evidence.observedFiles.length === 0
    ) {
      evaluations.push({
        workflow: wf,
        risk: "UNKNOWN",
        selected: true,
        reason:
          evidence?.incompleteReason ||
          "Workflow has incomplete or missing runtime source mapping",
        matchedFiles: [],
      });
      continue;
    }

    const observedSet = new Set(
      evidence.observedFiles.map((p) => p.replace(/\\/g, "/")),
    );
    const matchedDirect: string[] = [];
    const matchedIndirect: string[] = [];
    let hasUnknownRisk = false;
    let unknownReason: string | undefined;

    for (const change of changedFiles) {
      const p = change.path;
      const oldP = change.oldPath;

      // Direct match
      if (observedSet.has(p) || (oldP && observedSet.has(oldP))) {
        matchedDirect.push(p);
        continue;
      }

      // Check static dependency graph for indirect/transitive impact
      if (staticGraph) {
        const importers = staticGraph.getTransitiveImporters(p);
        let foundIndirect = false;

        for (const imp of importers) {
          if (observedSet.has(imp)) {
            matchedIndirect.push(`${p} -> imported by observed ${imp}`);
            foundIndirect = true;
          }
        }

        // Check if changed file has unresolved dynamic imports
        const node = staticGraph.getNode(p);
        if (node?.hasDynamicImport && foundIndirect) {
          hasUnknownRisk = true;
          unknownReason = `Module ${p} contains unresolved dynamic imports affecting workflow`;
        }
      }
    }

    if (hasUnknownRisk) {
      evaluations.push({
        workflow: wf,
        risk: "UNKNOWN",
        selected: true,
        reason: unknownReason || "Unknown dependency boundary detected",
        matchedFiles: matchedDirect.concat(matchedIndirect),
      });
    } else if (matchedDirect.length > 0) {
      evaluations.push({
        workflow: wf,
        risk: "DIRECT",
        selected: true,
        reason: `Directly observed source file(s) modified: ${matchedDirect.join(", ")}`,
        matchedFiles: matchedDirect,
      });
    } else if (matchedIndirect.length > 0) {
      evaluations.push({
        workflow: wf,
        risk: "INDIRECT",
        selected: true,
        reason: `Transitive dependency modified: ${matchedIndirect.join(", ")}`,
        matchedFiles: matchedIndirect,
      });
    } else {
      // No known impact
      evaluations.push({
        workflow: wf,
        risk: "NO_KNOWN_IMPACT",
        selected: false,
        reason: "No observed or transitive source files modified",
        matchedFiles: [],
      });
    }
  }

  const selectedWorkflows = evaluations
    .filter((e) => e.selected)
    .map((e) => e.workflow);

  let directCount = 0;
  let indirectCount = 0;
  let globalCount = 0;
  let unknownCount = 0;
  let noImpactCount = 0;

  for (const e of evaluations) {
    if (e.risk === "DIRECT") directCount++;
    else if (e.risk === "INDIRECT") indirectCount++;
    else if (e.risk === "GLOBAL") globalCount++;
    else if (e.risk === "UNKNOWN") unknownCount++;
    else if (e.risk === "NO_KNOWN_IMPACT") noImpactCount++;
  }

  return {
    selectedWorkflows,
    evaluations,
    isAllFallback,
    fallbackReason,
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
