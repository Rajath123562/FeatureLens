# FeatureLens Baseline Inventory (P00 / U-41)

**Evaluated Date**: 2026-11-24  
**Git Branch**: `upgrade/v2-v5`  
**Git HEAD**: `9bd489276c67165bcf48dc213b6ea3604a796f80`  
**Git Tree Hash**: `1f61ebfa84bbe42153b6de18dcaef63b91f1c1cc`  
**Repository Root**: `C:/Users/RAJATH U/Downloads/FeatureLens`  
**Baseline Status**: `BASELINE_FROZEN` (All 38 FL-00..FL-37 criteria PASS)

---

## 1. Monorepo Source Locations & Modules

| Workspace / Package     | Source Directory            | Primary Purpose                                         | Status   |
| :---------------------- | :-------------------------- | :------------------------------------------------------ | :------- |
| `apps/workbench`        | `apps/workbench/src`        | React 18 / Vite 6 unslop developer workbench UI         | Verified |
| `packages/core`         | `packages/core/src`         | Canonical schemas (Zod), types, canonical JSON          | Verified |
| `packages/storage`      | `packages/storage/src`      | SQLite WAL storage engine, migrations, artifact store   | Verified |
| `packages/recorder`     | `packages/recorder/src`     | CDP action recorder, element locator generator          | Verified |
| `packages/replay`       | `packages/replay/src`       | Headless Chromium replay & 11 deterministic assertions  | Verified |
| `packages/impact`       | `packages/impact/src`       | Git NUL-diff parser, TypeScript AST dependency graph    | Verified |
| `packages/report`       | `packages/report/src`       | HTML/Markdown report generator, SafeZip bundle packager | Verified |
| `packages/local-server` | `packages/local-server/src` | HTTP/SSE loopback server, capability authentication     | Verified |
| `packages/vite-plugin`  | `packages/vite-plugin/src`  | Dev-only JSX source locator injector & prod stripper    | Verified |
| `packages/node-sdk`     | `packages/node-sdk/src`     | Express middleware & W3C traceparent propagation        | Verified |
| `packages/mcp`          | `packages/mcp/src`          | Stdio JSON-RPC 2.0 MCP server for AI coding agents      | Verified |
| `packages/cli`          | `packages/cli/src`          | Unified CLI dispatcher & lifecycle commands             | Verified |
| `packages/featurelens`  | `packages/featurelens/src`  | Public umbrella package entrypoint                      | Verified |

---

## 2. Baseline Public Commands & API Schemas

### CLI Commands (`packages/cli/src/cli.ts`)

- `doctor`: Inspects Node, Git, Chromium, config validity, loopback ports, and disk permissions.
- `init [--url <url>]`: Stack detection (Vite / Express) and `featurelens.config.json` generation.
- `trust [--revoke] [--yes]`: SHA-256 fingerprinting and repository authorization.
- `browser install`: Playwright Chromium browser installer.
- `open [--no-browser]`: Starts authenticated local loopback server and opens Workbench.
- `features list|show <id>`: Feature registry query and assertion details.
- `impact [--base <ref>]`: Change impact analysis against Git diff.
- `check [--all|--feature id]`: Headless Chromium workflow replay and assertion verification.
- `protect <id>`: Baseline promotion with immutable assertion snapshot.
- `baseline verify|list`: Cryptographic baseline tamper detection.
- `report <run-id>`: Report export (HTML / JSON / Markdown).
- `export <run-id>`: Redacted repair bundle & `FIX_PROMPT.md` generator.
- `data purge [--older-than <dur>]`: Evidence disk cleanup.
- `stop`: Graceful process termination.

### REST / SSE API Endpoints (`packages/local-server/src/server.ts`)

- `GET /sse`: Server-Sent Events stream for real-time progress and notifications.
- `GET /api/v1/project`: Project metadata, configuration, and trust status.
- `GET /api/v1/features`: List all recorded workflows.
- `POST /api/v1/features`: Create a new feature workflow.
- `GET /api/v1/runs`: List historical execution runs.
- `POST /api/v1/runs`: Trigger a verification run.
- `POST /api/v1/collector/spans`: High-throughput span intake.

---

## 3. Existing UX Routes (Workbench SPA)

- `/workspace`: Project diagnostics, health indicators, configuration, trust fingerprint.
- `/features`: Feature list, Click-to-Code inspector, Interactive Feature Map.
- `/changes`: Git blast-radius impact radar and risk categorizer.
- `/runs`: Replay runs, assertion evaluation, screenshot diffs, download reports.
- `/settings`: Theme switcher (Light/Dark), canary scrubbing, data retention.

---

## 4. Storage Engine & Database Schema

- **Engine**: Native SQLite WAL (`node:sqlite`) with `PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL`.
- **Database Path**: `.featurelens/data.db`
- **Tables**:
  - `projects` (id, project_dir, config_hash, created_at, updated_at)
  - `features` (id, project_id, name, description, created_at, updated_at)
  - `workflows` (id, feature_id, name, status, created_at, updated_at)
  - `workflow_steps` (id, workflow_id, step_index, action_type, selector, locator_meta, value_redacted, timeout_ms)
  - `baselines` (id, feature_id, version, approved_at, approved_by, approved_hash, manifest_json)
  - `runs` (id, project_id, commit_hash, trigger, status, summary_json, created_at)
  - `run_results` (id, run_id, workflow_id, status, duration_ms, error_json)
  - `spans` (id, run_id, trace_id, parent_span_id, name, kind, start_time_ms, duration_ms, attributes_json)
  - `artifacts` (id, run_id, artifact_type, file_path, sha256, mime_type, byte_size, created_at)
  - `trust` (id, project_id, approved, fingerprint, approved_at)

---

## 5. Verified Test Baseline

- **Total Test Suites**: 24 test files across unit, integration, security, e2e, package, and real-user directories.
- **Total Passing Tests**: 157 passing tests, 0 failing, 0 skipped.
- **Master Release Verdict**: `READY` (All 38 FL-00..FL-37 criteria PASS).
- **Benchmark Performance**:
  - 20 applications evaluated, 100 mutants, 100 control changes.
  - Recall: 100%, Detection: 100%, False Positive Rate: 0%, Selection Reduction: 60%.
  - Impact Calc Latency: p95 = 0.16ms, Report Gen: p95 = 5.24ms, Controller RSS: 158 MiB.
- **Packaged Artifact**: `release-evidence/package/featurelens-1.0.0.tgz`  
  SHA-256: `72C16FF8A881CD25C8980BBC321D739B1CF3B493F8B06DD2E8CA79815F7EC3EB`.

---

## 6. Upgrade Gaps to Address (V2 through V5 Scope)

1. **Architecture Graph (V2)**: Add deep Click-to-Code AST node resolution, living dependency graph indexing, unverified route discovery, architecture docs generation, persistent project memory.
2. **Behaviour Contracts & Contract Guardians (V3)**: Multidomain Behaviour Diff (DOM, visual, network, DB, latency), Change Contracts with preview/approval, API Contract Guardian, DB migration guardian, Bug Time Machine.
3. **Replay & Testing Innovations (V3)**: No-code visual assertion editor, edge case explorer, visual/performance/a11y regression engines, flaky analyzer, multi-user WebSocket testing, network latency/offline simulation.
4. **Agent Infrastructure & Repair Arena (V4)**: Context optimizer with token budgets, portable cross-agent handover metadata, repair verification, Repair Arena for competing candidate patches, Agent Preflight, expanded MCP tools.
5. **Adapters & Release Intelligence (V5)**: P1/P2 framework adapters, feature-level PR review generator, security regression suite, Evidence Passports with SHA-256 bound evidence, readiness evaluation engine.
