import { DatabaseManager } from "../db.js";
import { JobState } from "@featurelens/core";

export interface JobRecord {
  id: string;
  kind: string;
  state: JobState;
  started_at: string;
  ended_at: string | null;
  error_code: string | null;
  project_id?: string | null;
  result_json?: string | null;
  verdict?: string | null;
  updated_at?: string | null;
  error_json?: string | null;
}

export class JobRepository {
  private db: DatabaseManager;
  private v3Detected = false;

  constructor(db: DatabaseManager) {
    this.db = db;
  }

  private hasV3Schema(): boolean {
    if (this.v3Detected) return true;
    const row = this.db
      .prepare(
        "SELECT 1 as ok FROM pragma_table_info('jobs') WHERE name = 'project_id' LIMIT 1",
      )
      .get() as { ok?: number } | undefined;
    if (row?.ok === 1) {
      this.v3Detected = true;
      return true;
    }
    return false;
  }

  public createJob(id: string, kind: string, projectId?: string): JobRecord {
    const startedAt = new Date().toISOString();
    if (this.hasV3Schema()) {
      const stmt = this.db.prepare(
        "INSERT INTO jobs (id, kind, state, started_at, ended_at, error_code, project_id, updated_at) VALUES (?, ?, 'queued', ?, NULL, NULL, ?, ?)",
      );
      stmt.run(id, kind, startedAt, projectId ?? null, startedAt);
      return {
        id,
        kind,
        state: "queued",
        started_at: startedAt,
        ended_at: null,
        error_code: null,
        project_id: projectId ?? null,
        updated_at: startedAt,
      };
    }

    this.db
      .prepare(
        "INSERT INTO jobs (id, kind, state, started_at, ended_at, error_code) VALUES (?, ?, 'queued', ?, NULL, NULL)",
      )
      .run(id, kind, startedAt);
    return {
      id,
      kind,
      state: "queued",
      started_at: startedAt,
      ended_at: null,
      error_code: null,
    };
  }

  public updateJobState(
    id: string,
    state: JobState,
    errorCode?: string,
    extra?: {
      verdict?: string;
      result?: unknown;
      error?: unknown;
    },
  ): void {
    const now = new Date().toISOString();
    const endedAt =
      state === "completed" ||
      state === "failed" ||
      state === "blocked" ||
      state === "cancelled"
        ? now
        : null;
    if (this.hasV3Schema()) {
      const stmt = this.db.prepare(
        `UPDATE jobs
         SET state = ?,
             ended_at = COALESCE(?, ended_at),
             error_code = COALESCE(?, error_code),
             updated_at = ?,
             verdict = COALESCE(?, verdict),
             result_json = COALESCE(?, result_json),
             error_json = COALESCE(?, error_json)
         WHERE id = ?`,
      );
      stmt.run(
        state,
        endedAt,
        errorCode ?? null,
        now,
        extra?.verdict ?? null,
        extra?.result !== undefined ? JSON.stringify(extra.result) : null,
        extra?.error !== undefined ? JSON.stringify(extra.error) : null,
        id,
      );
      return;
    }

    this.db
      .prepare(
        "UPDATE jobs SET state = ?, ended_at = COALESCE(?, ended_at), error_code = COALESCE(?, error_code) WHERE id = ?",
      )
      .run(state, endedAt, errorCode ?? null, id);
  }

  public getJob(id: string, projectId?: string): JobRecord | null {
    const useProject = Boolean(projectId && this.hasV3Schema());
    const stmt = useProject
      ? this.db.prepare("SELECT * FROM jobs WHERE id = ? AND project_id = ?")
      : this.db.prepare("SELECT * FROM jobs WHERE id = ?");
    const row = (useProject ? stmt.get(id, projectId!) : stmt.get(id)) as
      JobRecord | undefined;
    return row ?? null;
  }

  public listJobs(projectId: string, limit = 50, offset = 0): JobRecord[] {
    if (!this.hasV3Schema()) {
      return this.db
        .prepare("SELECT * FROM jobs ORDER BY started_at DESC LIMIT ? OFFSET ?")
        .all(limit, offset) as unknown as JobRecord[];
    }
    const stmt = this.db.prepare(
      "SELECT * FROM jobs WHERE project_id = ? ORDER BY started_at DESC LIMIT ? OFFSET ?",
    );
    return stmt.all(projectId, limit, offset) as unknown as JobRecord[];
  }

  public getIdempotencyKey(
    key: string,
    projectId: string,
  ): { statusCode: number; payload: unknown } | null {
    if (!this.hasV3Schema()) return null;
    const row = this.db
      .prepare(
        "SELECT status_code, payload_json FROM v2_idempotency_keys WHERE key = ? AND project_id = ?",
      )
      .get(key, projectId) as
      { status_code: number; payload_json: string } | undefined;
    if (!row) return null;
    return {
      statusCode: row.status_code,
      payload: JSON.parse(row.payload_json),
    };
  }

  public saveIdempotencyKey(
    key: string,
    projectId: string,
    statusCode: number,
    payload: unknown,
  ): void {
    if (!this.hasV3Schema()) return;
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db
        .prepare(
          "INSERT OR REPLACE INTO v2_idempotency_keys (key, project_id, status_code, payload_json, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(key, projectId, statusCode, JSON.stringify(payload), now);
      // Bounded eviction: retain most recent 1,000 idempotency keys per project
      this.db
        .prepare(
          `DELETE FROM v2_idempotency_keys
           WHERE project_id = ? AND key NOT IN (
             SELECT key FROM v2_idempotency_keys
             WHERE project_id = ?
             ORDER BY created_at DESC LIMIT 1000
           )`,
        )
        .run(projectId, projectId);
    });
  }

  /**
   * Recovers running jobs after crash: Spec 08 & 09 rule:
   * Recover running/queued jobs after crash as failed/INCOMPLETE; never mark PASS.
   */
  public recoverRunningJobs(): number {
    const endedAt = new Date().toISOString();
    if (this.hasV3Schema()) {
      const errJson = JSON.stringify({
        code: "CRASH_RECOVERED",
        message: "Job interrupted by server restart or crash",
      });
      const stmt = this.db.prepare(
        "UPDATE jobs SET state = 'failed', verdict = 'INCOMPLETE', ended_at = ?, updated_at = ?, error_code = 'CRASH_RECOVERED', error_json = ? WHERE state IN ('running', 'queued')",
      );
      const result = stmt.run(endedAt, endedAt, errJson);
      return Number(result.changes);
    }

    const result = this.db
      .prepare(
        "UPDATE jobs SET state = 'failed', ended_at = ?, error_code = 'CRASH_RECOVERED' WHERE state IN ('running', 'queued')",
      )
      .run(endedAt);
    return Number(result.changes);
  }
}
