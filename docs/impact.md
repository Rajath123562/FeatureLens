# Git Impact Analysis & Tamper Detection

FeatureLens predicts which recorded workflows are affected by code changes before running test suites.

## Static Dependency Graph

FeatureLens constructs a project dependency graph using the TypeScript AST parser:

- Parses `import` and `export` statements in TypeScript/JavaScript files.
- Builds an indexed reverse-importer map (`reverseIndex: targetFile -> Set of importing files`).
- Detects dynamic `import(...)` and `require(...)` calls. When dynamic imports cannot be resolved statically, FeatureLens conservatively flags affected workflows as `UNKNOWN` to fail open safely.

---

## Impact Risk Classification

When git changes are analyzed, each workflow is classified into one of five risk levels:

1. **`GLOBAL`**: Changes to root configuration (`package.json`, lockfiles, `tsconfig.json`, `featurelens.config.json`, database migrations). Triggers re-execution of all workflows.
2. **`UNKNOWN`**: Missing runtime source maps, unresolved dynamic imports, or untracked state boundaries. Fails open to selection.
3. **`DIRECT`**: A file directly observed in the workflow's recorded runtime trace was modified.
4. **`INDIRECT`**: A file transitively imported by an observed source was modified.
5. **`NO_KNOWN_IMPACT`**: No connection found between changed files and the workflow. The workflow is skipped during targeted runs and marked `NOT_RUN` (never "Safe").

---

## Baseline Tamper Detection (Spec 20 B2, C1-C4)

FeatureLens protects baseline integrity against unauthorized weakening:

- Compares recorded workflow definition hashes (`canonicalWorkflowHash`) against approved baselines in Git history.
- Rejects candidate promotion if an assertion was deleted, loosened (e.g. converting `text_equals` to `text_contains`), or skipped.
- Detects simultaneous manifest edits in pull requests.
- Exits with exit code `4` upon detecting tampering.
