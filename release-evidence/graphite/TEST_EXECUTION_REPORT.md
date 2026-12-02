# Graphite Master Test Execution Report (Spec 09)

- **Evaluated At**: 2026-12-02T05:40:11.217Z
- **Host**: Windows_NT x64 10.0.26300 (Node v24.18.0)
- **Total Stages**: 10
- **Stages Passed**: 10

## Stage Results

| Stage | Exit Code | Duration (ms) | Command |
|---|---:|---:|---|
| typecheck | 0 | 5800 | `npm run typecheck && npx tsc -p apps/workbench/tsconfig.json --noEmit` |
| format | 0 | 5589 | `npm run format:check` |
| unit | 0 | 6227 | `npm run test:unit` |
| integration | 0 | 44990 | `npm run test:integration` |
| security | 0 | 7525 | `npm run test:security` |
| a11y | 0 | 12109 | `npm run test:a11y` |
| e2e | 0 | 22599 | `npm run test:e2e` |
| package | 0 | 13024 | `npm run test:package` |
| benchmarks_mutation | 0 | 6979 | `npx vitest run tests/integration/benchmarks-and-fixtures.test.ts tests/real-user/mutation-testing.test.ts` |
| real_user | 0 | 61849 | `npx vitest run tests/real-user/blackbox-journey.test.ts tests/real-user/personas.test.ts tests/real-user/exploratory-fuzz.test.ts tests/real-user/stress-stability.test.ts tests/real-user/browser-interaction.test.ts` |

## Negative Verifiers & Artifacts

- **path_containment_negative**: PASS — isPathInsideRoot rejects '../../etc/passwd' and accepts 'src/App.tsx'
- **tamper_detection_negative**: PASS — detectBaselineTampering flagged ASSERTION_MODIFIED
- **evidence_passport_tamper_negative**: PASS — EvidencePassportManager verified intact artifact and rejected post-seal modification
- **Benchmarks**: 50 apps, 500 mutants, 500 controls; recall=100%, det=100%, FP=0%
- **Route Map**: 25/25 logical pages mapped; missing componentPaths=0
- **Docs Check**: All 8 docs/graphite files present
- **Evidence Check**: 10 PNGs in graphite/ui/after, 18 PNGs in ui/after; missing Spec 09 reports=0
- **Tarball SHA-256**: `8aae97686409bbdba22384afc63d043e362cb38cbc6509120b99e931c000c5d7`
