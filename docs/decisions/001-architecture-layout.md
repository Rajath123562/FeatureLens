# ADR 001: Monorepo Architecture and Package Layout

- **Status**: Approved
- **Date**: 2026-11-24
- **Deciders**: Lead Software Architect

## Context

FeatureLens requires a modular, maintainable, local-first architecture supporting CLI, core domain logic, browser instrumentation, SQLite persistence, Git impact analysis, workflow replay, local HTTP/WebSocket/SSE server, React visual workbench, Vite plugin, Node SDK, and Model Context Protocol (MCP) server.

## Decision

We adopt npm workspaces with strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), ESM with NodeNext resolution for server packages, and Vite for the client workbench:

- `apps/workbench`: React 18/19 SPA, visual workbench, execution thread graph, responsive layout.
- `packages/cli`: `featurelens` executable entrypoint, command router, lifecycle handlers.
- `packages/core`: Core domain types, state machine, status enums, configuration validation.
- `packages/storage`: SQLite repository, migrations, transaction management, artifact store.
- `packages/recorder`: Playwright Chromium manager, CDP coverage, DOM inspector, event normalization.
- `packages/vite-plugin`: Dev-only Vite plugin for JSX source mapping (`data-fl-id`).
- `packages/node-sdk`: Dev-only OpenTelemetry SDK, Express middleware, DB query instrumentation.
- `packages/impact`: Git diff parser, AST static import graph, risk selection algorithm.
- `packages/replay`: Replay engine, locators, assertions, candidate execution.
- `packages/local-server`: Loopback HTTP/SSE server, capability tokens, session authorization.
- `packages/report`: JSON, HTML, Markdown report generation, redaction primitives.
- `packages/mcp`: Model Context Protocol stdio server.
- `packages/adapter-contract`: Typed, versioned adapter interface (`FeatureLensAdapterV1`).
- `packages/featurelens`: Main distribution package bundling CLI and built workbench assets.

## Consequences

- Clean separation of concerns with clear dependency hierarchy: CLI/Server/MCP -> Core -> Interfaces -> Implementations.
- No direct UI imports from browser/storage internals.
- Clean packaging boundary for distribution.
