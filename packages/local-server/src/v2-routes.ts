import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import {
  Workflow,
  computeCanonicalHash,
  isPathInsideRoot,
  redactObject,
  resolvePathInsideRoot,
  resolveSpawnCommand,
} from "@featurelens/core";
import {
  BugTimeMachine,
  ChangeImpactRadar,
  ContextStudio,
  LivingArchitectureGraph,
  RepairArena,
  RootCauseAssistant,
  StaticDependencyGraph,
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
import { EvidencePassportManager } from "@featurelens/report";
import {
  RouteContext,
  readTrustState,
  sendError,
  sendJson,
} from "./engine-routes.js";

export type V2JobState =
  | "QUEUED"
  | "RUNNING"
  | "CANCELLING"
  | "COMPLETE"
  | "FAILED"
  | "BLOCKED"
  | "CANCELLED"
  | "INCOMPLETE";

const UNSAFE_SHELL_METACHARS = /[&|<>^%!()\r\n\0]/;

async function getFreeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHttpHealth(
  url: string,
  timeoutMs: number,
  isAborted: () => boolean,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (isAborted()) return false;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (res.status < 500) return true;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

export function killWorktreeProcessTree(
  child: { pid?: number; kill: (signal?: NodeJS.Signals | number) => boolean },
  platform: NodeJS.Platform = process.platform,
  killFn: (
    pid: number,
    signal?: NodeJS.Signals | number,
  ) => true = process.kill.bind(process),
  forceKillDelayMs = 1000,
): void {
  const pid = child?.pid;
  if (!pid) return;
  if (platform === "win32") {
    try {
      execFileSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } catch {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
    return;
  }

  try {
    killFn(-pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      // ESRCH / already exited
    }
  }
  const killTimer = setTimeout(() => {
    try {
      killFn(-pid, "SIGKILL");
    } catch {
      try {
        killFn(pid, "SIGKILL");
      } catch {
        // already exited
      }
    }
  }, forceKillDelayMs);
  killTimer.unref?.();
}
export async function verifyWorkflowInWorktree(
  wtDir: string,
  ctx: RouteContext,
  workflow: Workflow,
  signal?: AbortSignal,
): Promise<"PASS" | "FAIL" | "UNTESTABLE"> {
  if (signal?.aborted) return "UNTESTABLE";

  let child: ReturnType<typeof spawn> | null = null;
  let targetBaseUrl = ctx.config.app.baseUrl;

  try {
    if (ctx.config.app.mode === "managed" && ctx.config.app.start) {
      const { file, args, cwd } = ctx.config.app.start;
      if (
        UNSAFE_SHELL_METACHARS.test(file) ||
        args.some((a) => UNSAFE_SHELL_METACHARS.test(a))
      ) {
        return "UNTESTABLE";
      }
      const safeCwd = cwd
        ? resolvePathInsideRoot(wtDir, cwd, { allowRoot: true })
        : wtDir;
      const port = await getFreeLoopbackPort();
      targetBaseUrl = `http://127.0.0.1:${port}`;

      const safeEnv: Record<string, string> = {
        NODE_ENV: "development",
        PORT: String(port),
      };
      for (const k of [
        "PATH",
        "Path",
        "SystemRoot",
        "ComSpec",
        "TEMP",
        "TMP",
        "HOME",
        "USERPROFILE",
      ]) {
        if (process.env[k]) safeEnv[k] = process.env[k]!;
      }

      const resolvedSpawn = resolveSpawnCommand(file, args, {
        envPath: safeEnv.PATH || safeEnv.Path || "",
      });
      const spawnExe = resolvedSpawn.executable;
      const spawnArgs = resolvedSpawn.args;

      let earlyExit = false;
      child = spawn(spawnExe, spawnArgs, {
        cwd: safeCwd,
        stdio: ["ignore", "pipe", "pipe"],
        shell: false,
        detached: process.platform !== "win32",
        env: safeEnv,
      });
      child.stdout?.resume();
      child.stderr?.resume();
      child.once("exit", () => {
        earlyExit = true;
      });
      child.once("error", () => {
        earlyExit = true;
      });

      const healthPath = ctx.config.app.healthPath || "/";
      const healthy = await waitForHttpHealth(
        `${targetBaseUrl}${healthPath}`,
        10000,
        () => earlyExit || Boolean(signal?.aborted),
      );
      if (!healthy) return "UNTESTABLE";
    }

    const runner = new ReplayRunner();
    try {
      const res = await runner.runWorkflow(workflow, {
        baseUrl: targetBaseUrl,
        allowlistOrigins: [targetBaseUrl],
        stepTimeoutMs: ctx.config.replay?.stepTimeoutMs ?? 5000,
        runTimeoutMs: ctx.config.replay?.runTimeoutMs ?? 30000,
      });
      return res.status === "PASS" ? "PASS" : "FAIL";
    } finally {
      await runner.close().catch(() => {});
    }
  } catch {
    return "UNTESTABLE";
  } finally {
    if (child) {
      killWorktreeProcessTree(child);
    }
  }
}

export async function executeRealArenaComparison(
  ctx: RouteContext,
  projectId: string,
  baseRef: string,
  rawCandidates: any[],
  signal?: AbortSignal,
  targetFeatureId?: string,
) {
  const candidates = rawCandidates.slice(0, 3).map((c, idx) => ({
    id: String(c?.id || `cand-${idx + 1}`),
    name: String(c?.name || `Candidate ${idx + 1}`),
    patchContent:
      typeof c?.patchContent === "string"
        ? c.patchContent
        : typeof c?.diffPatch === "string"
          ? c.diffPatch
          : "",
    linesChanged: Number(c?.linesChanged ?? 0),
  }));

  const features = ctx.featureRepo.listByProject(projectId);
  const approvedEntries: Array<{ featureId: string; workflow: Workflow }> = [];
  for (const feat of features) {
    const wfVer = ctx.workflowRepo.getLatestApprovedVersion(feat.id);
    if (wfVer) {
      approvedEntries.push({
        featureId: feat.id,
        workflow: JSON.parse(wfVer.canonical_json) as Workflow,
      });
    }
  }

  const targetEntry =
    (targetFeatureId
      ? approvedEntries.find((e) => e.featureId === targetFeatureId)
      : undefined) ||
    approvedEntries[0] ||
    null;
  const siblingEntries = targetEntry
    ? approvedEntries.filter((e) => e !== targetEntry)
    : [];

  const arena = new RepairArena();
  const comparison = await arena.compareWorktreePatches({
    repoRoot: ctx.projectDir,
    baseRef,
    candidates,
    verifierFn: async (wtDir) => {
      if (!targetEntry) {
        return { fixesTarget: false, regressedWorkflowsCount: 0 };
      }
      const targetOutcome = await verifyWorkflowInWorktree(
        wtDir,
        ctx,
        targetEntry.workflow,
        signal,
      );
      let regressedWorkflowsCount = 0;
      for (const sibling of siblingEntries) {
        if (signal?.aborted) break;
        const sibOutcome = await verifyWorkflowInWorktree(
          wtDir,
          ctx,
          sibling.workflow,
          signal,
        );
        if (sibOutcome === "FAIL") {
          regressedWorkflowsCount++;
        }
      }
      return {
        fixesTarget: targetOutcome === "PASS",
        regressedWorkflowsCount,
      };
    },
  });

  ctx.db.transaction(() => {
    ctx.db
      .prepare(
        "INSERT INTO arena_jobs (id, project_id, base_ref, status, created_at, completed_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        comparison.jobId,
        projectId,
        baseRef,
        comparison.verdict,
        comparison.evaluatedAt,
        comparison.evaluatedAt,
      );

    for (const res of comparison.candidates) {
      const orig = candidates.find((c) => c.id === res.candidateId);
      const patchHash = crypto
        .createHash("sha256")
        .update(orig?.patchContent ?? "")
        .digest("hex");
      ctx.db
        .prepare(
          "INSERT INTO arena_candidates (id, job_id, patch_path, patch_hash, status, result_summary_json) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(
          `${comparison.jobId}-${res.candidateId}`,
          comparison.jobId,
          orig?.name ?? res.name,
          patchHash,
          res.disqualified
            ? "DISQUALIFIED"
            : res.fixedTargetDefect
              ? "PASSED"
              : "FAILED",
          JSON.stringify(res),
        );
    }
  });

  return comparison;
}

export interface V2TrackedJob {
  id: string;
  projectId: string;
  kind: string;
  state: V2JobState;
  verdict?: string;
  createdAt: string;
  updatedAt: string;
  endedAt?: string;
  abortController: AbortController;
  result?: unknown;
  error?: { code: string; message: string };
}

export interface V2StateStore {
  abortControllers: Map<string, AbortController>;
}

export function createV2StateStore(): V2StateStore {
  return {
    abortControllers: new Map(),
  };
}

function parsePagination(parsedUrl: URL): { limit: number; offset: number } {
  const rawLimit = Number(parsedUrl.searchParams.get("limit") ?? "50");
  const rawOffset = Number(parsedUrl.searchParams.get("offset") ?? "0");
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(200, Math.floor(rawLimit)))
    : 50;
  const offset = Number.isFinite(rawOffset)
    ? Math.max(0, Math.floor(rawOffset))
    : 0;
  return { limit, offset };
}

function getIdempotencyKey(
  req: http.IncomingMessage,
  projectId: string,
  routeKey: string,
): string | null {
  const header = req.headers["idempotency-key"];
  const key = Array.isArray(header) ? header[0] : header;
  if (!key || !key.trim()) return null;
  return `${projectId}:${routeKey}:${key.trim()}`;
}

function sendIdempotentJson(
  res: http.ServerResponse,
  ctx: RouteContext,
  projectId: string,
  idemKey: string | null,
  statusCode: number,
  payload: unknown,
): void {
  if (idemKey) {
    ctx.jobRepo.saveIdempotencyKey(idemKey, projectId, statusCode, payload);
  }
  sendJson(res, statusCode, payload);
}

function toV2JobState(
  dbJob: {
    id: string;
    state: string;
    verdict?: string | null;
    error_code?: string | null;
  },
  store: V2StateStore,
): string {
  const ac = store.abortControllers.get(dbJob.id);
  if (dbJob.state === "queued") return "QUEUED";
  if (dbJob.state === "running") {
    return ac?.signal.aborted ? "CANCELLING" : "RUNNING";
  }
  if (dbJob.state === "completed") return "COMPLETE";
  if (dbJob.state === "cancelled") return "CANCELLED";
  if (
    dbJob.verdict === "INCOMPLETE" ||
    dbJob.error_code === "CRASH_RECOVERED"
  ) {
    return "INCOMPLETE";
  }
  if (dbJob.verdict === "BLOCKED") return "BLOCKED";
  return "FAILED";
}

function toV2JobView(dbJob: any, store: V2StateStore): Record<string, unknown> {
  let result: unknown = undefined;
  let error: unknown = undefined;
  if (dbJob.result_json) {
    try {
      result = JSON.parse(dbJob.result_json);
    } catch {
      result = dbJob.result_json;
    }
  }
  if (dbJob.error_json) {
    try {
      error = JSON.parse(dbJob.error_json);
    } catch {
      error = { code: dbJob.error_code || "ERROR", message: dbJob.error_json };
    }
  } else if (dbJob.error_code) {
    error = { code: dbJob.error_code, message: dbJob.error_code };
  }
  return {
    id: dbJob.id,
    projectId: dbJob.project_id,
    kind: dbJob.kind,
    state: toV2JobState(dbJob, store),
    verdict: dbJob.verdict ?? undefined,
    createdAt: dbJob.started_at,
    updatedAt: dbJob.updated_at ?? dbJob.started_at,
    endedAt: dbJob.ended_at ?? undefined,
    result,
    error,
  };
}

function createAsyncJob(
  store: V2StateStore,
  projectId: string,
  kind: string,
  ctx: RouteContext,
): V2TrackedJob {
  const now = new Date().toISOString();
  const job: V2TrackedJob = {
    id: `job_${crypto.randomBytes(8).toString("hex")}`,
    projectId,
    kind,
    state: "QUEUED",
    createdAt: now,
    updatedAt: now,
    abortController: new AbortController(),
  };
  store.abortControllers.set(job.id, job.abortController);
  ctx.jobRepo.createJob(job.id, kind, projectId);
  ctx.broadcastEvent("job_queued", {
    jobId: job.id,
    projectId,
    kind,
    state: job.state,
  });
  return job;
}

export async function dispatchV2Route(
  pathname: string,
  parsedUrl: URL,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  ctx: RouteContext,
  store: V2StateStore,
): Promise<boolean> {
  if (!pathname.startsWith("/api/v2/")) {
    return false;
  }

  const configHash = computeCanonicalHash(ctx.config);
  const project = ctx.projectRepo.createOrGet(ctx.projectDir, configHash);

  const explicitProjectHeader = req.headers["x-featurelens-project"];
  if (
    typeof explicitProjectHeader === "string" &&
    explicitProjectHeader.trim() &&
    explicitProjectHeader.trim() !== project.id
  ) {
    sendError(
      res,
      403,
      "CROSS_PROJECT_DENIED",
      `Requested project '${explicitProjectHeader}' does not match workspace project '${project.id}'.`,
    );
    return true;
  }

  const idemKey =
    req.method === "POST"
      ? getIdempotencyKey(req, project.id, `${req.method}:${pathname}`)
      : null;
  if (idemKey) {
    const cached = ctx.jobRepo.getIdempotencyKey(idemKey, project.id);
    if (cached) {
      sendJson(res, cached.statusCode, cached.payload);
      return true;
    }
  }

  const { limit, offset } = parsePagination(parsedUrl);

  // GET /api/v2/graphs/snapshots
  if (pathname === "/api/v2/graphs/snapshots" && req.method === "GET") {
    const rows = ctx.db
      .prepare(
        "SELECT * FROM graph_snapshots WHERE project_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?",
      )
      .all(project.id, limit, offset);
    sendJson(res, 200, {
      schemaVersion: 2,
      data: { items: rows, limit, offset },
    });
    return true;
  }

  // POST /api/v2/graphs/query
  if (pathname === "/api/v2/graphs/query" && req.method === "POST") {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const kindFilter = typeof body?.kind === "string" ? body.kind : null;
    const pathFilter = typeof body?.path === "string" ? body.path : null;
    const rows = (
      kindFilter
        ? ctx.db
            .prepare(
              "SELECT * FROM graph_entities WHERE project_id = ? AND kind = ? LIMIT ? OFFSET ?",
            )
            .all(project.id, kindFilter, limit, offset)
        : ctx.db
            .prepare(
              "SELECT * FROM graph_entities WHERE project_id = ? LIMIT ? OFFSET ?",
            )
            .all(project.id, limit, offset)
    ) as any[];
    const filtered = pathFilter
      ? rows.filter((r) => String(r.stable_key).includes(pathFilter))
      : rows;
    sendJson(res, 200, {
      schemaVersion: 2,
      data: { items: filtered, limit, offset },
    });
    return true;
  }

  // GET /api/v2/snapshots
  if (pathname === "/api/v2/snapshots" && req.method === "GET") {
    const rows = ctx.db
      .prepare(
        `SELECT bs.* FROM behavior_snapshots bs
         JOIN runs r ON r.id = bs.run_id
         WHERE r.project_id = ?
         ORDER BY bs.created_at DESC LIMIT ? OFFSET ?`,
      )
      .all(project.id, limit, offset);
    sendJson(res, 200, {
      schemaVersion: 2,
      data: { items: rows, limit, offset },
    });
    return true;
  }

  // POST /api/v2/snapshots
  if (pathname === "/api/v2/snapshots" && req.method === "POST") {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const runId = typeof body?.runId === "string" ? body.runId : "";
    if (!runId) {
      sendError(res, 400, "INVALID_INPUT", "runId is required");
      return true;
    }
    const run = ctx.runRepo.getRun(runId);
    if (!run || run.project_id !== project.id) {
      sendError(res, 404, "NOT_FOUND", `Run '${runId}' not found for project`);
      return true;
    }
    const results = ctx.db
      .prepare("SELECT * FROM results WHERE run_id = ?")
      .all(run.id) as any[];
    const snapshot: BehaviourSnapshot = {
      schemaVersion: 1,
      id: `bsnap_${crypto.randomBytes(6).toString("hex")}`,
      workflowId: results[0]?.workflow_version_id || "workspace",
      revision: run.head_fingerprint || configHash.slice(0, 12),
      fixtureHash: String(body?.fixtureHash || "default"),
      environmentHash: `${process.platform}:${process.arch}:${process.version}`,
      viewport: body?.viewport || { width: 1280, height: 720 },
      locale: String(body?.locale || "en-US"),
      observations: results.map((r, idx) => ({
        domain: "DOM" as const,
        key: `result:${idx}:${r.workflow_version_id}`,
        value: { verdict: r.verdict, reasons: r.reason_json },
      })),
      capturedAt: new Date().toISOString(),
    };
    const canonicalJson = JSON.stringify(snapshot);
    const sha256 = crypto
      .createHash("sha256")
      .update(canonicalJson)
      .digest("hex");
    ctx.db
      .prepare(
        `INSERT INTO behavior_snapshots (id, run_id, workflow_hash, fixture_hash, environment_hash, contract_hash, canonical_json, sha256, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      )
      .run(
        snapshot.id,
        run.id,
        run.head_fingerprint || configHash,
        snapshot.fixtureHash || "default",
        snapshot.environmentHash || `${process.platform}:${process.arch}`,
        canonicalJson,
        sha256,
        snapshot.capturedAt,
      );
    sendIdempotentJson(res, ctx, project.id, idemKey, 201, {
      schemaVersion: 2,
      data: { snapshotId: snapshot.id, sha256, snapshot },
    });
    return true;
  }

  // GET /api/v2/diffs & POST /api/v2/diffs
  if (pathname === "/api/v2/diffs" && req.method === "GET") {
    const rows = ctx.db
      .prepare(
        `SELECT bd.* FROM behavior_diffs bd
         JOIN behavior_snapshots bs ON bs.id = bd.to_id
         JOIN runs r ON r.id = bs.run_id
         WHERE r.project_id = ?
         ORDER BY bd.created_at DESC LIMIT ? OFFSET ?`,
      )
      .all(project.id, limit, offset);
    sendJson(res, 200, {
      schemaVersion: 2,
      data: { items: rows, limit, offset },
    });
    return true;
  }

  if (pathname === "/api/v2/diffs" && req.method === "POST") {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const fromId = typeof body?.fromId === "string" ? body.fromId : "";
    const toId = typeof body?.toId === "string" ? body.toId : "";
    if (!fromId || !toId) {
      sendError(res, 400, "INVALID_INPUT", "fromId and toId are required");
      return true;
    }
    const baseRow = ctx.db
      .prepare(
        `SELECT bs.* FROM behavior_snapshots bs JOIN runs r ON r.id = bs.run_id WHERE bs.id = ? AND r.project_id = ?`,
      )
      .get(fromId, project.id) as any;
    const candRow = ctx.db
      .prepare(
        `SELECT bs.* FROM behavior_snapshots bs JOIN runs r ON r.id = bs.run_id WHERE bs.id = ? AND r.project_id = ?`,
      )
      .get(toId, project.id) as any;
    if (!baseRow || !candRow) {
      sendError(res, 404, "NOT_FOUND", "Snapshot not found for project");
      return true;
    }
    const diff = new BehaviourDiffEngine().diff(
      JSON.parse(baseRow.canonical_json),
      JSON.parse(candRow.canonical_json),
    );
    const diffId = `bdiff_${crypto.randomBytes(6).toString("hex")}`;
    const diffStatus = diff.comparable
      ? diff.summary.failed > 0
        ? "FAIL"
        : "PASS"
      : "INCOMPARABLE";
    ctx.db
      .prepare(
        `INSERT INTO behavior_diffs (id, from_id, to_id, comparator_hash, status, artifact_id, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?)`,
      )
      .run(diffId, fromId, toId, "v1", diffStatus, new Date().toISOString());
    sendIdempotentJson(res, ctx, project.id, idemKey, 201, {
      schemaVersion: 2,
      data: { id: diffId, diff },
    });
    return true;
  }

  // GET /api/v2/contracts, GET /api/v2/contracts/:id
  if (pathname === "/api/v2/contracts" && req.method === "GET") {
    const rows = ctx.db
      .prepare(
        `SELECT c.id, c.name, c.created_at, cv.version, cv.status, cv.sha256, cv.canonical_json, cv.approved_at, cv.reason, cv.actor
         FROM contracts c
         LEFT JOIN contract_versions cv ON cv.contract_id = c.id
         WHERE c.project_id = ?
         ORDER BY c.created_at DESC, cv.version DESC LIMIT ? OFFSET ?`,
      )
      .all(project.id, limit, offset);
    sendJson(res, 200, {
      schemaVersion: 2,
      data: { items: rows, limit, offset },
    });
    return true;
  }

  if (
    pathname.startsWith("/api/v2/contracts/") &&
    !pathname.endsWith("/approve") &&
    !pathname.endsWith("/revoke") &&
    !pathname.endsWith("/check") &&
    pathname !== "/api/v2/contracts/drafts" &&
    req.method === "GET"
  ) {
    const contractId = pathname.slice("/api/v2/contracts/".length);
    const rows = ctx.db
      .prepare(
        `SELECT c.id, c.name, c.created_at, cv.version, cv.status, cv.sha256, cv.canonical_json, cv.approved_at, cv.reason, cv.actor
         FROM contracts c
         LEFT JOIN contract_versions cv ON cv.contract_id = c.id
         WHERE c.id = ? AND c.project_id = ?
         ORDER BY cv.version DESC`,
      )
      .all(contractId, project.id) as any[];
    if (rows.length === 0) {
      sendError(res, 404, "NOT_FOUND", `Contract '${contractId}' not found`);
      return true;
    }
    sendJson(res, 200, {
      schemaVersion: 2,
      data: { contractId, versions: rows },
    });
    return true;
  }

  // POST /api/v2/contracts/drafts
  if (pathname === "/api/v2/contracts/drafts" && req.method === "POST") {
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
    sendIdempotentJson(res, ctx, project.id, idemKey, 201, {
      schemaVersion: 2,
      data: { ...draft, sha256 },
    });
    return true;
  }

  // POST /api/v2/contracts/:id/approve | /revoke | /check
  if (
    pathname.startsWith("/api/v2/contracts/") &&
    (pathname.endsWith("/approve") ||
      pathname.endsWith("/revoke") ||
      pathname.endsWith("/check")) &&
    req.method === "POST"
  ) {
    const action = pathname.endsWith("/approve")
      ? "approve"
      : pathname.endsWith("/revoke")
        ? "revoke"
        : "check";
    const contractId = pathname.slice(
      "/api/v2/contracts/".length,
      -(action.length + 1),
    );
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;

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

    if (action === "check") {
      const contract = JSON.parse(latest.canonical_json);
      const diffItems = Array.isArray(body?.diffItems) ? body.diffItems : [];
      const evaluation = new ChangeContractManager().evaluateDiff(
        contract,
        diffItems,
      );
      sendJson(res, 200, {
        schemaVersion: 2,
        data: { contractId, evaluation },
      });
      return true;
    }

    const expectedSha = body?.expectedSha256 || body?.expectedHash;
    if (!expectedSha) {
      sendError(
        res,
        409,
        "STALE_CONTRACT_HASH",
        "Optimistic expectedSha256 is required and must match current contract hash.",
      );
      return true;
    }

    if (action === "approve") {
      const trust = readTrustState(ctx.projectDir, ctx.config);
      if (!trust.approved) {
        sendError(
          res,
          403,
          "UNTRUSTED_PROJECT",
          "Trust must be approved before approving contracts.",
        );
        return true;
      }
    }

    const nextStatus = action === "approve" ? "APPROVED" : "REVOKED";
    const now = new Date().toISOString();
    const txResult = ctx.db.transaction(() => {
      const current = ctx.db
        .prepare(
          `SELECT cv.* FROM contract_versions cv
           JOIN contracts c ON c.id = cv.contract_id
           WHERE cv.contract_id = ? AND c.project_id = ?
           ORDER BY cv.version DESC LIMIT 1`,
        )
        .get(contractId, project.id) as any;
      if (!current) {
        return {
          ok: false as const,
          status: 404,
          code: "NOT_FOUND",
          message: `Contract '${contractId}' not found`,
        };
      }
      if (expectedSha !== current.sha256) {
        return {
          ok: false as const,
          status: 409,
          code: "STALE_CONTRACT_HASH",
          message:
            "Optimistic expectedSha256 is required and must match current contract hash.",
        };
      }
      if (action === "approve" && current.status === "REVOKED") {
        return {
          ok: false as const,
          status: 409,
          code: "REVOKED_CONTRACT",
          message:
            "Revoked contract cannot be approved without a new revision.",
        };
      }
      const nextCanonicalObj = {
        ...JSON.parse(current.canonical_json),
        status: nextStatus,
      };
      const updatedCanonical = JSON.stringify(nextCanonicalObj);
      const nextSha256 = computeCanonicalHash(nextCanonicalObj);
      const info = ctx.db
        .prepare(
          "UPDATE contract_versions SET status = ?, sha256 = ?, canonical_json = ?, approved_at = ?, reason = ?, actor = ? WHERE id = ? AND sha256 = ?",
        )
        .run(
          nextStatus,
          nextSha256,
          updatedCanonical,
          action === "approve" ? now : current.approved_at,
          String(body?.reason || nextStatus),
          "api-v2",
          current.id,
          current.sha256,
        );
      if (info.changes === 0) {
        return {
          ok: false as const,
          status: 409,
          code: "STALE_CONTRACT_HASH",
          message: "Contract modified concurrently.",
        };
      }
      return { ok: true as const, sha256: nextSha256 };
    });

    if (!txResult.ok) {
      sendError(res, txResult.status, txResult.code, txResult.message);
      return true;
    }

    sendIdempotentJson(res, ctx, project.id, idemKey, 200, {
      schemaVersion: 2,
      data: { id: contractId, status: nextStatus, sha256: txResult.sha256 },
    });
    return true;
  }

  // POST /api/v2/preflights
  if (pathname === "/api/v2/preflights" && req.method === "POST") {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const proposedFiles = Array.isArray(body?.paths)
      ? body.paths.map(String)
      : [];
    const features = ctx.featureRepo.listByProject(project.id);
    const workflows = features
      .map((f) => ctx.workflowRepo.getLatestApprovedVersion(f.id))
      .filter((w): w is NonNullable<typeof w> => Boolean(w))
      .map((w) => JSON.parse(w.canonical_json));
    const impact = new ChangeImpactRadar({
      projectRoot: ctx.projectDir,
      staticGraph: new StaticDependencyGraph(ctx.projectDir),
    }).evaluateImpact(
      proposedFiles.map((p: string) => ({ path: p, status: "modified" })),
      workflows.map((wf) => ({
        workflow: wf,
        evidence: { workflowId: wf.id, observedFiles: [], incomplete: true },
      })),
    );
    const preflight = new ContextStudio().generatePreflight(
      ctx.projectDir,
      proposedFiles,
      impact.selectedWorkflows.map((w) => w.id),
    );
    sendJson(res, 200, { schemaVersion: 2, data: { preflight, impact } });
    return true;
  }

  // Watch endpoints (/api/v2/watch/start|pause|resume|stop)
  if (pathname.startsWith("/api/v2/watch/") && req.method === "POST") {
    const sub = pathname.slice("/api/v2/watch/".length);
    if (sub === "start") ctx.watchEngine.start();
    else if (sub === "pause") ctx.watchEngine.pause();
    else if (sub === "resume") ctx.watchEngine.resume();
    else if (sub === "stop") ctx.watchEngine.stop();
    else return false;
    const nextState = ctx.watchEngine.getState();
    ctx.db
      .prepare(
        "INSERT INTO watch_events (id, project_id, revision, state, reason, at) VALUES (?, ?, 'HEAD', ?, ?, ?)",
      )
      .run(
        crypto.randomUUID(),
        project.id,
        nextState,
        `API v2 watch/${sub}`,
        new Date().toISOString(),
      );
    sendJson(res, 200, { schemaVersion: 2, data: { state: nextState } });
    return true;
  }

  // Async background jobs: history / explore / flaky / arena
  if (
    (pathname === "/api/v2/history/jobs" ||
      pathname === "/api/v2/explore/jobs" ||
      pathname === "/api/v2/flaky/jobs" ||
      pathname === "/api/v2/arena/jobs") &&
    req.method === "POST"
  ) {
    const trust = readTrustState(ctx.projectDir, ctx.config);
    if (!trust.approved) {
      sendError(
        res,
        403,
        "UNTRUSTED_PROJECT",
        "Project trust must be approved before queueing execution jobs.",
      );
      return true;
    }
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;

    const kind = pathname.split("/")[3] || "job";
    const job = createAsyncJob(store, project.id, kind, ctx);

    const safeUpdateJob = (
      id: string,
      state: "running" | "completed" | "failed" | "cancelled",
      errorCode?: string,
      extra?: { verdict?: string; result?: unknown; error?: unknown },
    ) => {
      try {
        ctx.jobRepo.updateJobState(id, state, errorCode, extra);
      } catch (err: any) {
        // Ignore teardown race when LocalServer / CLI closed SQLite before an aborted job finished unwinding.
        if (err?.code !== "ERR_INVALID_STATE") throw err;
      }
    };

    // Queue asynchronous execution and immediately return 202
    setImmediate(async () => {
      try {
        if (job.abortController.signal.aborted) {
          job.state = "CANCELLED";
          job.endedAt = new Date().toISOString();
          safeUpdateJob(job.id, "cancelled", undefined, {
            verdict: "CANCELLED",
          });
          return;
        }
        job.state = "RUNNING";
        job.updatedAt = new Date().toISOString();
        safeUpdateJob(job.id, "running");

        try {
          if (kind === "explore") {
            const sim = new ScenarioSimulatorEngine();
            const scenarioId = String(body?.scenarioId || "keyboard-only");
            const result = await sim.runMultiUserAndNetworkScenario({
              targetUrl: ctx.config.app.baseUrl,
              allowedOrigin:
                ctx.config.app.allowedOrigins[0] || ctx.config.app.baseUrl,
              seed: Number(body?.seed ?? 1),
              simulateOfflineApi:
                scenarioId === "sim-offline" ? "/api/" : undefined,
              latencyMs: scenarioId === "sim-slow" ? 150 : undefined,
              signal: job.abortController.signal,
            });
            job.result = result;
            job.verdict = result.status;
            job.state =
              result.status === "PASS"
                ? "COMPLETE"
                : result.status === "CANCELLED"
                  ? "CANCELLED"
                  : result.status === "BLOCKED"
                    ? "BLOCKED"
                    : "FAILED";
          } else if (kind === "flaky") {
            const featureId = String(body?.featureId || "");
            const attempts = Math.max(
              2,
              Math.min(10, Number(body?.attempts ?? 3)),
            );
            const feat = featureId ? ctx.featureRepo.getById(featureId) : null;
            const wfVer =
              feat && feat.project_id === project.id
                ? ctx.workflowRepo.getLatestApprovedVersion(featureId)
                : null;
            if (!wfVer) {
              job.state = "FAILED";
              job.error = {
                code: "WORKFLOW_NOT_FOUND",
                message: `Approved workflow not found for '${featureId}'`,
              };
            } else {
              const wf = JSON.parse(wfVer.canonical_json);
              const runner = new ReplayRunner();
              try {
                const analyzer = new FlakyTestAnalyzer();
                const out = await analyzer.analyze(
                  wf.id,
                  attempts,
                  async () => {
                    if (job.abortController.signal.aborted) {
                      return { outcome: "INFRA_ERROR", error: "Cancelled" };
                    }
                    const resWf = await runner.runWorkflow(wf, {
                      baseUrl: ctx.config.app.baseUrl,
                      allowlistOrigins: ctx.config.app.allowedOrigins,
                      stepTimeoutMs: ctx.config.replay.stepTimeoutMs,
                      runTimeoutMs: ctx.config.replay.runTimeoutMs,
                    });
                    return {
                      outcome:
                        resWf.status === "PASS"
                          ? "PASS"
                          : resWf.status === "FAIL"
                            ? "FAIL"
                            : "INFRA_ERROR",
                      error: resWf.error,
                    };
                  },
                );
                job.result = out;
                job.verdict = out.classification;
                job.state = "COMPLETE";
              } finally {
                await runner.close();
              }
            }
          } else if (kind === "history") {
            const goodRef = String(body?.goodRef || "HEAD~1");
            const badRef = String(body?.badRef || "HEAD");
            const featureId = String(body?.featureId || "");
            const feat = featureId ? ctx.featureRepo.getById(featureId) : null;
            const wfVer =
              feat && feat.project_id === project.id
                ? ctx.workflowRepo.getLatestApprovedVersion(featureId)
                : null;
            if (!wfVer) {
              job.state = "BLOCKED";
              job.verdict = "BLOCKED";
              job.error = {
                code: "WORKFLOW_NOT_FOUND",
                message: "Approved workflow required for history investigation",
              };
            } else {
              const workflow = JSON.parse(wfVer.canonical_json) as Workflow;
              const timeMachine = new BugTimeMachine();
              const resHist = await timeMachine.investigate({
                repoRoot: ctx.projectDir,
                goodRef,
                badRef,
                maxCommits: Math.min(20, Number(body?.maxCommits ?? 10)),
                signal: job.abortController.signal,
                testCommitFn: async (wtDir) =>
                  verifyWorkflowInWorktree(
                    wtDir,
                    ctx,
                    workflow,
                    job.abortController.signal,
                  ),
              });
              job.result = resHist;
              job.verdict = resHist.status;
              job.state =
                resHist.status === "CANCELLED" ? "CANCELLED" : "COMPLETE";
            }
          } else if (kind === "arena") {
            const candidates = Array.isArray(body?.candidates)
              ? body.candidates
              : [];
            const baseRef = String(body?.baseRef || "HEAD");
            const resArena = await executeRealArenaComparison(
              ctx,
              project.id,
              baseRef,
              candidates,
              job.abortController.signal,
              typeof body?.targetFeatureId === "string"
                ? body.targetFeatureId
                : undefined,
            );
            job.result = resArena;
            job.verdict = resArena.verdict;
            job.state = "COMPLETE";
          }
        } catch (err: any) {
          if (job.abortController.signal.aborted) {
            job.state = "CANCELLED";
          } else {
            job.state = "FAILED";
            job.error = {
              code: "JOB_EXECUTION_ERROR",
              message: err?.message || String(err),
            };
          }
        }

        job.endedAt = new Date().toISOString();
        job.updatedAt = job.endedAt;
        safeUpdateJob(
          job.id,
          job.state === "COMPLETE"
            ? "completed"
            : job.state === "CANCELLED"
              ? "cancelled"
              : "failed",
          job.error?.code,
          {
            verdict:
              job.verdict || (job.state === "BLOCKED" ? "BLOCKED" : undefined),
            result: job.result,
            error: job.error,
          },
        );
        ctx.broadcastEvent("job_updated", {
          jobId: job.id,
          projectId: project.id,
          kind: job.kind,
          state: job.state,
          verdict: job.verdict,
        });
      } finally {
        store.abortControllers.delete(job.id);
      }
    });

    sendIdempotentJson(res, ctx, project.id, idemKey, 202, {
      schemaVersion: 2,
      data: {
        jobId: job.id,
        kind: job.kind,
        state: job.state,
        createdAt: job.createdAt,
      },
    });
    return true;
  }

  // GET /api/v2/jobs (paginated list)
  if (pathname === "/api/v2/jobs" && req.method === "GET") {
    const dbJobs = ctx.jobRepo.listJobs(project.id, limit, offset);
    sendJson(res, 200, {
      schemaVersion: 2,
      data: {
        items: dbJobs.map((j) => toV2JobView(j, store)),
        limit,
        offset,
      },
    });
    return true;
  }

  // GET /api/v2/jobs/:id & POST /api/v2/jobs/:id/cancel
  if (pathname.startsWith("/api/v2/jobs/") && req.method === "GET") {
    const jobId = pathname.slice("/api/v2/jobs/".length);
    const dbJob = ctx.jobRepo.getJob(jobId, project.id);
    if (!dbJob) {
      sendError(res, 404, "NOT_FOUND", `Job '${jobId}' not found`);
      return true;
    }
    sendJson(res, 200, { schemaVersion: 2, data: toV2JobView(dbJob, store) });
    return true;
  }

  if (
    pathname.startsWith("/api/v2/jobs/") &&
    pathname.endsWith("/cancel") &&
    req.method === "POST"
  ) {
    const jobId = pathname.slice("/api/v2/jobs/".length, -"/cancel".length);
    const dbJob = ctx.jobRepo.getJob(jobId, project.id);
    if (!dbJob) {
      sendError(res, 404, "NOT_FOUND", `Job '${jobId}' not found`);
      return true;
    }
    let nextState = toV2JobState(dbJob, store);
    if (dbJob.state === "queued" || dbJob.state === "running") {
      const ac = store.abortControllers.get(jobId);
      if (ac) {
        ac.abort();
        nextState = "CANCELLING";
      } else {
        nextState = "CANCELLED";
      }
      ctx.jobRepo.updateJobState(jobId, "cancelled");
      ctx.broadcastEvent("job_cancelling", { jobId, projectId: project.id });
    }
    sendJson(res, 202, {
      schemaVersion: 2,
      data: { jobId, state: nextState },
    });
    return true;
  }

  // GET /api/v2/diagnoses
  if (pathname === "/api/v2/diagnoses" && req.method === "GET") {
    const rows = ctx.db
      .prepare(
        `SELECT d.* FROM diagnoses d
         JOIN runs r ON r.id = d.run_id
         WHERE r.project_id = ?
         ORDER BY d.created_at DESC LIMIT ? OFFSET ?`,
      )
      .all(project.id, limit, offset);
    sendJson(res, 200, {
      schemaVersion: 2,
      data: { items: rows, limit, offset },
    });
    return true;
  }

  // POST /api/v2/context/preview & POST /api/v2/context/export
  if (
    (pathname === "/api/v2/context/preview" ||
      pathname === "/api/v2/context/export") &&
    req.method === "POST"
  ) {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const maxBytes = Number.isFinite(Number(body?.maxBytes))
      ? Number(body.maxBytes)
      : 32768;
    const task = String(body?.task || "Inspect workspace regressions");
    const relFiles = Array.isArray(body?.files) ? body.files.map(String) : [];
    const safeFiles = relFiles
      .filter((f: string) => isPathInsideRoot(ctx.projectDir, f))
      .map((rel: string) => {
        const abs = resolvePathInsideRoot(ctx.projectDir, rel);
        return fs.existsSync(abs)
          ? { path: rel, content: fs.readFileSync(abs, "utf8") }
          : null;
      })
      .filter((x: any): x is { path: string; content: string } => x !== null);
    const bounded = new ContextStudio().buildContext(
      { task, projectRoot: ctx.projectDir, maxBytes },
      undefined,
      safeFiles,
    );
    if (pathname === "/api/v2/context/export") {
      const artifact = ctx.artifactStore.saveArtifact({
        relativePath: `context/context-${Date.now()}.json`,
        content: JSON.stringify(bounded, null, 2),
        mime: "application/json",
      });
      sendIdempotentJson(res, ctx, project.id, idemKey, 201, {
        schemaVersion: 2,
        data: { context: bounded, artifact },
      });
      return true;
    }
    sendJson(res, 200, { schemaVersion: 2, data: { context: bounded } });
    return true;
  }

  // POST /api/v2/handover/inspect
  if (pathname === "/api/v2/handover/inspect" && req.method === "POST") {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const sanitized = redactObject(body?.handover ?? {});
    sendJson(res, 200, {
      schemaVersion: 2,
      data: {
        inspectedOnly: true,
        imported: false,
        sanitizedHandover: sanitized,
      },
    });
    return true;
  }

  // GET /api/v2/passports, POST /api/v2/passports, POST /api/v2/passports/verify
  if (pathname === "/api/v2/passports" && req.method === "GET") {
    const rows = ctx.db
      .prepare(
        "SELECT * FROM passports WHERE project_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?",
      )
      .all(project.id, limit, offset);
    sendJson(res, 200, {
      schemaVersion: 2,
      data: { items: rows, limit, offset },
    });
    return true;
  }

  if (pathname === "/api/v2/passports" && req.method === "POST") {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    const runId = typeof body?.runId === "string" ? body.runId : "";
    const run = ctx.runRepo.getRun(runId);
    if (!run || run.project_id !== project.id) {
      sendError(res, 404, "NOT_FOUND", `Run '${runId}' not found for project`);
      return true;
    }
    const mgr = new EvidencePassportManager();
    const passport = mgr.createPassport({
      schemaVersion: 1,
      projectId: project.id,
      sourceCommit: run.head_fingerprint,
      treeFingerprint: run.head_fingerprint,
      runId: run.id,
      status:
        run.status === "PASSED_ALL" || run.status === "PASSED_SELECTED"
          ? "PASSED"
          : run.status === "FAILED"
            ? "FAILED"
            : "INCOMPLETE",
      verifierDigest: configHash,
      assertionResults: [],
      evidenceManifest: [],
    });
    const canonical = JSON.stringify(passport);
    ctx.db
      .prepare(
        `INSERT INTO passports (id, project_id, run_id, canonical_json, sha256, artifact_id, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?)`,
      )
      .run(
        passport.passportId,
        project.id,
        run.id,
        canonical,
        passport.sha256 || "",
        passport.createdAt,
      );
    sendIdempotentJson(res, ctx, project.id, idemKey, 201, {
      schemaVersion: 2,
      data: passport,
    });
    return true;
  }

  if (pathname === "/api/v2/passports/verify" && req.method === "POST") {
    const body = await ctx.readBodyJson(req, res);
    if (body === null) return true;
    if (!body?.passport) {
      sendError(res, 400, "INVALID_INPUT", "passport payload is required");
      return true;
    }
    const verification = new EvidencePassportManager().verifyPassport(
      body.passport,
      ctx.artifactStore.rootDir,
    );
    sendJson(res, 200, { schemaVersion: 2, data: verification });
    return true;
  }

  // GET /api/v2/gates & POST /api/v2/release/verify
  if (pathname === "/api/v2/gates" && req.method === "GET") {
    const rows = ctx.db
      .prepare(
        "SELECT * FROM gate_evidence ORDER BY created_at DESC LIMIT ? OFFSET ?",
      )
      .all(limit, offset);
    sendJson(res, 200, {
      schemaVersion: 2,
      data: { items: rows, limit, offset },
    });
    return true;
  }

  if (pathname === "/api/v2/release/verify" && req.method === "POST") {
    const gateFile = path.join(
      ctx.projectDir,
      "release-evidence/graphite/GATE_RESULTS.json",
    );
    if (!fs.existsSync(gateFile)) {
      sendJson(res, 200, {
        schemaVersion: 2,
        data: {
          valid: false,
          verdict: "NOT READY",
          reason: "GATE_RESULTS.json missing",
        },
      });
      return true;
    }
    const data = JSON.parse(fs.readFileSync(gateFile, "utf8"));
    sendJson(res, 200, { schemaVersion: 2, data });
    return true;
  }

  return false;
}
