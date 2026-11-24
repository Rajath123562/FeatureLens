import { Workflow, RiskLevel } from "@featurelens/core";

export interface ChangedFile {
  path: string;
  status: "added" | "modified" | "deleted" | "renamed" | "untracked";
  oldPath?: string;
  staged?: boolean;
}

export interface GitDiffResult {
  projectRoot: string;
  baseRef?: string;
  headRef?: string;
  changedFiles: ChangedFile[];
  isDirty: boolean;
  untrackedCount: number;
}

export interface WorkflowEvidenceMap {
  workflowId: string;
  observedFiles: string[];
  staticImports?: string[];
  incomplete?: boolean;
  incompleteReason?: string;
}

export interface ImpactEvaluationItem {
  workflow: Workflow;
  risk: RiskLevel;
  selected: boolean;
  reason: string;
  matchedFiles: string[];
}

export interface ImpactAnalysisResult {
  selectedWorkflows: Workflow[];
  evaluations: ImpactEvaluationItem[];
  isAllFallback: boolean;
  fallbackReason?: string;
  summary: {
    totalWorkflows: number;
    selectedCount: number;
    directCount: number;
    indirectCount: number;
    globalCount: number;
    unknownCount: number;
    noImpactCount: number;
  };
}

export interface TamperViolation {
  type:
    | "WORKFLOW_DELETED"
    | "ASSERTION_MODIFIED"
    | "STEP_MODIFIED"
    | "FIXTURE_MODIFIED"
    | "HASH_MISMATCH"
    | "MANIFEST_TAMPERED";
  workflowId: string;
  details: string;
}

export interface TamperDetectionResult {
  intact: boolean;
  violations: TamperViolation[];
}
