# FeatureLens

> Record a feature. See its execution path. Catch regressions after code changes.

FeatureLens is a local-first developer instrument for React, Vite, Node, and Express applications. It records working user workflows in Chromium, maps DOM interactions to host JSX lines and backend Express routes, analyzes Git changes to predict affected features, and replays protected flows with deterministic assertions.

---

## Quickstart

```bash
# 1. Install FeatureLens locally or use via npx
npm install --save-dev featurelens

# 2. Run environment doctor check
npx featurelens doctor

# 3. Detect and initialize project configuration
npx featurelens init

# 4. Explicitly trust the repository to allow local dev execution
npx featurelens trust

# 5. Launch the local workbench
npx featurelens open
```

---

## Core Capabilities

- **Deterministic Record & Replay**: Record Playwright browser sessions, generate ranked locators, and assert visual and response expectations without arbitrary sleeps.
- **Click-to-Code Mapping**: Dev-only Vite JSX plugin injects non-invasive source tracking markers, resolving DOM elements to source file, line, and column.
- **Distributed Trace Context**: Propagates W3C `traceparent` headers through Express middleware and SQLite/PostgreSQL database operations.
- **Static Impact Analysis**: NUL-delimited git diff parsing and TypeScript AST reverse-dependency graph identify affected workflows and compute blast radius.
- **Anti-Tampering Protection**: Rejects unauthorized deletions or modifications to protected baseline assertions.
- **Model Context Protocol (MCP)**: Local stdio JSON-RPC 2.0 server gives AI coding agents structured access to feature graphs, impact predictions, and evidence-backed repair prompts (`FIX_PROMPT.md`).

---

## Supported Stacks

| Component | Supported Technologies | Unsupported / Generic Fallback |
| :--- | :--- | :--- |
| **Frontend** | React 18 / 19 with Vite 5 / 6 | Next.js SSR, Vue, Angular, Svelte (generic mode) |
| **Backend** | Node.js v24+ with Express 4 / 5 | NestJS, Fastify, Go, Python, Java |
| **Database** | Native SQLite (`node:sqlite`), PostgreSQL | MongoDB, DynamoDB, MySQL |
| **Browser** | Chromium 1255 via Playwright | WebKit, Firefox |

---

## Documentation

- [Quickstart Guide](file:///docs/quickstart.md)
- [CLI Reference](file:///docs/cli.md)
- [Configuration Reference](file:///docs/config.md)
- [Recording & Assertions](file:///docs/recording.md)
- [Instrumentation & Tracing](file:///docs/instrumentation.md)
- [Git Impact Analysis](file:///docs/impact.md)
- [MCP Server Specification](file:///docs/mcp.md)
- [CI / GitHub Actions Integration](file:///docs/ci.md)
- [Security & Privacy Boundaries](file:///docs/privacy.md)
- [Troubleshooting & FAQ](file:///docs/troubleshooting.md)
- [Known Limitations](file:///docs/limitations.md)
- [Architecture & Design Tokens](file:///docs/architecture.md)

---

## License
FeatureLens is licensed under the Apache License 2.0. See [LICENSE](file:///LICENSE) and [NOTICE](file:///NOTICE) for details.
