# CLI Reference

The `featurelens` CLI provides complete control over recording, replay, impact analysis, and report generation.

## Global Flags

- `--json`: Format all command output in a standardized JSON envelope.
- `--verbose`: Enable debug logging output.
- `--help`: Display usage and command summaries.

---

## Commands

### `featurelens doctor`

Inspects prerequisites, Node version, Git status, Playwright Chromium availability, and port conflicts.

```bash
featurelens doctor
```

### `featurelens init`

Scans repository for Vite, React, Express, and generates `featurelens.config.json`.

```bash
featurelens init [--url <url>]
```

### `featurelens trust`

Inspects, grants, or revokes trust approval for running local dev processes.

```bash
featurelens trust [--yes] [--revoke]
```

### `featurelens browser install`

Installs official Playwright Chromium browser binary without requiring global dependencies.

```bash
featurelens browser install
```

### `featurelens open`

Starts the local loopback controller and launches the interactive workbench in Chromium.

```bash
featurelens open [--no-browser] [--port <number>]
```

### `featurelens features`

Lists or inspects recorded features and workflows.

```bash
featurelens features list
featurelens features show <feature-id>
```

### `featurelens impact`

Analyzes Git changes against recorded source maps and static dependency graphs.

```bash
featurelens impact [--base <git-ref>]
```

### `featurelens check`

Replays protected workflows against current workspace state.

```bash
featurelens check [--all] [--feature <id>]
```

### `featurelens protect`

Promotes a validated workflow candidate to an approved baseline.

```bash
featurelens protect <workflow-id> [--reason <msg>]
```

### `featurelens baseline`

Verifies baseline integrity or inspects version history.

```bash
featurelens baseline verify
featurelens baseline list
```

### `featurelens report`

Exports human-readable HTML/Markdown or machine-readable JSON reports.

```bash
featurelens report <run-id> [--format html|json|markdown]
```

### `featurelens export`

Exports a reproducible repair bundle and agent prompt (`FIX_PROMPT.md`).

```bash
featurelens export <run-id> [--output <path>]
```

### `featurelens data purge`

Purges transient test artifacts, screenshots, and logs according to retention limits.

```bash
featurelens data purge [--older-than <days>]
```

### `featurelens stop`

Gracefully stops running controller and browser processes.

```bash
featurelens stop
```

---

## Exit Codes

- `0`: Success / all protected workflows passed
- `1`: Regression detected / assertion failed
- `2`: Usage / configuration error
- `3`: Infrastructure / runtime / unhandled error
- `4`: Security / baseline integrity tampering detected
- `130`: Interrupted by SIGINT (Ctrl+C)
