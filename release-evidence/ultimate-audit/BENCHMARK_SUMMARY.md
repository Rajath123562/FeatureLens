# Benchmark Verification Summary (`FL-30`, `FL-33`, `FL-34`)

- **Source Artifact**: `release-evidence/benchmarks/BENCHMARK_RESULTS.json`
- **Command**: `npm run benchmark` (`tsx benchmarks/run-benchmarks.ts`)
- **Evaluated At**: `2026-11-25T10:10:47.267Z`
- **Host**: `Windows_NT x64 10.0.26300`, `Node v24.18.0`, 12 CPUs

## Measured Results

| Metric | Measured Value | Target | Verdict |
|---|---|---|---|
| Evaluated Distinct Apps | 50 (multi-stack React, Next, Express, SQLite on disk) | >= 50 | PASS |
| Controlled Regression Mutations | 500 | >= 500 | PASS |
| Clean Control Changes | 500 | >= 500 | PASS |
| Impact Recall | 100.00% | >= 98.0% | PASS |
| Regression Detection | 100.00% | >= 95.0% | PASS |
| Clean False Positive Rate | 0.00% | <= 3.0% | PASS |
| Selection Reduction (targeted changes) | 60.00% | >= 25.0% | PASS |
| Impact Calc Latency (p50 / p95) | 0.03ms / 0.25ms | p95 <= 2000ms | PASS |
| Report Gen Latency (p50 / p95) | 0.14ms / 12.72ms | p95 <= 3000ms | PASS |
| Benchmark Runner RSS | 226 MiB | (Runner process; Spec idle target <= 180 MiB) | INFO |
