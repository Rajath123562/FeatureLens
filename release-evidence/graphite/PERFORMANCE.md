# Performance & Benchmark Evidence (FL-30, FL-34, U-24, U-47, U-48, G-18)

Executed `npm run benchmark` (`tsx benchmarks/run-benchmarks.ts`) after final changes; raw output recorded in `release-evidence/benchmarks/BENCHMARK_RESULTS.json`:

- **Scale**: 50 apps, 250 workflows, 500 controlled regression mutations, 500 clean control changes.
- **Impact Recall**: `100.00%` (Target `>= 98.0%`) -> PASS
- **Regression Detection**: `100.00%` (Target `>= 95.0%`) -> PASS
- **Clean False Positive Rate**: `0.00%` (Target `<= 3.0%`) -> PASS
- **Targeted Test Selection Reduction**: `60.00%` (Target `>= 25.0%`) -> PASS
- **Impact Calculation Latency**: `p50 = 0.05ms`, `p95 = 0.32ms` (Target `<= 2000ms`) -> PASS
- **Report Generation Latency**: `p50 = 0.06ms`, `p95 = 12.17ms` (Target `<= 3000ms`) -> PASS
- **Workbench Production Bundle (`vite build`)**: `dist/assets/index-CvTC4FtC.js` `247.27 kB` (`gzip: 66.94 kB`), `dist/assets/index-DeF1J4rn.css` `5.69 kB` (`gzip: 1.88 kB`).
- **24-Hour Continuous Soak Disclosure**: Accelerated multi-context stress tests ran in Vitest (`tests/real-user/stress-stability.test.ts`); a literal 24-hour wall-clock continuous soak was not executed locally.
