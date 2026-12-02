import { DatabaseManager } from "../db.js";
import { Observation, GraphNode, GraphEdge } from "@featurelens/core";
import crypto from "node:crypto";

export interface SessionRecord {
  id: string;
  project_id: string;
  feature_id: string | null;
  mode: string;
  state: string;
  started_at: string;
  ended_at: string | null;
  completeness_json: string | null;
}

export interface StepRecord {
  id: string;
  session_id: string;
  ordinal: number;
  type: string;
  sanitized_payload_json: string;
  timestamp: string;
}

export class SessionRepository {
  private db: DatabaseManager;

  constructor(db: DatabaseManager) {
    this.db = db;
  }

  public create(
    projectId: string,
    mode: string,
    featureId?: string,
  ): SessionRecord {
    const id = crypto.randomUUID();
    const startedAt = new Date().toISOString();
    const stmt = this.db.prepare(
      "INSERT INTO sessions (id, project_id, feature_id, mode, state, started_at, ended_at, completeness_json) VALUES (?, ?, ?, ?, 'active', ?, NULL, NULL)",
    );
    stmt.run(id, projectId, featureId ?? null, mode, startedAt);

    return {
      id,
      project_id: projectId,
      feature_id: featureId ?? null,
      mode,
      state: "active",
      started_at: startedAt,
      ended_at: null,
      completeness_json: null,
    };
  }

  public getById(id: string): SessionRecord | null {
    const stmt = this.db.prepare("SELECT * FROM sessions WHERE id = ?");
    const row = stmt.get(id) as SessionRecord | undefined;
    return row ?? null;
  }

  public updateState(
    id: string,
    state: string,
    endedAt?: string,
    completeness?: Record<string, unknown>,
  ): void {
    const completenessJson = completeness ? JSON.stringify(completeness) : null;
    const isTerminal =
      state === "stopped" ||
      state === "completed" ||
      state === "failed" ||
      state === "cancelled" ||
      state === "incomplete";
    const resolvedEndedAt = isTerminal
      ? (endedAt ?? new Date().toISOString())
      : (endedAt ?? null);
    const stmt = this.db.prepare(
      "UPDATE sessions SET state = ?, ended_at = ?, completeness_json = ? WHERE id = ?",
    );
    stmt.run(state, resolvedEndedAt, completenessJson, id);
  }

  public addStep(
    sessionId: string,
    ordinal: number,
    type: string,
    payload: unknown,
  ): StepRecord {
    const id = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    const payloadJson = JSON.stringify(payload);
    const stmt = this.db.prepare(
      "INSERT INTO steps (id, session_id, ordinal, type, sanitized_payload_json, timestamp) VALUES (?, ?, ?, ?, ?, ?)",
    );
    stmt.run(id, sessionId, ordinal, type, payloadJson, timestamp);

    return {
      id,
      session_id: sessionId,
      ordinal,
      type,
      sanitized_payload_json: payloadJson,
      timestamp,
    };
  }

  public listSteps(sessionId: string): StepRecord[] {
    const stmt = this.db.prepare(
      "SELECT * FROM steps WHERE session_id = ? ORDER BY ordinal ASC",
    );
    return stmt.all(sessionId) as unknown as StepRecord[];
  }

  public addObservation(observation: Observation): void {
    const stmt = this.db.prepare(
      "INSERT INTO observations (id, session_id, step_id, kind, sanitized_payload_json, timestamp, completeness) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    stmt.run(
      observation.id,
      observation.sessionId,
      observation.stepId ?? null,
      observation.kind,
      JSON.stringify(observation.payload),
      observation.at,
      observation.completeness,
    );
  }

  public listObservations(sessionId: string): Array<{
    id: string;
    session_id: string;
    step_id: string | null;
    kind: string;
    sanitized_payload_json: string;
    timestamp: string;
    completeness: string;
  }> {
    const stmt = this.db.prepare(
      "SELECT * FROM observations WHERE session_id = ? ORDER BY timestamp ASC",
    );
    return stmt.all(sessionId) as any[];
  }

  public addGraphNode(node: GraphNode): void {
    const stmt = this.db.prepare(
      "INSERT INTO graph_nodes (id, session_id, kind, label, source_ref_json, evidence_kind, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    stmt.run(
      node.id,
      node.sessionId ?? null,
      node.kind,
      node.label,
      node.sourceRef ? JSON.stringify(node.sourceRef) : null,
      node.evidenceKind,
      node.metadata ? JSON.stringify(node.metadata) : null,
    );
  }

  public addGraphEdge(edge: GraphEdge): void {
    const stmt = this.db.prepare(
      "INSERT INTO graph_edges (id, session_id, from_id, to_id, kind, evidence_kind, evidence_ref) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    stmt.run(
      edge.id,
      edge.sessionId ?? null,
      edge.fromId,
      edge.toId,
      edge.kind,
      edge.evidenceKind,
      edge.evidenceRef ?? null,
    );
  }

  public getGraph(sessionId: string): {
    nodes: GraphNode[];
    edges: GraphEdge[];
  } {
    const nodeStmt = this.db.prepare(
      "SELECT * FROM graph_nodes WHERE session_id = ?",
    );
    const rawNodes = nodeStmt.all(sessionId) as any[];
    const safeParse = (raw: string | null) => {
      if (!raw) return undefined;
      try {
        return JSON.parse(raw);
      } catch {
        return undefined;
      }
    };
    const nodes: GraphNode[] = rawNodes.map((r) => ({
      id: r.id,
      sessionId: r.session_id,
      kind: r.kind,
      label: r.label,
      sourceRef: safeParse(r.source_ref_json),
      evidenceKind: r.evidence_kind,
      metadata: safeParse(r.metadata_json),
    }));

    const edgeStmt = this.db.prepare(
      "SELECT * FROM graph_edges WHERE session_id = ?",
    );
    const rawEdges = edgeStmt.all(sessionId) as any[];
    const edges: GraphEdge[] = rawEdges.map((r) => ({
      id: r.id,
      sessionId: r.session_id,
      fromId: r.from_id,
      toId: r.to_id,
      kind: r.kind,
      evidenceKind: r.evidence_kind,
      evidenceRef: r.evidence_ref ?? undefined,
    }));

    return { nodes, edges };
  }
}
