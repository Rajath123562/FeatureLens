# Model Context Protocol (MCP) Server

FeatureLens includes a built-in Model Context Protocol server that enables AI coding agents (such as Google Antigravity, Claude Code, and Cursor) to inspect feature architectures and repair regressions.

## Transport & Protocol

- **Transport**: Standard Input/Output (`stdio`)
- **Protocol**: JSON-RPC 2.0
- **Starting the Server**:
  ```bash
  featurelens mcp
  ```

---

## Exposed MCP Tools

### `list_features`

Returns a summary of all recorded and protected features in the project.

### `get_feature`

Retrieves detailed workflow steps, assertions, and metadata for a specific feature.

- **Parameters**: `featureId: string`

### `get_feature_graph`

Returns the execution thread linking DOM elements, JSX source files, network routes, and backend traces.

- **Parameters**: `featureId: string`

### `get_change_impact`

Predicts affected features and classified risk levels for current Git changes.

- **Parameters**: `baseRef?: string`

### `get_run`

Retrieves the execution status, duration, and step-level assertion results of a test run.

- **Parameters**: `runId: string`

### `get_repair_context`

Generates a structured `FIX_PROMPT.md` containing failure diffs, source file locations, and strict anti-tampering instructions.

- **Parameters**: `runId: string`

### `run_check`

Replays protected workflows against the current workspace state.

- **Parameters**: `scope?: "selected" | "all" | "feature"`, `featureId?: string`
- **Security**: Execution requires local trust approval. If trust is missing, the tool returns an actionable error.
