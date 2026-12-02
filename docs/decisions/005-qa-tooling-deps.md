# ADR 005: Pinned Dev-Only QA Tooling Dependencies

- **Date**: 2026-11-25
- **Status**: Accepted

## Context

Specs `14-testing.md`, `34-testing-benchmarks.md`, and `08-acceptance-evidence.md` require real V8 line/branch coverage measurement (`>=90%` core, `>=80%` overall), automated `axe-core` WCAG 2.2 AA accessibility scanning, and real AST mutation testing (`>=80%` core mutation score) using StrykerJS rather than synthetic in-test mutation simulations.

## Decision

Add four pinned `devDependencies` at root workspace (`package.json` + `package-lock.json`), keeping runtime shipping dependencies untouched:

- `@vitest/coverage-v8@5.1.1` (MIT) — matches `vitest` 5.1.1 configured in `vitest.config.ts`.
- `axe-core@4.11.1` (MPL-2.0) — Playwright/Chromium WCAG 2.2 AA DOM accessibility audit engine.
- `@stryker-mutator/core@10.1.1` (Apache-2.0) — real AST mutation engine.
- `@stryker-mutator/vitest-runner@10.1.1` (Apache-2.0) — Stryker Vitest runner (`vitest >= 2.0.0`, `node >= 22`).

## Consequences

- Zero new runtime/shipping dependencies inside `packages/featurelens`.
- Workspace `npm ls --depth=0` and `package-lock.json` stay synchronized with `examples/*`.
