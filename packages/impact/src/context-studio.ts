import crypto from "node:crypto";
import { Workflow, isPathInsideRoot } from "@featurelens/core";

function scrubSecrets(text: string): string {
  return text
    .replace(/Bearer\s+[a-zA-Z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(
      /(api[_-]?key|password|secret|token|private[_-]?key)\s*[:=]\s*(?!["']?Bearer\s+\[REDACTED\])["']?[^"'\s\n]+["']?/gi,
      "$1=[REDACTED]",
    )
    .replace(
      /\b(AKIA|ASIA|ghp_|gho_|sk-|xox[baprs]-)[A-Za-z0-9_-]{8,}\b/g,
      "[REDACTED]",
    );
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
  projectRoot: string;
  task: string;
  estimatedTokens: number;
  byteSize: number;
  sourceSnippets: { path: string; lines: string }[];
  failingAssertions: string[];
  omittedFilesCount: number;
  omittedFiles: string[];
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
   * Enforces maxBytes capped by hardLimitBytes (512KiB), root containment, deduplication, and scrubbing.
   */
  public buildContext(
    options: ContextOptions,
    failingWorkflow?: Workflow,
    sourceFiles: { path: string; content: string; priority?: number }[] = [],
  ): BoundedContextPackage {
    const hardLimit = Math.min(options.hardLimitBytes ?? 524288, 524288);
    const maxBytes = Math.max(
      1,
      Math.min(options.maxBytes ?? 65536, hardLimit),
    );
    const snippets: { path: string; lines: string }[] = [];
    const seenHashes = new Set<string>();
    const omittedFiles: string[] = [];

    let currentBytes = 0;

    // Deterministic priority ranking: explicit priority DESC then path ASC
    const ordered = [...sourceFiles].sort((a, b) => {
      const pDiff = (b.priority ?? 0) - (a.priority ?? 0);
      return pDiff !== 0 ? pDiff : a.path.localeCompare(b.path);
    });

    for (const file of ordered) {
      if (!isPathInsideRoot(options.projectRoot, file.path)) {
        omittedFiles.push(file.path);
        continue;
      }

      const sanitized = scrubSecrets(file.content);
      const lines = sanitized.split("\n").slice(0, 120).join("\n");
      const contentHash = crypto
        .createHash("sha256")
        .update(lines)
        .digest("hex");
      if (seenHashes.has(contentHash)) {
        continue;
      }
      seenHashes.add(contentHash);

      const snippetBytes = Buffer.byteLength(lines, "utf-8");
      if (currentBytes + snippetBytes <= maxBytes) {
        snippets.push({ path: file.path, lines });
        currentBytes += snippetBytes;
      } else {
        omittedFiles.push(file.path);
      }
    }

    const failingAssertions: string[] = [];
    if (failingWorkflow) {
      for (const step of failingWorkflow.steps) {
        if (step.type === "assert" && step.assertion) {
          failingAssertions.push(
            `Step ${step.ordinal}: ${step.assertion.type} (expected=${JSON.stringify(step.assertion.expected)})`,
          );
        }
      }
    }

    const estimatedTokens = Math.ceil(currentBytes / 4);

    return {
      schemaVersion: 1,
      id: `ctx-${crypto.randomBytes(6).toString("hex")}`,
      projectRoot: options.projectRoot,
      task: scrubSecrets(options.task),
      estimatedTokens,
      byteSize: currentBytes,
      sourceSnippets: snippets,
      failingAssertions,
      omittedFilesCount: omittedFiles.length,
      omittedFiles,
      redacted: true,
      exportedAt: new Date().toISOString(),
    };
  }

  public generatePreflight(
    projectRoot: string,
    proposedFiles: string[],
    affectedWorkflows: string[],
    protectedConstraints: string[] = [],
  ): PreflightReport {
    const riskLevel: "HIGH" | "MEDIUM" | "SAFE" =
      affectedWorkflows.length > 2
        ? "HIGH"
        : affectedWorkflows.length > 0
          ? "MEDIUM"
          : "SAFE";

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
      recommendation,
    };
  }
}
