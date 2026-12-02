import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { executeRealArenaComparison } from "./v2-routes.js";
import {
  FeatureLensConfig,
  FeatureLensConfigSchema,
  Workflow,
  computeCanonicalHash,
  isPathInsideRoot,
} from "@featurelens/core";
import {
  DatabaseManager,
  ArtifactStore,
  ProjectRepository,
  FeatureRepository,
  WorkflowRepository,
  SessionRepository,
  RunRepository,
  JobRepository,
  MemoryRepository,
} from "@featurelens/storage";
import {
  LivingArchitectureGraph,
  StaticDependencyGraph,
  ChangeImpactRadar,
  getGitChanges,
  runGitCommand,
  RootCauseAssistant,
  ContextStudio,
  RepairArena,
  WatchEngine,
  detectBaselineTampering,
  WorkflowEvidenceMap,
} from "@featurelens/impact";
import {
  BehaviourDiffEngine,
  BehaviourSnapshot,
  ChangeContractManager,
  ReplayRunner,
  ScenarioSimulatorEngine,
} from "@featurelens/replay";
import { EvidencePassportManager } from "@featurelens/report";

export interface RouteContext {
  projectDir: string;
  config: FeatureLensConfig;
  db: DatabaseManager;
  artifactStore: ArtifactStore;
  projectRepo: ProjectRepository;
  featureRepo: FeatureRepository;
  workflowRepo: WorkflowRepository;
  sessionRepo: SessionRepository;
  runRepo: RunRepository;
  jobRepo: JobRepository;
  memoryRepo: MemoryRepository;
  watchEngine: WatchEngine;
  broadcastEvent: (event: string, data: unknown) => void;
  readBodyJson: (
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ) => Promise<any | null>;
}

export function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  payload: unknown,
): void {
  res.writeHead(statusCode, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

export function sendError(
  res: http.ServerResponse,
  statusCode: number,
  code: string,
  message: string,
): void {
  sendJson(res, statusCode, { schemaVersion: 1, error: { code, message } });
}

export function computeConfigTrustFingerprint(
  config: FeatureLensConfig,
): string {
  const payload = {
    mode: config.app.mode,
    baseUrl: config.app.baseUrl,
    start: config.app.start,
    allowedOrigins: [...config.app.allowedOrigins].sort(),
    fixtureReset: config.replay.fixtureReset ?? null,
  };
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
}

export function readTrustState(
  projectDir: string,
  config: FeatureLensConfig,
): {
  approved: boolean;
  fingerprint: string;
  approvedAt?: string;
  reason?: string;
} {
  const currentFingerprint = computeConfigTrustFingerprint(config);
  const trustPath = path.join(projectDir, ".featurelens", "trust.json");
  if (!fs.existsSync(trustPath)) {
    return {
      approved: false,
      fingerprint: currentFingerprint,
      reason: "Project trust has not been granted.",
    };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(trustPath, "utf8"));
    if (
      typeof raw.projectRoot === "string" &&
      path.resolve(raw.projectRoot) !== path.resolve(projectDir)
    ) {
      return {
        approved: false,
        fingerprint: currentFingerprint,
        reason: "Trust record belongs to a different project directory.",
      };
    }
    if (raw.configFingerprint !== currentFingerprint) {
      return {
        approved: false,
        fingerprint: currentFingerprint,
        reason: "Configuration modified since trust approval.",
      };
    }
    return {
      approved: true,
      fingerprint: currentFingerprint,
      approvedAt: raw.approvedAt,
    };
  } catch {
    return {
      approved: false,
      fingerprint: currentFingerprint,
      reason: "Trust record is invalid or unreadable.",
    };
  }
}

function writeFileAtomic(
  filePath: string,
  content: string,
  mode = 0o600,
): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.tmp-${process.pid}-${crypto.randomBytes(6).toString("hex")}`,
  );
  fs.writeFileSync(tmpPath, content, { encoding: "utf8", mode });
  fs.renameSync(tmpPath, filePath);
}

function assertLoopbackHttpUrl(rawUrl: string): void {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported baseUrl protocol '${parsed.protocol}'`);
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback =
    host === "127.0.0.1" ||
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]";
  if (!isLoopback) {
    throw new Error(
      `Non-loopback app.baseUrl '${parsed.hostname}' is blocked by SSRF policy.`,
    );
  }
}

function collectSourceFilesForGraph(
  projectDir: string,
  maxFiles = 120,
): string[] {
  const collected: string[] = [];
  const walk = (dir: string) => {
    if (collected.length >= maxFiles || !fs.existsSync(dir)) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (collected.length >= maxFiles) return;
      if (
        entry.name === "node_modules" ||
        entry.name === ".git" ||
        entry.name === "dist" ||
        entry.name === ".featurelens" ||
        entry.name === "release-evidence" ||
        entry.name.startsWith("FeatureLens_")
      ) {
        continue;
      }
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(tsx|jsx|ts|js)$/.test(entry.name)) {
        collected.push(path.relative(projectDir, fullPath).replace(/\\/g, "/"));
      }
    }
  };
  walk(projectDir);
  return collected;
}

export async function dispatchExtendedApiRoute(
  pathname: string,
  parsedUrl: URL,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  ctx: RouteContext,
): Promise<boolean> {
  const configHash = computeCanonicalHash(ctx.config);
  const project = ctx.projectRepo.createOrGet(ctx.projectDir, configHash);

  // POST /api/v1/trust/grant
  if (pathname === "/api/v1/trust/grant" && req.method === "POST") {
    const dir = path.join(ctx.projectDir, ".featurelens");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const fingerprint = computeConfigTrustFingerprint(ctx.config);
    const record = {
      schemaVersion: 1,
      projectRoot: path.resolve(ctx.projectDir),
      configFingerprint: fingerprint,
      approvedAt: new Date().toISOString(),
      approvedBy: "workbench-ui",
    };
    writeFileAtomic(
      path.join(dir, "trust.json"),
      JSON.stringify(record, null, 2),
      0o600,
    );
    sendJson(res, 200, {
      schemaVersion: 1,
      data: { approved: true, ...record },
    });
    return true;
  }

  // POST /api/v1/trust/revoke
  if (pathname === "/api/v1/trust/revoke" && req.method === "POST") {
    const trustPath = path.join(ctx.projectDir, ".featurelens", "trust.json");
    if (fs.existsSync(trustPath)) {
      fs.unlinkSync(trustPath);
    }
    sendJson(res, 200, {
      schemaVersion: 1,
      data: { approved: false, revoked: true },
    });
    return true;
  }

  // POST /api/v1/features/:id/archive
  if (
    pathname.startsWith("/api/v1/features/") &&
    pathname.endsWith("/archive") &&
    req.method === "POST"
  ) {
    const featId = pathname.slice(
      "/api/v1/features/".length,
      -"/archive".length,
    );
    const existing = ctx.featureRepo.getById(featId);
    if (!existing || existing.project_id !== project.id) {
      sendError(res, 404, "NOT_FOUND", `Feature '${featId}' not found`);
      return true;
    }
    ctx.featureRepo.archive(featId);
    sendJson(res, 200, {
      schemaVersion: 1,
      data: { archived: true, id: featId },
    });
    return true;
  }

  // GET /api/v1/features/:id/versions
  if (
    pathname.startsWith("/api/v1/features/") &&
    pathname.endsWith("/versions") &&
    req.method === "GET"
  ) {
    const featId = pathname.slice(
      "/api/v1/features/".length,
      -"/versions".length,
    );
    const existing = ctx.featureRepo.getById(featId);
    if (!existing || existing.project_id !== project.id) {
      sendError(res, 404, "NOT_FOUND", `Feature '${featId}' not found`);
      return true;
    }
    const versions = ctx.workflowRepo.listVersions(featId);
    sendJson(res, 200, { schemaVersion: 1, data: versions });
    return true;
  }

  // POST /api/v1/features/:id/protect
  if (
    pathname.startsWith("/api/v1/features/") &&
    pathname.endsWith("/protect") &&
    req.method === "POST"
  ) {
    const trust = readTrustState(ctx.projectDir, ctx.config);
    if (!trust.approved) {
      sendError(
        res,
        403,
        "UNTRUSTED_PROJECT",
        "Project trust must be approved before promoting protected baselines.",
      );
      return true;
    }
    const featId = pathname.slice(
      "/api/v1/features/".length,
      -"/protect".length,
    );
    const existing = ctx.featureRepo.getById(featId);
    if (existing && existing.project_id !== project.id) {
      sendError(res, 404, "NOT_FOUND", `Feature '${featId}' not found`);
      return true;
    }
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const versions = ctx.workflowRepo.listVersions(featId);
    const nextVersion =
      versions.length > 0 ? versions[versions.length - 1]!.version + 1 : 1;
    const wf: Workflow = {
      schemaVersion: 1,
      id: body.workflowId || `wf-${featId}`,
      featureId: featId,
      version: nextVersion,
      name: body.name || `Workflow v${nextVersion}`,
      steps: Array.isArray(body.steps) ? body.steps : [],
      fixture: body.fixture || {
        id: "default",
        viewport: { width: 1280, height: 720 },
        locale: "en-US",
      },
      required: body.required !== false,
      declaredDependencies: Array.isArray(body.declaredDependencies)
        ? body.declaredDependencies
        : [],
    };
    const hasAssert = wf.steps.some(
      (s: any) => s.type === "assert" || s.assertion,
    );
    if (!hasAssert) {
      sendError(
        res,
        400,
        "NO_ASSERTION",
        "Protected workflows must include at least one explicit assertion.",
      );
      return true;
    }
    const saved = ctx.workflowRepo.saveVersion({
      featureId: featId,
      version: nextVersion,
      status: "approved",
      workflow: wf,
      approvedAt: new Date().toISOString(),
      approvalReason: String(body.reason || "Protected via Workbench UI"),
      configHash,
    });
    sendJson(res, 201, { schemaVersion: 1, data: saved });
    return true;
  }

  // GET /api/v1/graph
  if (pathname === "/api/v1/graph" && req.method === "GET") {
    const graph = new LivingArchitectureGraph(project.id, ctx.projectDir);
    const latestSnapId = LivingArchitectureGraph.getLatestSnapshotId(
      ctx.db,
      project.id,
    );
    if (latestSnapId) {
      graph.loadSnapshot(ctx.db, latestSnapId);
    }

    const staticGraph = new StaticDependencyGraph(ctx.projectDir);
    const srcDir = fs.existsSync(path.join(ctx.projectDir, "src"))
      ? path.join(ctx.projectDir, "src")
      : path.join(ctx.projectDir, "apps/workbench/src");
    const sourceFiles = collectSourceFilesForGraph(ctx.projectDir, 60);
    for (const rel of sourceFiles) {
      const mod = staticGraph.addFile(rel);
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

    const verifiedRoutes = new Set<string>();
    for (const ent of graph.getAllEntities()) {
      if (ent.kind === "ROUTE" || ent.kind === "HTTP_OPERATION") {
        verifiedRoutes.add(ent.stableKey);
      }
    }
    for (const feat of ctx.featureRepo.listByProject(project.id)) {
      const latest = ctx.workflowRepo.getLatestApprovedVersion(feat.id);
      if (latest) {
        try {
          const wf = JSON.parse(latest.canonical_json) as Workflow;
          for (const st of wf.steps) {
            if (st.type === "goto" && st.value?.literal) {
              verifiedRoutes.add(st.value.literal);
            }
          }
          for (const dep of wf.declaredDependencies ?? []) {
            verifiedRoutes.add(dep);
          }
        } catch {
          // ignore malformed cached JSON
        }
      }
    }
    const candidates = graph.discoverCandidates(verifiedRoutes);
    sendJson(res, 200, {
      schemaVersion: 1,
      data: {
        snapshotId: latestSnapId,
        entities: graph.getAllEntities(),
        relations: graph.getAllRelations(),
        candidates,
        stats: {
          entitiesCount: graph.getAllEntities().length,
          relationsCount: graph.getAllRelations().length,
          observedCount: graph
            .getAllRelations()
            .filter((r) => r.provenance === "OBSERVED").length,
          staticCount: graph
            .getAllRelations()
            .filter((r) => r.provenance === "STATIC").length,
          candidateCount: candidates.length,
          scannedDir: path.relative(ctx.projectDir, srcDir) || ".",
        },
      },
    });
    return true;
  }

  // POST /api/v1/export-docs
  if (pathname === "/api/v1/export-docs" && req.method === "POST") {
    const graph = new LivingArchitectureGraph(project.id, ctx.projectDir);
    const latestSnapId = LivingArchitectureGraph.getLatestSnapshotId(
      ctx.db,
      project.id,
    );
    if (latestSnapId) {
      graph.loadSnapshot(ctx.db, latestSnapId);
    }
    const sourceFiles = collectSourceFilesForGraph(ctx.projectDir, 60);
    const staticGraph = new StaticDependencyGraph(ctx.projectDir);
    for (const rel of sourceFiles) {
      const mod = staticGraph.addFile(rel);
      graph.addEntity("SOURCE_FILE", rel, { provenance: "STATIC" });
      for (const imp of mod.imports) {
        graph.addRelation(
          { kind: "SOURCE_FILE", stableKey: rel },
          { kind: "SOURCE_FILE", stableKey: imp },
          "IMPORTS",
          "STATIC",
        );
      }
    }
    const markdown = graph.generateArchitectureDocs("HEAD");
    const artifact = ctx.artifactStore.saveArtifact({
      relativePath: `docs/architecture-${Date.now()}.md`,
      content: markdown,
      mime: "text/markdown",
    });
    sendJson(res, 200, { schemaVersion: 1, data: { markdown, artifact } });
    return true;
  }

  // GET /api/v1/c2c/inspect
  if (pathname === "/api/v1/c2c/inspect" && req.method === "GET") {
    const marker = parsedUrl.searchParams.get("marker") || "";
    const graph = new LivingArchitectureGraph(project.id, ctx.projectDir);
    const result = graph.resolveClickToCode(marker);
    sendJson(res, 200, { schemaVersion: 1, data: result });
    return true;
  }

  // GET /api/v1/radar/git-diff & POST /api/v1/radar/analyze
  if (
    (pathname === "/api/v1/radar/git-diff" && req.method === "GET") ||
    (pathname === "/api/v1/radar/analyze" && req.method === "POST")
  ) {
    const body = req.method === "POST" ? await ctx.readBodyJson(req, res) : {};
    if (req.method === "POST" && body === null) return true;
    const baseRef =
      typeof body?.baseRef === "string" && body.baseRef.trim()
        ? body.baseRef.trim()
        : undefined;

    try {
      const gitDiff = await getGitChanges(ctx.projectDir, { baseRef });
      const staticGraph = new StaticDependencyGraph(ctx.projectDir);
      for (const rel of collectSourceFilesForGraph(ctx.projectDir, 80)) {
        staticGraph.addFile(rel);
      }
      const features = ctx.featureRepo.listByProject(project.id);
      const workflowsWithEvidence: {
        workflow: Workflow;
        evidence: WorkflowEvidenceMap;
      }[] = [];
      for (const feat of features) {
        const latest = ctx.workflowRepo.getLatestApprovedVersion(feat.id);
        if (!latest) continue;
        const wf = JSON.parse(latest.canonical_json) as Workflow;
        workflowsWithEvidence.push({
          workflow: wf,
          evidence: {
            workflowId: wf.id,
            observedFiles: Array.isArray((wf as any).observedFiles)
              ? (wf as any).observedFiles
              : [],
            incomplete: !(wf as any).observedFiles?.length,
            incompleteReason: "No CDP execution file coverage captured yet",
          },
        });
      }

      const radar = new ChangeImpactRadar({
        projectRoot: ctx.projectDir,
        staticGraph,
      });
      const analysis = radar.evaluateImpact(
        gitDiff.changedFiles,
        workflowsWithEvidence,
      );

      sendJson(res, 200, {
        schemaVersion: 1,
        data: {
          baseRef: gitDiff.baseRef || "HEAD",
          isDirty: gitDiff.isDirty,
          untrackedCount: gitDiff.untrackedCount,
          changedFiles: gitDiff.changedFiles,
          analysis,
        },
      });
    } catch (err: any) {
      sendError(
        res,
        400,
        "RADAR_ERROR",
        err.message || "Failed to analyze Git impact",
      );
    }
    return true;
  }

  // GET /api/v1/diff
  if (pathname === "/api/v1/diff" && req.method === "GET") {
    const snapshots = ctx.db
      .prepare(
        `SELECT bs.* FROM behavior_snapshots bs
         JOIN runs r ON r.id = bs.run_id
         WHERE r.project_id = ?
         ORDER BY bs.created_at DESC LIMIT 2`,
      )
      .all(project.id) as any[];
    if (snapshots.length < 2) {
      sendJson(res, 200, {
        schemaVersion: 1,
        data: {
          comparable: false,
          reason: "Fewer than 2 behaviour snapshots captured for comparison.",
          snapshotCount: snapshots.length,
          diff: null,
        },
      });
      return true;
    }
    const candidateSnap = JSON.parse(
      snapshots[0].canonical_json,
    ) as BehaviourSnapshot;
    const baselineSnap = JSON.parse(
      snapshots[1].canonical_json,
    ) as BehaviourSnapshot;
    const engine = new BehaviourDiffEngine();
    const diff = engine.diff(baselineSnap, candidateSnap);
    sendJson(res, 200, {
      schemaVersion: 1,
      data: { comparable: true, snapshotCount: snapshots.length, diff },
    });
    return true;
  }

  // GET /api/v1/regressions & POST /api/v1/regressions/diagnose
  if (pathname === "/api/v1/regressions" && req.method === "GET") {
    const failingRuns = ctx.db
      .prepare(
        `SELECT r.id as runId, r.status as runStatus, r.created_at, res.id as resultId, res.workflow_version_id, res.risk, res.verdict, res.reason_json, res.duration_ms
         FROM results res
         JOIN runs r ON r.id = res.run_id
         WHERE r.project_id = ? AND res.verdict != 'PASS'
         ORDER BY r.created_at DESC LIMIT 50`,
      )
      .all(project.id) as any[];
    sendJson(res, 200, { schemaVersion: 1, data: failingRuns });
    return true;
  }

  if (pathname === "/api/v1/regressions/diagnose" && req.method === "POST") {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const gitDiff = await getGitChanges(ctx.projectDir).catch(() => ({
      changedFiles: [],
    }));
    const assistant = new RootCauseAssistant();
    const diagnosis = assistant.diagnose({
      workflowId: String(body.workflowId || "workspace"),
      stackTrace:
        typeof body.stackTrace === "string" ? body.stackTrace : undefined,
      changedFiles: gitDiff.changedFiles.map((f) => f.path),
      observedDependencies: Array.isArray(body.observedDependencies)
        ? body.observedDependencies
        : [],
      failingRoute:
        typeof body.failingRoute === "string" ? body.failingRoute : undefined,
    });
    sendJson(res, 200, { schemaVersion: 1, data: diagnosis });
    return true;
  }

  // GET /api/v1/contracts, POST /api/v1/contracts, POST /api/v1/contracts/:id/approve, POST /api/v1/contracts/:id/revoke
  if (pathname === "/api/v1/contracts" && req.method === "GET") {
    const rows = ctx.db
      .prepare(
        `SELECT c.id, c.name, c.created_at, cv.version, cv.status, cv.sha256, cv.canonical_json, cv.approved_at, cv.reason, cv.actor
         FROM contracts c
         LEFT JOIN contract_versions cv ON cv.contract_id = c.id
         WHERE c.project_id = ?
         ORDER BY c.created_at DESC, cv.version DESC`,
      )
      .all(project.id) as any[];
    sendJson(res, 200, { schemaVersion: 1, data: rows });
    return true;
  }

  if (pathname === "/api/v1/contracts" && req.method === "POST") {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const id = `ctr-${crypto.randomBytes(6).toString("hex")}`;
    const verId = `ctrv-${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();
    const draft = {
      schemaVersion: 1 as const,
      id,
      version: 1,
      baseRevision: String(body.baseRevision || "HEAD"),
      task: String(body.name || body.task || "Contract Specification"),
      allowedChanges: Array.isArray(body.allowedChanges)
        ? body.allowedChanges
        : [],
      protected: Array.isArray(body.protected) ? body.protected : [],
      reason: String(body.reason || "Draft contract created"),
      status: "DRAFT" as const,
    };
    const sha256 = ChangeContractManager.computeHash(draft);
    ctx.db.transaction(() => {
      ctx.db
        .prepare(
          "INSERT INTO contracts (id, project_id, name, created_at) VALUES (?, ?, ?, ?)",
        )
        .run(id, project.id, draft.task, now);
      ctx.db
        .prepare(
          "INSERT INTO contract_versions (id, contract_id, version, canonical_json, sha256, status, reason) VALUES (?, ?, 1, ?, ?, 'DRAFT', ?)",
        )
        .run(verId, id, JSON.stringify(draft), sha256, draft.reason);
    });
    sendJson(res, 201, { schemaVersion: 1, data: { ...draft, sha256 } });
    return true;
  }

  if (
    pathname.startsWith("/api/v1/contracts/") &&
    (pathname.endsWith("/approve") || pathname.endsWith("/revoke")) &&
    req.method === "POST"
  ) {
    const isApprove = pathname.endsWith("/approve");
    const contractId = pathname.slice(
      "/api/v1/contracts/".length,
      isApprove ? -"/approve".length : -"/revoke".length,
    );
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;

    const trust = readTrustState(ctx.projectDir, ctx.config);
    if (isApprove && !trust.approved) {
      sendError(
        res,
        403,
        "UNTRUSTED_PROJECT",
        "Trust must be approved before approving contracts.",
      );
      return true;
    }

    const latest = ctx.db
      .prepare(
        `SELECT cv.* FROM contract_versions cv
         JOIN contracts c ON c.id = cv.contract_id
         WHERE cv.contract_id = ? AND c.project_id = ?
         ORDER BY cv.version DESC LIMIT 1`,
      )
      .get(contractId, project.id) as any;
    if (!latest) {
      sendError(res, 404, "NOT_FOUND", `Contract '${contractId}' not found`);
      return true;
    }
    if (body.expectedSha256 && body.expectedSha256 !== latest.sha256) {
      sendError(
        res,
        409,
        "STALE_CONTRACT_HASH",
        "Contract version changed since last inspected.",
      );
      return true;
    }
    const nextStatus = isApprove ? "APPROVED" : "REVOKED";
    const now = new Date().toISOString();
    const updatedCanonical = JSON.stringify({
      ...JSON.parse(latest.canonical_json),
      status: nextStatus,
    });
    ctx.db
      .prepare(
        "UPDATE contract_versions SET status = ?, canonical_json = ?, approved_at = ?, reason = ?, actor = ? WHERE id = ?",
      )
      .run(
        nextStatus,
        updatedCanonical,
        isApprove ? now : latest.approved_at,
        String(body.reason || nextStatus),
        "workbench-ui",
        latest.id,
      );
    sendJson(res, 200, {
      schemaVersion: 1,
      data: { id: contractId, status: nextStatus, sha256: latest.sha256 },
    });
    return true;
  }

  // GET /api/v1/watch/status & POST /api/v1/watch/toggle
  if (pathname === "/api/v1/watch/status" && req.method === "GET") {
    const events = ctx.db
      .prepare(
        "SELECT * FROM watch_events WHERE project_id = ? ORDER BY at DESC LIMIT 30",
      )
      .all(project.id) as any[];
    sendJson(res, 200, {
      schemaVersion: 1,
      data: {
        state: ctx.watchEngine.getState(),
        debounceMs: ctx.watchEngine.debounceMs,
        projectRoot: ctx.projectDir,
        events,
      },
    });
    return true;
  }

  if (pathname === "/api/v1/watch/toggle" && req.method === "POST") {
    const currentState = ctx.watchEngine.getState();
    if (currentState === "PAUSED" || currentState === "STOPPED") {
      ctx.watchEngine.start();
    } else {
      ctx.watchEngine.pause();
    }
    const nextState = ctx.watchEngine.getState();
    ctx.db
      .prepare(
        "INSERT INTO watch_events (id, project_id, revision, state, reason, at) VALUES (?, ?, 'HEAD', ?, ?, ?)",
      )
      .run(
        crypto.randomUUID(),
        project.id,
        nextState,
        `User toggled watch -> ${nextState}`,
        new Date().toISOString(),
      );
    sendJson(res, 200, { schemaVersion: 1, data: { state: nextState } });
    return true;
  }

  // GET /api/v1/tests
  if (pathname === "/api/v1/tests" && req.method === "GET") {
    const rows = ctx.db
      .prepare(
        `SELECT f.id as featureId, f.name as featureName, wv.id as workflowVersionId, wv.version, wv.status as approvalStatus, wv.sha256, wv.canonical_json
         FROM features f
         LEFT JOIN workflow_versions wv ON wv.feature_id = f.id
         WHERE f.project_id = ? AND f.archived_at IS NULL
         ORDER BY f.created_at DESC, wv.version DESC`,
      )
      .all(project.id) as any[];
    sendJson(res, 200, { schemaVersion: 1, data: rows });
    return true;
  }

  // POST /api/v1/runs/start
  if (pathname === "/api/v1/runs/start" && req.method === "POST") {
    const trust = readTrustState(ctx.projectDir, ctx.config);
    if (!trust.approved) {
      sendError(
        res,
        403,
        "UNTRUSTED_PROJECT",
        "Project trust must be approved before executing verification runs.",
      );
      return true;
    }
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const scope =
      body?.scope === "all" || body?.scope === "feature"
        ? body.scope
        : "selected";
    const isAsync =
      body?.async === true || parsedUrl.searchParams.get("async") === "true";
    const features = ctx.featureRepo.listByProject(project.id);
    const jobId = crypto.randomUUID();
    ctx.jobRepo.createJob(jobId, "replay", project.id);
    ctx.jobRepo.updateJobState(jobId, "running");

    const run = ctx.runRepo.createRun({
      projectId: project.id,
      baseRef: typeof body?.baseRef === "string" ? body.baseRef : null,
      headFingerprint: configHash.slice(0, 12),
      mode: scope,
      integrityStatus: "intact",
    });

    const executeRun = async () => {
      const selectedRiskByWorkflow = new Map<string, string>();
      let selectedWorkflowIds: Set<string> | null = null;

      if (scope === "selected") {
        try {
          const baseRef =
            typeof body?.baseRef === "string" && body.baseRef.trim()
              ? body.baseRef.trim()
              : "HEAD";
          const gitDiff = await getGitChanges(ctx.projectDir, { baseRef });
          const staticGraph = new StaticDependencyGraph(ctx.projectDir);
          for (const rel of collectSourceFilesForGraph(ctx.projectDir, 80)) {
            staticGraph.addFile(rel);
          }
          const workflowsWithEvidence: {
            workflow: Workflow;
            evidence: WorkflowEvidenceMap;
          }[] = [];
          for (const feat of features) {
            const latest = ctx.workflowRepo.getLatestApprovedVersion(feat.id);
            if (!latest) continue;
            const wf = JSON.parse(latest.canonical_json) as Workflow;
            workflowsWithEvidence.push({
              workflow: wf,
              evidence: {
                workflowId: wf.id,
                observedFiles: Array.isArray((wf as any).observedFiles)
                  ? (wf as any).observedFiles
                  : [],
                incomplete: !(wf as any).observedFiles?.length,
                incompleteReason: "No CDP execution file coverage captured yet",
              },
            });
          }
          const radar = new ChangeImpactRadar({
            projectRoot: ctx.projectDir,
            staticGraph,
          });
          const analysis = radar.evaluateImpact(
            gitDiff.changedFiles,
            workflowsWithEvidence,
          );
          selectedWorkflowIds = new Set(
            analysis.selectedWorkflows.map((w) => w.id),
          );
          for (const ev of analysis.evaluations) {
            selectedRiskByWorkflow.set(ev.workflow.id, ev.risk);
          }
        } catch {
          selectedWorkflowIds = null;
        }
      }

      const targets: Array<{
        feat: any;
        latest: NonNullable<
          ReturnType<typeof ctx.workflowRepo.getLatestApprovedVersion>
        >;
        wf: Workflow;
        risk: "DIRECT" | "INDIRECT" | "GLOBAL" | "UNKNOWN";
      }> = [];
      for (const feat of features) {
        if (
          scope === "feature" &&
          body?.featureId &&
          feat.id !== body.featureId
        ) {
          continue;
        }
        const latest = ctx.workflowRepo.getLatestApprovedVersion(feat.id);
        if (!latest) continue;
        const wf = JSON.parse(latest.canonical_json) as Workflow;
        if (selectedWorkflowIds !== null && !selectedWorkflowIds.has(wf.id)) {
          continue;
        }
        const rawRisk = selectedRiskByWorkflow.get(wf.id);
        const risk =
          rawRisk === "DIRECT" ||
          rawRisk === "INDIRECT" ||
          rawRisk === "GLOBAL" ||
          rawRisk === "UNKNOWN"
            ? rawRisk
            : "DIRECT";
        targets.push({ feat, latest, wf, risk });
      }

      ctx.broadcastEvent("run_started", {
        runId: run.id,
        jobId,
        scope,
        totalWorkflows: targets.length,
      });

      const runner = new ReplayRunner();
      let passed = 0;
      let failed = 0;
      let blocked = 0;
      const executedResults: any[] = [];

      try {
        for (const { feat, latest, wf, risk } of targets) {
          const resWf = await runner.runWorkflow(wf, {
            baseUrl: ctx.config.app.baseUrl,
            allowlistOrigins: ctx.config.app.allowedOrigins,
            stepTimeoutMs: ctx.config.replay.stepTimeoutMs,
            runTimeoutMs: ctx.config.replay.runTimeoutMs,
          });
          if (resWf.status === "PASS") passed++;
          else if (resWf.status === "FAIL") failed++;
          else blocked++;

          ctx.runRepo.recordResult(run.id, latest.id, {
            workflowId: wf.id,
            featureId: feat.id,
            version: latest.version,
            risk,
            verdict: resWf.status,
            durationMs: resWf.durationMs,
            reasons: [resWf.error || "Executed via LocalServer verification"],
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
          executedResults.push(resWf);
          ctx.broadcastEvent("run_progress", {
            runId: run.id,
            jobId,
            featureId: feat.id,
            workflowId: wf.id,
            status: resWf.status,
            completed: executedResults.length,
            total: targets.length,
          });
        }
      } finally {
        await runner.close();
      }

      const finalVerdict =
        executedResults.length === 0
          ? "NO_MATCHING_CHANGES"
          : blocked > 0
            ? "INCOMPLETE"
            : failed > 0
              ? "FAILED"
              : scope === "all"
                ? "PASSED_ALL"
                : "PASSED_SELECTED";

      ctx.runRepo.updateRunStatus(run.id, finalVerdict);
      ctx.jobRepo.updateJobState(
        jobId,
        failed > 0 || blocked > 0 ? "failed" : "completed",
        undefined,
        {
          verdict: finalVerdict,
          result: {
            runId: run.id,
            verdict: finalVerdict,
            executedCount: executedResults.length,
            passed,
            failed,
            blocked,
          },
        },
      );
      ctx.broadcastEvent("run_completed", {
        runId: run.id,
        jobId,
        verdict: finalVerdict,
      });

      return {
        jobId,
        runId: run.id,
        verdict: finalVerdict,
        executedCount: executedResults.length,
        passed,
        failed,
        blocked,
      };
    };

    if (isAsync) {
      setImmediate(() => {
        executeRun().catch((err: any) => {
          ctx.jobRepo.updateJobState(jobId, "failed", "RUN_EXECUTION_ERROR", {
            verdict: "INCOMPLETE",
            error: {
              code: "RUN_EXECUTION_ERROR",
              message: err?.message || String(err),
            },
          });
          ctx.broadcastEvent("run_failed", {
            runId: run.id,
            jobId,
            error: err?.message || String(err),
          });
        });
      });
      sendJson(res, 202, {
        schemaVersion: 1,
        data: {
          jobId,
          runId: run.id,
          state: "running",
        },
      });
      return true;
    }

    const summary = await executeRun();
    sendJson(res, 201, {
      schemaVersion: 1,
      data: summary,
    });
    return true;
  }

  // GET /api/v1/runs/:id/timeline
  if (
    pathname.startsWith("/api/v1/runs/") &&
    pathname.endsWith("/timeline") &&
    req.method === "GET"
  ) {
    const runId = pathname.slice("/api/v1/runs/".length, -"/timeline".length);
    const run = ctx.runRepo.getRun(runId);
    if (!run || run.project_id !== project.id) {
      sendError(res, 404, "NOT_FOUND", `Run '${runId}' not found`);
      return true;
    }
    const results = ctx.db
      .prepare("SELECT * FROM results WHERE run_id = ?")
      .all(runId) as any[];
    const stepResults = ctx.db
      .prepare(
        `SELECT sr.* FROM step_results sr
         JOIN results r ON r.id = sr.result_id
         WHERE r.run_id = ?
         ORDER BY sr.ordinal ASC`,
      )
      .all(runId) as any[];
    sendJson(res, 200, {
      schemaVersion: 1,
      data: { run, results, stepResults },
    });
    return true;
  }

  // GET /api/v1/time-machine/history
  if (pathname === "/api/v1/time-machine/history" && req.method === "GET") {
    const investigations = ctx.db
      .prepare(
        "SELECT * FROM history_investigations WHERE project_id = ? ORDER BY created_at DESC LIMIT 20",
      )
      .all(project.id) as any[];
    const gitLog = await runGitCommand(
      ["log", "-n", "12", "--format=%H|%s|%cI"],
      ctx.projectDir,
    ).catch(() => ({
      stdout: Buffer.from(""),
      stderr: "",
      code: 1,
    }));
    const commits =
      gitLog.code === 0
        ? gitLog.stdout
            .toString("utf8")
            .split(/\r?\n/)
            .filter(Boolean)
            .map((line) => {
              const [hash, subject, date] = line.split("|");
              return { hash, subject, date };
            })
        : [];
    sendJson(res, 200, { schemaVersion: 1, data: { investigations, commits } });
    return true;
  }

  // GET /api/v1/arena/jobs & POST /api/v1/arena/evaluate
  if (pathname === "/api/v1/arena/jobs" && req.method === "GET") {
    const jobs = ctx.db
      .prepare(
        "SELECT * FROM arena_jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 20",
      )
      .all(project.id) as any[];
    sendJson(res, 200, { schemaVersion: 1, data: jobs });
    return true;
  }

  if (pathname === "/api/v1/arena/evaluate" && req.method === "POST") {
    const trust = readTrustState(ctx.projectDir, ctx.config);
    if (!trust.approved) {
      sendError(
        res,
        403,
        "UNTRUSTED_PROJECT",
        "Project trust required before running Repair Arena evaluation.",
      );
      return true;
    }
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const candidates = Array.isArray(body.candidates) ? body.candidates : [];
    const baseRef = String(body.baseRef || "HEAD");
    const comparison = await executeRealArenaComparison(
      ctx,
      project.id,
      baseRef,
      candidates,
      undefined,
      typeof body.targetFeatureId === "string"
        ? body.targetFeatureId
        : undefined,
    );
    sendJson(res, 200, { schemaVersion: 1, data: comparison });
    return true;
  }

  // GET /api/v1/context/preview & POST /api/v1/context/export
  if (pathname === "/api/v1/context/preview" && req.method === "GET") {
    const task =
      parsedUrl.searchParams.get("task") || "Inspect workspace regressions";
    const studio = new ContextStudio();
    const files = collectSourceFilesForGraph(ctx.projectDir, 8).map((rel) => ({
      path: rel,
      content: fs.readFileSync(path.join(ctx.projectDir, rel), "utf8"),
    }));
    const bounded = studio.buildContext(
      { task, projectRoot: ctx.projectDir, maxBytes: 32768 },
      undefined,
      files,
    );
    const gitDiff = await getGitChanges(ctx.projectDir).catch(() => ({
      changedFiles: [],
    }));
    const preflight = studio.generatePreflight(
      ctx.projectDir,
      gitDiff.changedFiles.map((f) => f.path),
      [],
    );
    const memories = ctx.memoryRepo.listEntries(project.id);
    sendJson(res, 200, {
      schemaVersion: 1,
      data: { context: bounded, preflight, memoriesCount: memories.length },
    });
    return true;
  }

  // GET /api/v1/passport/show & POST /api/v1/passport/verify
  if (pathname === "/api/v1/passport/show" && req.method === "GET") {
    const existing = ctx.db
      .prepare(
        "SELECT * FROM passports WHERE project_id = ? ORDER BY created_at DESC LIMIT 1",
      )
      .get(project.id) as any;
    if (existing) {
      const parsed = JSON.parse(existing.canonical_json);
      const verification = new EvidencePassportManager().verifyPassport(
        parsed,
        ctx.artifactStore.rootDir,
      );
      sendJson(res, 200, {
        schemaVersion: 1,
        data: { passport: parsed, verification },
      });
      return true;
    }
    const latestRun = ctx.runRepo.listRuns(project.id)[0];
    if (!latestRun) {
      sendJson(res, 200, {
        schemaVersion: 1,
        data: { passport: null, verification: null },
      });
      return true;
    }
    const manager = new EvidencePassportManager();
    const passport = manager.createPassport({
      schemaVersion: 1,
      projectId: project.id,
      sourceCommit: latestRun.head_fingerprint,
      treeFingerprint: latestRun.head_fingerprint,
      runId: latestRun.id,
      status:
        latestRun.status === "PASSED_ALL" ||
        latestRun.status === "PASSED_SELECTED"
          ? "PASSED"
          : latestRun.status === "FAILED"
            ? "FAILED"
            : "INCOMPLETE",
      verifierDigest: configHash,
      assertionResults: [],
      evidenceManifest: [],
    });
    const verification = manager.verifyPassport(passport);
    sendJson(res, 200, { schemaVersion: 1, data: { passport, verification } });
    return true;
  }

  if (pathname === "/api/v1/passport/verify" && req.method === "POST") {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const verification = new EvidencePassportManager().verifyPassport(
      body.passport,
      ctx.artifactStore.rootDir,
    );
    sendJson(res, 200, { schemaVersion: 1, data: verification });
    return true;
  }

  // GET /api/v1/release/verdict
  if (pathname === "/api/v1/release/verdict" && req.method === "GET") {
    const gateFile = path.join(
      ctx.projectDir,
      "release-evidence/graphite/GATE_RESULTS.json",
    );
    if (fs.existsSync(gateFile)) {
      const raw = JSON.parse(fs.readFileSync(gateFile, "utf8"));
      sendJson(res, 200, { schemaVersion: 1, data: raw });
      return true;
    }
    const trust = readTrustState(ctx.projectDir, ctx.config);
    const runs = ctx.runRepo.listRuns(project.id);
    sendJson(res, 200, {
      schemaVersion: 1,
      data: {
        uiUpgradeVerdict: "UNVERIFIED",
        stagedReleaseVerdict:
          trust.approved && runs.length > 0 ? "CANDIDATE" : "NOT_READY",
        fullProductVerdict: "NOT READY",
        totalGates: 0,
        passedGates: 0,
        failedGates: 0,
        blockedGates: 0,
        unverifiedGates: 0,
        gates: [],
      },
    });
    return true;
  }

  // GET /api/v1/artifacts & POST /api/v1/artifacts/purge
  if (pathname === "/api/v1/artifacts" && req.method === "GET") {
    const rows = ctx.db
      .prepare(
        `SELECT a.* FROM artifacts a
         LEFT JOIN runs r ON r.id = a.run_id
         LEFT JOIN sessions s ON s.id = a.session_id
         WHERE r.project_id = ? OR s.project_id = ? OR (a.run_id IS NULL AND a.session_id IS NULL)
         ORDER BY a.created_at DESC LIMIT 100`,
      )
      .all(project.id, project.id) as any[];
    sendJson(res, 200, { schemaVersion: 1, data: rows });
    return true;
  }

  if (pathname === "/api/v1/artifacts/purge" && req.method === "POST") {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const days =
      typeof body.days === "number"
        ? body.days
        : ctx.config.privacy.retentionDays;
    const dryRun = body.dryRun !== false;
    const summary = ctx.artifactStore.purgeOlderThan(days, dryRun);
    sendJson(res, 200, {
      schemaVersion: 1,
      data: { dryRun, days, ...summary },
    });
    return true;
  }

  // GET /api/v1/doctor
  if (pathname === "/api/v1/doctor" && req.method === "GET") {
    let gitVersion: string | null = null;
    try {
      gitVersion = execFileSync("git", ["--version"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      gitVersion = null;
    }
    const trust = readTrustState(ctx.projectDir, ctx.config);
    sendJson(res, 200, {
      schemaVersion: 1,
      data: {
        nodeVersion: process.version,
        gitInstalled: Boolean(gitVersion),
        gitVersion,
        configFound: fs.existsSync(
          path.join(ctx.projectDir, "featurelens.config.json"),
        ),
        trustApproved: trust.approved,
        trustReason: trust.reason,
        dbPath: ctx.db.filePath,
      },
    });
    return true;
  }

  // GET /api/v1/settings & POST /api/v1/settings
  if (pathname === "/api/v1/settings" && req.method === "GET") {
    sendJson(res, 200, { schemaVersion: 1, data: ctx.config });
    return true;
  }

  if (pathname === "/api/v1/settings" && req.method === "POST") {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    try {
      // Preserve execution-critical security fields (mode, start, allowedOrigins, fixtureReset)
      const merged = {
        ...ctx.config,
        app: {
          ...ctx.config.app,
          baseUrl:
            typeof body?.app?.baseUrl === "string"
              ? body.app.baseUrl
              : ctx.config.app.baseUrl,
          healthPath:
            typeof body?.app?.healthPath === "string"
              ? body.app.healthPath
              : ctx.config.app.healthPath,
        },
        privacy: body?.privacy
          ? { ...ctx.config.privacy, ...body.privacy }
          : ctx.config.privacy,
      };
      const validated = FeatureLensConfigSchema.parse(merged);
      assertLoopbackHttpUrl(validated.app.baseUrl);
      const configPath = path.join(ctx.projectDir, "featurelens.config.json");
      writeFileAtomic(configPath, JSON.stringify(validated, null, 2), 0o600);
      Object.assign(ctx.config, validated);
      sendJson(res, 200, { schemaVersion: 1, data: validated });
    } catch (err: any) {
      sendError(
        res,
        400,
        "INVALID_CONFIG",
        err.message || "Invalid settings payload",
      );
    }
    return true;
  }

  // GET /api/v1/simulator/scenarios & POST /api/v1/simulator/run
  if (pathname === "/api/v1/simulator/scenarios" && req.method === "GET") {
    sendJson(res, 200, {
      schemaVersion: 1,
      data: [
        {
          id: "sim-keyboard",
          name: "Keyboard-only navigation check",
          kind: "accessibility",
        },
        {
          id: "sim-offline",
          name: "Offline / origin-block resilience",
          kind: "network",
        },
        {
          id: "sim-concurrent",
          name: "Isolated multi-context verification",
          kind: "multi-user",
        },
      ],
    });
    return true;
  }

  if (pathname === "/api/v1/simulator/run" && req.method === "POST") {
    const trust = readTrustState(ctx.projectDir, ctx.config);
    if (!trust.approved) {
      sendError(
        res,
        403,
        "UNTRUSTED_PROJECT",
        "Trust approval is required before launching browser simulation.",
      );
      return true;
    }
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const scenarioId = String(body?.scenarioId || "sim-keyboard");
    const simulator = new ScenarioSimulatorEngine();
    try {
      const simResult = await simulator.runMultiUserAndNetworkScenario({
        targetUrl: ctx.config.app.baseUrl,
        allowedOrigin:
          ctx.config.app.allowedOrigins[0] || ctx.config.app.baseUrl,
        seed: Number(body?.seed ?? 42),
        simulateOfflineApi: scenarioId === "sim-offline" ? "/api/" : undefined,
        latencyMs: scenarioId === "sim-slow" ? 150 : undefined,
      });
      sendJson(res, 200, {
        schemaVersion: 1,
        data: {
          scenarioId,
          status:
            simResult.status === "PASS"
              ? "PASSED"
              : simResult.status === "BLOCKED"
                ? "BLOCKED"
                : "FAILED",
          targetBaseUrl: ctx.config.app.baseUrl,
          result: simResult,
        },
      });
    } catch (err: any) {
      sendJson(res, 200, {
        schemaVersion: 1,
        data: {
          scenarioId,
          status: "BLOCKED",
          targetBaseUrl: ctx.config.app.baseUrl,
          error: err?.message || String(err),
        },
      });
    }
    return true;
  }

  return false;
}
