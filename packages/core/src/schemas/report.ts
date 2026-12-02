import { z } from "zod";
import {
  RiskLevelSchema,
  WorkflowVerdictSchema,
  RunResultVerdictSchema,
} from "./status.js";
import { EvidenceRefSchema } from "./common.js";

export const StepResultSchema = z.object({
  ordinal: z.number().int().nonnegative(),
  verdict: WorkflowVerdictSchema,
  expected: z.unknown().optional(),
  actual: z.unknown().optional(),
  durationMs: z.number().int().nonnegative(),
  evidenceRefs: z.array(EvidenceRefSchema).default([]),
});
export type StepResult = z.infer<typeof StepResultSchema>;

export const WorkflowResultSchema = z.object({
  workflowId: z.string(),
  featureId: z.string(),
  version: z.number().int().positive(),
  risk: RiskLevelSchema,
  verdict: WorkflowVerdictSchema,
  reasons: z.array(z.string()),
  durationMs: z.number().int().nonnegative(),
  stepResults: z.array(StepResultSchema),
});
export type WorkflowResult = z.infer<typeof WorkflowResultSchema>;

export const RunReportSchema = z.object({
  schemaVersion: z.literal(1),
  runId: z.string().min(1),
  projectId: z.string().min(1),
  baseRef: z.string().nullable(),
  headFingerprint: z.string().min(1),
  scope: z.enum(["selected", "all", "feature"]),
  integrity: z.enum(["intact", "modified", "tampered", "unverified"]),
  verdict: RunResultVerdictSchema,
  results: z.array(WorkflowResultSchema),
  limitations: z.array(z.string()),
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime(),
  environment: z.object({
    os: z.string(),
    node: z.string(),
    arch: z.string(),
  }),
});
export type RunReport = z.infer<typeof RunReportSchema>;
