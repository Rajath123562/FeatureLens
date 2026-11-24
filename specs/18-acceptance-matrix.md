# 18 | Mandatory acceptance matrix and release verdict

Every FL ID, including its additional mandatory subcases in 20, must have an actual automated or manual verification with artifact path, commit and environment. Test names below describe requirements, not already executed tests. The initial status of all is NOT RUN. Use one row per ID in traceability with subcases. A test suite passing does not automatically prove every criterion. Where a criterion requires manual or visual inspection, record specific reviewer and evidence. Cross-platform and network gates cannot be marked pass from inference. External adoption is not a required gate.

| ID | Criterion and executable evidence |
|---|---|
| FL-00 | All specs read, manifest checked, dependency versions/engines/license locked, ADRs and ledger present; audit actual lockfile, scripts, repository paths. |
| FL-01 | Fresh supported React/Vite sample user can run real doctor/init/open, get actual UI and attach without target code edits in generic mode; unsupported stack clearly indicated. Test tarball quickstart. |
| FL-02 | Trust/config controls block execution until approval; changed fingerprint invalidates; attach never starts process; managed starts only approved command; port conflict and cleanup tested. |
| FL-03 | Actual browser record → explicit assertion → validate pass → explicit protect; failing or incomplete candidate cannot approve; draft and history persist. |
| FL-04 | Real shared-source mutation produces explained affected workflows, replay identifies actual failure, fixed source passes without changing baseline; no claims about unrecorded workflows. |
| FL-05 | Redacted repair bundle generated from real failure; contains reproducible steps, expected/actual, provenance, evidence hashes; no fabricated root cause or baseline bypass. |
| FL-06 | Complete workbench has usable real controls, coherent product-specific design and no generic AI-slop, supported by FL-26/27/29 evidence. |
| FL-07 | Correct original source line/column for supported host JSX in actual browser; ancestor/unknown explicit; HMR stale invalidated; malicious marker cannot read arbitrary path. |
| FL-08 | Vite production build contains no dev overlay/source marker/collector; JSX transform preserves behavior, source maps, props, fragments, HMR; test build and DOM. |
| FL-09 | Real recorder captures supported actions in order, stops/pauses, ignores overlay; unsupported popup/iframe/drag/canvas marks incomplete; unique locator; secret variable reference. |
| FL-10 | Real Chromium execution coverage mapped to source ranges/files where possible; missing maps, ambient events and overflow labeled incomplete; no invented causal edge. |
| FL-11 | Real request/response/failure events correlated distinctly, no bodies/query/header values default; external origins blocked, duplicates preserved. |
| FL-12 | SQLite migrations, transactions, uniqueness, concurrent writer behavior, backup/recovery, artifact checksums, corrupted/newer schema error; actual disk tests. |
| FL-13 | Versioned authenticated API and job events, schema/limits, cancellation, reconnect, optimistic approval conflict, no transport-success-as-PASS. |
| FL-14 | Actual Express traces correlated to browser requests via context; parallel/nested/404/500 tested, annotations valid, missing parent marked partial; production instrumentation disabled. |
| FL-15 | Actual SQLite fixture operation and real PostgreSQL test query recorded safely, operation/table where known, no SQL parameters or rows; unknown adapter capability shown. |
| FL-16 | Every supported action/assertion type executed in integration/E2E; missing, ambiguous, timeout, mismatch, flaky and cancel verdicts correct; no fixed-sleep success or retries hiding fail. |
| FL-17 | Immutable versioned baseline; explicit successful approval, reason and diff; import/export verified, old history retained; no automatic acceptance of changed expectation. |
| FL-18 | Real Git staged/unstaged/untracked/rename/delete/dirty baseline/global config/invalid history; conservative fallback for unknown; risk reason paths; selected and all scope distinct. |
| FL-19 | Detect deleted/weakened/skipped/replaced workflow and simultaneous manifest edits against trusted CI base; missing base blocked; local same-user limitation documented. |
| FL-20 | Secret canaries never appear in persisted metadata, DB/WAL, logs, report/export, terminal; no raw trace/screenshot by default, masking tested, explicit fixture trace opt-in; data purge safe. |
| FL-21 | All command/path/URL/symlink/archive injection and trust tests pass, no arbitrary shell from page/MCP; Windows process/argv handling; no external origin replay without explicit allowlist. |
| FL-22 | No remote default network calls after prerequisites, offline run proven; local storage quotas/retention, crash recovery; no hidden telemetry, remote fonts or API requirement. |
| FL-23 | Loopback server hostile Origin/Host/token/CSRF tests, collector auth, body/queue limits, safe HTML/Markdown/terminal escaping and report content tests. |
| FL-24 | Real HTML/JSON/Markdown reports, safe ZIP export/import, checksum and missing artifact handling; exact CLI exit code semantics incl partial/empty/interrupted/integrity. |
| FL-25 | Real MCP client negotiates stdio, discovers and calls all tools; schema/errors/limits and safe check; no arbitrary commands or baseline approval; documented host config. |
| FL-26 | All screens and states from 10 implemented, functional E2E, desktop/narrow/light/dark/zoom, keyboard flow, graph list, axe + manual accessibility and contrast evidence. |
| FL-27 | Genuine before/after screenshot matrix and redline review, ≥18/20 each key screen, no zero/major visual defect, no generic slop, no broken functionality post-review. |
| FL-28 | GitHub workflow template and actual runner verification of protected base, read-only token, pinned actions and artifact; no unsafe fork execution; sample workflow docs. |
| FL-29 | Original upstream Unslop installed and reviewed at pinned commit, CC BY attribution, actual activation and issue audit evidence; project skill not mistaken for upstream. |
| FL-30 | Measured resource and latency budgets in 15 on documented fixture/reference environment; all relevant timeouts/cancel/cleanup verified; report unmet budgets and remediate or NOT READY. |
| FL-31 | Versioned adapter contract, built-ins and real external example adapter contract test, unsupported version error, no automatic download/execution. |
| FL-32 | Dependency/secret/security scans, threat tests, no unresolved high/critical reachable exploitable issue, security docs and known risks. |
| FL-33 | Real Windows x64, Ubuntu x64, macOS supported architecture runner results (record arch), actual Chromium E2E and clean install, Unicode/space paths and cleanup; any unavailable OS blocks universal release claim. |
| FL-34 | Frozen benchmark manifest and raw ≥20 app / ≥100 mutant / ≥100 clean results, ≥95% impact recall, ≥90% comparable regression detection, ≤5% false positives; report unknown/blocked, misses, fallback rate and hardware; no fabricated external apps. |
| FL-35 | Actual npm pack and clean install per supported OS, CLI/UI/SDK/plugin/MCP assets, no secrets/private logs, reproducible lockfile, checksums, offline operation, license/SBOM. |
| FL-36 | Complete tested docs/README/demo, support and maintenance files, install/uninstall, limitations and actual metrics; public launch assets prepared but no unauthorized publish. |
| FL-37 | Final clean integration rerun, all required suites actual pass, prior tests preserved, matrix evidence complete, release verdict and exact unresolved items; independent review only if performed. |

## Verdict algorithm
`READY` only when all FL-00…FL-37 required criteria and all mandatory subcases in 20 passed with reproducible evidence, no required case skipped, no critical/high security defects, no unresolved blocking UI/functional issue, and exact artifact version matches tested commit. Otherwise `NOT READY`, with list of IDs, failed/unverified status, root cause, exact remediation and rerun commands. An honest limited build can be useful but cannot be labeled production-ready under this contract. If owner chooses narrower release, require explicit approval and revised published support matrix; don't silently waive a gate. External tests/adoption metrics (e.g. 50 external developers, stars) are goals only.

## Required final report structure
```
# FINAL VERDICT
Verdict: READY | NOT READY
Commit / version / artifact SHA256:
Scope supported / unsupported:
Environment matrix:
Acceptance table: ID | status | test | artifact | commit
Suite counts: executed/pass/fail/skipped per suite and OS
Benchmark metrics and dataset limitations:
Performance actuals vs budgets:
Security findings and residual risks:
UI skill commit, screenshot review and accessibility results:
Independent review: actual reviewer or same-agent re-audit
Failed/unverified gates and exact next steps:
Fresh install and reproduction commands:
Release artifact paths and checksums:
Public publishing: not performed unless separately authorized
```
