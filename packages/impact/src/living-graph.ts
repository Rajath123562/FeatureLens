import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  GraphNodeKind,
  GraphEdgeKind,
  Provenance,
  isPathInsideRoot,
} from "@featurelens/core";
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
  private entities = new Map<string, GraphEntity>();
  private relations: GraphRelation[] = [];
  private adjacencyOut = new Map<string, Set<string>>();
  private adjacencyIn = new Map<string, Set<string>>();

  constructor(
    public readonly projectId: string,
    public readonly projectRoot: string,
  ) {}

  private makeKey(kind: GraphNodeKind, stableKey: string): string {
    return `${kind}:${stableKey}`;
  }

  public addEntity(
    kind: GraphNodeKind,
    stableKey: string,
    metadata?: Record<string, unknown>,
  ): GraphEntity {
    const key = this.makeKey(kind, stableKey);
    const existing = this.entities.get(key);
    if (existing) {
      if (metadata) existing.metadata = { ...existing.metadata, ...metadata };
      return existing;
    }
    const id = `ent-${crypto.randomBytes(8).toString("hex")}`;
    const entity: GraphEntity = {
      id,
      projectId: this.projectId,
      kind,
      stableKey,
      metadata,
    };
    this.entities.set(key, entity);
    this.adjacencyOut.set(id, new Set());
    this.adjacencyIn.set(id, new Set());
    return entity;
  }

  public getEntity(
    kind: GraphNodeKind,
    stableKey: string,
  ): GraphEntity | undefined {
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
    evidenceRef?: string,
  ): void {
    const fromEnt = this.addEntity(from.kind, from.stableKey);
    const toEnt = this.addEntity(to.kind, to.stableKey);

    const rel: GraphRelation = {
      fromId: fromEnt.id,
      toId: toEnt.id,
      kind,
      provenance,
      evidenceRef,
    };
    this.relations.push(rel);

    if (!this.adjacencyOut.has(fromEnt.id))
      this.adjacencyOut.set(fromEnt.id, new Set());
    if (!this.adjacencyIn.has(toEnt.id))
      this.adjacencyIn.set(toEnt.id, new Set());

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
   * Deep Click-to-Code: Resolves a host DOM marker attribute (e.g. "src/App.tsx:42:5"
   * or Windows "C:\\repo\\src\\App.tsx:42:5") with strict path containment.
   */
  public resolveClickToCode(rawMarker: string): ClickToCodeResult {
    if (!rawMarker || typeof rawMarker !== "string") {
      return {
        provenance: "UNKNOWN",
        isStale: false,
        error: "Empty or invalid marker",
      };
    }

    const trimmed = rawMarker.trim();
    const match = trimmed.match(/^(.+?):(\d+)(?::(\d+))?$/);
    if (!match) {
      return {
        provenance: "UNKNOWN",
        isStale: false,
        error: "Malformed source marker format",
      };
    }

    const rawFile = (match[1] ?? "").replace(/\\/g, "/");
    const line = parseInt(match[2] ?? "0", 10);
    const column = match[3] ? parseInt(match[3], 10) : undefined;

    if (!isPathInsideRoot(this.projectRoot, rawFile)) {
      return {
        provenance: "UNKNOWN",
        isStale: false,
        error: "Security violation: Source marker path escapes project root",
      };
    }

    const resolvedPath = path.resolve(this.projectRoot, rawFile);
    const displayPath =
      path.relative(this.projectRoot, resolvedPath).replace(/\\/g, "/") ||
      rawFile;

    if (!fs.existsSync(resolvedPath)) {
      return {
        filePath: displayPath,
        line: Number.isNaN(line) ? undefined : line,
        column:
          column !== undefined && !Number.isNaN(column) ? column : undefined,
        provenance: "UNKNOWN",
        isStale: true,
        error: "Referenced source file does not exist in project tree",
      };
    }

    let snippet: string | undefined;
    const content = fs.readFileSync(resolvedPath, "utf-8");
    const lines = content.split("\n");
    if (line > 0 && line <= lines.length) {
      const lineText = lines[line - 1];
      if (lineText) snippet = lineText.trim();
    }

    // Collect correlated observed HTTP/DB edges linked to this source file
    const correlatedSpans: ClickToCodeResult["correlatedSpans"] = [];
    const srcEnt =
      this.getEntity("SOURCE_FILE", displayPath) ||
      this.getEntity("SOURCE_FILE", rawFile);
    if (srcEnt) {
      for (const rel of this.relations) {
        if (rel.fromId === srcEnt.id || rel.toId === srcEnt.id) {
          const peerId = rel.fromId === srcEnt.id ? rel.toId : rel.fromId;
          const peer = this.getEntityById(peerId);
          if (
            peer &&
            (peer.kind === "HTTP_OPERATION" || peer.kind === "DB_ENTITY")
          ) {
            correlatedSpans.push({
              traceId: rel.evidenceRef || "observed",
              spanId: peer.id,
              route:
                peer.kind === "HTTP_OPERATION" ? peer.stableKey : undefined,
              dbOperation:
                peer.kind === "DB_ENTITY" ? peer.stableKey : undefined,
            });
          }
        }
      }
    }

    return {
      filePath: displayPath,
      line: Number.isNaN(line) ? undefined : line,
      column:
        column !== undefined && !Number.isNaN(column) ? column : undefined,
      provenance: "OBSERVED",
      isStale: false,
      snippet,
      correlatedSpans,
    };
  }

  public discoverCandidates(
    knownVerifiedRoutes: Set<string> = new Set(),
  ): UnverifiedCandidate[] {
    const candidates: UnverifiedCandidate[] = [];
    const seen = new Set<string>();
    const now = new Date().toISOString();

    const scanDirectory = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (
          entry.name === "node_modules" ||
          entry.name === ".git" ||
          entry.name === "dist" ||
          entry.name === ".featurelens" ||
          entry.name === "release-evidence"
        ) {
          continue;
        }
        const fullPath = path.join(dir, entry.name);
        if (!isPathInsideRoot(this.projectRoot, fullPath)) {
          continue;
        }
        if (entry.isDirectory()) {
          scanDirectory(fullPath);
        } else if (entry.isFile() && /\.(ts|tsx|js|jsx)$/.test(entry.name)) {
          const content = fs.readFileSync(fullPath, "utf8");
          const lines = content.split("\n");
          const relFile = path
            .relative(this.projectRoot, fullPath)
            .replace(/\\/g, "/");

          for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
            const lineText = lines[lineIdx] || "";
            const routeMatches = lineText.matchAll(
              /(?:app|router)\.(get|post|put|delete|patch)\s*\(\s*["'](\/[^"']*)["']/gi,
            );
            for (const m of routeMatches) {
              const method = m[1]!.toUpperCase();
              const routePath = m[2]!;
              const identifier = `${method} ${routePath}`;
              if (
                !knownVerifiedRoutes.has(routePath) &&
                !seen.has(identifier)
              ) {
                seen.add(identifier);
                candidates.push({
                  id: `cand-${crypto.randomBytes(4).toString("hex")}`,
                  kind: "ROUTE",
                  identifier,
                  filePath: relFile,
                  line: lineIdx + 1,
                  status: "UNVERIFIED",
                  discoveredAt: now,
                });
              }
            }

            const btnMatches = lineText.matchAll(
              /<button[^>]*>([^<]+)<\/button>/gi,
            );
            for (const bm of btnMatches) {
              const label = bm[1]!.trim();
              if (!label) continue;
              const identifier = `button:${label}`;
              if (
                !knownVerifiedRoutes.has(identifier) &&
                !seen.has(identifier)
              ) {
                seen.add(identifier);
                candidates.push({
                  id: `cand-${crypto.randomBytes(4).toString("hex")}`,
                  kind: "UI_CONTROL",
                  identifier,
                  filePath: relFile,
                  line: lineIdx + 1,
                  status: "UNVERIFIED",
                  discoveredAt: now,
                });
              }
            }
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
  public generateArchitectureDocs(
    revision: string = "HEAD",
    generatedAt?: string,
  ): string {
    const lines: string[] = [];
    lines.push(`# Application Architecture & Dependency Graph`);
    lines.push(`\n**Project ID**: \`${this.projectId}\``);
    lines.push(`**Source Revision**: \`${revision}\``);
    if (generatedAt) {
      lines.push(`**Generated**: ${generatedAt}`);
    }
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
      const itemsForKind = [...(byKind.get(kind) ?? [])].sort((a, b) =>
        a.stableKey.localeCompare(b.stableKey),
      );
      lines.push(`### ${kind} (${itemsForKind.length})`);
      for (const item of itemsForKind) {
        lines.push(
          `- \`${item.stableKey}\` (Provenance: ${item.metadata?.provenance || "OBSERVED"})`,
        );
      }
      lines.push("");
    }

    lines.push(`## Observed Execution Relations\n`);
    const relationLines: string[] = [];
    for (const rel of this.relations) {
      const from = this.getEntityById(rel.fromId);
      const to = this.getEntityById(rel.toId);
      if (from && to) {
        relationLines.push(
          `- \`${from.stableKey}\` --[${rel.kind}]--> \`${to.stableKey}\` (${rel.provenance})`,
        );
      }
    }
    if (relationLines.length === 0) {
      lines.push(
        `_No execution relations recorded yet. Record a workflow to establish observed links._\n`,
      );
    } else {
      lines.push(...relationLines.sort());
      lines.push("");
    }

    return lines.join("\n");
  }

  public saveSnapshot(
    db: DatabaseManager,
    revision: string,
    adapterHash: string,
    completeness: "COMPLETE" | "PARTIAL" | "UNKNOWN" = "COMPLETE",
  ): string {
    const snapshotId = `snap-${crypto.randomBytes(8).toString("hex")}`;
    const now = new Date().toISOString();

    db.transaction(() => {
      db.prepare(
        "INSERT INTO graph_snapshots (id, project_id, revision, adapter_hash, completeness, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(
        snapshotId,
        this.projectId,
        revision,
        adapterHash,
        completeness,
        now,
      );

      for (const ent of this.entities.values()) {
        db.prepare(
          "INSERT OR IGNORE INTO graph_entities (id, project_id, kind, stable_key) VALUES (?, ?, ?, ?)",
        ).run(ent.id, ent.projectId, ent.kind, ent.stableKey);

        const existingEnt = db
          .prepare(
            "SELECT id FROM graph_entities WHERE project_id = ? AND kind = ? AND stable_key = ?",
          )
          .get(ent.projectId, ent.kind, ent.stableKey) as
          { id: string } | undefined;
        const entityId = existingEnt?.id ?? ent.id;
        const sourceHash = crypto
          .createHash("sha256")
          .update(`${ent.kind}:${ent.stableKey}`)
          .digest("hex");

        db.prepare(
          "INSERT INTO graph_observations (id, snapshot_id, entity_id, source_hash, provenance, completeness) VALUES (?, ?, ?, ?, ?, ?)",
        ).run(
          `obs-${crypto.randomBytes(8).toString("hex")}`,
          snapshotId,
          entityId,
          sourceHash,
          String(ent.metadata?.provenance || "OBSERVED"),
          String(ent.metadata?.completeness || completeness),
        );
      }

      for (const rel of this.relations) {
        const fromEnt = this.getEntityById(rel.fromId);
        const toEnt = this.getEntityById(rel.toId);
        const resolvedFrom = fromEnt
          ? ((
              db
                .prepare(
                  "SELECT id FROM graph_entities WHERE project_id = ? AND kind = ? AND stable_key = ?",
                )
                .get(fromEnt.projectId, fromEnt.kind, fromEnt.stableKey) as
                { id: string } | undefined
            )?.id ?? rel.fromId)
          : rel.fromId;
        const resolvedTo = toEnt
          ? ((
              db
                .prepare(
                  "SELECT id FROM graph_entities WHERE project_id = ? AND kind = ? AND stable_key = ?",
                )
                .get(toEnt.projectId, toEnt.kind, toEnt.stableKey) as
                { id: string } | undefined
            )?.id ?? rel.toId)
          : rel.toId;

        db.prepare(
          "INSERT INTO graph_relations (id, snapshot_id, from_id, to_id, kind, evidence_ref, provenance) VALUES (?, ?, ?, ?, ?, ?, ?)",
        ).run(
          `rel-${crypto.randomBytes(8).toString("hex")}`,
          snapshotId,
          resolvedFrom,
          resolvedTo,
          rel.kind,
          rel.evidenceRef ?? null,
          rel.provenance,
        );
      }
    });

    return snapshotId;
  }

  public static getLatestSnapshotId(
    db: DatabaseManager,
    projectId: string,
  ): string | null {
    const row = db
      .prepare(
        "SELECT id FROM graph_snapshots WHERE project_id = ? ORDER BY created_at DESC LIMIT 1",
      )
      .get(projectId) as { id: string } | undefined;
    return row?.id ?? null;
  }

  public loadSnapshot(db: DatabaseManager, snapshotId: string): void {
    const snap = db
      .prepare("SELECT * FROM graph_snapshots WHERE id = ? AND project_id = ?")
      .get(snapshotId, this.projectId) as any;
    if (!snap) {
      throw new Error(
        `Snapshot not found for project '${this.projectId}': ${snapshotId}`,
      );
    }

    this.entities.clear();
    this.relations = [];
    this.adjacencyOut.clear();
    this.adjacencyIn.clear();

    const entities = db
      .prepare(
        `SELECT e.id, e.project_id, e.kind, e.stable_key, o.provenance, o.completeness
         FROM graph_entities e
         JOIN graph_observations o ON e.id = o.entity_id
         WHERE o.snapshot_id = ?`,
      )
      .all(snapshotId) as any[];

    for (const e of entities) {
      const ent: GraphEntity = {
        id: e.id,
        projectId: e.project_id,
        kind: e.kind,
        stableKey: e.stable_key,
        metadata: {
          provenance: e.provenance || "OBSERVED",
          completeness: e.completeness || "COMPLETE",
        },
      };
      this.entities.set(this.makeKey(e.kind, e.stable_key), ent);
      this.adjacencyOut.set(e.id, new Set());
      this.adjacencyIn.set(e.id, new Set());
    }

    const relations = db
      .prepare(
        "SELECT from_id, to_id, kind, provenance, evidence_ref FROM graph_relations WHERE snapshot_id = ?",
      )
      .all(snapshotId) as any[];

    for (const r of relations) {
      this.relations.push({
        fromId: r.from_id,
        toId: r.to_id,
        kind: r.kind,
        provenance: r.provenance,
        evidenceRef: r.evidence_ref,
      });
      if (!this.adjacencyOut.has(r.from_id))
        this.adjacencyOut.set(r.from_id, new Set());
      if (!this.adjacencyIn.has(r.to_id))
        this.adjacencyIn.set(r.to_id, new Set());
      this.adjacencyOut.get(r.from_id)!.add(r.to_id);
      this.adjacencyIn.get(r.to_id)!.add(r.from_id);
    }
  }
}
