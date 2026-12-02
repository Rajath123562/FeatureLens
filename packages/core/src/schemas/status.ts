import { z } from "zod";

export const RiskLevelSchema = z.enum([
  "DIRECT",
  "INDIRECT",
  "GLOBAL",
  "UNKNOWN",
  "NO_KNOWN_IMPACT",
]);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const WorkflowVerdictSchema = z.enum([
  "PASS",
  "FAIL",
  "BLOCKED",
  "UNVERIFIED",
  "FLAKY",
  "NOT_RUN",
  "CANCELLED",
]);
export type WorkflowVerdict = z.infer<typeof WorkflowVerdictSchema>;

export const RunResultVerdictSchema = z.enum([
  "PASSED_SELECTED",
  "PASSED_ALL",
  "FAILED",
  "INCOMPLETE",
  "INTEGRITY_FAILED",
  "NO_MATCHING_CHANGES",
]);
export type RunResultVerdict = z.infer<typeof RunResultVerdictSchema>;

export const JobStateSchema = z.enum([
  "queued",
  "running",
  "completed",
  "failed",
  "blocked",
  "cancelled",
]);
export type JobState = z.infer<typeof JobStateSchema>;
