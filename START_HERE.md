# FeatureLens | Antigravity implementation contract
Version: 1.1 specification • 2026-11-24 • status: design package, not implemented software

## Owner workflow
1. Extract this ZIP into a new dedicated workspace. Open that folder in Antigravity. The root must contain `AGENTS.md` and `specs/`.
2. Paste the complete `MASTER_PROMPT.md` into the agent. Allow normal workspace operations and explicitly approve any requested project execution or dependency downloads. Do not give the agent unrestricted machine access or production credentials.
3. The agent builds the repository in this workspace, executes the phase gates, and writes real evidence into `release-evidence/`. The separate master prompt supplied alongside the ZIP is identical to the embedded one.
4. A release candidate is not a public release. Inspect `release-evidence/FINAL_VERDICT.md` and resolve any remaining gates. Publishing npm packages or creating public GitHub releases requires separate authorization.

## Product in one sentence
Record a working web feature, see the code it actually touched, identify features at risk after a code change, and replay the saved expectations to detect regressions.

## Read order (all normative)
- `AGENTS.md` — permanent development rules; `MASTER_PROMPT.md` — execution workflow.
- `specs/01-product.md` — product, personas, release scope and acceptance IDs.
- `specs/02-architecture.md` — packages, execution boundaries and technical choices.
- `specs/03-cli-config.md` — CLI contracts and setup.
- `specs/04-capture-mapping.md` — recorder, UI source resolution, frontend coverage and correlation.
- `specs/05-backend-tracing.md` — server, API and database instrumentation.
- `specs/06-workflows-replay.md` — protected flows and assertion semantics.
- `specs/07-impact-integrity.md` — Git analysis, selection, baseline protection and statuses.
- `specs/08-storage-contracts.md` — persistence, schemas, migration, evidence.
- `specs/09-local-api.md` — local UI protocol and jobs.
- `specs/10-design-system.md` — visual direction, exact layouts, interactions and accessibility.
- `specs/11-unslop.md` — required upstream skill installation and visual release gate.
- `specs/12-integrations.md` — MCP, repair bundle, GitHub CI, plugins.
- `specs/13-security-privacy.md` — threat model, redaction, trust, data lifecycle.
- `specs/14-testing.md` — test matrix, adversarial fixtures, release benchmarks.
- `specs/15-performance.md` — performance, resilience, portability.
- `specs/16-phases.md` — ordered implementation plan and mandatory gates.
- `specs/17-release-launch.md` — distribution, packaging, documentation and launch.
- `specs/18-acceptance-matrix.md` — acceptance IDs with executable verification requirements.
- `specs/19-references.md` — primary documentation and provenance.
- `specs/20-audit-hardening.md` — second-pass audit corrections, concrete implementation and release tests; normative clarifications of 01, 03, 07, 12, 14, 16 and 18.
- `.agents/skills/featurelens-design-gate/SKILL.md` — project-specific wrapper for the real Unslop skill.

## Precedence and changes
Safety and truthful evidence outrank feature completeness. For contradictions, use the narrower release scope in 01, status semantics in 07, security in 13, and release gates in 18; document conflicts in `docs/decisions/`. Apply 20 for the explicitly listed ambiguities and strengthened subcases; its corrections are authoritative within existing scope and do not waive gates. Do not silently drop an acceptance ID or rewrite the spec to make tests pass. Record proposed changes separately; the original package is the acceptance baseline. The manifest hashes detect accidental changes to these initial instruction files, not malicious tampering.

## Scope discipline
Build the complete supported v1 described here, not a throwaway prototype and not an unbounded universal debugger. Anything unsupported must be labeled explicitly. FeatureLens cannot prove arbitrary code correctness or guarantee no bugs. It must distinguish observed dependencies, inferred dependencies and unknowns, and distinguish successful assertions from an untested workflow.
