# FeatureLens

> Local feature verification, runtime source mapping, and regression detection for web applications.

## Quickstart

```bash
# Initialize FeatureLens in a React/Vite project
npx featurelens init

# Verify local dev environment and dependencies
npx featurelens doctor

# Explicitly trust the repository to allow local command execution
npx featurelens trust

# Launch the FeatureLens local workbench
npx featurelens open
```

## Features

- **Deterministic Record & Replay**: Capture Playwright user interactions, extract robust candidate locators, and assert runtime expectations.
- **Click-to-Code Mapping**: Dev-only Vite JSX transform maps DOM elements to exact source file, line, and column.
- **Trace Context Propagation**: W3C trace context connects frontend actions to Express routes and SQLite/PostgreSQL operations.
- **Static Impact Analysis**: NUL-delimited git diffs and TypeScript AST reverse-dependency graph identify affected workflows and compute blast radius.
- **Tamper Detection**: Detects unauthorized workflow weakening, deletions, or baseline modifications.
- **MCP Server**: Stdio JSON-RPC 2.0 server providing coding agents with verified feature graphs and regression repair instructions.

## License

Apache-2.0
