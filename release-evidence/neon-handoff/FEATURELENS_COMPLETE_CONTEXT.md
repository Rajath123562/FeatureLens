# FeatureLens — Complete Post-Sprints 1–3 Audit Context Dossier

**Branch:** `upgrade/graphite-ui`  
**Audit Date:** 2026-12-02  
**Status:** Local Release Candidate **READY (`READY_FOR_STAGED_V4_BETA`, 109/110 gates PASS, 0 FAIL, 1 UNVERIFIED)** — Full Production GA **NOT READY** pending external `U-52` (>=20 human beta testers), Linux/macOS CI runs, and full 24-hour wall-clock soak.

---

## 1. Monorepo Architecture (`packages/*` + `apps/workbench`)

| Workspace Package / App | Responsibility | Key Files |
|---|---|---|
| `@featurelens/core` | Zod schemas (`config`, `actions`, `status`, `report`, `graph`), path safety, secret/PII redaction, RFC 8785 canonical JSON/SHA-256 | `packages/core/src/{path-safety,redaction,canonical}.ts`, `schemas/*.ts` |
| `@featurelens/storage` | `node:sqlite` unified DB, migrations (`v1`–`v3`), atomic backup/restore, artifact SHA-256 store, repositories (`project`, `feature`, `workflow`, `session`, `run`, `job`, `memory`) | `packages/storage/src/{db,artifact-store}.ts`, `migrations/v3.ts`, `repositories/job-repo.ts` |
| `@featurelens/adapter-contract` | Versioned `FeatureLensAdapterV1` contract + 7 built-in adapters (`generic-browser`, `react-vite`, `express-node`, `sqlite-example`, `nextjs-app`, `fastify-hono`, `postgres-guardian`) | `packages/adapter-contract/src/adapter.ts` |
| `@featurelens/vite-plugin` | Dev-only AST JSX source-line injector & `/__featurelens/source` endpoint (stripped on prod build) | `packages/vite-plugin/src/{index,manifest,transform}.ts` |
| `@featurelens/node-sdk` | Express middleware + W3C `traceparent` propagation + SQLite query instrumentation + batched loopback collector client | `packages/node-sdk/src/{express,trace-context,db-sqlite,collector-client,annotation}.ts` |
| `@featurelens/recorder` | Live Chromium session recorder, locator extraction, network correlation, CDP execution coverage | `packages/recorder/src/{session,locators,network,coverage}.ts` |
| `@featurelens/impact` | TS Compiler AST `StaticDependencyGraph`, `ChangeImpactRadar`, `BugTimeMachine` (`git worktree` bisect), `RepairArena` (`git worktree` + strict diff parser), `RootCauseAssistant`, `ContextStudio`, `WatchEngine`, `LivingArchitectureGraph` | `packages/impact/src/{static-graph,radar,time-machine,repair-arena,diagnose,context-studio,watch,living-graph}.ts` |
| `@featurelens/replay` | Allowlisted Playwright `ReplayRunner` (+ hermetic HAR/`page.clock`/PRNG mode), `BehaviourDiffEngine`, `ChangeContractManager`, `ApiContractGuardian`, `DbContractGuardian`, visual/perf/a11y/flaky/explorer engines | `packages/replay/src/{replay-runner,behaviour-diff,change-contracts,quality-engines}.ts` |
| `@featurelens/report` | Strict `SafeZip`, `importRunBundle`/`exportRunBundle`, SHA-256 + Ed25519/HMAC `EvidencePassportManager`, `PRFeatureReviewEngine`, HTML/JSON/Markdown/FIX_PROMPT reports | `packages/report/src/{zip-util,bundle,passport,pr-review,fix-prompt}.ts` |
| `@featurelens/local-server` | Loopback HTTP/SSE server (`127.0.0.1`), v1 + v2 APIs, single-use SSE tickets, SQLite v3 job recovery, project isolation | `packages/local-server/src/{server,engine-routes,v2-routes,auth}.ts` |
| `@featurelens/mcp` | Stdio JSON-RPC 2.0 MCP server (15 tools, 1 MiB framing guard, serialized dispatch queue, 64 KiB output truncation) | `packages/mcp/src/{server,tools}.ts` |
| `@featurelens/cli` (`featurelens`) | CLI entrypoint, `ProcessSupervisor`, `init`, `doctor`, `trust`, `open`, `demo`, `mcp`, `check`, `impact`, `protect`, `report`, `export`, `v2-commands` | `packages/cli/src/{cli,supervisor}.ts`, `commands/{demo,v2-commands,init,trust,doctor}.ts` |
| `apps/workbench` | Headless Graphite Workbench UI (React 18 + Vite 6 + `@xyflow/react`, `cmdk`, `@radix-ui/*`, `react-resizable-panels`, `@tanstack/react-table`, `react-diff-viewer-continued`, `motion` with `reducedMotion="user"`) across 25 logical surfaces (`P01`–`P25`) | `apps/workbench/src/{tokens.css,App.tsx,api.ts,routes.ts}`, `components/{Primitives,ArchGraphFlow}.tsx`, `surfaces/*` |

---

## 2. Implemented Hardening & Upgrade Highlights (Sprints 1–3)

- **P0 Security & Integrity Fixes (`P0-1`..`P0-5`):**
  - `ProcessSupervisor` eliminates Windows `cmd.exe /c` BatBadBut argument injection, rejects shell metacharacters, resolves `.js` entrypoints via `process.execPath`, and enforces `resolvePathInsideRoot` on `cwd`.
  - `RepairArena` & `BugTimeMachine` use private `0o700` `crypto.randomUUID()` temp dirs, validate all git refs against leading `-`, and enforce a strict unified-diff path parser (unquoting octal/C escapes, blocking `.git*`, `package.json`, `tests/`, `featurelens*`, symlink/submodule/exec modes).
  - `POST /api/v2/history/jobs` runs real ephemeral worktree servers + `ReplayRunner` verification with process-group teardown; `POST /api/v2/arena/jobs` ignores caller `body.outcomes` and executes real `RepairArena` worktree comparison + SQLite persistence.
  - `SafeZip.unpack` validates EOCD, CD, and LFH cross-header consistency, flags, CRCs, lengths, duplicates, symlinks, and path traversal.
- **P1/P2 Backend & Server Hardening (`P1-1`..`P1-11`, `P2-1`..`P2-6`, `P3-3`..`P3-4`):**
  - SQLite v3 migration (`jobs`, `v2_idempotency_keys`), crash recovery (`recoverRunningJobs()`), atomic `db.transaction()` contract approval/revocation (`409` on SHA-256 race), `X-FeatureLens-Project` isolation across v1/v2.
  - IPv6 `[::1]` Host parsing, same-port Origin validation, single-use SSE ticket endpoint (`POST /api/v2/events/ticket`), `LocalServer.stop()` abort cancellation + `ERR_INVALID_STATE` shutdown guard.
  - TypeScript Compiler API `StaticDependencyGraph` with `tsconfig` `baseUrl`/`paths`, ESM `.js->.ts` remapping, and `type`-only skip.
  - Ed25519 asymmetric + HMAC passport signatures + `lstatSync` regular-file/size guards; hermetic HAR/`page.clock`/PRNG replay; `BugTimeMachine` `UNTESTABLE` adjacent probe; 1 MiB MCP stdio cap + serialized dispatch queue; `npx featurelens demo`.
- **Headless Graphite Workbench (`P2-7`..`P2-8`, `P3-1`..`P3-2`):**
  - Zero AI slop, Monochrome Graphite via `tokens.css` (`inline_styles=1`, `hex_in_tsx=0`).
  - `@xyflow/react` P03 graph, `cmdk` P22 command palette, `@radix-ui/*` dialogs/tabs/tooltips, `react-resizable-panels`, `@tanstack/react-table`, `react-diff-viewer-continued` on P07/P14, live P13/P14 backend wiring, `aria-live="polite"`, and WCAG 2.2 AA (`0` serious/critical `axe-core` violations).

---

## 3. Verified Empirical Measurements (Observed Local Host: Windows_NT x64, Node v24.18.0)

- **Typecheck, Build & Format (`exit 0`):** `npm run typecheck`, `tsc -p apps/workbench/tsconfig.json --noEmit`, `vite build` (`2229` modules), `prettier --check` (`All matched files use Prettier code style!`).
- **Full Test Suite & V8 Coverage (`npx vitest run --coverage`, `exit 0`):**
  - **43 passed (43)** files, **239 passed (239)** tests, `0` failures, `0` skipped.
  - Aggregate: **80.64%** Stmts | **68.04%** Branch | **76.35%** Funcs | **81.95%** Lines.
  - Target packages: `adapter-contract` **97.56%/91.52%**, `mcp` **92.44%/68.50%**, `local-server` **76.73%/66.43%**, `cli/src` **79.80%/67.96%** (`cli/src/commands` **83.00%/69.33%**), `core` **98.28%/95.68%**, `report` **95.70%/84.36%**.
- **StrykerJS Mutation Score (`npx stryker run`, `exit 0`):**
  - Aggregate: **86.44%** total (**87.13%** covered) across `1415` mutants in 9 core files (`1187` killed, `5` timeout, `176` survived, `11` no cov).
  - Per-file: `redaction.ts` **95.59%**, `change-contracts.ts` **92.98%**, `zip-util.ts` **86.59%**, `canonical.ts` **86.58%**, `passport.ts` **84.29%**, `behaviour-diff.ts` **83.78%**, `risk-classifier.ts` **83.67%**, `tamper-detector.ts` **82.98%**, `path-safety.ts` **80.73%**.
- **Clean Distribution Tarball:** `release-evidence/package/featurelens-1.0.0.tgz` (`SHA-256: 8AAE97686409BBDBA22384AFC63D043E362CB38CBC6509120B99E931C000C5D7`), `tests/package/tarball-install.test.ts` **4/4 PASS**.
- **60-Second Soak Smoke (`npx tsx scripts/soak-24h.ts --seconds=60 --interval-sec=5`, `exit 0`):** `12` samples, `0` errors, flat steady RSS `174–176 MiB` (`maxRssMiB: 231`, `heapUsedMiB: 60–62`), `maxWalBytes: 276,072` truncated to `0` (`walBounded: true`, `rssBounded: true`).
- **Master Release Verifier (`npm run verify:release`, `exit 0`):** `UI_UPGRADE: READY (20/20)`, `STAGED CANDIDATE: READY_FOR_STAGED_V4_BETA (109/110 PASS, 0 FAIL, 1 UNVERIFIED)`.

---

## 4. Remaining Unexecuted External Scope
- `U-52`: External human beta (`>= 20` real developers) — **UNVERIFIED**.
- Cross-platform GitHub Actions CI (`.github/workflows/cross-platform-release.yml`) on Linux (`ubuntu-latest`) and macOS (`macos-latest`).
- Continuous 24-hour wall-clock soak (`npx tsx scripts/soak-24h.ts --hours=24`).
- 25-second dark-mode Graphite Workbench capture for `README.md`.
