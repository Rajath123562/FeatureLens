import {
  Workflow,
  Step,
  Locator,
  Assertion,
  WorkflowVerdict,
} from "@featurelens/core";

export interface StepExecutionResult {
  stepId: string;
  ordinal: number;
  type: string;
  status: "PASS" | "FAIL" | "BLOCKED" | "SKIPPED";
  durationMs: number;
  locatorUsed?: Locator;
  fallbackUsed?: boolean;
  expected?: unknown;
  actual?: unknown;
  error?: string;
}

export interface WorkflowExecutionResult {
  workflowId: string;
  workflowHash: string;
  status: WorkflowVerdict;
  durationMs: number;
  stepResults: StepExecutionResult[];
  error?: string;
  startedAt: string;
  completedAt: string;
}

export interface HermeticReplayConfig {
  harPath?: string;
  fixedIsoTime?: string;
  prngSeed?: number;
}

export interface ReplayOptions {
  baseUrl: string;
  allowlistOrigins?: string[];
  stepTimeoutMs?: number;
  runTimeoutMs?: number;
  variables?: Record<string, string>;
  headless?: boolean;
  onStepProgress?: (step: Step, index: number, total: number) => void;
  page?: any; // Playwright Page instance if reusing context
  hermetic?: HermeticReplayConfig;
}

export interface ApprovalRequest {
  workflow: Workflow;
  lastRunResult: WorkflowExecutionResult;
  reason: string;
  approvedBy: string;
  idempotencyKey?: string;
  sourceFingerprint?: string;
  configHash?: string;
}

export interface BaselineRecord {
  schemaVersion: 1;
  version: number;
  workflowId: string;
  workflowHash: string;
  sourceFingerprint: string;
  configHash: string;
  fixtureId: string;
  approvedAt: string;
  approvedBy: string;
  reason: string;
  workflowDefinition: Workflow;
  supersededBy?: number;
}
