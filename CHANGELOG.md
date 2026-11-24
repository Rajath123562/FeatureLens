# Changelog

All notable changes to FeatureLens are documented in this file.

## [1.0.0] - 2026-11-24

### Added
- **Core Domain & Storage (`@featurelens/core`, `@featurelens/storage`)**:
  - Zod schemas for project configuration, features, workflows, runs, and artifacts.
  - Native SQLite WAL storage with migrations, integrity checks, and crash recovery.
  - Path-traversal proof `ArtifactStore` with SHA-256 content verification.
  - Variable-based secret redaction engine preventing sensitive tokens from persisting.
- **CLI & Supervision (`@featurelens/cli`)**:
  - Command routing with `--json` machine envelope support.
  - Commands: `doctor`, `init`, `trust`, `browser install`, `open`, `features`, `impact`, `check`, `protect`, `baseline`, `report`, `export`, `data purge`, `stop`.
  - Process tree supervisor tracking managed child processes and cleanup on exit/SIGINT.
- **Local Server (`@featurelens/local-server`)**:
  - Loopback HTTP + SSE server bound strictly to `127.0.0.1`.
  - Capability-based session authentication with URL fragment tokens.
  - DNS rebinding defenses, Host header verification, and CSRF protection.
- **Instrumentation & Tracing (`@featurelens/vite-plugin`, `@featurelens/recorder`, `@featurelens/node-sdk`)**:
  - Dev-only JSX source locator transformer injecting `data-fl-id`.
  - Playwright Chromium recorder with Shadow DOM overlay and ranked locator generation.
  - CDP precise execution coverage collector.
  - W3C traceparent context propagation with `AsyncLocalStorage` and Express middleware.
  - Safe SQLite database span wrapper logging operations without query text or parameters.
- **Replay & Assertion Engine (`@featurelens/replay`)**:
  - 11 assertion types: `visible`, `hidden`, `text_equals`, `text_contains`, `url_path`, `value_equals`, `element_count`, `enabled`, `checked`, `response_status`, `response_field_equals`.
  - Candidate validation and approval workflow preventing unverified baseline promotion.
- **Impact Analysis & Tamper Detection (`@featurelens/impact`)**:
  - NUL-delimited git diff & status parser.
  - TypeScript AST static dependency graph with reverse importer indexing.
  - Risk classification (`DIRECT`, `INDIRECT`, `GLOBAL`, `UNKNOWN`, `NO_KNOWN_IMPACT`).
  - Baseline tampering detector rejecting modified or deleted protected workflows.
- **Workbench UI & Unslop Design (`apps/workbench`)**:
  - Built with React, Vite, and Lucide icons following `specs/10-design-system.md`.
  - Upstream `heydamir/unslop` review gate with genuine Playwright screenshot matrix.
  - Responsive reflow verified from 1440x900 desktop down to 320x640 mobile.
- **Integrations (`@featurelens/mcp`, `@featurelens/adapter-contract`)**:
  - JSON-RPC 2.0 stdio MCP server exposing 7 feature analysis and repair tools.
  - Versioned adapter contract (`apiVersion: 1`) with `AdapterRegistry`.
  - Least-privilege GitHub Actions workflow template.
