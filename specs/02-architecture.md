# 02 | Architecture and stack

Choose proven stable versions, not speculative newest packages. Node 24 LTS baseline (latest compatible security patch verified at build), npm workspaces, TypeScript strict/noUncheckedIndexedAccess, ESM with NodeNext for server libraries, Vite/React for UI, CSS custom properties and accessible primitives (Radix where useful), React Flow for graph with accessible list alternative, Lucide for consistent small icons. Use Playwright Chromium + CDP precise coverage, Vite plugin + supported JSX parser/transform (Babel or TypeScript AST with real source maps), TypeScript compiler API for JS/TS imports, OTel SDK/instrumentation, Zod for boundary validation, SQLite via Node built-in only if current stable patch compatibility verified; otherwise audited SQLite binding with actual prebuilt cross-platform tarball tests. Vitest + Playwright test, axe-core, ESLint/Prettier. MCP official compatible TS SDK stdio. Node native Git invocation via spawn argument arrays. Prefer native HTTP or Fastify if justified; no Docker/Redis/Kubernetes needed at runtime.

## Repository layout (logical, exact boundaries)
```
apps/workbench/              React client, CSS tokens, real local API
packages/cli/                executable, config, help and lifecycle
packages/core/               domain, orchestration, state machine, status
packages/storage/            SQLite repositories, artifact store, migrations
packages/recorder/           browser, DOM inspection, steps and coverage
packages/vite-plugin/        opt-in dev-only JSX metadata/source maps
packages/node-sdk/           local dev OTel/Express/DB integrations
packages/impact/             Git, AST imports, risk algorithm, integrity
packages/replay/             locators, assertions, fixtures, cancellation
packages/local-server/       loopback protocol, session auth, jobs
packages/report/             JSON/HTML/Markdown exports and redaction
packages/mcp/                stdio server and schema validation
packages/adapter-contract/   typed, versioned adapter interfaces
packages/featurelens/        published CLI with UI assets and dependencies
examples/shop/               real React/Vite + Express + SQLite sample
examples/notes/              real simple React/Vite sample
examples/teams/              real multi-feature backend sample
examples/postgres/           optional local test DB example
fixtures/                    adversarial and mutation scenarios (test only)
benchmarks/                  dataset definitions, harness, results
 tests/                      cross-package integration/E2E/security
 docs/                       guides, ADRs, support and traceability
 .github/                    CI templates, workflow, issue templates
 release-evidence/           redacted execution artifacts, ignored by default
```
Remove leading spaces when creating paths. Do not force unnecessary packages if an ADR documents a simpler layout preserving isolation. Runtime dependency graph: CLI/MCP/server → core → interfaces → implementations; workbench only talks to server and shared schemas. No UI imports from storage/browser. Published product must bundle static UI and CLI dependencies or publish all needed workspace packages with real installation tests; prefer single npm tarball with bundled internal modules, explicit external dependencies and exported SDK/plugin subpaths, no unresolved `workspace:*`. Preserve licensing and source maps for product debugging (not target source).

## Data/control flow
```
CLI → config/trust → local controller → browser manager + optional target supervisor
  → capture event stream → redactor → normalized evidence → SQLite/artifact store
  → feature draft → replay → explicit approval → versioned baseline
Git diff + baseline → impact engine → selected workflows → replay → report/UI/MCP
Target browser/Node dev adapters → authenticated local collector → correlation
```
One local controller/writer per workspace, serialized job queue (default one browser context/job), bounded event buffers, transactional state changes, typed errors and abort signals. Separate target-origin overlay from workbench-origin dashboard. A controlled browser is not a sandbox for untrusted code. Trust prompt is explicit and persistent per canonical repo + approved config fingerprint, revocable. The local daemon must not accept arbitrary process commands.

## Dependency verification checklist (P00)
Inspect maintained versions, Node engines, peer deps, CVEs, licenses, API stability, native prebuilds, browser binary compatibility, install scripts, bundle size. Lock exact versions in package-lock and use npm ci. Audit high/critical reachable issues; document remediation or block release. Pin CI actions to full commit hashes and verify upstream. No hidden remote fonts/analytics. ADRs cover instrumentation limitations, storage choice, packaging, protocol and threat model.
