import { RunReport } from "@featurelens/core";
import { escapePromptText } from "./html-escape.js";

function escapeMdCell(value: unknown): string {
  return escapePromptText(value).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function renderMarkdownReport(report: RunReport): string {
  const lines: string[] = [];

  lines.push(`# FeatureLens Verification Report`);
  lines.push(``);
  lines.push(`- **Run ID**: \`${escapeMdCell(report.runId)}\``);
  lines.push(`- **Verdict**: **${escapeMdCell(report.verdict)}**`);
  lines.push(`- **Scope**: ${escapeMdCell(report.scope)}`);
  lines.push(`- **Integrity**: ${escapeMdCell(report.integrity)}`);
  lines.push(`- **Started At**: ${escapeMdCell(report.startedAt)}`);
  lines.push(`- **Ended At**: ${escapeMdCell(report.endedAt)}`);
  lines.push(
    `- **Environment**: ${escapeMdCell(report.environment.os)} (${escapeMdCell(report.environment.arch)}) / Node ${escapeMdCell(report.environment.node)}`,
  );
  lines.push(``);

  lines.push(`## Workflow Results`);
  lines.push(``);
  lines.push(`| Workflow | Risk | Verdict | Duration | Reason |`);
  lines.push(`|---|---|---|---|---|`);

  for (const res of report.results) {
    const reasonSummary = escapeMdCell(res.reasons.join("; ") || "-");
    lines.push(
      `| \`${escapeMdCell(res.workflowId)}\` | ${res.risk} | **${res.verdict}** | ${res.durationMs}ms | ${reasonSummary} |`,
    );
  }

  lines.push(``);

  if (report.limitations && report.limitations.length > 0) {
    lines.push(`### Scope Limitations & Disclaimers`);
    for (const lim of report.limitations) {
      lines.push(`- ${escapeMdCell(lim)}`);
    }
    lines.push(``);
  }

  return lines.join("\n");
}
