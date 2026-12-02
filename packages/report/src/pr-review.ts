import { canonicalJsonStringify } from "@featurelens/core";

export interface PRFeatureSummaryInput {
  projectId: string;
  baseRef: string;
  headRef: string;
  changedFiles: string[];
  affectedFeatures: Array<{
    id: string;
    name: string;
    riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | "UNKNOWN";
    status: string;
    reasons: string[];
  }>;
  unverifiedEntries?: Array<{
    kind: string;
    name: string;
    filePath: string;
    line?: number;
  }>;
  diffReport?: {
    changed?: number;
    broken?: number;
    fixed?: number;
    unmapped?: number;
    overallRisk?: string;
    changes?: Array<{
      featureId?: string;
      featureName?: string;
      kind: string;
      summary: string;
      risk: string;
    }>;
  };
  contractsEvaluated?: Array<{
    contractId: string;
    status: string;
    decision: string;
    violations?: string[];
  }>;
  securityFindings?: SecurityRegressionFinding[];
}

export interface PRFeatureSummaryReport {
  schemaVersion: string;
  generatedAt: string;
  projectId: string;
  baseRef: string;
  headRef: string;
  changedFileCount: number;
  changedFiles: string[];
  riskSummary: {
    overallRisk: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | "UNKNOWN";
    affectedFeatureCount: number;
    brokenCount: number;
    changedCount: number;
    fixedCount: number;
    unverifiedCount: number;
    securityFindingCount: number;
  };
  affectedFeatures: PRFeatureSummaryInput["affectedFeatures"];
  unverifiedEntries: NonNullable<PRFeatureSummaryInput["unverifiedEntries"]>;
  contractDecisions: NonNullable<PRFeatureSummaryInput["contractsEvaluated"]>;
  securityFindings: SecurityRegressionFinding[];
  markdown: string;
}

export interface SecurityRegressionFinding {
  id: string;
  category:
    | "UNSAFE_EVAL"
    | "SHELL_EXECUTION"
    | "UNSANITIZED_HTML"
    | "SQL_INTERPOLATION"
    | "HARDCODED_SECRET"
    | "UNBOUNDED_PATH"
    | "OPEN_CORS_OR_AUTH_REMOVAL";
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  filePath: string;
  line: number;
  title: string;
  evidence: string;
  remediation: string;
}

export interface SecurityScanTarget {
  filePath: string;
  content: string;
  previousContent?: string;
}

function escapeMdCell(value: string): string {
  return String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .replace(/`/g, "'");
}

function higherRisk(
  a: PRFeatureSummaryReport["riskSummary"]["overallRisk"],
  b: PRFeatureSummaryReport["riskSummary"]["overallRisk"],
): PRFeatureSummaryReport["riskSummary"]["overallRisk"] {
  const rank: Record<
    PRFeatureSummaryReport["riskSummary"]["overallRisk"],
    number
  > = {
    LOW: 0,
    MEDIUM: 1,
    UNKNOWN: 2,
    HIGH: 3,
    CRITICAL: 4,
  };
  return rank[b] > rank[a] ? b : a;
}

/**
 * Generates structured machine-readable and Markdown pull-request / branch review
 * reports summarizing feature impact, behaviour diffs, unverified entrypoints,
 * change contracts, and security regressions (U-37).
 */
export class PRFeatureReviewEngine {
  generateReport(input: PRFeatureSummaryInput): PRFeatureSummaryReport {
    const securityFindings = [...(input.securityFindings ?? [])];
    const unverifiedEntries = [...(input.unverifiedEntries ?? [])];
    const contractDecisions = [...(input.contractsEvaluated ?? [])];
    const brokenCount = input.diffReport?.broken ?? 0;
    const changedCount = input.diffReport?.changed ?? 0;
    const fixedCount = input.diffReport?.fixed ?? 0;

    let overallRisk: PRFeatureSummaryReport["riskSummary"]["overallRisk"] =
      "LOW";
    for (const f of input.affectedFeatures) {
      overallRisk = higherRisk(overallRisk, f.riskLevel);
    }
    if (brokenCount > 0) {
      overallRisk = higherRisk(overallRisk, "HIGH");
    }
    for (const sf of securityFindings) {
      if (sf.severity === "CRITICAL")
        overallRisk = higherRisk(overallRisk, "CRITICAL");
      else if (sf.severity === "HIGH")
        overallRisk = higherRisk(overallRisk, "HIGH");
      else if (sf.severity === "MEDIUM")
        overallRisk = higherRisk(overallRisk, "MEDIUM");
    }
    for (const cd of contractDecisions) {
      if (
        cd.decision === "BLOCK" ||
        cd.decision === "FAIL" ||
        cd.decision === "VIOLATION"
      ) {
        overallRisk = higherRisk(overallRisk, "HIGH");
      }
    }

    const lines: string[] = [];
    lines.push(`# FeatureLens PR Feature Review`);
    lines.push("");
    lines.push(`- **Project:** \`${escapeMdCell(input.projectId)}\``);
    lines.push(
      `- **Diff:** \`${escapeMdCell(input.baseRef)}\` -> \`${escapeMdCell(input.headRef)}\``,
    );
    lines.push(`- **Overall Risk:** **${overallRisk}**`);
    lines.push(`- **Changed Files:** ${input.changedFiles.length}`);
    lines.push(
      `- **Behaviour Diff:** ${brokenCount} broken, ${changedCount} changed, ${fixedCount} fixed`,
    );
    lines.push(
      `- **Unverified Entrypoints:** ${unverifiedEntries.length} | **Security Findings:** ${securityFindings.length}`,
    );
    lines.push("");

    lines.push(`## Affected Features (${input.affectedFeatures.length})`);
    lines.push("");
    if (input.affectedFeatures.length === 0) {
      lines.push(
        `No mapped features were directly impacted by the changed files.`,
      );
    } else {
      lines.push(`| Feature | Risk | Status | Reasons |`);
      lines.push(`| --- | --- | --- | --- |`);
      for (const feat of input.affectedFeatures) {
        lines.push(
          `| ${escapeMdCell(feat.name)} (\`${escapeMdCell(feat.id)}\`) | ${feat.riskLevel} | ${escapeMdCell(feat.status)} | ${escapeMdCell(feat.reasons.join("; "))} |`,
        );
      }
    }
    lines.push("");

    if (contractDecisions.length > 0) {
      lines.push(`## Change Contracts (${contractDecisions.length})`);
      lines.push("");
      lines.push(`| Contract | Status | Decision | Details |`);
      lines.push(`| --- | --- | --- | --- |`);
      for (const cd of contractDecisions) {
        lines.push(
          `| \`${escapeMdCell(cd.contractId)}\` | ${escapeMdCell(cd.status)} | ${escapeMdCell(cd.decision)} | ${escapeMdCell((cd.violations ?? []).join("; ") || "None")} |`,
        );
      }
      lines.push("");
    }

    if (unverifiedEntries.length > 0) {
      lines.push(`## Unverified Entrypoints (${unverifiedEntries.length})`);
      lines.push("");
      for (const entry of unverifiedEntries.slice(0, 50)) {
        const loc = entry.line ? `:${entry.line}` : "";
        lines.push(
          `- [${escapeMdCell(entry.kind)}] \`${escapeMdCell(entry.name)}\` at \`${escapeMdCell(entry.filePath)}${loc}\``,
        );
      }
      lines.push("");
    }

    if (securityFindings.length > 0) {
      lines.push(
        `## Security Regression Findings (${securityFindings.length})`,
      );
      lines.push("");
      lines.push(`| Severity | Category | Location | Issue | Remediation |`);
      lines.push(`| --- | --- | --- | --- | --- |`);
      for (const sf of securityFindings) {
        lines.push(
          `| ${sf.severity} | ${sf.category} | \`${escapeMdCell(sf.filePath)}:${sf.line}\` | ${escapeMdCell(sf.title)} | ${escapeMdCell(sf.remediation)} |`,
        );
      }
      lines.push("");
    }

    return {
      schemaVersion: "featurelens-pr-report/v1",
      generatedAt: new Date().toISOString(),
      projectId: input.projectId,
      baseRef: input.baseRef,
      headRef: input.headRef,
      changedFileCount: input.changedFiles.length,
      changedFiles: [...input.changedFiles].sort(),
      riskSummary: {
        overallRisk,
        affectedFeatureCount: input.affectedFeatures.length,
        brokenCount,
        changedCount,
        fixedCount,
        unverifiedCount: unverifiedEntries.length,
        securityFindingCount: securityFindings.length,
      },
      affectedFeatures: input.affectedFeatures,
      unverifiedEntries,
      contractDecisions,
      securityFindings,
      markdown: lines.join("\n"),
    };
  }

  serializeCanonical(report: PRFeatureSummaryReport): string {
    return canonicalJsonStringify(report);
  }
}

interface SecurityRule {
  category: SecurityRegressionFinding["category"];
  severity: SecurityRegressionFinding["severity"];
  pattern: RegExp;
  title: string;
  remediation: string;
}

const SECURITY_RULES: SecurityRule[] = [
  {
    category: "UNSAFE_EVAL",
    severity: "HIGH",
    pattern: /\b(?:eval|new\s+Function)\s*\(/,
    title: "Dynamic code execution via eval or new Function",
    remediation:
      "Remove dynamic code evaluation and use explicit parsing or safe dispatch maps.",
  },
  {
    category: "SHELL_EXECUTION",
    severity: "HIGH",
    pattern:
      /\b(?:child_process\.)?(?:exec|execSync)\s*\(\s*(?:`[^`]*\$\{|[^'"\n]+\+)/,
    title: "Potential command injection in shell execution call",
    remediation:
      "Use execFile/spawn with shell: false and an explicit argument array.",
  },
  {
    category: "UNSANITIZED_HTML",
    severity: "HIGH",
    pattern: /dangerouslySetInnerHTML\s*:|innerHTML\s*=\s*[^'"\n]/,
    title: "Unsanitized HTML injection sink detected",
    remediation:
      "Render escaped text or sanitize HTML through an audited allowlist sanitizer.",
  },
  {
    category: "SQL_INTERPOLATION",
    severity: "HIGH",
    pattern: /\.(?:query|execute|prepare|exec)\s*\(\s*`[^`]*\$\{[^}]+\}[^`]*`/,
    title: "String-interpolated SQL statement detected",
    remediation:
      "Use parameterized prepared statements with bound parameters instead of template interpolation.",
  },
  {
    category: "HARDCODED_SECRET",
    severity: "CRITICAL",
    pattern:
      /\b(?:api_key|secret_key|private_key|auth_token|password)\b\s*[:=]\s*['"][A-Za-z0-9_\/+=-]{16,}['"]/i,
    title: "Potential hardcoded secret literal",
    remediation:
      "Move credentials to environment variables or runtime secret storage outside source control.",
  },
  {
    category: "UNBOUNDED_PATH",
    severity: "MEDIUM",
    pattern:
      /\bpath\.(?:join|resolve)\s*\([^)]*(?:req\.(?:query|params|body)|input\.|userPath)/,
    title: "Unvalidated user input passed into filesystem path construction",
    remediation:
      "Enforce resolvePathInsideRoot() containment validation before filesystem access.",
  },
];

/**
 * Deterministic static & diff-aware scanner detecting newly introduced
 * security regressions across changed files without external network calls (U-38).
 */
export class SecurityRegressionScanner {
  scanFiles(targets: SecurityScanTarget[]): SecurityRegressionFinding[] {
    const findings: SecurityRegressionFinding[] = [];
    for (const target of targets) {
      const normalizedPath = target.filePath.replace(/\\/g, "/");
      // Skip test fixtures/specs to avoid false alarms on deliberate test payloads when scanning code
      if (
        normalizedPath.includes(".test.") ||
        normalizedPath.includes("/fixtures/")
      ) {
        continue;
      }
      const prevLines = new Set(
        (target.previousContent ?? "")
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean),
      );
      const lines = target.content.split(/\r?\n/);

      for (let i = 0; i < lines.length; i++) {
        const lineText = lines[i] ?? "";
        const trimmed = lineText.trim();
        if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*")) {
          continue;
        }
        // If previousContent was provided, flag regressions not identically present before
        if (target.previousContent !== undefined && prevLines.has(trimmed)) {
          continue;
        }
        for (const rule of SECURITY_RULES) {
          if (rule.pattern.test(lineText)) {
            findings.push({
              id: `sec_${normalizedPath}_${i + 1}_${rule.category}`,
              category: rule.category,
              severity: rule.severity,
              filePath: normalizedPath,
              line: i + 1,
              title: rule.title,
              evidence: trimmed.slice(0, 160),
              remediation: rule.remediation,
            });
          }
        }
      }

      if (target.previousContent !== undefined) {
        const hadAuthMiddleware =
          /\b(?:requireAuth|authenticate|verifyJwt|csrfProtection)\b/.test(
            target.previousContent,
          );
        const hasAuthMiddleware =
          /\b(?:requireAuth|authenticate|verifyJwt|csrfProtection)\b/.test(
            target.content,
          );
        if (hadAuthMiddleware && !hasAuthMiddleware) {
          findings.push({
            id: `sec_${normalizedPath}_auth_removal`,
            category: "OPEN_CORS_OR_AUTH_REMOVAL",
            severity: "CRITICAL",
            filePath: normalizedPath,
            line: 1,
            title: "Authentication/CSRF guard removed in modified module",
            evidence:
              "Previously referenced auth/CSRF middleware is absent in updated source",
            remediation:
              "Restore route authentication/CSRF enforcement or document an approved exception.",
          });
        }
      }
    }
    return findings.sort(
      (a, b) => a.filePath.localeCompare(b.filePath) || a.line - b.line,
    );
  }
}
