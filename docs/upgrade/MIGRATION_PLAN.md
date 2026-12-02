# FeatureLens V1 to V2 Database Migration & Disaster Recovery Plan (P01 / U-42)

## 1. Overview & Compatibility Guarantees

FeatureLens V2 introduces additive data structures to support the living architecture graph, multidomain behaviour diffs, change contracts, persistent project memory, continuous watch, and evidence passports.

### Strict Non-Negotiable Compatibility Rules:

1. **Zero Data Loss**: Existing `projects`, `features`, `workflow_versions`, `sessions`, `steps`, `runs`, `results`, `artifacts`, `approvals`, and `trust` tables remain structurally intact.
2. **Byte-Level Approval & Baseline Preservation**: Workflow hashes, baseline JSON payloads, and SHA-256 approval signatures are preserved without mutation or re-hashing.
3. **Additive Schema Evolution**: All new tables (`graph_snapshots`, `graph_entities`, `behavior_snapshots`, `contracts`, `contract_versions`, `memory_entries`, `diagnoses`, `passports`, etc.) have their own foreign key constraints and indexes.
4. **Transactional Atomic Execution**: All migrations run inside `this.db.transaction()` (`BEGIN IMMEDIATE ... COMMIT / ROLLBACK`). If any statement fails, the entire transaction is rolled back with zero partial writes.
5. **Fail-Safe Newer Version Rejection**: If an older FeatureLens binary encounters a database with `schema_version > CURRENT_SCHEMA_VERSION`, it immediately halts with a clean error and refuses to execute destructive operations.

---

## 2. Backup & Disaster Recovery Restore Protocol

Before any schema migration or destructive maintenance:

1. **Quiesce Connections**: Ensure no active collector or replay jobs are writing.
2. **Flush WAL Log**: Issue `PRAGMA wal_checkpoint(TRUNCATE)` to flush all pages from the Write-Ahead Log (`-wal`) into the primary `.featurelens/data.db` file.
3. **File Copy Snapshot**: Atomic copy of `.featurelens/data.db` to `.featurelens/backups/data-<timestamp>-v1.db`.
4. **Integrity Check**: Execute `PRAGMA integrity_check;` and `PRAGMA foreign_key_check;` on the backup file.
5. **Restore Drill**: If rollback is required, `DatabaseManager.restore(sourceBackupPath, targetPath)` safely unlinks any stale WAL/SHM files and restores the pristine pre-migration database file.

---

## 3. Crash-Injection Verification

- If a process terminates or power is lost _before_ `COMMIT;`, SQLite WAL recovery automatically rolls back all uncommitted changes on the next database open.
- If a process terminates _after_ `COMMIT;`, the database opens cleanly at `schema_version = 2`.
- No mixed or orphaned schema states are possible.

---

## 4. Additive Table Definitions (V2)

The V2 schema adds 17 specialized tables:

- `graph_snapshots`: Historical snapshots of the application dependency graph.
- `graph_entities`: Nodes (components, routes, handlers, db tables) scoped by project.
- `graph_observations`: Runtime observation records linking entities to execution evidence.
- `graph_relations`: Directed relationships between observed entities.
- `behavior_snapshots`: Multidomain execution snapshots (DOM, network, DB, visual).
- `behavior_diffs`: Aligned comparisons between two behaviour snapshots.
- `contracts`: Named change contracts.
- `contract_versions`: Versioned, immutable change contracts with explicit approval reason and actor.
- `memory_entries`: Durable project knowledge and architectural decisions.
- `watch_events`: Debounced file watcher trigger events.
- `diagnoses`: Ranked root-cause hypotheses for failing workflows.
- `history_investigations`: Bounded git bisect and historical regression investigations.
- `history_trials`: Per-commit trial runs within a history investigation.
- `arena_jobs`: Patch competition jobs for repair candidate comparison.
- `arena_candidates`: Individual candidate patch evaluation records.
- `passports`: Evidence passports bound by cryptographic SHA-256 hashes.
- `gate_evidence`: Machine-readable acceptance gate evidence index.
