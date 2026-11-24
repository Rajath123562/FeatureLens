# 06 | Workflow and replay semantics

A workflow is an explicit sequence of recorded user actions plus developer-defined assertions. Recording is not verification. A baseline protects a version of a workflow that has passed against the declared fixture. No automatic approval or assertion invention. Default fresh context, deterministic test state and stable locale/viewport; support explicit reset command (trusted and isolated) or documented attach/manual reset. If state cannot be restored reproducibly, label BLOCKED/UNVERIFIED; do not hide flakiness with retries.

## Actions and selectors
Supported actions: `goto` (relative URL inside allowlist), `click`, `fill` (literal safe text or variable ref), `select`, `check`, `uncheck`, `assert`. Locators are typed ordered candidates: explicit data-testid, role/name, associated label, stable DOM attribute, scoped CSS last resort. Store no generated absolute XPath unless explicitly supported later. Validate selector size and syntax. At replay require unique match and compatible expected element signature; if first candidate missing try approved fallback, log it, and flag ambiguity. Never click first of multiple matches, use unsafe coordinates, or silently self-heal and persist selectors. Element not found/ambiguous is recorded failure (or blocked when infrastructure uncertain). No arbitrary JS eval steps. Use Playwright waits and assertions; no fixed sleeps for synchronization.

## Assertion types (actual observed vs expected)
| Type | Contract |
|---|---|
| visible / hidden | locator uniquely resolves and visibility matches; hidden distinguishes absent vs hidden if configured |
| text equals / contains | normalized whitespace; exact case by default; no arbitrary regex unless bounded safe engine |
| URL path | exact pathname or explicitly chosen prefix; no secret query |
| value equals | safe test input or variable in memory; never report raw secret values |
| element count | exact nonnegative count |
| enabled / checked | DOM semantic state |
| response status | method+approved path+occurrence; wait for matching request triggered by step, not stale response |
| response field equals | explicitly allowlisted bounded JSON pointer; compare in memory, no sensitive values in report |

Require at least one explicit meaningful assertion for protection, and encourage assertion after critical action; UI warns if only a page visibility check is used. Missing variables, browser crash, fixture reset failure, navigation outside origin, unsupported steps or cancellation → BLOCKED/UNVERIFIED; genuine assertion mismatch → FAIL. Never retry to turn FAIL into PASS; optional diagnostic rerun yields FLAKY if inconsistent and blocks required gate. Capture duration, action index, locator strategy, sanitized expectation/actual, error type, evidence refs. For secret assertion only show match/mismatch. Headless replay default, interactive optional. Browser trace capture OFF unless explicitly enabled for synthetic fixtures; redacted evidence default, screenshots opt-in with masking. Playwright raw trace can contain secrets; never include raw traces by default.

## Baseline lifecycle
Draft → validated candidate → explicit approved immutable version (version N, source commit/tree fingerprint, config hash, workflow canonical hash, fixture identity) → superseded only after new approved version. Candidate can be edited; approved record never mutated. If original app dirty at approval, local baseline records content hashes; portable CI baseline requires clean source commit, with workflow definitions stored separately so committing baseline doesn't change target source fingerprint. For intentional changes: display old/new action/assertion diff, require reason + successful replay + approval. Never approve a failing candidate, no `--force-pass`. Archive old versions with audit trail. See 07 for Git integrity and trust limits.

## Interaction design
Recorder panel shows steps with inline assertion builder and expected preview; user can remove/edit draft actions, set safe variable placeholders, choose fixture and viewport. Save as draft works if app down; Protect disabled until assertions and candidate test pass, reason visible. During replay show current step, progress, cancel and evidence. On failure preserve previous approved version and render exact observed mismatch with Copy repair action.
