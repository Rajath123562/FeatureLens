import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { ServerTokens, generateServerTokens, validateBearerToken } from "./auth.js";
import { DatabaseManager, ProjectRepository, FeatureRepository, WorkflowRepository, SessionRepository, RunRepository, JobRepository, ArtifactStore } from "@featurelens/storage";
import { FeatureLensConfig, redactHeaders } from "@featurelens/core";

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
  public readonly port: number;
  public readonly tokens: ServerTokens;
  public readonly projectDir: string;
  public readonly config: FeatureLensConfig;
  private db: DatabaseManager;
  private artifactStore: ArtifactStore;

  // Repositories
  private projectRepo: ProjectRepository;
  private featureRepo: FeatureRepository;
  private workflowRepo: WorkflowRepository;
  private sessionRepo: SessionRepository;
  private runRepo: RunRepository;
  private jobRepo: JobRepository;

  // SSE client connections
  private sseClients: Set<http.ServerResponse> = new Set();

  constructor(options: LocalServerOptions) {
    this.projectDir = path.resolve(options.projectDir);
    this.config = options.config;
    this.db = options.db;
    this.artifactStore = options.artifactStore;
    this.tokens = options.tokens || generateServerTokens();
    this.port = options.port || 0; // 0 = dynamic port

    this.projectRepo = new ProjectRepository(this.db);
    this.featureRepo = new FeatureRepository(this.db);
    this.workflowRepo = new WorkflowRepository(this.db);
    this.sessionRepo = new SessionRepository(this.db);
    this.runRepo = new RunRepository(this.db);
    this.jobRepo = new JobRepository(this.db);

    this.server = http.createServer(this.handleRequest.bind(this));
  }

  public async start(): Promise<{ port: number; url: string }> {
    return new Promise((resolve, reject) => {
      this.server.listen(this.port, "127.0.0.1", () => {
        const addr = this.server.address();
        if (typeof addr === "object" && addr) {
          const actualPort = addr.port;
          const url = `http://127.0.0.1:${actualPort}/#token=${this.tokens.sessionToken}`;
          resolve({ port: actualPort, url });
        } else {
          reject(new Error("Failed to get server address"));
        }
      });
      this.server.on("error", reject);
    });
  }

  public stop(): Promise<void> {
    return new Promise((resolve) => {
      for (const client of this.sseClients) {
        client.end();
      }
      this.sseClients.clear();
      this.server.close(() => resolve());
    });
  }

  public broadcastEvent(event: string, data: unknown): void {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of this.sseClients) {
      client.write(payload);
    }
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const host = req.headers.host || "";
    const origin = req.headers.origin;

    // 1. DNS Rebinding Protection: Host header must be 127.0.0.1 or localhost
    const hostName = host.split(":")[0];
    if (hostName !== "127.0.0.1" && hostName !== "localhost") {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ schemaVersion: 1, error: { code: "HOSTILE_HOST", message: "Forbidden Host header" } }));
      return;
    }

    // 2. CSRF Protection on Mutations: Check origin if present
    if (req.method === "POST" || req.method === "PATCH" || req.method === "PUT" || req.method === "DELETE") {
      if (origin) {
        try {
          const originUrl = new URL(origin);
          if (originUrl.hostname !== "127.0.0.1" && originUrl.hostname !== "localhost") {
            res.writeHead(403, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ schemaVersion: 1, error: { code: "HOSTILE_ORIGIN", message: "Forbidden Origin" } }));
            return;
          }
        } catch {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ schemaVersion: 1, error: { code: "INVALID_ORIGIN", message: "Invalid Origin header" } }));
          return;
        }
      }
    }

    const parsedUrl = new URL(req.url || "/", `http://${host}`);
    const pathname = parsedUrl.pathname;

    // Public health endpoint
    if (pathname === "/health" || pathname === "/api/v1/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ schemaVersion: 1, status: "ok", uptime: process.uptime() }));
      return;
    }

    // Backend collector endpoint (separate collector token)
    if (pathname === "/api/v1/collector/spans" && req.method === "POST") {
      if (!validateBearerToken(req.headers.authorization, this.tokens.collectorToken)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ schemaVersion: 1, error: { code: "UNAUTHORIZED_COLLECTOR", message: "Invalid collector token" } }));
        return;
      }
      const body = await this.readBodyJson(req, res);
      if (body === null) return;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ schemaVersion: 1, data: { received: true } }));
      return;
    }

    // Authenticated SSE events endpoint
    if (pathname === "/api/v1/events" && req.method === "GET") {
      const token = parsedUrl.searchParams.get("token") || req.headers.authorization?.replace(/^Bearer\s+/i, "");
      const tokenBuf = Buffer.from(token || "");
      const expectedBuf = Buffer.from(this.tokens.sessionToken);
      if (tokenBuf.length === 0 || tokenBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(tokenBuf, expectedBuf)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ schemaVersion: 1, error: { code: "UNAUTHORIZED", message: "Invalid session token" } }));
        return;
      }

      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive"
      });
      res.write("event: connected\ndata: {}\n\n");
      this.sseClients.add(res);

      req.on("close", () => {
        this.sseClients.delete(res);
      });
      return;
    }

    // All other /api/v1 endpoints require session bearer token
    if (pathname.startsWith("/api/v1/")) {
      if (!validateBearerToken(req.headers.authorization, this.tokens.sessionToken)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ schemaVersion: 1, error: { code: "UNAUTHORIZED", message: "Missing or invalid authorization token" } }));
        return;
      }

      await this.handleApiV1(pathname, req, res);
      return;
    }

    // Static UI asset serving from workbench dist if available
    let workbenchDist = path.resolve(this.projectDir, "apps/workbench/dist");
    if (!fs.existsSync(workbenchDist)) {
      workbenchDist = path.resolve(process.cwd(), "apps/workbench/dist");
    }
    if (fs.existsSync(workbenchDist)) {
      let filePath = path.join(workbenchDist, pathname === "/" ? "index.html" : pathname);
      if (!fs.existsSync(filePath)) {
        filePath = path.join(workbenchDist, "index.html"); // SPA fallback
      }
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath).toLowerCase();
        const mimeTypes: Record<string, string> = {
          ".html": "text/html; charset=utf-8",
          ".js": "application/javascript; charset=utf-8",
          ".css": "text/css; charset=utf-8",
          ".json": "application/json",
          ".png": "image/png",
          ".svg": "image/svg+xml"
        };
        const mime = mimeTypes[ext] || "application/octet-stream";
        res.writeHead(200, {
          "Content-Type": mime,
          "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' ws:;"
        });
        fs.createReadStream(filePath).pipe(res);
        return;
      }
    }

    // Fallback: 404
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ schemaVersion: 1, error: { code: "NOT_FOUND", message: `Route not found: ${pathname}` } }));
  }

  private async handleApiV1(pathname: string, req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const project = this.projectRepo.createOrGet(this.projectDir, "cfg-hash");

    // GET /api/v1/project
    if (pathname === "/api/v1/project" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        schemaVersion: 1,
        data: {
          id: project.id,
          projectDir: this.projectDir,
          config: this.config
        }
      }));
      return;
    }

    // GET /api/v1/features
    if (pathname === "/api/v1/features" && req.method === "GET") {
      const features = this.featureRepo.listByProject(project.id);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ schemaVersion: 1, data: features }));
      return;
    }

    // POST /api/v1/features
    if (pathname === "/api/v1/features" && req.method === "POST") {
      const body = await this.readBodyJson(req, res);
      if (body === null) return;
      const feat = this.featureRepo.create(project.id, body.name, body.description || "");
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ schemaVersion: 1, data: feat }));
      return;
    }

    // GET /api/v1/runs
    if (pathname === "/api/v1/runs" && req.method === "GET") {
      const runs = this.runRepo.listRuns(project.id);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ schemaVersion: 1, data: runs }));
      return;
    }

    // GET /api/v1/jobs/:id
    if (pathname.startsWith("/api/v1/jobs/") && req.method === "GET") {
      const jobId = pathname.slice("/api/v1/jobs/".length);
      const job = this.jobRepo.getJob(jobId);
      if (!job) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ schemaVersion: 1, error: { code: "NOT_FOUND", message: "Job not found" } }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ schemaVersion: 1, data: job }));
      return;
    }

    // Unmatched API endpoint
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ schemaVersion: 1, error: { code: "API_ROUTE_NOT_FOUND", message: `API route not found: ${pathname}` } }));
  }

  private readBodyJson(req: http.IncomingMessage, res: http.ServerResponse): Promise<any | null> {
    return new Promise((resolve) => {
      let body = "";
      let byteCount = 0;
      let rejected = false;
      const MAX_BYTES = 1024 * 1024; // 1 MiB limit

      req.on("data", (chunk: Buffer) => {
        if (rejected) return;
        byteCount += chunk.length;
        if (byteCount > MAX_BYTES) {
          rejected = true;
          res.writeHead(413, { "Content-Type": "application/json", "Connection": "close" });
          res.end(JSON.stringify({ schemaVersion: 1, error: { code: "PAYLOAD_TOO_LARGE", message: "Body exceeds 1 MiB limit" } }));
          req.resume();
          resolve(null);
          return;
        }
        body += chunk.toString("utf8");
      });

      req.on("end", () => {
        if (rejected) return;
        try {
          const parsed = body ? JSON.parse(body) : {};
          resolve(parsed);
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ schemaVersion: 1, error: { code: "INVALID_JSON", message: "Malformed JSON body" } }));
          resolve(null);
        }
      });

      req.on("error", () => {
        resolve(null);
      });
    });
  }
}
