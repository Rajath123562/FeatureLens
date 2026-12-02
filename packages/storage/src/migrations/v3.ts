/**
 * FeatureLens SQLite Schema v3
 * Persists v2 async job metadata/results, project isolation on jobs, and durable v2 idempotency keys.
 */
export const V3_SCHEMA_SQL = `
ALTER TABLE jobs ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE CASCADE;
ALTER TABLE jobs ADD COLUMN result_json TEXT;
ALTER TABLE jobs ADD COLUMN verdict TEXT;
ALTER TABLE jobs ADD COLUMN updated_at TEXT;
ALTER TABLE jobs ADD COLUMN error_json TEXT;
CREATE INDEX IF NOT EXISTS idx_jobs_project ON jobs(project_id);

CREATE TABLE IF NOT EXISTS v2_idempotency_keys (
  key TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_v2_idem_project_created ON v2_idempotency_keys(project_id, created_at);
`;
