# Defect Register — Graphite Audit & Remediation (Spec 09)

All 16 defects identified during the full repository & UI audit plus visual redline finding R-01 have been resolved in source and verified with automated regressions:

| ID | Area | Summary | Status |
|---|---|---|---|
| D-01 | Security / Path Containment | Centralized `isPathInsideRoot` / `resolvePathInsideRoot` across `core`, `impact`, `report`, `local-server` | RESOLVED |
| D-02 | Vite AST JSX Instrumentation | Replaced fragile line-regex with TypeScript AST (`ScriptKind.TSX`/`JSX`) preserving `onClick` + multiline JSX | RESOLVED |
| D-03 | Network Recorder Concurrency | Switched `activeRequests` to `WeakMap<Request, ...>` to eliminate same-URL race overwrites | RESOLVED |
| D-04 | Living Graph Persistence | Fixed `graph_relations` explicit IDs & SHA-256 `source_hash` on `graph_observations` | RESOLVED |
| D-05 | SQLite Path Split-Brain | Unified `.featurelens/featurelens.sqlite` via `resolveProjectDbPath` with legacy `featurelens.db` migration | RESOLVED |
| D-06 | LocalServer API Stubs | Implemented all `/api/v1/*` routes on real SQLite repos + `@featurelens/impact`/`replay`/`report` | RESOLVED |
| D-07 | CLI Stub Commands | Wired `check`, `impact`, `features`, `protect`, `baseline`, `report`, `export`, `open`, `stop` to real engines | RESOLVED |
| D-08 | MCP Tool Responses | Wired MCP tools to real SQLite & engine outputs | RESOLVED |
| D-09 | Workbench Token/Auth & Fake Data | Implemented `#token=` Bearer flow, real SQLite fetching, zero hardcoded arrays | RESOLVED |
| D-10 | Workbench Routing & History | Implemented full `P01..P25` deep links, aliases, and `popstate` support | RESOLVED |
| D-11 | Essential Mode & Keyboard Palette | Wired Essential/Professional disclosure, `Ctrl+K` keyboard selection + Escape focus return, separator keyboard resize | RESOLVED |
| D-12 | Prohibited `"Graphite"` Badge | Removed `"Graphite"` pill badge from topbar | RESOLVED |
| D-13 | Missing Root Build / Bad Examples | Fixed root `"build"` to build workbench + added valid `schemaVersion: 1` example configs | RESOLVED |
| D-14 | Weak Doctor Test & Coverage Gaps | Removed silent `try/catch` in `blackbox-journey.test.ts`; added `tests/a11y/` and `graphite-surfaces.test.ts` | RESOLVED |
| D-15 | Benchmark Scale Thresholds | Scaled `benchmarks/run-benchmarks.ts` to 50 apps, 500 controlled mutations, 500 clean controls | RESOLVED |
| D-16 | Static Gate Verifier & Formatting | Upgraded `scripts/verify-release.ts` to dynamic checks + added `.prettierignore` | RESOLVED |
| R-01 | Responsive Drawer Overlap | Auto-closed fixed inspector drawer `<= 1120px` with explicit topbar toggle | RESOLVED |
