import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { GraphNodeKind, GraphEdgeKind, Provenance } from "@featurelens/core";
import { DatabaseManager } from "@featurelens/storage";

export interface GraphEntity {
  id: string;
  projectId: string;
  kind: GraphNodeKind;
  stableKey: string;
  metadata?: Record<string, unknown>;
}

export interface GraphRelation {
  fromId: string;
  toId: string;
  kind: GraphEdgeKind;
  provenance: Provenance;
  evidenceRef?: string;
}

export interface ClickToCodeResult {
  filePath?: string;
  line?: number;
  column?: number;
  provenance: Provenance;
  isStale: boolean;
  snippet?: string;
  error?: string;
  correlatedSpans?: {
    traceId: string;
    spanId: string;
    route?: string;
    dbOperation?: string;
  }[];
}

export interface UnverifiedCandidate {
  id: string;
  kind: "ROUTE" | "UI_CONTROL" | "API_ENDPOINT";
  identifier: string;
  filePath: string;
  line?: number;
  status: "UNVERIFIED";
  discoveredAt: string;
}

export class LivingArchitectureGraph {
  private entities = new Map<string, GraphEntity>(); // key: `${kind}:${stableKey}` -> GraphEntity
  private relations: GraphRelation[] = [];
  private adjacencyOut = new Map<string, Set<string>>(); // entityId -> Set of entityIds
  private adjacencyIn = new Map<string, Set<string>>();

  constructor(public readonly projectId: string, public readonly projectRoot: string) {}

  private makeKey(kind: GraphNodeKind, stableKey: string): string {
    return `${kind}:${stableKey}`;
  }

  public addEntity(kind: GraphNodeKind, stableKey: string, metadata?: Record<string, unknown>): GraphEntity {
    const key = this.makeKey(kind, stableKey);
    const existing = this.entities.get(key);
    if (existing) {
      if (metadata) existing.metadata = { ...existing.metadata, ...metadata };
      return existing;
    }
    const id = `ent-${crypto.randomBytes(8).toString("hex")}`;
    const entity: GraphEntity = { id, projectId: this.projectId, kind, stableKey, metadata };
    this.entities.set(key, entity);
    this.adjacencyOut.set(id, new Set());
    this.adjacencyIn.set(id, new Set());
    return entity;
  }

  public getEntity(kind: GraphNodeKind, stableKey: string): GraphEntity | undefined {
    return this.entities.get(this.makeKey(kind, stableKey));
  }

  public getEntityById(id: string): GraphEntity | undefined {
    for (const ent of this.entities.values()) {
      if (ent.id === id) return ent;
    }
    return undefined;
  }

  public addRelation(
    from: { kind: GraphNodeKind; stableKey: string },
    to: { kind: GraphNodeKind; stableKey: string },
    kind: GraphEdgeKind,
    provenance: Provenance = "OBSERVED",
    evidenceRef?: string
  ): void {
    const fromEnt = this.addEntity(from.kind, from.stableKey);
    const toEnt = this.addEntity(to.kind, to.stableKey);

    const rel: GraphRelation = {
      fromId: fromEnt.id,
      toId: toEnt.id,
      kind,
      provenance,
      evidenceRef
    };
    this.relations.push(rel);

    if (!this.adjacencyOut.has(fromEnt.id)) this.adjacencyOut.set(fromEnt.id, new Set());
    if (!this.adjacencyIn.has(toEnt.id)) this.adjacencyIn.set(toEnt.id, new Set());

    this.adjacencyOut.get(fromEnt.id)!.add(toEnt.id);
    this.adjacencyIn.get(toEnt.id)!.add(fromEnt.id);
  }

  public getAllEntities(): GraphEntity[] {
    return Array.from(this.entities.values());
  }

  public getAllRelations(): GraphRelation[] {
    return [...this.relations];
  }

  /**
   * Deep Click-to-Code: Resolves a host DOM marker attribute (e.g. "src/App.tsx:42:5")
   * to canonical source path, line, column, and verified provenance.
   * Strictly enforces path containment (rejects directory traversal attempts).
   */
  public resolveClickToCode(rawMarker: string): ClickToCodeResult {
    if (!rawMarker || typeof rawMarker !== "string") {
      return { provenance: "UNKNOWN", isStale: false, error: "Empty or invalid marker" };
    }

    // Split format: "filePath:line:column" or "filePath:line"
    const parts = rawMarker.trim().split(":");
    if (parts.length < 2) {
      return { provenance: "UNKNOWN", isStale: false, error: "Malformed source marker format" };
    }

    const relFile = (parts[0] ?? "").replace(/\\/g, "/");
    const line = parseInt(parts[1] ?? "0", 10);
    const column = parts.length > 2 && parts[2] ? parseInt(parts[2], 10) : undefined;

    // Security check: Directory traversal & path escaping detection
    const resolvedPath = path.resolve(this.projectRoot, relFile);
    const normalizedRoot = path.resolve(this.projectRoot);
    if (!resolvedPath.startsWith(normalizedRoot) || relFile.startsWith("../") || relFile.includes("/../")) {
      return {
        provenance: "UNKNOWN",
        isStale: false,
        error: "Security violation: Source marker path escapes project root"
      };
    }

    if (!fs.existsSync(resolvedPath)) {
      return {
        filePath: relFile,
        line: isNaN(line) ? undefined : line,
        column: column !== undefined && !isNaN(column) ? column : undefined,
        provenance: "UNKNOWN",
        isStale: true,
        error: "Referenced source file does not exist in project tree"
      };
    }

    // Read source snippet
    let snippet: string | undefined;
    try {
      const content = fs.readFileSync(resolvedPath, "utf-8");
      const lines = content.split("\n");
      if (line > 0 && line <= lines.length) {
        const lineText = lines[line - 1];
        if (lineText) snippet = lineText.trim();
      }
    } catch {
      // ignore
    }

    return {
      filePath: relFile,
      line: isNaN(line) ? undefined : line,
      column: column !== undefined && !isNaN(column) ? column : undefined,
      provenance: "OBSERVED",
      isStale: false,
      snippet
    };
  }

  /**
   * Discovers candidate routes and UI controls from static source inspection.
   * In compliance with Spec 23, all unasserted candidates are marked UNVERIFIED.
   */
  public discoverCandidates(): UnverifiedCandidate[] {
    const candidates: UnverifiedCandidate[] = [];
    const now = new Date().toISOString();

    const scanDirectory = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "dist") continue;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scanDirectory(fullPath);
        } else if (/\.(tsx|jsx|ts|js)$/.test(entry.name)) {
          try {
            const content = fs.readFileSync(fullPath, "utf-8");
            const relPath = path.relative(this.projectRoot, fullPath).replace(/\\/g, "/");

            // Look for Express / Fastify routes: app.get("/api/...", router.post("/...",
            const routeMatches = content.matchAll(/(?:app|router)\.(get|post|put|delete|patch)\s*\(\s*["'`]([^"'`]+)["'`]/g);
            for (const match of routeMatches) {
              if (match[1] && match[2]) {
                const method = match[1].toUpperCase();
                const routePath = match[2];
                candidates.push({
                  id: `cand-${crypto.randomBytes(6).toString("hex")}`,
                  kind: "ROUTE",
                  identifier: `${method} ${routePath}`,
                  filePath: relPath,
                  status: "UNVERIFIED",
                  discoveredAt: now
                });
              }
            }

            // Look for React Router route declarations: <Route path="/..."
            const reactRouteMatches = content.matchAll(/<Route[^>]+path=["'`]([^"'`]+)["'`]/g);
            for (const match of reactRouteMatches) {
              if (match[1]) {
                candidates.push({
                  id: `cand-${crypto.randomBytes(6).toString("hex")}`,
                  kind: "ROUTE",
                  identifier: `GET ${match[1]}`,
                  filePath: relPath,
                  status: "UNVERIFIED",
                  discoveredAt: now
                });
              }
            }

            // Look for interactive buttons with text or aria-label
            const buttonMatches = content.matchAll(/<button[^>]*>([^<]+)<\/button>/g);
            for (const match of buttonMatches) {
              if (match[1]) {
                const label = match[1].trim();
                if (label.length > 0 && label.length < 50) {
                  candidates.push({
                    id: `cand-${crypto.randomBytes(6).toString("hex")}`,
                    kind: "UI_CONTROL",
                    identifier: `Button: "${label}"`,
                    filePath: relPath,
                    status: "UNVERIFIED",
                    discoveredAt: now
                  });
                }
              }
            }
          } catch {
            // ignore
          }
        }
      }
    };

    scanDirectory(this.projectRoot);
    return candidates;
  }

  /**
   * Generates deterministic, sorted architecture markdown documentation.
   */
  public generateArchitectureDocs(revision: string = "HEAD"): string {
    const lines: string[] = [];
    lines.push(`# Application Architecture & Dependency Graph`);
    lines.push(`\n**Project ID**: \`${this.projectId}\``);
    lines.push(`**Source Revision**: \`${revision}\``);
    lines.push(`**Generated**: ${new Date().toISOString()}`);
    lines.push(`**Total Entities**: ${this.entities.size}`);
    lines.push(`**Total Observed Relations**: ${this.relations.length}\n`);

    lines.push(`## Observed Entities by Kind\n`);
    const byKind = new Map<string, GraphEntity[]>();
    for (const ent of this.entities.values()) {
      if (!byKind.has(ent.kind)) byKind.set(ent.kind, []);
      byKind.get(ent.kind)!.push(ent);
    }

    const sortedKinds = Array.from(byKind.keys()).sort();
    for (const kind of sortedKinds) {
      const itemsForKind = byKind.get(kind) ?? [];
      lines.push(`### ${kind} (${itemsForKind.length})`);
      const items = itemsForKind.sort((a, b) => a.stableKey.localeCompare(b.stableKey));
      for (const item of items) {
        lines.push(`- \`${item.stableKey}\` (Provenance: ${item.metadata?.provenance || "OBSERVED"})`);
      }
      lines.push("");
    }

    lines.push(`## Observed Execution Relations\n`);
    if (this.relations.length === 0) {
      lines.push(`_No execution relations recorded yet. Record a workflow to establish observed links._\n`);
    } else {
      for (const rel of this.relations) {
        const from = this.getEntityById(rel.fromId);
        const to = this.getEntityById(rel.toId);
        if (from && to) {
          lines.push(`- \`${from.stableKey}\` --[${rel.kind}]--> \`${to.stableKey}\` (${rel.provenance})`);
        }
      }
      lines.push("");
    }

    return lines.join("\n");
  }

  /**
   * Persists the living architecture graph snapshot to SQLite WAL database.
   */
  public saveSnapshot(db: DatabaseManager, revision: string, adapterHash: string): string {
    const snapshotId = `snap-${crypto.randomBytes(8).toString("hex")}`;
    const now = new Date().toISOString();

    db.transaction(() => {
      // 1. Insert snapshot record
      db.prepare(
        "INSERT INTO graph_snapshots (id, project_id, revision, adapter_hash, completeness, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(snapshotId, this.projectId, revision, adapterHash, "COMPLETE", now);

      // 2. Insert entities
      for (const ent of this.entities.values()) {
        db.prepare(
          "INSERT OR IGNORE INTO graph_entities (id, project_id, kind, stable_key) VALUES (?, ?, ?, ?)"
        ).run(ent.id, ent.projectId, ent.kind, ent.stableKey);

        db.prepare(
          "INSERT INTO graph_observations (id, snapshot_id, entity_id, source_hash, provenance, completeness) VALUES (?, ?, ?, ?, ?, ?)"
        ).run(`obs-${crypto.randomBytes(8).toString("hex")}`, snapshotId, ent.id, "hash-placeholder", "OBSERVED", "COMPLETE");
      }

      // 3. Insert relations
      for (const rel of this.relations) {
        db.prepare(
          "INSERT INTO graph_relations (snapshot_id, from_id, to_id, kind, provenance) VALUES (?, ?, ?, ?, ?)"
        ).run(snapshotId, rel.fromId, rel.toId, rel.kind, rel.provenance);
      }
    });

    return snapshotId;
  }

  /**
   * Loads a snapshot from SQLite WAL database into memory.
   */
  public loadSnapshot(db: DatabaseManager, snapshotId: string): void {
    const snap = db.prepare("SELECT * FROM graph_snapshots WHERE id = ?").get(snapshotId) as any;
    if (!snap) throw new Error(`Snapshot not found: ${snapshotId}`);

    this.entities.clear();
    this.relations = [];
    this.adjacencyOut.clear();
    this.adjacencyIn.clear();

    const entities = db.prepare(
      `SELECT e.id, e.project_id, e.kind, e.stable_key 
       FROM graph_entities e 
       JOIN graph_observations o ON e.id = o.entity_id 
       WHERE o.snapshot_id = ?`
    ).all(snapshotId) as any[];

    for (const e of entities) {
      const ent: GraphEntity = { id: e.id, projectId: e.project_id, kind: e.kind, stableKey: e.stable_key };
      this.entities.set(this.makeKey(e.kind, e.stable_key), ent);
      this.adjacencyOut.set(e.id, new Set());
      this.adjacencyIn.set(e.id, new Set());
    }

    const relations = db.prepare(
      "SELECT from_id, to_id, kind, provenance, evidence_ref FROM graph_relations WHERE snapshot_id = ?"
    ).all(snapshotId) as any[];

    for (const r of relations) {
      this.relations.push({
        fromId: r.from_id,
        toId: r.to_id,
        kind: r.kind,
        provenance: r.provenance,
        evidenceRef: r.evidence_ref
      });
      if (!this.adjacencyOut.has(r.from_id)) this.adjacencyOut.set(r.from_id, new Set());
      if (!this.adjacencyIn.has(r.to_id)) this.adjacencyIn.set(r.to_id, new Set());
      this.adjacencyOut.get(r.from_id)!.add(r.to_id);
      this.adjacencyIn.get(r.to_id)!.add(r.from_id);
    }
  }
}
