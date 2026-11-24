import { DatabaseManager } from "../db.js";
import { JobState } from "@featurelens/core";

export interface JobRecord {
  id: string;
  kind: string;
  state: JobState;
  started_at: string;
  ended_at: string | null;
  error_code: string | null;
}

export class JobRepository {
  private db: DatabaseManager;

  constructor(db: DatabaseManager) {
    this.db = db;
  }

  public createJob(id: string, kind: string): JobRecord {
    const startedAt = new Date().toISOString();
    const stmt = this.db.prepare(
      "INSERT INTO jobs (id, kind, state, started_at, ended_at, error_code) VALUES (?, ?, 'queued', ?, NULL, NULL)"
    );
    stmt.run(id, kind, startedAt);

    return {
      id,
      kind,
      state: "queued",
      started_at: startedAt,
      ended_at: null,
      error_code: null
    };
  }

  public updateJobState(id: string, state: JobState, errorCode?: string): void {
    const endedAt = (state === "completed" || state === "failed" || state === "blocked" || state === "cancelled")
      ? new Date().toISOString()
      : null;
    const stmt = this.db.prepare("UPDATE jobs SET state = ?, ended_at = ?, error_code = ? WHERE id = ?");
    stmt.run(state, endedAt, errorCode ?? null, id);
  }

  public getJob(id: string): JobRecord | null {
    const stmt = this.db.prepare("SELECT * FROM jobs WHERE id = ?");
    const row = stmt.get(id) as JobRecord | undefined;
    return row ?? null;
  }

  /**
   * Recovers running jobs after crash: Spec 08 & 09 rule:
   * "Recover running jobs after crash as INCOMPLETE; do not mark PASS."
   */
  public recoverRunningJobs(): number {
    const stmt = this.db.prepare(
      "UPDATE jobs SET state = 'failed', error_code = 'CRASH_RECOVERED' WHERE state IN ('running', 'queued')"
    );
    const result = stmt.run();
    return Number(result.changes);
  }
}
