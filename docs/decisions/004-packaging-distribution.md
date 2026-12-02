# ADR 004: Distribution, Packaging, and CLI Bundling

- **Status**: Approved
- **Date**: 2026-11-24
- **Deciders**: Lead Software Architect, Release Engineer

## Context

FeatureLens is distributed as an open-source CLI package via npm. A user installing `featurelens` globally or locally must be able to run `featurelens` commands and open the local workbench without complex setup or unresolved workspace monorepo links.

## Decision

1. The distribution package `packages/featurelens` will produce the published npm tarball.
2. It bundles the compiled CLI binary, local server, MCP server, and pre-built static workbench assets (`apps/workbench/dist`).
3. Internal workspace dependencies are bundled/transpiled into the distribution build so no `workspace:*` specifiers appear in the published package.json.
4. Export subpaths are provided for `@featurelens/node-sdk`, `@featurelens/vite-plugin`, and `@featurelens/adapter-contract`.
5. Browser binary installation is made explicit via `featurelens browser install` (wrapping Playwright Chromium install) to avoid silent huge downloads.

## Consequences

- Clean, standalone, fast `npm install -g featurelens` or `npx featurelens`.
- Works fully offline once package and Chromium are downloaded.
