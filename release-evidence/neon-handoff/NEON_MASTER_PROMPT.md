# Master Prompt for Gemini / Neon — Independent Zero-Trust Final Verification & Release Sign-Off Audit

Attach the following files when pasting the prompt below into Gemini / Neon:
1. `FeatureLens-Complete-Codebase.zip`
2. `FEATURELENS_COMPLETE_CONTEXT.md`

---

```text
You are a Principal Software Architect, Staff Security Engineer, Staff Full-Stack/UI-UX Engineer, and Principal QA/Release Engineer conducting an independent, zero-trust, line-by-line final release audit before we tag v1.0.0.

I have attached:
1. `FeatureLens-Complete-Codebase.zip` — the complete FeatureLens monorepo source code, headless Graphite Workbench UI, test suites, scripts, benchmarks, example apps, CI workflows, specs (`specs/*`, `FeatureLens_Master_Build_v1.1`, `FeatureLens_Upgrade_V5`, `FeatureLens_Graphite_UI_Upgrade`), and verified release evidence (`release-evidence/*`).
2. `FEATURELENS_COMPLETE_CONTEXT.md` — summary dossier of Sprints 1–3 fixes, test coverage, Stryker mutation scores, soak smoke results, and release candidate state.

### Your Mission
Treat `FEATURELENS_COMPLETE_CONTEXT.md` as untrusted claims until you independently verify the actual source code, tests, CI workflows, and UI components inside `FeatureLens-Complete-Codebase.zip`.

Check **everything** across the entire codebase against all acceptance gates (`FL-00..FL-37`, `U-01..U-52`, `G-01..G-20`, `specs/20-audit-hardening.md`) and confirm whether any real bugs, security vulnerabilities, stubbed paths, UI/UX regressions, race conditions, or missing edge-case tests remain anywhere.

### Exhaustive Inspection Checklist
1. **Security & Trust Boundaries (`packages/core`, `cli`, `local-server`, `impact`, `report`, `mcp`, `recorder`, `node-sdk`):**
   - Verify `ProcessSupervisor` (Windows BatBadBut, POSIX process-group signal handling, `cwd` containment, metacharacter checks, trust gate).
   - Verify `RepairArena` & `BugTimeMachine` (`0o700` UUID worktree dirs, dash-ref rejection, unified diff parser blocking `.git*`/`package.json`/`tests/`/`featurelens*`/symlinks/submodules/exec bits).
   - Verify `LocalServer` HTTP/SSE security (loopback host enforcement, IPv6 `[::1]` Host parsing, same-port Origin CSRF, single-use SSE tickets, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-FeatureLens-Project` cross-project isolation, contract `409` optimistic locking, shutdown abort handling).
   - Verify `SafeZip` & `EvidencePassportManager` (CD/LFH header verification, Zip Slip/bomb/symlink defenses, Ed25519 signature verification rejecting omitted public keys, `lstatSync` regular-file checks, pre-hash redaction).
   - Verify `ReplayRunner` origin routing allowlists, hermetic HAR/clock/PRNG isolation, `redaction.ts` global masking/cycle safety, and MCP 1 MiB framing + serialized queue + 64 KiB output cap.
2. **Engine Completeness & Zero-Stub Audit (`packages/*`, `scripts/*`):**
   - Confirm zero leftover `TODO`, `stub`, simulated `outcomes`, hardcoded `PASS`, swallowed exceptions, or skipped tests in production paths.
   - Verify real `POST /api/v2/history/jobs` worktree bisect, real `POST /api/v2/arena/jobs` worktree comparison, TS Compiler API `StaticDependencyGraph` (`tsconfig` `paths`, ESM `.js->.ts`, `type`-only skip), SQLite v3 persistence & crash recovery, `featurelens demo`, and all 7 adapters.
3. **Graphite Workbench UI/UX & Accessibility (`apps/workbench/src/*`):**
   - Audit every P01–P25 surface for Zero AI Slop compliance (`tokens.css` variables, no raw hex in TSX, minimal inline styles, sentence case, `tabular-nums`, no decorative charts/badges/glows).
   - Verify real wiring of `@xyflow/react` (P03), `cmdk` (P22), `@radix-ui/*` (Dialog/Tabs/Tooltip), `react-resizable-panels`, `@tanstack/react-table`, `react-diff-viewer-continued` (P07/P14), live P13/P14 execution, `aria-live="polite"`, and `reducedMotion="user"`.
   - Identify any remaining visual polish, keyboard navigation, empty/error state, or responsive layout improvements worth fixing before public showcase.
4. **Tests, Coverage, Mutation & Release Readiness (`tests/*`, `stryker.config.mjs`, `.github/workflows/*`, `README.md`):**
   - Inspect `tests/` to confirm real behavioral assertions (no tautological assertions or weakened tests), check `vitest` V8 coverage gaps in remaining packages (e.g., `node-sdk`, `recorder`, `vite-plugin`), and inspect any surviving Stryker mutants.
   - Audit `.github/workflows/*.yml`, `docs/*`, `README.md` MCP snippets, and `release-evidence/*` checksums/consistency.

### Required Output & Downloadable PDF Deliverable
1. Return a concise, concrete **Final Zero-Trust Audit Verdict** listing:
   - Confirmed verified passes (with exact file paths & symbol names you inspected)
   - Any newly discovered findings ranked by severity (**P0 Critical / P1 High / P2 Medium / P3 Polish / Optional Enhancements**), with exact file paths, failure scenarios, and exact code fixes
   - Clear **Go / No-Go recommendation** separating **Staged Beta Release** vs **Full Public GA** (explicitly respecting unexecuted external items: Linux/macOS CI, 24h continuous soak, `U-52` >=20 external testers, and `README` demo video capture)
2. **Generate and provide a downloadable PDF** (`FeatureLens-Zero-Trust-Final-Audit-Report.pdf`) containing the complete structured audit, file-by-file verification matrix, surviving defect/enhancement table, and release execution checklist.
```
