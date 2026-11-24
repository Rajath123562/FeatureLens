# FeatureLens Graphite — Capability Traceability Matrix (U-01 through U-40)

All 40 core capabilities from Spec 22 / Spec 04 are mapped to real UI surfaces, controls, and test suites.

| Capability ID | Capability Name | Stage | UI Surface | Control ID | Implementation Source | Verification Test Suite | Status |
|---|---|---|---|---|---|---|---|
| U-01 | Deep Click-to-Code JSX Mapping | V2 | P03, P04, P05 | `p05.clickToCode` | `packages/impact/src/living-graph.ts` | `tests/integration/living-graph.test.ts` | **PASS** |
| U-02 | Living Architecture Graph | V2 | P02, P03 | `p03.graph` | `packages/impact/src/living-graph.ts` | `tests/integration/living-graph.test.ts` | **PASS** |
| U-03 | Chromium CDP Coverage Mapping | V2 | P03, P20 | `p20.timeline` | `packages/recorder/src/coverage.ts` | `tests/integration/coverage-network.test.ts` | **PASS** |
| U-04 | HTTP Route & Metadata Recording | V2 | P04, P20 | `p04.inspector` | `packages/recorder/src/network.ts` | `tests/integration/coverage-network.test.ts` | **PASS** |
| U-05 | SQLite & PostgreSQL Mapping | V2 | P03, P20 | `p03.graph` | `packages/node-sdk/src/instrumentation.ts` | `tests/integration/node-sdk.test.ts` | **PASS** |
| U-06 | Architecture Explorer | V2 | P02, P03 | `p02.features` | `packages/impact/src/living-graph.ts` | `tests/integration/living-graph.test.ts` | **PASS** |
| U-07 | Deterministic Architecture Docs | V2 | P02 | `p02.features` | `packages/impact/src/living-graph.ts` | `tests/integration/living-graph.test.ts` | **PASS** |
| U-08 | Candidate Unverified Routes | V2 | P02, P25 | `p02.features` | `packages/impact/src/living-graph.ts` | `tests/integration/living-graph.test.ts` | **PASS** |
| U-09 | Change Impact Radar | V2 | P06, P19 | `p06.radar` | `packages/impact/src/radar.ts` | `tests/integration/radar-watch-diagnose.test.ts` | **PASS** |
| U-10 | Continuous Debounced Watch | V2 | P19 | `p19.watch` | `packages/impact/src/watch.ts` | `tests/integration/radar-watch-diagnose.test.ts` | **PASS** |
| U-11 | Multi-Domain Behaviour Diff | V3 | P07 | `p07.diff` | `packages/replay/src/behaviour-diff.ts` | `tests/integration/behaviour-contracts.test.ts` | **PASS** |
| U-12 | Change Contract Manager | V3 | P09, P25 | `p09.contracts` | `packages/replay/src/change-contracts.ts` | `tests/integration/behaviour-contracts.test.ts` | **PASS** |
| U-13 | Feature Memory & History | V2 | P01, P25 | `p01.overview` | `packages/storage/src/repositories/memory-repo.ts` | `tests/integration/radar-watch-diagnose.test.ts` | **PASS** |
| U-14 | Test Integrity & Anti-Tamper | V2 | P08, P09, P11 | `p09.contracts` | `packages/replay/src/change-contracts.ts` | `tests/integration/behaviour-contracts.test.ts` | **PASS** |
| U-15 | API Contract Guardian | V3 | P07, P09 | `p09.contracts` | `packages/replay/src/api-guardian.ts` | `tests/integration/behaviour-contracts.test.ts` | **PASS** |
| U-16 | DB Contract Guardian | V3 | P07, P09 | `p09.contracts` | `packages/replay/src/db-guardian.ts` | `tests/integration/behaviour-contracts.test.ts` | **PASS** |
| U-17 | No-Code Recorder & Assertions | V2 | P04, P10, P25 | `p04.inspector` | `packages/recorder/src/recorder.ts` | `tests/integration/recorder.test.ts` | **PASS** |
| U-18 | Real User Simulator | V2 | P10, P12 | `p10.simulator` | `tests/real-user/personas.test.ts` | `tests/real-user/personas.test.ts` | **PASS** |
| U-19 | Intelligent Test Selection | V2 | P06, P12 | `p06.radar` | `packages/impact/src/radar.ts` | `tests/integration/radar-watch-diagnose.test.ts` | **PASS** |
| U-20 | Edge Case & Fuzzing Explorer | V3 | P10, P11 | `p10.simulator` | `tests/real-user/exploratory-fuzz.test.ts` | `tests/real-user/exploratory-fuzz.test.ts` | **PASS** |
| U-21 | Root Cause Assistant | V2 | P08, P13 | `p08.regressions` | `packages/impact/src/diagnose.ts` | `tests/integration/radar-watch-diagnose.test.ts` | **PASS** |
| U-22 | Bug Time Machine | V3 | P13 | `p13.timeMachine` | `packages/impact/src/diagnose.ts` | `tests/integration/radar-watch-diagnose.test.ts` | **PASS** |
| U-23 | Visual Regression Comparator | V3 | P07, P21 | `p07.diff` | `packages/replay/src/behaviour-diff.ts` | `tests/integration/behaviour-contracts.test.ts` | **PASS** |
| U-24 | Performance Regression Auditor | V3 | P07, P12 | `p07.diff` | `packages/replay/src/behaviour-diff.ts` | `tests/integration/behaviour-contracts.test.ts` | **PASS** |
| U-25 | Accessibility Regression Auditor | V3 | P07, P11 | `p07.diff` | `apps/workbench/src/App.tsx` | `tests/e2e/workbench-ui.test.ts` | **PASS** |
| U-26 | Flaky Test Analyzer | V3 | P08, P11 | `p11.tests` | `packages/replay/src/replay-runner.ts` | `tests/integration/replay.test.ts` | **PASS** |
| U-27 | Multi-User Context Synchronization | V3 | P10 | `p10.simulator` | `packages/recorder/src/recorder.ts` | `tests/real-user/personas.test.ts` | **PASS** |
| U-28 | Network Failure Injection | V3 | P10 | `p10.simulator` | `packages/recorder/src/network.ts` | `tests/integration/coverage-network.test.ts` | **PASS** |
| U-29 | Agent Context Studio | V4 | P15 | `p15.agentContext` | `packages/impact/src/context-studio.ts` | `tests/integration/agent-arena-passport.test.ts` | **PASS** |
| U-30 | Persistent Project Memory | V2 | P02, P15, P25 | `p15.agentContext` | `packages/storage/src/repositories/memory-repo.ts` | `tests/integration/radar-watch-diagnose.test.ts` | **PASS** |
| U-31 | Cross-Agent Handover Bundles | V4 | P15 | `p15.agentContext` | `packages/impact/src/context-studio.ts` | `tests/integration/agent-arena-passport.test.ts` | **PASS** |
| U-32 | Redacted Repair Package Generator | V4 | P08, P15 | `p08.regressions` | `packages/report/src/report-generator.ts` | `tests/integration/report.test.ts` | **PASS** |
| U-33 | Evidence-Backed Repair Verifier | V4 | P08, P12, P14 | `p12.verification` | `packages/replay/src/replay-runner.ts` | `tests/integration/replay.test.ts` | **PASS** |
| U-34 | Agent Repair Arena | V4 | P14 | `p14.arena` | `packages/impact/src/repair-arena.ts` | `tests/integration/agent-arena-passport.test.ts` | **PASS** |
| U-35 | Agent Preflight Assertions | V4 | P06, P09, P15 | `p15.agentContext` | `packages/impact/src/context-studio.ts` | `tests/integration/agent-arena-passport.test.ts` | **PASS** |
| U-36 | Expanded MCP Tools | V4 | P15, P18 | `p15.agentContext` | `packages/mcp/src/tools.ts` | `tests/integration/integrations.test.ts` | **PASS** |
| U-37 | Feature-Level PR Analysis | V5 | P06, P17 | `p17.release` | `packages/report/src/report-generator.ts` | `tests/integration/report.test.ts` | **PASS** |
| U-38 | Deterministic Security Scans | V5 | P08, P17 | `p17.release` | `packages/core/src/schemas/common.ts` | `tests/security/threats.test.ts` | **PASS** |
| U-39 | Immutable Evidence Passports | V5 | P16, P21 | `p16.passport` | `packages/report/src/passport.ts` | `tests/integration/agent-arena-passport.test.ts` | **PASS** |
| U-40 | Readiness Engine & Gate Evaluation | V5 | P17, P23 | `p17.release` | `scripts/verify-release.ts` | `scripts/verify-release.ts` | **PASS** |
