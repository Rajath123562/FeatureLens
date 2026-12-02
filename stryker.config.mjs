/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  packageManager: "npm",
  testRunner: "vitest",
  vitest: {
    configFile: "vitest.mutation.config.ts",
  },
  mutate: [
    "packages/core/src/canonical.ts",
    "packages/core/src/path-safety.ts",
    "packages/core/src/redaction.ts",
    "packages/impact/src/risk-classifier.ts",
    "packages/impact/src/tamper-detector.ts",
    "packages/replay/src/behaviour-diff.ts",
    "packages/replay/src/change-contracts.ts",
    "packages/report/src/passport.ts",
    "packages/report/src/zip-util.ts",
  ],
  reporters: ["clear-text", "json"],
  jsonReporter: {
    fileName: "release-evidence/ultimate-audit/MUTATION_REPORT.json",
  },
  thresholds: {
    high: 85,
    low: 80,
    break: 80,
  },
  coverageAnalysis: "perTest",
  ignoreStatic: true,
  concurrency: 4,
  timeoutMS: 3000,
  timeoutFactor: 1.5,
};
