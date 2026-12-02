import { DatabaseManager } from "../db.js";
import { WorkflowResult, RunResultVerdict } from "@featurelens/core";
import crypto from "node:crypto";

export interface RunRecord {
  id: string;
  project_id: string;
  base_ref: string | null;
  head_fingerprint: string;
  mode: string;
  status: RunResultVerdict;
  created_at: string;
  ended_at: string | null;
  integrity_status: string;
}

export class RunRepository {
  private db: DatabaseManager;

  constructor(db: DatabaseManager) {
    this.db = db;
  }

  public createRun(params: {
    projectId: string;
    baseRef: string | null;
    headFingerprint: string;
    mode: "selected" | "all" | "feature";
    integrityStatus: "intact" | "modified" | "tampered" | "unverified";
  }): RunRecord {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const stmt = this.db.prepare(
      "INSERT INTO runs (id, project_id, base_ref, head_fingerprint, mode, status, created_at, ended_at, integrity_status) VALUES (?, ?, ?, ?, ?, 'INCOMPLETE', ?, NULL, ?)",
    );
    stmt.run(
      id,
      params.projectId,
      params.baseRef,
      params.headFingerprint,
      params.mode,
      createdAt,
      params.integrityStatus,
    );

    return {
      id,
      project_id: params.projectId,
      base_ref: params.baseRef,
      head_fingerprint: params.headFingerprint,
      mode: params.mode,
      status: "INCOMPLETE",
      created_at: createdAt,
      ended_at: null,
      integrity_status: params.integrityStatus,
    };
  }

  public updateRunStatus(
    runId: string,
    status: RunResultVerdict,
    endedAt?: string,
  ): void {
    const stmt = this.db.prepare(
      "UPDATE runs SET status = ?, ended_at = ? WHERE id = ?",
    );
    stmt.run(status, endedAt ?? new Date().toISOString(), runId);
  }

  public recordResult(
    runId: string,
    workflowVersionId: string,
    result: WorkflowResult,
  ): string {
    const resultId = crypto.randomUUID();
    this.db.transaction(() => {
      const stmt = this.db.prepare(
        "INSERT INTO results (id, run_id, workflow_version_id, risk, verdict, reason_json, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?)",
      );
      stmt.run(
        resultId,
        runId,
        workflowVersionId,
        result.risk,
        result.verdict,
        JSON.stringify(result.reasons),
        result.durationMs,
      );

      const stepStmt = this.db.prepare(
        "INSERT INTO step_results (id, result_id, ordinal, verdict, sanitized_expected_json, sanitized_actual_json, duration_ms, evidence_refs_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      );

      for (const step of result.stepResults) {
        stepStmt.run(
          crypto.randomUUID(),
          resultId,
          step.ordinal,
          step.verdict,
          step.expected !== undefined ? JSON.stringify(step.expected) : null,
          step.actual !== undefined ? JSON.stringify(step.actual) : null,
          step.durationMs,
          JSON.stringify(step.evidenceRefs),
        );
      }
    });

    return resultId;
  }

  public getRun(id: string): RunRecord | null {
    const stmt = this.db.prepare("SELECT * FROM runs WHERE id = ?");
    const row = stmt.get(id) as RunRecord | undefined;
    return row ?? null;
  }

  public listRuns(projectId: string): RunRecord[] {
    const stmt = this.db.prepare(
      "SELECT * FROM runs WHERE project_id = ? ORDER BY created_at DESC",
    );
    return stmt.all(projectId) as unknown as RunRecord[];
  }
}
