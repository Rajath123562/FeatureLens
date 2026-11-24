# 08 | Storage and stable schemas

Use `.featurelens/` inside canonical workspace (or explicit safe data dir). Git-ignore database, WAL, evidence, tokens, profiles, logs and transient exports; allow only reviewed redacted baseline manifests and definitions in version control. Never commit screenshots or trace data by default. SQLite WAL mode, foreign_keys ON, busy_timeout, single writer, transactions and versioned migrations; DB permissions best effort owner-only. Migration backup and rollback on failure; reject newer unknown schema. No silent destructive migration. Read-only reports allowed if DB locked; clear error.

## Tables (minimum; define actual DDL and constraints)
| Table | Essential columns |
|---|---|
| meta | key PK, value, schema_version |
| projects | id PK, canonical_root unique, config_hash, created_at |
| features | id PK, project_id FK, name, description, created_at, archived_at |
| workflow_versions | id PK, feature_id FK, version int, status, canonical_json, sha256, approved_at, approval_reason, source_commit, source_fingerprint, config_hash, fixture_id; unique(feature_id,version) |
| sessions | id PK, project_id, feature_id nullable, mode, state, started_at, ended_at, completeness_json |
| steps | id PK, session_id, ordinal, type, sanitized_payload_json, timestamp; unique(session_id,ordinal) |
| graph_nodes | id PK, session_id, kind, label, source_ref_json, evidence_kind, metadata_json |
| graph_edges | id PK, session_id, from_id,to_id,kind,evidence_kind,evidence_ref; enforce same session |
| observations | id PK, session_id, step_id nullable, kind, sanitized_payload_json, timestamp, completeness |
| runs | id PK, project_id, base_ref, head_fingerprint, mode, status, created_at, ended_at, integrity_status |
| results | id PK, run_id, workflow_version_id, risk, verdict, reason_json, duration_ms |
| step_results | id PK, result_id, ordinal, verdict, sanitized_expected_json, sanitized_actual_json, duration_ms, evidence_refs_json |
| artifacts | id PK, run_id nullable, session_id nullable, relative_path unique, mime, sha256, size, redaction_status, created_at |
| approvals | id PK, workflow_version_id, reason, previous_hash, current_hash, timestamp, actor_label |
| jobs | id PK, kind, state, started_at, ended_at, error_code |
Index project/feature, run/status, session/step ordinal, graph edge endpoints, timestamp retention. Delete in transaction; never cascade-delete approved workflow definitions from evidence retention. Recover running jobs after crash as INCOMPLETE; do not mark PASS. File writes temp + fsync where appropriate + atomic rename; reconcile orphan files. Store UTC ISO timestamps; UI local format.

## DTO contracts (Zod runtime validation)
`SourceRef={path,line?,column?,hash?,kind:'exact'|'ancestor'|'file'|'unknown'}`; path POSIX repo-relative, line/column positive if present. `EvidenceRef={artifactId,kind,redacted,sha256}`. `Step={id,ordinal,type,locator?,value?:{literal}|{variable},assertion?,timeoutMs?}` discriminated union by action. `Workflow={schemaVersion:1,id,featureId,version,name,steps,fixture:{id,viewport,locale},required:boolean,declaredDependencies:[]}`. `Observation={schemaVersion:1,id,sessionId,stepId?,kind,at,payload,provenance,completeness}`. `Impact={featureId,version,risk,reasons:[{path,kind,chain,evidenceIds}],selected}`. `RunReport={schemaVersion:1,runId,base,head,scope,integrity,verdict,results,limitations,timing,environment,artifacts}`. Use discriminated unions, no open arbitrary payload at boundary; schemas define max lengths/array sizes and reject extra fields. No raw secret fields. `manifest.json` lists version, approved source fingerprint, workflow ids/hashes, file hashes, createdAt. Canonical JSON spec documented and golden vectors tested.

## Artifacts
`runs/<run-id>/report.json`, `report.html`, `FIX_PROMPT.md`, `evidence/<safe-id>.*`, `manifest.json`; output ZIP uses allowlisted paths, max size, no symlinks, no traversal, include checksums and redaction status. HTML report escapes all target-derived content, no remote script or raw app HTML. Default metadata-only evidence; screenshot opt-in and masked; raw traces fixture-only explicit. Retention 7 days/250 MiB by default, configurable bounded; preserve approved definitions, warn when evidence unavailable. `data purge` dry-run and confirmation; deletion not promised forensic secure erase.
