import { RunReport } from "@featurelens/core";

export function renderMarkdownReport(report: RunReport): string {
  const lines: string[] = [];

  lines.push(`# FeatureLens Verification Report`);
  lines.push(``);
  lines.push(`- **Run ID**: \`${report.runId}\``);
  lines.push(`- **Verdict**: **${report.verdict}**`);
  lines.push(`- **Scope**: ${report.scope}`);
  lines.push(`- **Integrity**: ${report.integrity}`);
  lines.push(`- **Started At**: ${report.startedAt}`);
  lines.push(`- **Ended At**: ${report.endedAt}`);
  lines.push(`- **Environment**: ${report.environment.os} (${report.environment.arch}) / Node ${report.environment.node}`);
  lines.push(``);

  lines.push(`## Workflow Results`);
  lines.push(``);
  lines.push(`| Workflow | Risk | Verdict | Duration | Reason |`);
  lines.push(`|---|---|---|---|---|`);

  for (const res of report.results) {
    const reasonSummary = res.reasons.join("; ") || "-";
    lines.push(`| \`${res.workflowId}\` | ${res.risk} | **${res.verdict}** | ${res.durationMs}ms | ${reasonSummary} |`);
  }

  lines.push(``);

  if (report.limitations && report.limitations.length > 0) {
    lines.push(`### Scope Limitations & Disclaimers`);
    for (const lim of report.limitations) {
      lines.push(`- ${lim}`);
    }
    lines.push(``);
  }

  return lines.join("\n");
}
