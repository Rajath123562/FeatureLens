import { RunReport } from "@featurelens/core";
import { escapePromptText } from "./html-escape.js";

export interface FixPromptOptions {
  sourceSnippets?: Record<string, string>; // path -> file content excerpt
}

/**
 * Generates FIX_PROMPT.md: Evidence-backed repair instructions for AI coding agents.
 * Strict Contract (FL-05, Spec 08):
 * - Reproducible steps and expected vs actual values.
 * - Relevant source files and lines identified by runtime coverage and AST impact.
 * - Explicit instruction forbidding weakening assertions or tampering with baseline test.
 * - Strictly escapes any target-derived content to prevent prompt injection.
 */
export function renderFixPrompt(
  report: RunReport,
  options: FixPromptOptions = {},
): string {
  const failingResults = report.results.filter((r) => r.verdict === "FAIL");

  if (failingResults.length === 0) {
    return `# FeatureLens Verification Notice\n\nAll verified workflows passed. No repair required.`;
  }

  const lines: string[] = [];

  lines.push(`# FeatureLens Bug Repair Task: Regression Detected`);
  lines.push(``);
  lines.push(
    `A regression was detected in project \`${report.projectId}\` during run \`${report.runId}\`.`,
  );
  lines.push(
    `Your objective is to fix the underlying implementation code so that all protected workflows pass.`,
  );
  lines.push(``);
  lines.push(`> [!IMPORTANT]`);
  lines.push(
    `> **STRICT CONSTRAINT**: You MUST fix the implementation code to meet the declared requirements.`,
  );
  lines.push(
    `> You are STRICTLY FORBIDDEN from tampering with tests: DO NOT weaken, remove, or modify the protected test assertions,`,
  );
  lines.push(`> altering baseline hashes, or approving a failing candidate.`);
  lines.push(``);

  lines.push(`## Regression Summary`);
  lines.push(``);

  for (const wf of failingResults) {
    lines.push(
      `### Workflow: \`${wf.workflowId}\` (Feature: \`${wf.featureId}\`)`,
    );
    lines.push(`- **Risk Classification**: ${wf.risk}`);
    lines.push(`- **Reasons**:`);
    for (const r of wf.reasons) {
      lines.push(`  - ${escapePromptText(r)}`);
    }

    const failedSteps = wf.stepResults.filter((s) => s.verdict === "FAIL");
    lines.push(`- **Failed Assertions**:`);
    for (const step of failedSteps) {
      lines.push(`  - Step **#${step.ordinal}**:`);
      lines.push(
        `    - Expected: \`${escapePromptText(JSON.stringify(step.expected))}\``,
      );
      lines.push(
        `    - Actual: \`${escapePromptText(JSON.stringify(step.actual))}\``,
      );
    }
    lines.push(``);
  }

  if (
    options.sourceSnippets &&
    Object.keys(options.sourceSnippets).length > 0
  ) {
    lines.push(`## Relevant Source Files & Context`);
    lines.push(``);
    for (const [filePath, snippet] of Object.entries(options.sourceSnippets)) {
      lines.push(`### \`${escapePromptText(filePath)}\``);
      lines.push("```typescript");
      lines.push(escapePromptText(snippet));
      lines.push("```");
      lines.push(``);
    }
  }

  lines.push(`## Verification Instructions`);
  lines.push(`1. Inspect the relevant files mapped to the failed workflow.`);
  lines.push(`2. Identify the root cause of the regression.`);
  lines.push(`3. Make the minimal necessary code change.`);
  lines.push(`4. Re-run verification using: \`featurelens check\`.`);
  lines.push(``);

  return lines.join("\n");
}
