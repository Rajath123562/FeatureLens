# 16 | Implementation phases and stop conditions

Every phase ends with code, actual commands, evidence, ledger and traceability update, plus rerun of prior gates. Never use phase completion claims based on written code alone. Dependencies are sequential unless independent work is safe. Mandatory IDs are defined in 18; final matrix and mandatory subcases in 20 remain authoritative. Commit changes locally with descriptive message if repo ownership permits; no push. Checkpoint if context exhausted.

| Phase | Build | Acceptance and evidence |
|---|---|---|
| P00 Discovery and foundation | Read all specs; verify manifest; check name, tools, stable versions/licenses; clone/review/install Unslop; ADRs; initialize monorepo, lockfile, CI skeleton, ledger, traceability | FL-00, FL-29 groundwork; real environment and skill SHA, commands, risks; no unresolved architectural contradiction |
| P01 Core and storage | domain schemas, job lifecycle, SQLite migrations, artifact store, redaction primitives | FL-12, FL-20, FL-22 foundation; actual migration/recovery/integrity tests |
| P02 CLI and lifecycle | doctor/init/trust/config, browser install, attach/managed supervisor, local controller | FL-01, FL-02, FL-21, FL-30; Windows spawn and cancel tests; no blind execution |
| P03 Workbench API/shell | authenticated endpoints, job events, responsive shell/onboarding, actual connection states | FL-13, FL-23, FL-26 partial; API security and UI smoke; design direction and first screenshots |
| P04 Recorder and source inspection | real Chromium overlay, selectors/actions, Vite plugin, HMR and source map | FL-07, FL-08, FL-09; production build no instrumentation, real browser click source validation |
| P05 Coverage/network graph | CDP ranges, source maps, requests/observations, provenance and graph | FL-10, FL-11; concurrency, unknown mapping tests; real graph/list UI |
| P06 Backend SDK | Express/OTel correlation, annotated spans, SQLite and PG adapter, safe collector | FL-14, FL-15; real requests/DB, no secret fields, unsupported mode |
| P07 Replay and protection | assertion engine, fixture reset, variable refs, candidate approval, baseline versioning | FL-03, FL-16, FL-17; real workflow replay and failed/missing state |
| P08 Git impact/integrity | diff/index, risk selection, fallback, immutable manifest, trusted base | FL-04, FL-18, FL-19; mutation cases, tampered definitions, dirty/rename history |
| P09 Complete UI and exports | features/history, draft, changes, run, graph inspector, reports and repair prompts | FL-05, FL-24, FL-26; end-to-end real bug/fix, actual reports, full responsive states |
| P10 Integrations | MCP, GitHub consumer workflow, adapter SDK/contracts, agent guides | FL-25, FL-28, FL-31; real stdio, CI security, plugin tests |
| P11 Security/privacy hardening | full threat suite, leakage canaries, injection, dependency audit, data purge, recovery | FL-20–FL-23, FL-32; fix high/critical, offline and secret scans |
| P12 Unslop/design review | apply upstream skill, redline and remediate, real before/after, a11y, motion, keyboard | FL-06, FL-26, FL-27, FL-29; actual screenshots and review, no AI-slop |
| P13 Benchmark and cross-platform | complete dataset, real E2E mutations/controls, performance, OS matrix, stress | FL-30, FL-33, FL-34; publish actual data, fix failures, no fabricated runs |
| P14 Package and documentation | npm tarball, clean install, quickstart, demos, guides, licenses, release workflows | FL-35, FL-36; tarball tests on all OS, offline sample |
| P15 Final integration and audit | clean build, full suite, matrix, security/design/benchmark review, artifact hashes, release verdict | FL-37; every mandatory gate verified or NOT READY, exact remaining steps |

## Standard phase evidence
`release-evidence/phases/Pxx.md` with goals, IDs, files, commands, exit codes, artifact paths, pass/fail/skipped counts, actual environment, known limitations and commit. `docs/BUILD_LEDGER.md` points to it. Never edit old evidence to change a result; append rerun results with timestamps. `docs/REQUIREMENTS_TRACEABILITY.md` must link to actual test names and logs. Fix root cause, rerun affected and previous mandatory gates. If blocked by permissions, unavailable service or environment, record exact prerequisite and proceed independent tasks; no unsafe workaround. Mandatory final release gate cannot pass until rerun successfully.
