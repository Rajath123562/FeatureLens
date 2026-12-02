import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import {
  ServerTokens,
  generateServerTokens,
  validateBearerToken,
} from "./auth.js";
import {
  DatabaseManager,
  ProjectRepository,
  FeatureRepository,
  WorkflowRepository,
  SessionRepository,
  RunRepository,
  JobRepository,
  MemoryRepository,
  ArtifactStore,
} from "@featurelens/storage";
import {
  FeatureLensConfig,
  computeCanonicalHash,
  isPathInsideRoot,
  redactObject,
} from "@featurelens/core";
import { WatchEngine } from "@featurelens/impact";
import {
  dispatchExtendedApiRoute,
  readTrustState,
  sendError,
  sendJson,
} from "./engine-routes.js";
import {
  createV2StateStore,
  dispatchV2Route,
  V2StateStore,
} from "./v2-routes.js";

export interface LocalServerOptions {
  projectDir: string;
  config: FeatureLensConfig;
  db: DatabaseManager;
  artifactStore: ArtifactStore;
  port?: number;
  tokens?: ServerTokens;
}

export class LocalServer {
  private server: http.Server;
  public port: number;
  public readonly tokens: ServerTokens;
  public readonly projectDir: string;
  public readonly config: FeatureLensConfig;
  private db: DatabaseManager;
  private artifactStore: ArtifactStore;

  private projectRepo: ProjectRepository;
  private featureRepo: FeatureRepository;
  private workflowRepo: WorkflowRepository;
  private sessionRepo: SessionRepository;
  private runRepo: RunRepository;
  private jobRepo: JobRepository;
  private memoryRepo: MemoryRepository;
  private watchEngine: WatchEngine;

  private sseClients: Set<http.ServerResponse> = new Set();
  private sseSeq = 0;
  private sseHistory: Array<{ id: number; event: string; data: unknown }> = [];
  private sseTickets: Map<string, number> = new Map();
  public actualPort = 0;
  private v2Store: V2StateStore = createV2StateStore();

  constructor(options: LocalServerOptions) {
    this.projectDir = path.resolve(options.projectDir);
    this.config = options.config;
    this.db = options.db;
    this.artifactStore = options.artifactStore;
    this.tokens = options.tokens || generateServerTokens();
    this.port = options.port || 0;

    this.projectRepo = new ProjectRepository(this.db);
    this.featureRepo = new FeatureRepository(this.db);
    this.workflowRepo = new WorkflowRepository(this.db);
    this.sessionRepo = new SessionRepository(this.db);
    this.runRepo = new RunRepository(this.db);
    this.jobRepo = new JobRepository(this.db);
    this.memoryRepo = new MemoryRepository(this.db);
    this.watchEngine = new WatchEngine({
      projectRoot: this.projectDir,
      debounceMs: 300,
    });
    this.watchEngine.pause();
    this.watchEngine.on("stabilized", (event: any) => {
      this.broadcastEvent("watch_stabilized", event);
    });
    this.watchEngine.on("changed", (event: any) => {
      this.broadcastEvent("watch_changed", event);
    });
    this.watchEngine.on("error", (err: unknown) => {
      this.broadcastEvent("watch_error", {
        message: err instanceof Error ? err.message : String(err),
      });
    });

    this.server = http.createServer(this.handleRequest.bind(this));
  }

  public async start(): Promise<{ port: number; url: string }> {
    this.jobRepo.recoverRunningJobs();
    return new Promise((resolve, reject) => {
      const onError = (err: Error) => reject(err);
      this.server.once("error", onError);
      this.server.listen(this.port, "127.0.0.1", () => {
        this.server.removeListener("error", onError);
        const addr = this.server.address();
        if (typeof addr === "object" && addr) {
          const actualPort = addr.port;
          this.actualPort = actualPort;
          if (this.port === 0) {
            this.port = actualPort;
          }
          const url = `http://127.0.0.1:${actualPort}/#token=${this.tokens.sessionToken}`;
          resolve({ port: actualPort, url });
        } else {
          reject(new Error("Failed to get server address"));
        }
      });
    });
  }

  public stop(): Promise<void> {
    this.watchEngine.stop();
    for (const ac of this.v2Store.abortControllers.values()) {
      ac.abort();
    }
    this.v2Store.abortControllers.clear();
    return new Promise((resolve) => {
      for (const client of this.sseClients) {
        try {
          client.end();
          client.destroy();
        } catch {
          // ignore already-closed socket
        }
      }
      this.sseClients.clear();
      this.server.close(() => resolve());
      this.server.closeIdleConnections?.();
      this.server.closeAllConnections?.();
    });
  }

  public broadcastEvent(event: string, data: unknown): void {
    const seq = ++this.sseSeq;
    const safeData = redactObject(data);
    this.sseHistory.push({ id: seq, event, data: safeData });
    if (this.sseHistory.length > 100) {
      this.sseHistory.shift();
    }
    const payload = `id: ${seq}\nevent: ${event}\ndata: ${JSON.stringify(safeData)}\n\n`;
    for (const client of this.sseClients) {
      if (client.writableEnded || client.destroyed) {
        this.sseClients.delete(client);
        continue;
      }
      try {
        client.write(payload);
      } catch {
        this.sseClients.delete(client);
      }
    }
  }

  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    try {
      await this.handleRequestInner(req, res);
    } catch (err) {
      if (!res.headersSent && !res.writableEnded) {
        const message =
          err instanceof URIError
            ? "Malformed request URL"
            : err instanceof Error
              ? err.message
              : "Internal server error";
        const status = err instanceof URIError ? 400 : 500;
        const code = err instanceof URIError ? "BAD_REQUEST" : "INTERNAL_ERROR";
        sendError(res, status, code, message);
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  }

  private async handleRequestInner(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");

    const host = (req.headers.host || "").trim();
    const origin = req.headers.origin;

    // 1. DNS Rebinding Protection (supports IPv4, localhost, and IPv6 [::1])
    let hostName = "";
    if (host.startsWith("[")) {
      const closeIdx = host.indexOf("]");
      hostName = closeIdx > 0 ? host.slice(1, closeIdx) : "";
    } else {
      hostName = host.split(":")[0] || "";
    }
    if (
      hostName !== "127.0.0.1" &&
      hostName !== "localhost" &&
      hostName !== "::1"
    ) {
      sendError(res, 403, "HOSTILE_HOST", "Forbidden Host header");
      return;
    }

    // 2. CSRF Protection on Mutations (loopback + exact port match)
    if (
      req.method === "POST" ||
      req.method === "PATCH" ||
      req.method === "PUT" ||
      req.method === "DELETE"
    ) {
      if (origin) {
        try {
          const originUrl = new URL(origin);
          const originPort =
            originUrl.port || (originUrl.protocol === "https:" ? "443" : "80");
          const isLoopback =
            originUrl.hostname === "127.0.0.1" ||
            originUrl.hostname === "localhost" ||
            originUrl.hostname === "::1" ||
            originUrl.hostname === "[::1]";
          if (
            !isLoopback ||
            (this.actualPort > 0 && originPort !== String(this.actualPort))
          ) {
            sendError(res, 403, "HOSTILE_ORIGIN", "Forbidden Origin");
            return;
          }
        } catch {
          sendError(res, 403, "INVALID_ORIGIN", "Invalid Origin header");
          return;
        }
      }
    }

    const parsedUrl = new URL(req.url || "/", `http://${host}`);
    const pathname = parsedUrl.pathname;

    if (pathname === "/health" || pathname === "/api/v1/health") {
      sendJson(res, 200, {
        schemaVersion: 1,
        status: "ok",
        uptime: process.uptime(),
      });
      return;
    }

    if (pathname === "/api/v1/collector/spans" && req.method === "POST") {
      if (
        !validateBearerToken(
          req.headers.authorization,
          this.tokens.collectorToken,
        )
      ) {
        sendError(
          res,
          401,
          "UNAUTHORIZED_COLLECTOR",
          "Invalid collector token",
        );
        return;
      }
      const body = await this.readBodyJson(req, res);
      if (body === null) return;
      const rawSpans = Array.isArray(body?.spans) ? body.spans : [body];
      const configHash = computeCanonicalHash(this.config);
      const project = this.projectRepo.createOrGet(this.projectDir, configHash);
      const safeSpans = rawSpans.slice(0, 200).map((s: any) => redactObject(s));
      const sessionId = `collector-${project.id}`;
      const existingSession = this.db
        .prepare("SELECT id FROM sessions WHERE id = ?")
        .get(sessionId);
      if (!existingSession) {
        this.db
          .prepare(
            "INSERT OR IGNORE INTO sessions (id, project_id, feature_id, mode, state, started_at) VALUES (?, ?, NULL, 'collector', 'recording', ?)",
          )
          .run(sessionId, project.id, new Date().toISOString());
      }
      const insertObs = this.db.prepare(
        "INSERT INTO observations (id, session_id, step_id, kind, sanitized_payload_json, timestamp, completeness) VALUES (?, ?, NULL, ?, ?, ?, 'COMPLETE')",
      );
      for (const span of safeSpans) {
        const kind =
          typeof span?.kind === "string"
            ? span.kind
            : typeof span?.type === "string"
              ? span.type
              : "span";
        insertObs.run(
          `obs_${crypto.randomBytes(8).toString("hex")}`,
          sessionId,
          kind,
          JSON.stringify(span),
          new Date().toISOString(),
        );
      }
      this.broadcastEvent("collector_spans", {
        projectId: project.id,
        count: safeSpans.length,
      });
      sendJson(res, 200, {
        schemaVersion: 1,
        data: { received: true, storedCount: safeSpans.length },
      });
      return;
    }

    if (
      (pathname === "/api/v1/events" || pathname === "/api/v2/events") &&
      req.method === "GET"
    ) {
      const ticket = parsedUrl.searchParams.get("ticket");
      let authorized = false;
      if (ticket) {
        const exp = this.sseTickets.get(ticket);
        this.sseTickets.delete(ticket);
        if (exp !== undefined && exp > Date.now()) {
          authorized = true;
        }
      }
      if (!authorized) {
        const allowQueryToken = pathname === "/api/v1/events";
        const bearerHeader = req.headers.authorization?.replace(
          /^Bearer\s+/i,
          "",
        );
        const token =
          bearerHeader ||
          (allowQueryToken ? parsedUrl.searchParams.get("token") : null);
        const tokenBuf = Buffer.from(token || "");
        const expectedBuf = Buffer.from(this.tokens.sessionToken);
        if (
          tokenBuf.length > 0 &&
          tokenBuf.length === expectedBuf.length &&
          crypto.timingSafeEqual(tokenBuf, expectedBuf)
        ) {
          authorized = true;
        }
      }
      if (!authorized) {
        sendError(
          res,
          401,
          "UNAUTHORIZED",
          "Invalid session token or SSE ticket",
        );
        return;
      }

      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(
        `id: ${this.sseSeq}\nevent: connected\ndata: {"seq":${this.sseSeq}}\n\n`,
      );
      const lastIdHeader = req.headers["last-event-id"];
      const lastId = Number(
        Array.isArray(lastIdHeader) ? lastIdHeader[0] : lastIdHeader,
      );
      if (Number.isFinite(lastId) && lastId > 0) {
        const oldest = this.sseHistory[0]?.id;
        if (oldest !== undefined && lastId < oldest - 1) {
          res.write(
            `event: dropped\ndata: {"reason":"Missed events older than buffer window"}\n\n`,
          );
        }
        for (const item of this.sseHistory) {
          if (item.id > lastId) {
            res.write(
              `id: ${item.id}\nevent: ${item.event}\ndata: ${JSON.stringify(item.data)}\n\n`,
            );
          }
        }
      }
      this.sseClients.add(res);
      req.on("close", () => this.sseClients.delete(res));
      res.on("close", () => this.sseClients.delete(res));
      return;
    }

    if (pathname.startsWith("/api/v1/") || pathname.startsWith("/api/v2/")) {
      if (
        !validateBearerToken(
          req.headers.authorization,
          this.tokens.sessionToken,
        )
      ) {
        sendError(
          res,
          401,
          "UNAUTHORIZED",
          "Missing or invalid authorization token",
        );
        return;
      }
      await this.handleApiV1(pathname, parsedUrl, req, res);
      return;
    }

    // Static UI asset serving from FeatureLens's own workbench dist FIRST (never hijack from untrusted target repo)
    const candidateDists = [
      path.resolve(import.meta.dirname, "../../../apps/workbench/dist"),
      path.resolve(process.cwd(), "apps/workbench/dist"),
    ];
    const workbenchDist =
      candidateDists.find((dir) => fs.existsSync(dir)) || "";
    if (workbenchDist) {
      const cleanRel =
        pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      if (!isPathInsideRoot(workbenchDist, cleanRel)) {
        sendError(
          res,
          403,
          "PATH_FORBIDDEN",
          "Asset path escapes workbench root",
        );
        return;
      }
      let filePath = path.join(workbenchDist, cleanRel);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(workbenchDist, "index.html");
      }
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath).toLowerCase();
        const mimeTypes: Record<string, string> = {
          ".html": "text/html; charset=utf-8",
          ".js": "application/javascript; charset=utf-8",
          ".css": "text/css; charset=utf-8",
          ".json": "application/json",
          ".png": "image/png",
          ".svg": "image/svg+xml",
        };
        res.writeHead(200, {
          "Content-Type": mimeTypes[ext] || "application/octet-stream",
          "Content-Security-Policy":
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' ws:;",
        });
        const stream = fs.createReadStream(filePath);
        stream.on("error", () => {
          if (!res.headersSent) {
            sendError(res, 500, "STATIC_READ_ERROR", "Failed to read asset");
          } else if (!res.destroyed) {
            res.destroy();
          }
        });
        res.on("close", () => {
          if (!stream.destroyed) stream.destroy();
        });
        stream.pipe(res);
        return;
      }
    }

    sendError(res, 404, "NOT_FOUND", `Route not found: ${pathname}`);
  }

  private async handleApiV1(
    pathname: string,
    parsedUrl: URL,
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const configHash = computeCanonicalHash(this.config);
    const project = this.projectRepo.createOrGet(this.projectDir, configHash);

    const explicitProjectHeader = req.headers["x-featurelens-project"];
    if (
      typeof explicitProjectHeader === "string" &&
      explicitProjectHeader.trim().length > 0 &&
      explicitProjectHeader !== project.id
    ) {
      sendError(
        res,
        403,
        "PROJECT_MISMATCH",
        `Requested project '${explicitProjectHeader}' does not match workspace project '${project.id}'.`,
      );
      return;
    }

    if (pathname === "/api/v2/events/ticket" && req.method === "POST") {
      const now = Date.now();
      for (const [t, exp] of this.sseTickets) {
        if (exp <= now) this.sseTickets.delete(t);
      }
      const ticket = crypto.randomBytes(24).toString("base64url");
      this.sseTickets.set(ticket, now + 30_000);
      sendJson(res, 201, {
        schemaVersion: 2,
        data: { ticket, expiresInMs: 30_000 },
      });
      return;
    }

    if (pathname === "/api/v1/project" && req.method === "GET") {
      const trust = readTrustState(this.projectDir, this.config);
      sendJson(res, 200, {
        schemaVersion: 1,
        data: {
          id: project.id,
          projectDir: this.projectDir,
          config: this.config,
          trust,
        },
      });
      return;
    }

    if (pathname === "/api/v1/features" && req.method === "GET") {
      const features = this.featureRepo.listByProject(project.id);
      sendJson(res, 200, { schemaVersion: 1, data: features });
      return;
    }

    if (pathname === "/api/v1/features" && req.method === "POST") {
      const body = await this.readBodyJson(req, res);
      if (body === null) return;
      if (!body.name || typeof body.name !== "string") {
        sendError(res, 400, "INVALID_INPUT", "Feature name is required");
        return;
      }
      const feat = this.featureRepo.create(
        project.id,
        body.name,
        body.description || "",
      );
      sendJson(res, 201, { schemaVersion: 1, data: feat });
      return;
    }

    if (pathname === "/api/v1/runs" && req.method === "GET") {
      const runs = this.runRepo.listRuns(project.id);
      sendJson(res, 200, { schemaVersion: 1, data: runs });
      return;
    }

    if (pathname.startsWith("/api/v1/jobs/") && req.method === "GET") {
      const jobId = pathname.slice("/api/v1/jobs/".length);
      const job = this.jobRepo.getJob(jobId, project.id);
      if (!job) {
        sendError(res, 404, "NOT_FOUND", "Job not found");
        return;
      }
      sendJson(res, 200, { schemaVersion: 1, data: job });
      return;
    }

    const routeCtx = {
      projectDir: this.projectDir,
      config: this.config,
      db: this.db,
      artifactStore: this.artifactStore,
      projectRepo: this.projectRepo,
      featureRepo: this.featureRepo,
      workflowRepo: this.workflowRepo,
      sessionRepo: this.sessionRepo,
      runRepo: this.runRepo,
      jobRepo: this.jobRepo,
      memoryRepo: this.memoryRepo,
      watchEngine: this.watchEngine,
      broadcastEvent: this.broadcastEvent.bind(this),
      readBodyJson: this.readBodyJson.bind(this),
    };

    const handledV2 = await dispatchV2Route(
      pathname,
      parsedUrl,
      req,
      res,
      routeCtx,
      this.v2Store,
    );
    if (handledV2) return;

    const handled = await dispatchExtendedApiRoute(
      pathname,
      parsedUrl,
      req,
      res,
      routeCtx,
    );

    if (!handled) {
      sendError(
        res,
        404,
        "API_ROUTE_NOT_FOUND",
        `API route not found: ${pathname}`,
      );
    }
  }

  private readBodyJson(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<any | null> {
    return new Promise((resolve) => {
      let body = "";
      let byteCount = 0;
      let rejected = false;
      const MAX_BYTES = 1024 * 1024;

      req.on("data", (chunk: Buffer) => {
        if (rejected) return;
        byteCount += chunk.length;
        if (byteCount > MAX_BYTES) {
          rejected = true;
          res.writeHead(413, {
            "Content-Type": "application/json",
            Connection: "close",
          });
          res.end(
            JSON.stringify({
              schemaVersion: 1,
              error: {
                code: "PAYLOAD_TOO_LARGE",
                message: "Body exceeds 1 MiB limit",
              },
            }),
          );
          req.resume();
          resolve(null);
          return;
        }
        body += chunk.toString("utf8");
      });

      req.on("end", () => {
        if (rejected) return;
        try {
          resolve(body ? JSON.parse(body) : {});
        } catch {
          sendError(res, 400, "INVALID_JSON", "Malformed JSON body");
          resolve(null);
        }
      });

      req.on("error", () => resolve(null));
    });
  }
}
