import path from "node:path";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { runDoctor } from "./commands/doctor.js";
import { runInit } from "./commands/init.js";
import { grantTrust, revokeTrust, checkTrustStatus } from "./commands/trust.js";
import { installBrowser } from "./commands/browser.js";
import { runDemoCommand } from "./commands/demo.js";
import { runV2CliCommand, V2_CLI_COMMANDS } from "./commands/v2-commands.js";
import { McpServer } from "@featurelens/mcp";
import {
  FeatureLensConfigSchema,
  FeatureLensConfig,
  Workflow,
  RunReport,
  computeCanonicalHash,
} from "@featurelens/core";
import {
  DatabaseManager,
  MigrationManager,
  FeatureRepository,
  ProjectRepository,
  WorkflowRepository,
  RunRepository,
  ArtifactStore,
  resolveProjectDbPath,
} from "@featurelens/storage";
import { LocalServer } from "@featurelens/local-server";
import {
  ChangeImpactRadar,
  StaticDependencyGraph,
  getGitChanges,
  detectBaselineTampering,
  WorkflowEvidenceMap,
} from "@featurelens/impact";
import { ReplayRunner } from "@featurelens/replay";
import {
  formatJsonReport,
  renderHtmlReport,
  renderMarkdownReport,
  renderFixPrompt,
  exportRunBundle,
} from "@featurelens/report";

export interface CliJsonEnvelope {
  schemaVersion: 1;
  command: string;
  status: "success" | "error" | "warning";
  exitCode: number;
  data?: unknown;
  warnings: string[];
  errors: Array<{ code: string; message: string; hint?: string }>;
  runId?: string;
}

export function parseCliArgs(argv: string[]): {
  command: string;
  subcommands: string[];
  flags: Record<string, string | boolean>;
} {
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      if (
        key === "json" ||
        key === "verbose" ||
        key === "no-color" ||
        key === "revoke" ||
        key === "yes" ||
        key === "force" ||
        key === "no-browser" ||
        key === "no-wait" ||
        key === "all" ||
        key === "ci"
      ) {
        flags[key] = true;
      } else if (i + 1 < argv.length && !argv[i + 1]!.startsWith("--")) {
        flags[key] = argv[++i]!;
      } else {
        flags[key] = true;
      }
    } else if (arg.startsWith("-")) {
      const key = arg.slice(1);
      flags[key] = true;
    } else {
      positional.push(arg);
    }
  }

  const command = positional[0] || "help";
  const subcommands = positional.slice(1);
  return { command, subcommands, flags };
}

function loadValidatedConfig(
  projectDir: string,
):
  | { ok: true; config: FeatureLensConfig }
  | { ok: false; code: string; message: string } {
  const configPath = path.join(projectDir, "featurelens.config.json");
  if (!fs.existsSync(configPath)) {
    return {
      ok: false,
      code: "CONFIG_NOT_FOUND",
      message:
        "featurelens.config.json not found. Run 'featurelens init' first.",
    };
  }
  try {
    const config = FeatureLensConfigSchema.parse(
      JSON.parse(fs.readFileSync(configPath, "utf8")),
    );
    return { ok: true, config };
  } catch {
    return {
      ok: false,
      code: "CONFIG_INVALID",
      message: "Invalid featurelens.config.json schema.",
    };
  }
}

function openUnifiedDb(projectDir: string): DatabaseManager {
  const dbPath = resolveProjectDbPath(projectDir);
  const db = new DatabaseManager({ path: dbPath });
  new MigrationManager(db).migrateToLatest();
  return db;
}

function buildRunReportFromDb(
  projectId: string,
  runId: string,
  db: DatabaseManager,
): RunReport | null {
  const runRepo = new RunRepository(db);
  const run =
    runId === "latest"
      ? (db
          .prepare(
            "SELECT * FROM runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1",
          )
          .get(projectId) as any)
      : runRepo.getRun(runId);

  if (!run) return null;

  const rawResults = db
    .prepare("SELECT * FROM results WHERE run_id = ?")
    .all(run.id) as any[];
  const results = rawResults.map((r) => {
    const stepRows = db
      .prepare(
        "SELECT * FROM step_results WHERE result_id = ? ORDER BY ordinal ASC",
      )
      .all(r.id) as any[];
    const wv = db
      .prepare("SELECT feature_id, version FROM workflow_versions WHERE id = ?")
      .get(r.workflow_version_id) as any;
    return {
      workflowId: r.workflow_version_id,
      featureId: wv?.feature_id || "unknown",
      version: wv?.version || 1,
      risk: r.risk as any,
      verdict: r.verdict as any,
      durationMs: r.duration_ms,
      reasons: JSON.parse(r.reason_json || "[]"),
      stepResults: stepRows.map((s) => ({
        ordinal: s.ordinal,
        verdict: s.verdict,
        durationMs: s.duration_ms,
        expected: s.sanitized_expected_json
          ? JSON.parse(s.sanitized_expected_json)
          : undefined,
        actual: s.sanitized_actual_json
          ? JSON.parse(s.sanitized_actual_json)
          : undefined,
        evidenceRefs: JSON.parse(s.evidence_refs_json || "[]"),
      })),
    };
  });

  return {
    schemaVersion: 1,
    runId: run.id,
    projectId: run.project_id,
    baseRef: run.base_ref || "HEAD",
    headFingerprint: run.head_fingerprint,
    scope: run.mode as any,
    integrity: run.integrity_status as any,
    verdict: run.status as any,
    startedAt: run.created_at,
    endedAt: run.ended_at || run.created_at,
    environment: {
      os: process.platform,
      node: process.version,
      arch: process.arch,
    },
    limitations: [],
    results,
  };
}

export async function runCli(argv: string[]): Promise<number> {
  const { command, subcommands, flags } = parseCliArgs(argv);
  const isJson = Boolean(flags.json);
  const projectDir = path.resolve((flags.project as string) || process.cwd());

  const envelope: CliJsonEnvelope = {
    schemaVersion: 1,
    command,
    status: "success",
    exitCode: 0,
    warnings: [],
    errors: [],
  };

  const outputResult = (data?: unknown) => {
    if (isJson) {
      envelope.data = data;
      console.log(JSON.stringify(envelope, null, 2));
    }
  };

  const outputError = (
    code: string,
    message: string,
    exitCode = 1,
    hint?: string,
  ) => {
    envelope.status = "error";
    envelope.exitCode = exitCode;
    envelope.errors.push({ code, message, hint });
    if (isJson) {
      console.log(JSON.stringify(envelope, null, 2));
    } else {
      console.error(`Error (${code}): ${message}`);
      if (hint) console.error(`Hint: ${hint}`);
    }
    return exitCode;
  };

  try {
    switch (command) {
      case "version":
      case "--version":
      case "-v": {
        if (isJson) outputResult({ version: "1.0.0" });
        else console.log("FeatureLens v1.0.0");
        return 0;
      }

      case "help":
      case "--help":
      case "-h": {
        if (isJson) {
          outputResult({
            commands: [
              "doctor",
              "init",
              "trust",
              "browser",
              "open",
              "demo",
              "mcp",
              "features",
              "check",
              "impact",
              "protect",
              "report",
              "export",
              "baseline",
              "data",
              "stop",
              ...V2_CLI_COMMANDS,
            ],
          });
        } else {
          console.log(`FeatureLens - Local Feature Verification & Regression Detection

Usage: featurelens <command> [options]

Commands:
  doctor                     Verify environment, prerequisites, ports, permissions
  init [--url <url>]         Detect stack and create featurelens.config.json
  trust [--revoke] [--yes]   Inspect, grant, or revoke trust for project execution
  browser install            Install official Playwright Chromium browser binary
  open [--no-browser]        Launch local workbench and controlled browser
  demo [--no-browser]        Boot bundled example shop with seeded regression in < 30s
  mcp [--project <dir>]      Start local JSON-RPC 2.0 MCP server over stdio
  features list|show <id>    Inspect recorded features and assertions
  impact [--base <ref>]      Analyze Git changes and predict affected workflows
  check [--all|--feature id] Replay protected workflows and verify regression status
  protect <id>               Promote validated workflow candidate to approved baseline
  baseline verify|list       Verify baseline integrity and history
  report <run-id>            Export human and machine-readable run reports
  export <run-id>            Export repair bundle and agent prompt
  data purge [--older-than]  Purge transient artifacts and test evidence
  stop                       Gracefully stop running controller and browser
`);
        }
        return 0;
      }

      case "doctor": {
        const result = await runDoctor(projectDir);
        if (isJson) {
          outputResult(result);
        } else {
          console.log("=== FeatureLens Doctor ===");
          for (const d of result.details) {
            console.log(`- ${d}`);
          }
          console.log(
            `\nPrerequisites met: ${result.prerequisitesMet ? "YES" : "NO"}`,
          );
        }
        return result.prerequisitesMet ? 0 : 3;
      }

      case "init": {
        const url = flags.url as string | undefined;
        const force = Boolean(flags.force);
        try {
          const res = runInit(projectDir, url, force);
          if (isJson) outputResult(res);
          else {
            console.log(`Created configuration: ${res.configPath}`);
            console.log(
              `Framework: ${res.config.instrumentation.frontend}, Backend: ${res.config.instrumentation.backend}`,
            );
          }
          return 0;
        } catch (err: any) {
          return outputError("INIT_ERROR", err.message, 2);
        }
      }

      case "trust": {
        const loaded = loadValidatedConfig(projectDir);
        if (!loaded.ok) return outputError(loaded.code, loaded.message, 2);
        const config = loaded.config;

        if (flags.revoke) {
          const revoked = revokeTrust(projectDir);
          if (isJson) outputResult({ revoked });
          else
            console.log(
              revoked
                ? "Trust revoked successfully."
                : "No trust record existed.",
            );
          return 0;
        }

        const trustStatus = checkTrustStatus(projectDir, config);
        if (flags.yes) {
          const record = grantTrust(projectDir, config, "cli");
          if (isJson) outputResult(record);
          else {
            console.log(`Trust granted for ${projectDir}`);
            console.log(`Fingerprint: ${record.configFingerprint}`);
          }
          return 0;
        }

        if (isJson) outputResult(trustStatus);
        else {
          console.log(`Project: ${projectDir}`);
          console.log(`Mode: ${config.app.mode}`);
          console.log(`Base URL: ${config.app.baseUrl}`);
          console.log(
            `Current status: ${trustStatus.isTrusted ? "TRUSTED" : "UNTRUSTED"}`,
          );
        }
        return 0;
      }

      case "browser": {
        const sub = subcommands[0];
        if (sub === "install") {
          try {
            if (!isJson)
              console.log("Installing Chromium browser via Playwright...");
            const res = await installBrowser();
            if (isJson) outputResult(res);
            else console.log("Chromium browser successfully installed.");
            return 0;
          } catch (err: any) {
            return outputError("BROWSER_INSTALL_ERROR", err.message, 3);
          }
        }
        return outputError(
          "UNKNOWN_SUBCOMMAND",
          `Unknown browser subcommand: ${sub}`,
          2,
        );
      }

      case "check": {
        const loaded = loadValidatedConfig(projectDir);
        if (!loaded.ok) return outputError(loaded.code, loaded.message, 2);
        const config = loaded.config;

        const trustStatus = checkTrustStatus(projectDir, config);
        if (!trustStatus.isTrusted) {
          return outputError(
            "UNTRUSTED_PROJECT",
            "Project is untrusted. Run 'featurelens trust --yes' first.",
            2,
          );
        }

        const db = openUnifiedDb(projectDir);
        const configHash = computeCanonicalHash(config);
        const proj = new ProjectRepository(db).createOrGet(
          projectDir,
          configHash,
        );
        const featRepo = new FeatureRepository(db);
        const wfRepo = new WorkflowRepository(db);
        const runRepo = new RunRepository(db);
        const features = featRepo.listByProject(proj.id);

        const protectedWorkflows: {
          featureId: string;
          versionId: string;
          version: number;
          wf: Workflow;
          hash: string;
        }[] = [];
        for (const f of features) {
          const latest = wfRepo.getLatestApprovedVersion(f.id);
          if (latest) {
            protectedWorkflows.push({
              featureId: f.id,
              versionId: latest.id,
              version: latest.version,
              wf: JSON.parse(latest.canonical_json) as Workflow,
              hash: latest.sha256,
            });
          }
        }

        const tamperCheck = detectBaselineTampering(
          protectedWorkflows.map((p) => p.wf),
          protectedWorkflows.map((p) => ({
            workflowId: p.wf.id,
            workflowHash: p.hash,
            workflowDefinition: p.wf,
          })),
        );

        if (!tamperCheck.intact) {
          db.close();
          return outputError(
            "BASELINE_TAMPERED",
            "Baseline integrity verification failed.",
            4,
          );
        }

        if (protectedWorkflows.length === 0) {
          db.close();
          if (isJson) {
            outputResult({
              status: "success",
              verdict: "PASSED",
              scope: flags.all ? "all" : "selected",
              summary: { total: 0, passed: 0, failed: 0 },
            });
          } else {
            console.log(
              `FeatureLens Check: PASSED. Verified 0 protected workflow(s). No regressions detected.`,
            );
          }
          return 0;
        }

        const run = runRepo.createRun({
          projectId: proj.id,
          baseRef: typeof flags.base === "string" ? flags.base : null,
          headFingerprint: configHash.slice(0, 12),
          mode: flags.all ? "all" : flags.feature ? "feature" : "selected",
          integrityStatus: "intact",
        });

        const runner = new ReplayRunner();
        let passed = 0;
        let failed = 0;
        let blocked = 0;
        try {
          for (const item of protectedWorkflows) {
            if (
              typeof flags.feature === "string" &&
              item.featureId !== flags.feature
            )
              continue;
            const resWf = await runner.runWorkflow(item.wf, {
              baseUrl: config.app.baseUrl,
              allowlistOrigins: config.app.allowedOrigins,
              stepTimeoutMs: config.replay.stepTimeoutMs,
              runTimeoutMs: config.replay.runTimeoutMs,
            });
            if (resWf.status === "PASS") passed++;
            else if (resWf.status === "BLOCKED") blocked++;
            else failed++;

            runRepo.recordResult(run.id, item.versionId, {
              workflowId: item.wf.id,
              featureId: item.featureId,
              version: item.version,
              risk: "DIRECT",
              verdict: resWf.status,
              durationMs: resWf.durationMs,
              reasons: [resWf.error || "Verified via CLI check"],
              stepResults: resWf.stepResults.map((s) => ({
                ordinal: s.ordinal,
                verdict:
                  s.status === "PASS"
                    ? "PASS"
                    : s.status === "FAIL"
                      ? "FAIL"
                      : s.status === "BLOCKED"
                        ? "BLOCKED"
                        : "NOT_RUN",
                durationMs: s.durationMs,
                expected: s.expected,
                actual: s.actual,
                evidenceRefs: [],
              })),
            });
          }
        } finally {
          await runner.close();
        }

        const verdict =
          blocked > 0
            ? "INCOMPLETE"
            : failed > 0
              ? "FAILED"
              : flags.all
                ? "PASSED_ALL"
                : "PASSED_SELECTED";
        runRepo.updateRunStatus(run.id, verdict);
        db.close();

        if (isJson) {
          outputResult({
            status: failed > 0 || blocked > 0 ? "error" : "success",
            runId: run.id,
            verdict,
            scope: flags.all ? "all" : "selected",
            summary: {
              total: passed + failed + blocked,
              passed,
              failed,
              blocked,
            },
          });
        } else {
          console.log(
            `FeatureLens Check: ${failed > 0 ? "FAILED" : blocked > 0 ? "BLOCKED" : "PASSED"}. Verified ${passed + failed + blocked} workflow(s) (${passed} passed, ${failed} failed, ${blocked} blocked).`,
          );
        }
        return failed > 0 ? 1 : blocked > 0 ? 3 : 0;
      }

      case "impact": {
        const baseRef = typeof flags.base === "string" ? flags.base : undefined;
        const gitDiff = await getGitChanges(projectDir, { baseRef });
        const staticGraph = new StaticDependencyGraph(projectDir);
        const radar = new ChangeImpactRadar({
          projectRoot: projectDir,
          staticGraph,
        });

        let workflowsWithEvidence: {
          workflow: Workflow;
          evidence: WorkflowEvidenceMap;
        }[] = [];
        const dbPath = resolveProjectDbPath(projectDir);
        if (fs.existsSync(dbPath)) {
          const db = openUnifiedDb(projectDir);
          const proj = new ProjectRepository(db).getByRoot(projectDir);
          if (proj) {
            const feats = new FeatureRepository(db).listByProject(proj.id);
            const wfRepo = new WorkflowRepository(db);
            for (const f of feats) {
              const latest = wfRepo.getLatestApprovedVersion(f.id);
              if (latest) {
                const wf = JSON.parse(latest.canonical_json) as Workflow;
                workflowsWithEvidence.push({
                  workflow: wf,
                  evidence: {
                    workflowId: wf.id,
                    observedFiles: [],
                    incomplete: true,
                    incompleteReason: "Static evaluation",
                  },
                });
              }
            }
          }
          db.close();
        }

        const analysis = radar.evaluateImpact(
          gitDiff.changedFiles,
          workflowsWithEvidence,
        );
        if (isJson) {
          outputResult({
            baseRef: gitDiff.baseRef || "HEAD",
            changedFiles: gitDiff.changedFiles,
            riskSummary:
              analysis.selectedWorkflows.length > 0
                ? "IMPACT_DETECTED"
                : "NO_MATCHING_CHANGES",
            affectedWorkflows: analysis.selectedWorkflows.map((w) => w.id),
            summary: analysis.summary,
          });
        } else {
          console.log(
            `Git Impact Analysis (${gitDiff.changedFiles.length} changed file(s)): ${analysis.selectedWorkflows.length} affected workflow(s).`,
          );
        }
        return 0;
      }

      case "features": {
        const sub = subcommands[0] || "list";
        const db = openUnifiedDb(projectDir);
        const proj = new ProjectRepository(db).getByRoot(projectDir);
        const featRepo = new FeatureRepository(db);
        if (sub === "show" && subcommands[1]) {
          const feat = featRepo.getById(subcommands[1]);
          const scopedFeat =
            feat && proj && feat.project_id === proj.id ? feat : null;
          const versions = scopedFeat
            ? new WorkflowRepository(db).listVersions(scopedFeat.id)
            : [];
          db.close();
          if (!scopedFeat)
            return outputError(
              "NOT_FOUND",
              `Feature '${subcommands[1]}' not found`,
              2,
            );
          if (isJson) outputResult({ feature: scopedFeat, versions });
          else
            console.log(
              `${scopedFeat.name} (${scopedFeat.id}) - ${versions.length} workflow version(s)`,
            );
          return 0;
        }
        const features = proj ? featRepo.listByProject(proj.id) : [];
        db.close();
        if (isJson) outputResult({ features });
        else console.log(`Found ${features.length} feature(s).`);
        return 0;
      }

      case "protect": {
        const id = subcommands[0];
        if (!id)
          return outputError(
            "MISSING_ARGUMENT",
            "Feature/workflow ID required for protect.",
            2,
          );
        const db = openUnifiedDb(projectDir);
        const proj = new ProjectRepository(db).getByRoot(projectDir);
        const feat = proj ? new FeatureRepository(db).getById(id) : null;
        if (!feat || !proj || feat.project_id !== proj.id) {
          db.close();
          return outputError(
            "NOT_FOUND",
            `Feature '${id}' not found in workspace`,
            2,
          );
        }
        const wfRepo = new WorkflowRepository(db);
        const versions = wfRepo.listVersions(id);
        const latest = versions[versions.length - 1];
        if (!latest) {
          db.close();
          return outputError(
            "NOT_FOUND",
            `No workflow version found for feature '${id}'`,
            2,
          );
        }
        const wf = JSON.parse(latest.canonical_json) as Workflow;
        if (!wf.steps.some((s) => s.type === "assert" || s.assertion)) {
          db.close();
          return outputError(
            "NO_ASSERTION",
            "Cannot protect workflow without at least one assertion.",
            2,
          );
        }
        const saved = wfRepo.saveVersion({
          featureId: id,
          version: latest.version + 1,
          status: "approved",
          workflow: wf,
          approvedAt: new Date().toISOString(),
          approvalReason: "Promoted via CLI protect",
        });
        db.close();
        if (isJson)
          outputResult({
            protected: true,
            id,
            version: saved.version,
            sha256: saved.sha256,
          });
        else
          console.log(
            `Workflow candidate ${id} promoted to protected baseline v${saved.version}.`,
          );
        return 0;
      }

      case "baseline": {
        const sub = subcommands[0] || "verify";
        const db = openUnifiedDb(projectDir);
        const proj = new ProjectRepository(db).getByRoot(projectDir);
        const features = proj
          ? new FeatureRepository(db).listByProject(proj.id)
          : [];
        const wfRepo = new WorkflowRepository(db);
        const mismatches: string[] = [];
        const verifiedIds: string[] = [];

        for (const f of features) {
          const latest = wfRepo.getLatestApprovedVersion(f.id);
          if (latest) {
            const actualHash = computeCanonicalHash(
              JSON.parse(latest.canonical_json),
            );
            if (actualHash !== latest.sha256) {
              mismatches.push(f.id);
            } else {
              verifiedIds.push(f.id);
            }
          }
        }
        db.close();

        if (mismatches.length > 0) {
          return outputError(
            "BASELINE_TAMPERED",
            `Baseline hash mismatch detected on: ${mismatches.join(", ")}`,
            4,
          );
        }
        if (isJson)
          outputResult({
            verified: true,
            sub,
            checkedCount: verifiedIds.length,
            featureIds: verifiedIds,
          });
        else
          console.log(
            `Baseline verification: ${verifiedIds.length} baseline(s) intact.`,
          );
        return 0;
      }

      case "report": {
        const runId = subcommands[0] || "latest";
        const db = openUnifiedDb(projectDir);
        const proj = new ProjectRepository(db).getByRoot(projectDir);
        const report = proj ? buildRunReportFromDb(proj.id, runId, db) : null;
        db.close();
        if (!report)
          return outputError("RUN_NOT_FOUND", `Run '${runId}' not found`, 2);

        const outDir = path.join(
          projectDir,
          ".featurelens",
          "reports",
          report.runId,
        );
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(
          path.join(outDir, "report.json"),
          formatJsonReport(report),
          "utf8",
        );
        fs.writeFileSync(
          path.join(outDir, "report.html"),
          renderHtmlReport(report),
          "utf8",
        );
        fs.writeFileSync(
          path.join(outDir, "report.md"),
          renderMarkdownReport(report),
          "utf8",
        );

        if (isJson)
          outputResult({ reportId: report.runId, generated: true, outDir });
        else
          console.log(`Reports generated for run ${report.runId} at ${outDir}`);
        return 0;
      }

      case "export": {
        const runId = subcommands[0] || "latest";
        const db = openUnifiedDb(projectDir);
        const proj = new ProjectRepository(db).getByRoot(projectDir);
        const report = proj ? buildRunReportFromDb(proj.id, runId, db) : null;
        db.close();
        if (!report)
          return outputError("RUN_NOT_FOUND", `Run '${runId}' not found`, 2);

        const exportDir = path.join(projectDir, ".featurelens", "exports");
        fs.mkdirSync(exportDir, { recursive: true });
        const zipDest = path.join(exportDir, `${report.runId}.zip`);
        await exportRunBundle(report, zipDest);
        fs.writeFileSync(
          path.join(exportDir, `FIX_PROMPT_${report.runId}.md`),
          renderFixPrompt(report),
          "utf8",
        );

        if (isJson)
          outputResult({ exportId: report.runId, exported: true, zipDest });
        else console.log(`Repair bundle and FIX_PROMPT exported to ${zipDest}`);
        return 0;
      }

      case "data": {
        const sub = subcommands[0];
        if (sub === "purge") {
          const artifactsDir = path.join(projectDir, ".featurelens/artifacts");
          const days =
            typeof flags["older-than"] === "string"
              ? parseInt(flags["older-than"], 10)
              : 0;
          const store = new ArtifactStore(artifactsDir);
          const summary = store.purgeOlderThan(isNaN(days) ? 0 : days, false);
          if (isJson) outputResult({ purged: true, ...summary });
          else
            console.log(
              `Purged ${summary.deletedCount} artifact(s) (${summary.freedBytes} bytes).`,
            );
          return 0;
        }
        return outputError(
          "UNKNOWN_SUBCOMMAND",
          `Unknown data subcommand: ${sub}`,
          2,
        );
      }

      case "open": {
        const noBrowser = Boolean(flags["no-browser"]);
        const noWait = Boolean(flags["no-wait"]);
        const portFlag =
          typeof flags["port"] === "string"
            ? parseInt(flags["port"], 10)
            : 4173;
        const flDir = path.join(projectDir, ".featurelens");
        fs.mkdirSync(flDir, { recursive: true });

        const loaded = loadValidatedConfig(projectDir);
        const config: FeatureLensConfig = loaded.ok
          ? loaded.config
          : {
              schemaVersion: 1,
              app: {
                baseUrl: "http://127.0.0.1:5173",
                mode: "attach",
                healthPath: "/",
                allowedOrigins: ["http://127.0.0.1:5173"],
              },
              instrumentation: {
                frontend: "vite",
                backend: "none",
                captureBodies: false,
              },
              replay: {
                stepTimeoutMs: 10000,
                runTimeoutMs: 120000,
                concurrency: 1,
                fixtureReset: null,
              },
              privacy: {
                retentionDays: 7,
                maxEvidenceMiB: 250,
                screenshots: "off",
                maskSelectors: [],
              },
            };

        const db = openUnifiedDb(projectDir);
        const artifactStore = new ArtifactStore(path.join(flDir, "artifacts"));

        const server = new LocalServer({
          projectDir,
          config,
          db,
          artifactStore,
          port: isNaN(portFlag) ? 4173 : portFlag,
        });

        const { port, url } = await server.start();
        const pidFile = path.join(flDir, "controller.pid");
        fs.writeFileSync(
          pidFile,
          JSON.stringify({
            pid: process.pid,
            port,
            startedAt: new Date().toISOString(),
          }),
          "utf8",
        );

        const cleanupPid = () => {
          try {
            if (fs.existsSync(pidFile)) fs.unlinkSync(pidFile);
          } catch {
            // ignore
          }
        };

        if (isJson || noWait) {
          outputResult({ opened: true, port, url });
          if (noWait) {
            cleanupPid();
            await server.stop();
            db.close();
          }
          return 0;
        }

        process.once("SIGINT", async () => {
          cleanupPid();
          await server.stop();
          db.close();
          process.exit(0);
        });

        console.log(`\n======================================================`);
        console.log(`   FeatureLens Workbench is running!`);
        console.log(`   URL: ${url}`);
        console.log(`======================================================\n`);
        console.log(`Press Ctrl+C to stop the server.\n`);

        if (!noBrowser) {
          const parsedOpen = new URL(url);
          if (
            parsedOpen.hostname === "127.0.0.1" ||
            parsedOpen.hostname === "localhost"
          ) {
            const safeUrl = parsedOpen.toString();
            const child =
              process.platform === "win32"
                ? spawn("rundll32", ["url.dll,FileProtocolHandler", safeUrl], {
                    shell: false,
                    detached: true,
                    stdio: "ignore",
                  })
                : process.platform === "darwin"
                  ? spawn("open", [safeUrl], {
                      shell: false,
                      detached: true,
                      stdio: "ignore",
                    })
                  : spawn("xdg-open", [safeUrl], {
                      shell: false,
                      detached: true,
                      stdio: "ignore",
                    });
            child.unref();
          }
        }

        await new Promise(() => {});
        return 0;
      }

      case "demo": {
        const portFlag =
          typeof flags["port"] === "string" ? parseInt(flags["port"], 10) : 0;
        const result = await runDemoCommand({
          port: isNaN(portFlag) ? 0 : portFlag,
          noBrowser: Boolean(flags["no-browser"]),
          noWait: Boolean(flags["no-wait"]),
          json: isJson,
          projectDir:
            typeof flags["project"] === "string" ? projectDir : undefined,
        });
        if (isJson) {
          outputResult(result);
        }
        return 0;
      }

      case "mcp": {
        const flDir = path.join(projectDir, ".featurelens");
        fs.mkdirSync(flDir, { recursive: true });
        const loaded = loadValidatedConfig(projectDir);
        const config = loaded.ok
          ? loaded.config
          : FeatureLensConfigSchema.parse({
              schemaVersion: 1,
              app: {
                mode: "attach",
                baseUrl: "http://127.0.0.1:5173",
                healthPath: "/",
                allowedOrigins: ["http://127.0.0.1:5173"],
              },
              instrumentation: {},
              replay: {},
              privacy: {},
            });
        const db = openUnifiedDb(projectDir);
        const trustState = checkTrustStatus(projectDir, config);
        const mcp = new McpServer({
          projectDir,
          db,
          isTrusted: trustState.isTrusted,
        });
        mcp.start();
        process.once("SIGINT", () => {
          mcp.stop();
          db.close();
          process.exit(0);
        });
        if (!Boolean(flags["no-wait"])) {
          await new Promise(() => {});
        } else {
          mcp.stop();
          db.close();
        }
        return 0;
      }

      case "stop": {
        const pidFile = path.join(projectDir, ".featurelens", "controller.pid");
        let stoppedPid: number | null = null;
        if (fs.existsSync(pidFile)) {
          try {
            const info = JSON.parse(fs.readFileSync(pidFile, "utf8"));
            if (typeof info.pid === "number" && info.pid !== process.pid) {
              process.kill(info.pid, "SIGTERM");
              stoppedPid = info.pid;
            }
          } catch {
            // process already stopped
          }
          try {
            fs.unlinkSync(pidFile);
          } catch {
            // ignore
          }
        }
        if (isJson) outputResult({ stopped: true, pid: stoppedPid });
        else
          console.log(
            stoppedPid
              ? `Stopped FeatureLens controller (PID ${stoppedPid}).`
              : "FeatureLens processes stopped.",
          );
        return 0;
      }

      default: {
        const v2Exit = await runV2CliCommand({
          command,
          subcommands,
          flags,
          projectDir,
          isJson,
          loadConfig: () => loadValidatedConfig(projectDir),
          openDb: () => openUnifiedDb(projectDir),
          outputResult,
          outputError,
        });
        if (v2Exit !== null) return v2Exit;
        return outputError(
          "UNKNOWN_COMMAND",
          `Unknown command: ${command}. Run 'featurelens --help'.`,
          2,
        );
      }
    }
  } catch (err: any) {
    return outputError("UNHANDLED_EXCEPTION", err.message, 3);
  }
}
