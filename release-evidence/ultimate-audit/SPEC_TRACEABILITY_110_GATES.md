# 110-Gate Specification Traceability Matrix (`FL-00..37`, `U-01..52`, `G-01..20`)

Generated from verified execution of `npm run verify:release` (`release-evidence/graphite/GATE_RESULTS.json`) and full 36-file Vitest + V8 coverage + `axe-core` + `verify-release-negative` runs.

## Summary Counts
- **Total Top-Level Gates**: 110 (`38` Original `FL-00..37` + `52` Upgrade `U-01..52` + `20` Graphite `G-01..20`)
- **PASS**: 109 (`FL-00..37`: 38/38 PASS; `U-01..51`: 51/51 PASS; `G-01..20`: 20/20 PASS)
- **FAIL**: 0
- **BLOCKED**: 0
- **UNVERIFIED**: 1 (`U-52` — requires `>= 20` real external human beta testers)

## Gate Families & Verification Evidence

| Range | Scope | Primary Implementation | Automated Verification Suites | Status |
|---|---|---|---|---|
| `FL-00..FL-05` | Bootstrap, CLI (`doctor`, `init`, `trust`, `check`, `protect`, `open`), trust fingerprinting, baseline tamper detection | `packages/cli/src/{cli,supervisor,commands/trust}.ts`, `packages/impact/src/tamper-detector.ts` | `tests/integration/cli.test.ts`, `tests/real-user/blackbox-journey.test.ts`, `scripts/verify-release.ts` | PASS (6/6) |
| `FL-06..FL-15` | UI workbench, Vite/Node instrumentation, CDP coverage, sanitized network observation, SQLite storage & migrations | `packages/vite-plugin/src/*`, `packages/node-sdk/src/*`, `packages/recorder/src/*`, `packages/storage/src/*` | `tests/integration/{recorder,coverage-network,migration-compatibility}.test.ts`, `tests/unit/{storage,core-and-storage-deep}.test.ts` | PASS (10/10) |
| `FL-16..FL-24` | Replay runner, locator fallback, assertion engine, security/privacy/redaction, path containment, canonical JSON | `packages/replay/src/{replay-runner,locator-resolver,assertions}.ts`, `packages/core/src/{redaction,path-safety,canonical}.ts` | `tests/integration/replay.test.ts`, `tests/security/threats.test.ts`, `tests/unit/{redaction,canonical}.test.ts` | PASS (9/9) |
| `FL-25..FL-37` | MCP server, WCAG accessibility, responsive screenshots, GitHub CI template, Unslop, 50-app benchmarks, clean tarball (`FL-35`), release verifier | `packages/mcp/src/*`, `packages/report/src/*`, `benchmarks/run-benchmarks.ts`, `scripts/verify-release.ts` | `tests/integration/{integrations,benchmarks-and-fixtures,verify-release-negative}.test.ts`, `tests/package/tarball-install.test.ts`, `tests/e2e/workbench-ui.test.ts` | PASS (13/13) |
| `U-01..U-17` | Living Architecture Graph, Change Impact Radar, Watch Mode, Snapshots, Behaviour Diff, Change Contracts, API/DB Guardians, Pre-flight/Diagnose | `packages/impact/src/{living-graph,radar,watch,diagnose,context-studio}.ts`, `packages/replay/src/{behaviour-diff,change-contracts,api-guardian,db-guardian}.ts` | `tests/integration/{living-graph,radar-watch-diagnose,behaviour-contracts}.test.ts` | PASS (17/17) |
| `U-18..U-38` | Real User Simulator, Edge Case Explorer, Bug Time Machine, Visual/Perf/A11y Diff, Flaky Analyzer, Repair Arena, Evidence Passport, PR Review, Security Scanner | `packages/impact/src/{time-machine,repair-arena}.ts`, `packages/replay/src/quality-engines.ts`, `packages/report/src/{passport,pr-review}.ts` | `tests/unit/engines-deep.test.ts`, `tests/integration/agent-arena-passport.test.ts` | PASS (21/21) |
| `U-39..U-51` | API v2 async jobs, idempotency, pagination, optimistic locking, project isolation, collector span ingestion, CLI v2 parity, stress/fuzz/mutation | `packages/local-server/src/v2-routes.ts`, `packages/cli/src/commands/v2-commands.ts`, `stryker.config.mjs` | `tests/integration/v2-api-and-isolation.test.ts`, `tests/real-user/{personas,exploratory-fuzz,stress-stability,mutation-testing}.test.ts` | PASS (13/13) |
| `U-52` | External Human Beta (`>= 20` real external testers) | N/A (requires real external human participants) | Not fabricated; explicitly reported unexecuted | UNVERIFIED |
| `G-01..G-20` | Graphite UI transformation across P01–P25, Command Palette, Essential/Professional progressive disclosure, Light/Dark themes, `axe-core` WCAG 2.2 AA, live SSE, persistence | `apps/workbench/src/{App.tsx,tokens.css,api.ts,components/Primitives.tsx,surfaces/*}` | `tests/integration/graphite-gates.test.ts`, `tests/e2e/graphite-surfaces.test.ts`, `tests/a11y/workbench-a11y.test.ts`, `tests/real-user/browser-interaction.test.ts` | PASS (20/20) |
