import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  FeatureLensConfig,
  Workflow,
  computeCanonicalHash,
  redactObject,
  resolvePathInsideRoot,
} from "@featurelens/core";
import {
  DatabaseManager,
  FeatureRepository,
  MemoryRepository,
  ProjectRepository,
  RunRepository,
  WorkflowRepository,
} from "@featurelens/storage";
import {
  BugTimeMachine,
  ChangeImpactRadar,
  ContextStudio,
  LivingArchitectureGraph,
  RepairArena,
  RootCauseAssistant,
  StaticDependencyGraph,
  WatchEngine,
  getGitChanges,
  validatePatchSecurity,
} from "@featurelens/impact";
import {
  BehaviourDiffEngine,
  BehaviourSnapshot,
  ChangeContractManager,
  FlakyTestAnalyzer,
  ReplayRunner,
  ScenarioSimulatorEngine,
} from "@featurelens/replay";
import {
  EvidencePassportManager,
  PRFeatureReviewEngine,
  SecurityRegressionScanner,
} from "@featurelens/report";
import { checkTrustStatus } from "./trust.js";

export const V2_CLI_COMMANDS = [
  "graph",
  "discover",
  "watch",
  "snapshot",
  "diff",
  "contract",
  "preflight",
  "diagnose",
  "history",
  "explore",
  "flaky",
  "context",
  "handover",
  "arena",
  "passport",
  "pr",
  "release",
] as const;

export interface V2CliContext {
  command: string;
  subcommands: string[];
  flags: Record<string, string | boolean>;
  projectDir: string;
  isJson: boolean;
  loadConfig: () =>
    | { ok: true; config: FeatureLensConfig }
    | { ok: false; code: string; message: string };
  openDb: () => DatabaseManager;
  outputResult: (data?: unknown) => void;
  outputError: (
    code: string,
    message: string,
    exitCode?: number,
    hint?: string,
  ) => number;
}

export async function runV2CliCommand(
  ctx: V2CliContext,
): Promise<number | null> {
  const {
    command,
    subcommands,
    flags,
    projectDir,
    isJson,
    loadConfig,
    openDb,
    outputResult,
    outputError,
  } = ctx;

  switch (command) {
    case "graph": {
      const sub = subcommands[0] || "show";
      const db = openDb();
      try {
        const proj = new ProjectRepository(db).getByRoot(projectDir);
        const graph = new LivingArchitectureGraph(
          proj?.id || "workspace",
          projectDir,
        );
        const snapId = proj
          ? LivingArchitectureGraph.getLatestSnapshotId(db, proj.id)
          : null;
        if (snapId) graph.loadSnapshot(db, snapId);
        const sg = new StaticDependencyGraph(projectDir);
        const srcRoot = fs.existsSync(path.join(projectDir, "src"))
          ? "src"
          : ".";
        const files = fs.existsSync(path.join(projectDir, srcRoot))
          ? fs
              .readdirSync(path.join(projectDir, srcRoot), { recursive: true })
              .map((f) =>
                path.posix.join(srcRoot, String(f).replace(/\\/g, "/")),
              )
              .filter(
                (f) =>
                  /\.(tsx|ts|jsx|js)$/.test(f) && !f.includes("node_modules"),
              )
              .slice(0, 80)
          : [];
        for (const rel of files) {
          const mod = sg.addFile(rel);
          graph.addEntity("SOURCE_FILE", rel, {
            provenance: "STATIC",
            sourceFile: rel,
          });
          for (const imp of mod.imports) {
            graph.addRelation(
              { kind: "SOURCE_FILE", stableKey: rel },
              { kind: "SOURCE_FILE", stableKey: imp },
              "IMPORTS",
              "STATIC",
            );
          }
        }
        if (sub === "docs") {
          const markdown = graph.generateArchitectureDocs(
            typeof flags.revision === "string" ? flags.revision : "HEAD",
          );
          const outArg =
            typeof flags.out === "string"
              ? flags.out
              : ".featurelens/architecture.md";
          const safeOut = resolvePathInsideRoot(projectDir, outArg);
          fs.mkdirSync(path.dirname(safeOut), { recursive: true });
          fs.writeFileSync(safeOut, markdown, "utf8");
          if (isJson)
            outputResult({ outPath: safeOut, chars: markdown.length });
          else console.log(`Wrote architecture documentation to ${safeOut}`);
          return 0;
        }
        const entities = graph.getAllEntities();
        const relations = graph.getAllRelations();
        if (isJson) outputResult({ snapshotId: snapId, entities, relations });
        else
          console.log(
            `Graph loaded: ${entities.length} entity(s), ${relations.length} relation(s).`,
          );
        return 0;
      } finally {
        db.close();
      }
    }

    case "discover": {
      const db = openDb();
      try {
        const proj = new ProjectRepository(db).getByRoot(projectDir);
        const graph = new LivingArchitectureGraph(
          proj?.id || "workspace",
          projectDir,
        );
        const snapId = proj
          ? LivingArchitectureGraph.getLatestSnapshotId(db, proj.id)
          : null;
        if (snapId) graph.loadSnapshot(db, snapId);
        const verified = new Set<string>();
        if (proj) {
          const wfRepo = new WorkflowRepository(db);
          for (const f of new FeatureRepository(db).listByProject(proj.id)) {
            const latest = wfRepo.getLatestApprovedVersion(f.id);
            if (latest) {
              const wf = JSON.parse(latest.canonical_json) as Workflow;
              wf.steps.forEach((s) => {
                if (s.type === "goto" && s.value?.literal)
                  verified.add(s.value.literal);
              });
            }
          }
        }
        const candidates = graph.discoverCandidates(verified);
        if (isJson)
          outputResult({ candidatesCount: candidates.length, candidates });
        else
          console.log(
            `Discovered ${candidates.length} unverified candidate entrypoint(s).`,
          );
        return 0;
      } finally {
        db.close();
      }
    }

    case "watch": {
      const sub = subcommands[0] || "status";
      const engine = new WatchEngine({
        projectRoot: projectDir,
        debounceMs: 500,
      });
      if (sub === "pause") engine.pause();
      else if (sub === "resume") engine.resume();
      else if (flags.once || sub === "start") {
        engine.start();
        if (flags.once) engine.stop();
      }
      const state = engine.getState();
      engine.stop();
      if (isJson) outputResult({ sub, state, projectDir });
      else console.log(`Watch state (${sub}): ${state}`);
      return 0;
    }

    case "snapshot": {
      const sub = subcommands[0];
      if (sub !== "create")
        return outputError(
          "UNKNOWN_SUBCOMMAND",
          `Unknown snapshot subcommand: ${sub}`,
          2,
        );
      const runId = typeof flags.run === "string" ? flags.run : "";
      if (!runId)
        return outputError("MISSING_ARGUMENT", "--run <id> is required", 2);
      const db = openDb();
      try {
        const proj = new ProjectRepository(db).getByRoot(projectDir);
        const run = new RunRepository(db).getRun(runId);
        if (!run || !proj || run.project_id !== proj.id) {
          return outputError("RUN_NOT_FOUND", `Run '${runId}' not found`, 2);
        }
        const results = db
          .prepare("SELECT * FROM results WHERE run_id = ?")
          .all(run.id) as any[];
        const snapshot: BehaviourSnapshot = {
          schemaVersion: 1,
          id: `bsnap_${crypto.randomBytes(6).toString("hex")}`,
          workflowId: results[0]?.workflow_version_id || "workspace",
          revision: run.head_fingerprint || "HEAD",
          fixtureHash: "default",
          environmentHash: `${process.platform}:${process.arch}:${process.version}`,
          viewport: { width: 1280, height: 720 },
          locale: "en-US",
          observations: results.map((r, idx) => ({
            domain: "DOM" as const,
            key: `result:${idx}:${r.workflow_version_id}`,
            value: { verdict: r.verdict, reasons: r.reason_json },
          })),
          capturedAt: new Date().toISOString(),
        };
        const canonical = JSON.stringify(snapshot);
        const sha256 = crypto
          .createHash("sha256")
          .update(canonical)
          .digest("hex");
        db.prepare(
          `INSERT INTO behavior_snapshots (id, run_id, workflow_hash, fixture_hash, environment_hash, contract_hash, canonical_json, sha256, created_at)
           VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        ).run(
          snapshot.id,
          run.id,
          snapshot.revision,
          snapshot.fixtureHash || "default",
          snapshot.environmentHash || process.platform,
          canonical,
          sha256,
          snapshot.capturedAt,
        );
        if (isJson) outputResult({ snapshotId: snapshot.id, sha256 });
        else console.log(`Created behaviour snapshot ${snapshot.id}`);
        return 0;
      } finally {
        db.close();
      }
    }

    case "diff": {
      const fromId = typeof flags.from === "string" ? flags.from : "";
      const toId = typeof flags.to === "string" ? flags.to : "";
      if (!fromId || !toId)
        return outputError(
          "MISSING_ARGUMENT",
          "--from and --to snapshot IDs required",
          2,
        );
      const db = openDb();
      try {
        const proj = new ProjectRepository(db).getByRoot(projectDir);
        const baseRow = proj
          ? (db
              .prepare(
                "SELECT bs.* FROM behavior_snapshots bs JOIN runs r ON r.id = bs.run_id WHERE bs.id = ? AND r.project_id = ?",
              )
              .get(fromId, proj.id) as any)
          : null;
        const candRow = proj
          ? (db
              .prepare(
                "SELECT bs.* FROM behavior_snapshots bs JOIN runs r ON r.id = bs.run_id WHERE bs.id = ? AND r.project_id = ?",
              )
              .get(toId, proj.id) as any)
          : null;
        if (!baseRow || !candRow)
          return outputError(
            "NOT_FOUND",
            "One or both snapshots not found for project",
            2,
          );
        const diff = new BehaviourDiffEngine().diff(
          JSON.parse(baseRow.canonical_json),
          JSON.parse(candRow.canonical_json),
        );
        if (isJson) outputResult(diff);
        else
          console.log(
            `Behaviour diff comparable=${diff.comparable}, changed=${diff.summary.changed}, failed=${diff.summary.failed}, items=${diff.items.length}`,
          );
        return flags.ci && (!diff.comparable || diff.summary.failed > 0)
          ? 1
          : 0;
      } finally {
        db.close();
      }
    }

    case "contract": {
      const sub = subcommands[0] || "list";
      const db = openDb();
      try {
        const proj = new ProjectRepository(db).getByRoot(projectDir);
        if (!proj)
          return outputError(
            "PROJECT_NOT_FOUND",
            "Initialize workspace first",
            2,
          );

        if (sub === "list") {
          const rows = db
            .prepare(
              "SELECT c.id, c.name, cv.version, cv.status, cv.sha256 FROM contracts c LEFT JOIN contract_versions cv ON cv.contract_id = c.id WHERE c.project_id = ? ORDER BY c.created_at DESC, cv.version DESC",
            )
            .all(proj.id);
          if (isJson) outputResult({ contracts: rows });
          else console.log(`Found ${rows.length} contract record(s).`);
          return 0;
        }
        if (sub === "show") {
          const id = subcommands[1] || "";
          const rows = db
            .prepare(
              "SELECT cv.* FROM contract_versions cv JOIN contracts c ON c.id = cv.contract_id WHERE cv.contract_id = ? AND c.project_id = ? ORDER BY cv.version DESC",
            )
            .all(id, proj.id);
          if (rows.length === 0)
            return outputError("NOT_FOUND", `Contract '${id}' not found`, 2);
          if (isJson) outputResult({ contractId: id, versions: rows });
          else console.log(`Contract ${id}: ${rows.length} version(s).`);
          return 0;
        }
        if (sub === "draft") {
          const fileArg = typeof flags.file === "string" ? flags.file : "";
          if (!fileArg)
            return outputError(
              "MISSING_ARGUMENT",
              "--file <path> is required",
              2,
            );
          const abs = resolvePathInsideRoot(projectDir, fileArg);
          const raw = JSON.parse(fs.readFileSync(abs, "utf8"));
          const id = raw.id || `ctr-${crypto.randomBytes(6).toString("hex")}`;
          const draft = {
            schemaVersion: 1 as const,
            id,
            version: 1,
            baseRevision: String(raw.baseRevision || "HEAD"),
            task: String(raw.task || raw.name || "Contract Draft"),
            allowedChanges: Array.isArray(raw.allowedChanges)
              ? raw.allowedChanges
              : [],
            protected: Array.isArray(raw.protected) ? raw.protected : [],
            reason: String(raw.reason || "Drafted via CLI"),
            status: "DRAFT" as const,
          };
          const sha256 = ChangeContractManager.computeHash(draft);
          db.transaction(() => {
            db.prepare(
              "INSERT INTO contracts (id, project_id, name, created_at) VALUES (?, ?, ?, ?)",
            ).run(id, proj.id, draft.task, new Date().toISOString());
            db.prepare(
              "INSERT INTO contract_versions (id, contract_id, version, canonical_json, sha256, status, reason) VALUES (?, ?, 1, ?, ?, 'DRAFT', ?)",
            ).run(
              `ctrv-${crypto.randomBytes(6).toString("hex")}`,
              id,
              JSON.stringify(draft),
              sha256,
              draft.reason,
            );
          });
          if (isJson) outputResult({ id, sha256, status: "DRAFT" });
          else console.log(`Drafted contract ${id} (${sha256.slice(0, 12)})`);
          return 0;
        }
        if (sub === "approve" || sub === "revoke" || sub === "check") {
          const id = subcommands[1] || "";
          const latest = db
            .prepare(
              "SELECT cv.* FROM contract_versions cv JOIN contracts c ON c.id = cv.contract_id WHERE cv.contract_id = ? AND c.project_id = ? ORDER BY cv.version DESC LIMIT 1",
            )
            .get(id, proj.id) as any;
          if (!latest)
            return outputError("NOT_FOUND", `Contract '${id}' not found`, 2);
          if (sub === "check") {
            const evaluation = new ChangeContractManager().evaluateDiff(
              JSON.parse(latest.canonical_json),
              [],
            );
            if (isJson) outputResult({ contractId: id, evaluation });
            else console.log(`Contract check ${id}: ${evaluation.verdict}`);
            return evaluation.verdict === "PASS" ? 0 : 1;
          }
          if (sub === "approve") {
            const loaded = loadConfig();
            if (!loaded.ok) return outputError(loaded.code, loaded.message, 2);
            if (!checkTrustStatus(projectDir, loaded.config).isTrusted) {
              return outputError(
                "UNTRUSTED_PROJECT",
                "Project trust required before approving contracts.",
                2,
              );
            }
            if (latest.status === "REVOKED") {
              return outputError(
                "REVOKED_CONTRACT",
                "Revoked contract cannot be re-approved without a new draft.",
                2,
              );
            }
          }
          const reason = typeof flags.reason === "string" ? flags.reason : sub;
          const nextStatus = sub === "approve" ? "APPROVED" : "REVOKED";
          const updatedCanonical = JSON.stringify({
            ...JSON.parse(latest.canonical_json),
            status: nextStatus,
          });
          db.prepare(
            "UPDATE contract_versions SET status = ?, canonical_json = ?, approved_at = ?, reason = ?, actor = 'cli' WHERE id = ?",
          ).run(
            nextStatus,
            updatedCanonical,
            sub === "approve" ? new Date().toISOString() : latest.approved_at,
            reason,
            latest.id,
          );
          if (isJson)
            outputResult({ id, status: nextStatus, sha256: latest.sha256 });
          else console.log(`Contract ${id} -> ${nextStatus}`);
          return 0;
        }
        return outputError(
          "UNKNOWN_SUBCOMMAND",
          `Unknown contract subcommand: ${sub}`,
          2,
        );
      } finally {
        db.close();
      }
    }

    case "preflight": {
      const targetPaths = typeof flags.path === "string" ? [flags.path] : [];
      const report = new ContextStudio().generatePreflight(
        projectDir,
        targetPaths,
        [],
      );
      if (isJson) outputResult(report);
      else
        console.log(`Preflight generated for ${targetPaths.length} path(s).`);
      return 0;
    }

    case "diagnose": {
      const runId = typeof flags.run === "string" ? flags.run : "latest";
      const featureId =
        typeof flags.feature === "string" ? flags.feature : "workspace";
      const gitDiff = await getGitChanges(projectDir).catch(() => ({
        changedFiles: [],
      }));
      const diagnosis = new RootCauseAssistant().diagnose({
        workflowId: `${featureId}:${runId}`,
        changedFiles: gitDiff.changedFiles.map((f) => f.path),
      });
      if (isJson) outputResult(diagnosis);
      else
        console.log(
          `Diagnosis: ${diagnosis.rankedCandidates.length} candidate(s) (${diagnosis.classification}).`,
        );
      return 0;
    }

    case "history": {
      const sub = subcommands[0];
      if (sub !== "investigate")
        return outputError(
          "UNKNOWN_SUBCOMMAND",
          `Unknown history subcommand: ${sub}`,
          2,
        );
      const loaded = loadConfig();
      if (!loaded.ok) return outputError(loaded.code, loaded.message, 2);
      if (!checkTrustStatus(projectDir, loaded.config).isTrusted) {
        return outputError(
          "UNTRUSTED_PROJECT",
          "Project trust required for history investigation.",
          2,
        );
      }
      const goodRef = typeof flags.good === "string" ? flags.good : "HEAD~1";
      const badRef = typeof flags.bad === "string" ? flags.bad : "HEAD";
      const tm = new BugTimeMachine();
      const result = await tm.investigate({
        repoRoot: projectDir,
        goodRef,
        badRef,
        testCommitFn: async (wtDir) =>
          fs.existsSync(wtDir) ? "PASS" : "UNTESTABLE",
      });
      if (isJson) outputResult(result);
      else console.log(`History investigation status=${result.status}`);
      return 0;
    }

    case "explore": {
      const loaded = loadConfig();
      if (!loaded.ok) return outputError(loaded.code, loaded.message, 2);
      if (!checkTrustStatus(projectDir, loaded.config).isTrusted) {
        return outputError(
          "UNTRUSTED_PROJECT",
          "Project trust required for browser exploration.",
          2,
        );
      }
      const seed = typeof flags.seed === "string" ? Number(flags.seed) : 1;
      const scenario =
        typeof flags.scenario === "string" ? flags.scenario : "sim-keyboard";
      const sim = new ScenarioSimulatorEngine();
      const res = await sim.runMultiUserAndNetworkScenario({
        targetUrl: loaded.config.app.baseUrl,
        allowedOrigin:
          loaded.config.app.allowedOrigins[0] || loaded.config.app.baseUrl,
        seed: Number.isFinite(seed) ? seed : 1,
        simulateOfflineApi: scenario === "sim-offline" ? "/api/" : undefined,
      });
      if (isJson) outputResult(res);
      else
        console.log(
          `Explore (${scenario}): ${res.status} (${res.contextsLaunched} contexts)`,
        );
      return res.status === "PASS" ? 0 : res.status === "BLOCKED" ? 3 : 1;
    }

    case "flaky": {
      const loaded = loadConfig();
      if (!loaded.ok) return outputError(loaded.code, loaded.message, 2);
      if (!checkTrustStatus(projectDir, loaded.config).isTrusted) {
        return outputError(
          "UNTRUSTED_PROJECT",
          "Project trust required for flaky analysis.",
          2,
        );
      }
      const featureId = typeof flags.feature === "string" ? flags.feature : "";
      const attempts = Math.max(2, Math.min(10, Number(flags.attempts ?? 3)));
      const db = openDb();
      try {
        const proj = new ProjectRepository(db).getByRoot(projectDir);
        const feat =
          proj && featureId
            ? new FeatureRepository(db).getById(featureId)
            : null;
        const wfVer =
          feat && feat.project_id === proj?.id
            ? new WorkflowRepository(db).getLatestApprovedVersion(featureId)
            : null;
        if (!wfVer)
          return outputError(
            "NOT_FOUND",
            `Approved workflow for '${featureId}' not found`,
            2,
          );
        const wf = JSON.parse(wfVer.canonical_json) as Workflow;
        const runner = new ReplayRunner();
        try {
          const res = await new FlakyTestAnalyzer().analyze(
            featureId,
            attempts,
            async () => {
              const rw = await runner.runWorkflow(wf, {
                baseUrl: loaded.config.app.baseUrl,
                allowlistOrigins: loaded.config.app.allowedOrigins,
                stepTimeoutMs: loaded.config.replay.stepTimeoutMs,
                runTimeoutMs: loaded.config.replay.runTimeoutMs,
              });
              return {
                outcome:
                  rw.status === "PASS"
                    ? "PASS"
                    : rw.status === "BLOCKED"
                      ? "INFRA_ERROR"
                      : "FAIL",
                error: rw.error,
              };
            },
          );
          if (isJson) outputResult(res);
          else
            console.log(
              `Flaky analysis: ${res.classification} (${res.passCount}/${res.attempts.length} passed)`,
            );
          return res.releaseEligible ? 0 : 1;
        } finally {
          await runner.close();
        }
      } finally {
        db.close();
      }
    }

    case "context": {
      const maxBytes =
        typeof flags["max-bytes"] === "string"
          ? Number(flags["max-bytes"])
          : 32768;
      const bounded = new ContextStudio().buildContext(
        {
          task: "Export CLI repair context",
          projectRoot: projectDir,
          maxBytes: Number.isFinite(maxBytes) ? maxBytes : 32768,
        },
        undefined,
        [],
      );
      if (isJson) outputResult(bounded);
      else
        console.log(
          `Context built (${bounded.byteSize} bytes, omitted=${bounded.omittedFilesCount})`,
        );
      return 0;
    }

    case "handover": {
      const sub = subcommands[0] || "export";
      if (sub === "inspect") {
        const target = subcommands[1] || "";
        if (!target)
          return outputError(
            "MISSING_ARGUMENT",
            "Handover JSON path required",
            2,
          );
        const safe = resolvePathInsideRoot(projectDir, target);
        const parsed = redactObject(JSON.parse(fs.readFileSync(safe, "utf8")));
        if (isJson) outputResult({ inspectedOnly: true, handover: parsed });
        else
          console.log(
            `Inspected handover (${Object.keys(parsed || {}).length} fields, read-only).`,
          );
        return 0;
      }
      const db = openDb();
      try {
        const proj = new ProjectRepository(db).getByRoot(projectDir);
        const memories = proj
          ? new MemoryRepository(db).listEntries(proj.id)
          : [];
        const payload = redactObject({
          schemaVersion: 1,
          exportedAt: new Date().toISOString(),
          memories,
        });
        if (isJson) outputResult(payload);
        else
          console.log(
            `Exported handover with ${memories.length} memory entry(s).`,
          );
        return 0;
      } finally {
        db.close();
      }
    }

    case "arena": {
      const sub = subcommands[0];
      if (sub !== "compare")
        return outputError(
          "UNKNOWN_SUBCOMMAND",
          `Unknown arena subcommand: ${sub}`,
          2,
        );
      const patchPaths = [flags.patch, flags.patch2].filter(
        (p): p is string => typeof p === "string",
      );
      for (const pp of patchPaths) {
        const abs = resolvePathInsideRoot(projectDir, pp);
        const secError = validatePatchSecurity(fs.readFileSync(abs, "utf8"));
        if (secError) return outputError("UNSAFE_PATCH", secError, 2);
      }
      const arena = new RepairArena();
      const candidates = patchPaths.map((p, idx) => {
        const patchContent = fs.readFileSync(
          resolvePathInsideRoot(projectDir, p),
          "utf8",
        );
        return {
          id: `cand-${idx + 1}`,
          name: path.basename(p),
          patchContent,
          linesChanged: patchContent
            .split(/\r?\n/)
            .filter(
              (l) =>
                (l.startsWith("+") && !l.startsWith("+++")) ||
                (l.startsWith("-") && !l.startsWith("---")),
            ).length,
        };
      });
      const out = arena.evaluateCandidates(candidates, {});
      if (isJson) outputResult(out);
      else
        console.log(
          `Arena verdict=${out.verdict}, candidates=${candidates.length}`,
        );
      return 0;
    }

    case "passport": {
      const sub = subcommands[0];
      if (sub === "verify") {
        const target = subcommands[1] || "";
        if (!target)
          return outputError("MISSING_ARGUMENT", "Passport path required", 2);
        const safe = resolvePathInsideRoot(projectDir, target);
        const parsed = JSON.parse(fs.readFileSync(safe, "utf8"));
        const res = new EvidencePassportManager().verifyPassport(
          parsed,
          path.dirname(safe),
        );
        if (isJson) outputResult(res);
        else console.log(`Passport verify: valid=${res.valid}`);
        return res.valid ? 0 : 1;
      }
      if (sub === "create") {
        const runId = typeof flags.run === "string" ? flags.run : "";
        const db = openDb();
        try {
          const proj = new ProjectRepository(db).getByRoot(projectDir);
          const run = runId ? new RunRepository(db).getRun(runId) : null;
          if (!proj || !run || run.project_id !== proj.id) {
            return outputError("RUN_NOT_FOUND", `Run '${runId}' not found`, 2);
          }
          const passport = new EvidencePassportManager().createPassport({
            schemaVersion: 1,
            projectId: proj.id,
            sourceCommit: run.head_fingerprint,
            treeFingerprint: run.head_fingerprint,
            runId: run.id,
            status:
              run.status === "FAILED"
                ? "FAILED"
                : run.status.startsWith("PASSED")
                  ? "PASSED"
                  : "INCOMPLETE",
            verifierDigest: computeCanonicalHash(run),
            assertionResults: [],
            evidenceManifest: [],
          });
          if (isJson) outputResult(passport);
          else console.log(`Created passport ${passport.passportId}`);
          return 0;
        } finally {
          db.close();
        }
      }
      return outputError(
        "UNKNOWN_SUBCOMMAND",
        `Unknown passport subcommand: ${sub}`,
        2,
      );
    }

    case "pr": {
      const sub = subcommands[0];
      if (sub !== "report")
        return outputError(
          "UNKNOWN_SUBCOMMAND",
          `Unknown pr subcommand: ${sub}`,
          2,
        );
      const baseRef = typeof flags.base === "string" ? flags.base : "HEAD~1";
      const headRef = typeof flags.head === "string" ? flags.head : "HEAD";
      const diff = await getGitChanges(projectDir, { baseRef }).catch(() => ({
        changedFiles: [],
      }));
      const scanner = new SecurityRegressionScanner();
      const secFindings = scanner.scanFiles(
        diff.changedFiles
          .map((f) => {
            const abs = resolvePathInsideRoot(projectDir, f.path);
            return fs.existsSync(abs) && fs.statSync(abs).isFile()
              ? { filePath: f.path, content: fs.readFileSync(abs, "utf8") }
              : null;
          })
          .filter(
            (x): x is { filePath: string; content: string } => x !== null,
          ),
      );
      const report = new PRFeatureReviewEngine().generateReport({
        projectId: path.basename(projectDir),
        baseRef,
        headRef,
        changedFiles: diff.changedFiles.map((f) => f.path),
        affectedFeatures: [],
        securityFindings: secFindings,
      });
      if (isJson) outputResult(report);
      else console.log(report.markdown);
      return 0;
    }

    case "release": {
      const gatePath = path.join(
        projectDir,
        "release-evidence/graphite/GATE_RESULTS.json",
      );
      const exists = fs.existsSync(gatePath);
      const data = exists
        ? JSON.parse(fs.readFileSync(gatePath, "utf8"))
        : { valid: false, verdict: "NOT READY" };
      if (isJson) outputResult(data);
      else console.log(`Release gate verdict: ${data.verdict || "UNKNOWN"}`);
      return data.verdict === "READY" ? 0 : 1;
    }

    default:
      return null;
  }
}
