# FeatureLens

**Local-first regression firewall & cryptographic Evidence Passport for AI-assisted coding.**

Record working user workflows once, inspect live browser-to-source execution graphs, verify only git-impacted features after edits, compare competing fixes in isolated git worktrees, and hand coding agents tamper-evident proofs over MCP.

---

## Try It in 30 Seconds (`npx featurelens demo`)

```bash
npx featurelens demo
```

Boots the bundled `examples/shop` app with a seeded checkout workflow and an intentional 1-line regression, then opens the Graphite Workbench directly to **P06 Git Impact Radar**, **P03 Application Graph**, and **P14 Repair Arena**.

> **[Demo Media Placeholder — 25s Dark-Mode Graphite Walkthrough]**  
> `<!-- Place dark-mode 1440x900 GIF/MP4 capture of npx featurelens demo here before public showcase -->`

---

## Architecture

```
+-----------------------+      traceparent       +--------------------------+
|  Target Web App       | ---------------------> |  Backend & SQLite/PG     |
|  (Chromium / Vite)    |                        |  (@featurelens/node-sdk) |
+-----------+-----------+                        +------------+-------------+
            | DOM + Network + Coverage Spans                  |
            v                                                 v
+---------------------------------------------------------------------------+
|  FeatureLens Local Engine (127.0.0.1 loopback only)                       |
|  - ReplayRunner (allowlisted Playwright + Hermetic HAR/Clock mode)        |
|  - StaticDependencyGraph (TS Compiler API AST + tsconfig paths)           |
|  - ChangeImpactRadar + BugTimeMachine (git worktree bisect)               |
|  - RepairArena (isolated worktree patch verification)                     |
|  - EvidencePassport (SHA-256 + Ed25519/HMAC manifest verification)        |
+-------------------+-----------------------------------+-------------------+
                    |                                   |
                    v                                   v
      +---------------------------+       +---------------------------+
      |  Graphite Workbench UI    |       |  MCP Server (stdio)       |
      |  25 Surfaces · WCAG AA    |       |  JSON-RPC 2.0 (64 KiB cap)|
      +---------------------------+       +---------------------------+
```

---

## MCP Setup (3-Line Copy-Paste for AI Coding Agents)

### Claude Code (`~/.claude.json` or `.mcp.json`)

```json
{
  "mcpServers": {
    "featurelens": {
      "command": "npx",
      "args": ["featurelens", "mcp", "--project", "."]
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "featurelens": {
      "command": "npx",
      "args": ["featurelens", "mcp", "--project", "."]
    }
  }
}
```

### Windsurf (`~/.codeium/windsurf/mcp_config.json`)

```json
{
  "mcpServers": {
    "featurelens": {
      "command": "npx",
      "args": ["featurelens", "mcp", "--project", "."]
    }
  }
}
```

### Gemini CLI (`~/.gemini/settings.json`)

```json
{
  "mcpServers": {
    "featurelens": {
      "command": "npx",
      "args": ["featurelens", "mcp", "--project", "."]
    }
  }
}
```

---

## Quickstart (Existing Repository)

```bash
npm install --save-dev featurelens
npx featurelens doctor
npx featurelens init
npx featurelens trust --yes
npx featurelens open
```

---

## Core Capabilities

- **Deterministic Record & Replay**: Playwright Chromium replay with ranked locators, strict origin allowlists, and optional hermetic HAR/Clock/PRNG determinism (`ReplayRunner`).
- **AST-Backed Git Impact Radar**: NUL-delimited git diff parser paired with TypeScript Compiler API AST graph (`tsconfig.json` `paths` + ESM `.js`->`.ts` resolution).
- **Bug Time Machine & Repair Arena**: Isolated git worktree bisect (`git bisect skip` on untestable commits) and automated patch verification in ephemeral sandboxes.
- **Evidence Passport & SafeZip Bundles**: Canonical RFC 8785 hashes, Ed25519 / HMAC-SHA256 signatures, EOCD-validated ZIP bundles, and copy-ready `FIX_PROMPT.md`.
- **Framework & Database Adapters**: React + Vite, Next.js App Router, Express, Fastify/Hono, SQLite (`node:sqlite`), PostgreSQL, and Generic Browser fallback.

---

## Documentation

- [Quickstart Guide](docs/quickstart.md)
- [CLI Reference](docs/cli.md)
- [Configuration Reference](docs/config.md)
- [Recording & Assertions](docs/recording.md)
- [Instrumentation & Tracing](docs/instrumentation.md)
- [Git Impact Analysis](docs/impact.md)
- [MCP Server Specification](docs/mcp.md)
- [CI / GitHub Actions Integration](docs/ci.md)
- [Security & Privacy Boundaries](docs/privacy.md)
- [Troubleshooting & FAQ](docs/troubleshooting.md)
- [Architecture & Design Tokens](docs/architecture.md)

---

## License

FeatureLens is licensed under the Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE) for details.
