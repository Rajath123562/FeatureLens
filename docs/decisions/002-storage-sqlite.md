# ADR 002: Storage Engine and SQLite Persistence

- **Status**: Approved
- **Date**: 2026-11-24
- **Deciders**: Lead Software Architect, Backend & Data Engineer

## Context

FeatureLens requires a local database for projects, sessions, steps, graph nodes/edges, workflow versions, runs, step results, approvals, and artifacts. The storage layer must support WAL mode, foreign key constraints, single-writer transactions, crash recovery, and schema migrations without requiring external database servers or complex native build dependencies on Windows/macOS/Linux.

## Decision

We utilize Node 24's built-in `node:sqlite` module (`DatabaseSync`). Node 24 includes native SQLite support directly in the runtime binary:

1. No external native compilation or node-gyp bindings needed.
2. Cross-platform guaranteed across Windows x64, macOS (x64/arm64), and Linux.
3. Configured with:
   - `PRAGMA journal_mode = WAL;`
   - `PRAGMA foreign_keys = ON;`
   - `PRAGMA busy_timeout = 5000;`
   - `PRAGMA synchronous = NORMAL;`
4. Strict schema migrations tracked in a `meta` table with transaction rollback on error.
5. Incomplete jobs upon restart are recovered as `INCOMPLETE` (never marked `PASS`).

## Consequences

- High-performance, zero-external-dependency persistence.
- Zero native compilation friction during `npm install` on user systems.
