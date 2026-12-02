export const V2_SCHEMA_SQL = `
-- Graph Snapshots (Spec 23 & Spec 32)
CREATE TABLE IF NOT EXISTS graph_snapshots (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision TEXT NOT NULL,
  adapter_hash TEXT NOT NULL,
  completeness TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_graph_snapshots_project ON graph_snapshots(project_id);

-- Graph Entities (Spec 23 & Spec 32)
CREATE TABLE IF NOT EXISTS graph_entities (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  stable_key TEXT NOT NULL,
  UNIQUE(project_id, kind, stable_key)
);
CREATE INDEX IF NOT EXISTS idx_graph_entities_lookup ON graph_entities(project_id, kind);

-- Graph Observations (Spec 23 & Spec 32)
CREATE TABLE IF NOT EXISTS graph_observations (
  id TEXT PRIMARY KEY,
  snapshot_id TEXT NOT NULL REFERENCES graph_snapshots(id) ON DELETE CASCADE,
  entity_id TEXT NOT NULL REFERENCES graph_entities(id) ON DELETE CASCADE,
  source_hash TEXT NOT NULL,
  evidence_ref TEXT,
  provenance TEXT NOT NULL,
  completeness TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_graph_observations_snapshot ON graph_observations(snapshot_id);

-- Graph Relations (Spec 23 & Spec 32)
CREATE TABLE IF NOT EXISTS graph_relations (
  id TEXT PRIMARY KEY,
  snapshot_id TEXT NOT NULL REFERENCES graph_snapshots(id) ON DELETE CASCADE,
  from_id TEXT NOT NULL REFERENCES graph_entities(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES graph_entities(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  evidence_ref TEXT,
  provenance TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_graph_relations_snapshot ON graph_relations(snapshot_id);

-- Behavior Snapshots (Spec 24 & Spec 32)
CREATE TABLE IF NOT EXISTS behavior_snapshots (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  workflow_hash TEXT NOT NULL,
  fixture_hash TEXT NOT NULL,
  environment_hash TEXT NOT NULL,
  contract_hash TEXT,
  canonical_json TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_behavior_snapshots_run ON behavior_snapshots(run_id);

-- Behavior Diffs (Spec 24 & Spec 32)
CREATE TABLE IF NOT EXISTS behavior_diffs (
  id TEXT PRIMARY KEY,
  from_id TEXT NOT NULL REFERENCES behavior_snapshots(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES behavior_snapshots(id) ON DELETE CASCADE,
  comparator_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  artifact_id TEXT REFERENCES artifacts(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_behavior_diffs_from_to ON behavior_diffs(from_id, to_id);

-- Change Contracts (Spec 24 & Spec 32)
CREATE TABLE IF NOT EXISTS contracts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contracts_project ON contracts(project_id);

-- Contract Versions (Spec 24 & Spec 32)
CREATE TABLE IF NOT EXISTS contract_versions (
  id TEXT PRIMARY KEY,
  contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  canonical_json TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  status TEXT NOT NULL,
  approved_at TEXT,
  reason TEXT,
  actor TEXT,
  UNIQUE(contract_id, version)
);
CREATE INDEX IF NOT EXISTS idx_contract_versions_contract ON contract_versions(contract_id);

-- Persistent Project Memory Entries (Spec 23 & Spec 32)
CREATE TABLE IF NOT EXISTS memory_entries (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  version INTEGER NOT NULL,
  revision TEXT NOT NULL,
  source_ref TEXT,
  review_status TEXT NOT NULL,
  canonical_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_memory_entries_project ON memory_entries(project_id, type);

-- Continuous Watch Events (Spec 25 & Spec 32)
CREATE TABLE IF NOT EXISTS watch_events (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision TEXT NOT NULL,
  state TEXT NOT NULL,
  reason TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_watch_events_project ON watch_events(project_id);

-- Root Cause Diagnoses (Spec 27 & Spec 32)
CREATE TABLE IF NOT EXISTS diagnoses (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  feature_id TEXT NOT NULL REFERENCES features(id) ON DELETE CASCADE,
  algorithm_version TEXT NOT NULL,
  artifact_id TEXT REFERENCES artifacts(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_diagnoses_run ON diagnoses(run_id);

-- Bug Time Machine History Investigations (Spec 27 & Spec 32)
CREATE TABLE IF NOT EXISTS history_investigations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  good_ref TEXT NOT NULL,
  bad_ref TEXT NOT NULL,
  workflow_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_investigations_project ON history_investigations(project_id);

-- History Trials per commit (Spec 27 & Spec 32)
CREATE TABLE IF NOT EXISTS history_trials (
  id TEXT PRIMARY KEY,
  investigation_id TEXT NOT NULL REFERENCES history_investigations(id) ON DELETE CASCADE,
  commit_hash TEXT NOT NULL,
  run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
  status TEXT NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_trials_investigation ON history_trials(investigation_id);

-- Repair Arena Jobs (Spec 28 & Spec 32)
CREATE TABLE IF NOT EXISTS arena_jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  base_ref TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_arena_jobs_project ON arena_jobs(project_id);

-- Arena Candidates per patch (Spec 28 & Spec 32)
CREATE TABLE IF NOT EXISTS arena_candidates (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES arena_jobs(id) ON DELETE CASCADE,
  patch_path TEXT NOT NULL,
  patch_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  result_summary_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_arena_candidates_job ON arena_candidates(job_id);

-- Evidence Passports (Spec 29 & Spec 32)
CREATE TABLE IF NOT EXISTS passports (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  canonical_json TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  artifact_id TEXT REFERENCES artifacts(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_passports_run ON passports(run_id);

-- Gate Evidence (Spec 29 & Spec 32)
CREATE TABLE IF NOT EXISTS gate_evidence (
  id TEXT PRIMARY KEY,
  release_fingerprint TEXT NOT NULL,
  gate_id TEXT NOT NULL,
  canonical_json TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(release_fingerprint, gate_id)
);
CREATE INDEX IF NOT EXISTS idx_gate_evidence_release ON gate_evidence(release_fingerprint);
`;
