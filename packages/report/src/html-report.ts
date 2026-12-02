import { RunReport } from "@featurelens/core";
import { escapeHtml } from "./html-escape.js";

/**
 * Generates a self-contained, offline-ready HTML report with accessible styling.
 * Strictly escapes all target and runtime values (FL-23, FL-24).
 */
export function renderHtmlReport(report: RunReport): string {
  const verdictClass =
    report.verdict === "PASSED_ALL" || report.verdict === "PASSED_SELECTED"
      ? "pass"
      : report.verdict === "NO_MATCHING_CHANGES"
        ? "neutral"
        : "fail";

  const workflowRows = report.results
    .map((res) => {
      const vClass =
        res.verdict === "PASS"
          ? "pass"
          : res.verdict === "FAIL"
            ? "fail"
            : "neutral";
      const reasonsList = res.reasons
        .map((r) => `<li>${escapeHtml(r)}</li>`)
        .join("");

      const stepRows = res.stepResults
        .map((s) => {
          const stepClass =
            s.verdict === "PASS"
              ? "pass"
              : s.verdict === "FAIL"
                ? "fail"
                : "neutral";
          return `
            <tr>
              <td>${s.ordinal}</td>
              <td><span class="badge ${stepClass}">${escapeHtml(s.verdict)}</span></td>
              <td>${s.durationMs}ms</td>
              <td><code>${escapeHtml(JSON.stringify(s.expected ?? "-"))}</code></td>
              <td><code>${escapeHtml(JSON.stringify(s.actual ?? "-"))}</code></td>
            </tr>
          `;
        })
        .join("");

      return `
        <div class="workflow-card">
          <div class="workflow-header">
            <h3>${escapeHtml(res.workflowId)} <span class="badge ${vClass}">${escapeHtml(res.verdict)}</span></h3>
            <span class="meta">Risk: <strong>${escapeHtml(res.risk)}</strong> | Duration: ${res.durationMs}ms</span>
          </div>
          ${reasonsList ? `<ul class="reasons">${reasonsList}</ul>` : ""}
          <table class="steps-table">
            <thead>
              <tr><th>Step</th><th>Status</th><th>Duration</th><th>Expected</th><th>Actual</th></tr>
            </thead>
            <tbody>${stepRows}</tbody>
          </table>
        </div>
      `;
    })
    .join("");

  const limitations = report.limitations
    .map((l) => `<li>${escapeHtml(l)}</li>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FeatureLens Verification Report - ${escapeHtml(report.runId)}</title>
  <style>
    :root {
      --bg: #F7F8FA;
      --surface: #FFFFFF;
      --text: #17212E;
      --muted: #526174;
      --border: #D9DFE7;
      --accent: #1758B6;
      --pass: #176B48;
      --fail: #B42332;
      --warn: #855B0A;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #11161D;
        --surface: #171E27;
        --text: #E8EDF4;
        --muted: #A6B2C3;
        --border: #343E4B;
        --accent: #81ADFF;
        --pass: #7DD4A6;
        --fail: #FF9DA7;
        --warn: #F5C978;
      }
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      margin: 0;
      padding: 24px;
      line-height: 1.5;
    }
    .container { max-width: 960px; margin: 0 auto; }
    .header {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 20px 24px;
      margin-bottom: 24px;
    }
    h1, h2, h3 { margin: 0 0 8px 0; }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
    }
    .badge.pass { background: rgba(23, 107, 72, 0.15); color: var(--pass); }
    .badge.fail { background: rgba(180, 35, 50, 0.15); color: var(--fail); }
    .badge.neutral { background: rgba(82, 97, 116, 0.15); color: var(--muted); }
    .workflow-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 16px;
      margin-bottom: 16px;
    }
    .workflow-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 12px;
    }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
    th { color: var(--muted); font-weight: 600; }
    code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; }
    .limitations {
      background: rgba(133, 91, 10, 0.08);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 16px;
      font-size: 13px;
      margin-top: 24px;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>FeatureLens Verification Report</h1>
      <p>Run ID: <code>${escapeHtml(report.runId)}</code> | Verdict: <span class="badge ${verdictClass}">${escapeHtml(report.verdict)}</span></p>
      <p style="color: var(--muted); font-size: 13px;">
        Project: <strong>${escapeHtml(report.projectId)}</strong> | Scope: <strong>${escapeHtml(report.scope)}</strong> | Integrity: <strong>${escapeHtml(report.integrity)}</strong>
      </p>
    </div>

    <h2>Verified Workflows (${report.results.length})</h2>
    ${workflowRows}

    ${
      limitations
        ? `<div class="limitations">
             <h3>Evaluation Limitations & Boundaries</h3>
             <ul>${limitations}</ul>
           </div>`
        : ""
    }
  </div>
</body>
</html>`;
}
