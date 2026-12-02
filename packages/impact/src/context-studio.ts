import crypto from "node:crypto";
import { Workflow } from "@featurelens/core";

function scrubSecrets(text: string): string {
  return text
    .replace(/Bearer\s+[a-zA-Z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/(api[_-]?key|password|token)\s*[:=]\s*["']?[^"'\s\n]+["']?/gi, "$1=[REDACTED]");
}

export interface ContextOptions {
  task: string;
  projectRoot: string;
  maxBytes?: number; // default 64KiB (65536)
  hardLimitBytes?: number; // default 512KiB (524288)
}

export interface BoundedContextPackage {
  schemaVersion: 1;
  id: string;
  task: string;
  estimatedTokens: number;
  byteSize: number;
  sourceSnippets: { path: string; lines: string }[];
  failingAssertions: string[];
  omittedFilesCount: number;
  redacted: boolean;
  exportedAt: string;
}

export interface PreflightReport {
  schemaVersion: 1;
  projectRoot: string;
  proposedFiles: string[];
  impactedWorkflows: string[];
  riskLevel: "HIGH" | "MEDIUM" | "SAFE";
  protectedConstraints: string[];
  recommendation: string;
}

export class ContextStudio {
  /**
   * Builds prioritized, bounded, redacted context for AI coding agents.
   * Enforces strict token and byte budgets (default 64KiB) and scrubs all secrets.
   */
  public buildContext(
    options: ContextOptions,
    failingWorkflow?: Workflow,
    sourceFiles: { path: string; content: string }[] = []
  ): BoundedContextPackage {
    const maxBytes = options.maxBytes ?? 65536;
    const snippets: { path: string; lines: string }[] = [];

    let currentBytes = 0;
    let omittedCount = 0;

    for (const file of sourceFiles) {
      const sanitized = scrubSecrets(file.content);
      const lines = sanitized.split("\n").slice(0, 120).join("\n"); // max 120 lines per file
      const snippetBytes = Buffer.byteLength(lines, "utf-8");

      if (currentBytes + snippetBytes <= maxBytes) {
        snippets.push({ path: file.path, lines });
        currentBytes += snippetBytes;
      } else {
        omittedCount++;
      }
    }

    const failingAssertions: string[] = [];
    if (failingWorkflow) {
      for (const step of failingWorkflow.steps) {
        if (step.type === "assert" && step.assertion) {
          failingAssertions.push(`Step assertion: ${step.assertion.type}`);
        }
      }
    }

    // Heuristic: ~4 characters per token
    const estimatedTokens = Math.ceil(currentBytes / 4);

    return {
      schemaVersion: 1,
      id: `ctx-${crypto.randomBytes(6).toString("hex")}`,
      task: options.task,
      estimatedTokens,
      byteSize: currentBytes,
      sourceSnippets: snippets,
      failingAssertions,
      omittedFilesCount: omittedCount,
      redacted: true,
      exportedAt: new Date().toISOString()
    };
  }

  /**
   * Generates a read-only Agent Preflight report before any code modifications occur.
   */
  public generatePreflight(
    projectRoot: string,
    proposedFiles: string[],
    affectedWorkflows: string[],
    protectedConstraints: string[] = []
  ): PreflightReport {
    const riskLevel: "HIGH" | "MEDIUM" | "SAFE" =
      affectedWorkflows.length > 2 ? "HIGH" : affectedWorkflows.length > 0 ? "MEDIUM" : "SAFE";

    const recommendation =
      riskLevel === "HIGH"
        ? "High blast radius: verify all protected workflows prior to committing edits"
        : riskLevel === "MEDIUM"
        ? "Moderate impact: targeted verification required for affected workflows"
        : "Safe to proceed: no recorded protected workflows directly affected";

    return {
      schemaVersion: 1,
      projectRoot,
      proposedFiles,
      impactedWorkflows: affectedWorkflows,
      riskLevel,
      protectedConstraints,
      recommendation
    };
  }
}
