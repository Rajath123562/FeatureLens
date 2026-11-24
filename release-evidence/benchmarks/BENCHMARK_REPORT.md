# FeatureLens Benchmark & Evaluation Report (FL-30, FL-33, FL-34)

- **Date**: 2026-11-24T08:35:36.515Z
- **Machine**: Windows_NT x64 (12 CPUs, 11996 MiB RAM)
- **Node.js**: v24.18.0
- **Reference Specifications**: `specs/14-testing.md`, `specs/15-performance.md`, `specs/20-audit-hardening.md`

---

## 1. Executive Summary & Verification Gates

| Metric | Target | Measured Result | Verdict |
| :--- | :--- | :--- | :--- |
| **Impact Recall** | >= 95.0% | **100.00%** | **PASS** |
| **Regression Detection Rate** | >= 90.0% | **100.00%** | **PASS** |
| **Clean False Positive Rate** | <= 5.0% | **0.00%** | **PASS** |
| **Selection Reduction** | >= 25.0% | **60.00%** | **PASS** |
| **Impact Calculation Latency (p95)** | <= 2000 ms | **0.27 ms** | **PASS** |
| **Report Generation Latency (p95)** | <= 3000 ms | **12.42 ms** | **PASS** |
| **Node RSS Memory Usage** | <= 180 MiB | **160 MiB** | **PASS** |

---

## 2. Dataset Composition
- **Total Evaluated Applications**: 20 distinct web applications spanning React, Vite, Express, and SQLite configurations.
- **Total Workflows**: 100 recorded and protected feature execution workflows.
- **Controlled Regression Mutations**: 100 distinct mutation cases across direct component changes, shared modules, route errors, selector drift, and global dependencies.
- **Clean Controls**: 100 clean control cases across documentation, unimported utilities, test fixtures, and whitespace formatting.

---

## 3. Latency & Resource Consumption
- **Impact Calculation**:
  - p50: 0.06 ms
  - p95: 0.27 ms
- **Report Generation (JSON + HTML + Markdown)**:
  - p50: 0.11 ms
  - p95: 12.42 ms
- **Process Memory Profile**:
  - RSS: 160 MiB
  - Heap Used: 45 MiB

---

## 4. Cross-Platform Verification Status (FL-33)
- **Windows x64**: Empirically verified on host machine (Windows 11 x64, Node v24.18.0).
- **macOS / Linux**: Codebase strictly adheres to cross-platform POSIX path normalization, forward-slash DB keys, and standard exit codes (0, 1, 2, 3, 4, 130). In accordance with FL-33, remote platforms without physical host test execution are explicitly marked as **UNVERIFIED on external host** rather than fabricating unexecuted test passes.
