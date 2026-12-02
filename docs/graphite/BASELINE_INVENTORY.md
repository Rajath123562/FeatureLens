# FeatureLens Graphite UI Upgrade — Baseline Inventory (D00)

**Date**: 2026-11-24  
**Workspace**: `C:\Users\RAJATH U\Downloads\FeatureLens`  
**Active Branch**: `upgrade/graphite-ui`  
**Base Commit**: `3561cc3b9eaae45c87c83d8376646eb2578e391e`  
**Base Tree Hash**: `4b0fcfaa1852cbc148e23abcbf67773cd26ce5d7`  
**Node.js**: `v24.18.0`  
**Platform**: `Windows_NT x64 10.0.26300`  
**Chromium**: Playwright Chromium 1.49.0 (rev 1255)

---

## 1. Package Integrity & Manifest Audits

1. **Graphite Upgrade Package**:
   - Location: `FeatureLens_Graphite_UI_Upgrade/FeatureLens_Graphite_UI_Upgrade/`
   - Integrity script: `node tools/verify-package.mjs`
   - Result: **PASS (21 files verified)**
2. **Nested V5 Baseline**:
   - Location: `baseline/FeatureLens_Upgrade_V5.zip` (129,398 bytes)
   - SHA-256: verified against Graphite package manifest
3. **Nested V1.1 Baseline**:
   - Location: `baseline/FeatureLens_Master_Build_v1.1.zip`
   - SHA-256: `9c0136cdc0bdf40b826187a49eb80fb1cce3729671c10f68db2bf29636a5322e` (verified)

---

## 2. Test Suite & Gate Baseline

Prior test execution across monorepo:

- **Test Files**: 29 passed (100%)
- **Tests**: 175 passed, 0 failed, 0 skipped
- **Prior Gates**: 90 gates total evaluated
  - FL-00 through FL-37 (38 gates): **38 PASS**
  - U-01 through U-52 (52 gates): **51 PASS, 0 FAIL, 0 BLOCKED, 1 UNVERIFIED (U-52)**
  - Staged Release Verdict: `READY_FOR_STAGED_V4_BETA`
  - Commercial GA Verdict: `NOT READY (Awaiting Independent Human Beta Testing)`

---

## 3. Existing UI Architecture & Route Inventory

Current UI bundle: `apps/workbench/src/App.tsx`, `apps/workbench/src/tokens.css`, `apps/workbench/src/main.tsx`.
Existing views:

- `features`: Feature list, detail drawer, candidate unverified routes, architecture docs export.
- `graph`: Interactive Living Architecture Graph canvas with node inspection and Click-to-Code coordinates.
- `runs`: Session runs, test assertions, replay step timeline, Root Cause Assistant diagnostics.
- `settings`: Project trust, theme toggle, retention policies.

---

## 4. Gap Register for Graphite Transformation

| Surface ID | Surface Name             | Existing State                  | Required Graphite Target                                                                                      |
| ---------- | ------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| P01        | Overview                 | Partial (split across tabs)     | Dedicated root overview with project health, freshness, computed counts, recent runs, next action             |
| P02        | Features / Explorer      | Present in `features` tab       | Searchable table/tree, candidate/protected status, mapping completeness, architecture docs export             |
| P03        | Application Graph        | Present in `graph` tab          | Full graph canvas, observed solid / static dashed / unknown labeled legend, grouping, list alternative        |
| P04        | Live Inspector           | CLI / Recorder active           | Managed browser dock, element outline, URL/origin trust badge, source/network inspector                       |
| P05        | Click to Code            | Implemented in impact/graph     | Focused selection panel with exact/ancestor/unknown badge, observed related calls, editor link                |
| P06        | Impact Radar             | Implemented in CLI/impact       | Base/head picker, changed files table, affected feature reasons, risk levels (`DIRECT`, `INDIRECT`, `GLOBAL`) |
| P07        | Behaviour Diff           | Implemented in replay/diff      | Aligned baseline/current snapshots, assertion/visual/API/DB comparison tabs, first failed step                |
| P08        | Regressions              | Handled in runs                 | Incident list, first failure, baseline vs actual, ranked hypotheses, repair export                            |
| P09        | Change Contracts         | Implemented in replay/contracts | List & version history, allowed diffs, protected invariants, API/DB contract rules                            |
| P10        | Real User Simulator      | Tested in real-user suite       | Scenario/persona list, browser preview / trace, step list, multi-user context                                 |
| P11        | Tests                    | Embedded in runs                | Test registry grouped by feature/type, expected vs actual, duration, flaky status                             |
| P12        | Verification             | Master verify active            | Run list/detail, job state, assertion counts, step trace, export report                                       |
| P13        | Bug Time Machine         | History engine active           | Good/bad revision selectors, commit timeline, trial logs, boundary pinpointing                                |
| P14        | Repair Arena             | Arena engine active             | Candidate comparison matrix, patch diff, lexicographic scoring, anti-tamper                                   |
| P15        | Agent Context            | Context studio active           | Token-budgeted context preview, secret redaction, preflight assertions, handover inspector                    |
| P16        | Evidence Passport        | Passport engine active          | SHA-256 evidence passport manifest view, signature/attestation check, verification status                     |
| P17        | Release Intelligence     | Release verifier active         | Engine verdict `READY`/`NOT READY`, gate table, blocking gate list, PR check summary                          |
| P18        | Settings                 | Present in settings tab         | General, appearance, trust revoke, adapters, browser, MCP tools, purge preview                                |
| P19        | Continuous Watch         | Watch engine active             | Owned watch job, watched root, debounce status, event queue, pause/resume                                     |
| P20        | Execution Timeline       | Embedded in runs                | Synchronized cursor, network/console/DOM tabs, expandable durations                                           |
| P21        | Evidence Detail          | Artifact store active           | Artifact table by run/type/size, sanitized preview, redaction check                                           |
| P22        | Command Palette          | Missing in UI                   | Global modal (Ctrl+K), keyboard navigation, scoped search for features/routes/actions                         |
| P23        | Release Gate Detail      | In verification report          | Gate ID, mandatory subcases, actual result, fingerprint, reproduction commands                                |
| P24        | Onboarding               | CLI doctor/init                 | Detect → trust → record wizard, attach vs managed mode, prerequisite checks                                   |
| P25        | Workflow Draft / History | Session repo active             | Action/assertion editor, variable masking preview, baseline versions                                          |

---

## 5. Baseline Preservation Plan

- **Zero Data Loss**: Existing SQLite database (`.featurelens/featurelens.sqlite`) and artifacts (`.featurelens/artifacts`) remain unchanged.
- **Contract Stability**: Existing backend routes (`/api/v1/...`) and CLI commands remain 100% backward-compatible.
- **Safe Branching**: All modifications happen on `upgrade/graphite-ui`.
