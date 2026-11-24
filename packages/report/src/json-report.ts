import { RunReport, RunReportSchema } from "@featurelens/core";

export function formatJsonReport(report: RunReport): string {
  const validated = RunReportSchema.parse(report);
  return JSON.stringify(validated, null, 2);
}
