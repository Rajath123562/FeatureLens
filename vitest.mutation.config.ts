import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    testTimeout: 15000,
    include: [
      "tests/unit/**/*.test.ts",
      "tests/integration/impact.test.ts",
      "tests/integration/behaviour-contracts.test.ts",
      "tests/integration/adversarial.test.ts",
      "tests/integration/report.test.ts",
      "tests/integration/agent-arena-passport.test.ts",
      "tests/integration/verify-release-negative.test.ts",
      "tests/integration/v2-api-and-isolation.test.ts",
      "tests/integration/radar-watch-diagnose.test.ts",
    ],
  },
  resolve: {
    alias: {
      "@featurelens/core": path.resolve(
        __dirname,
        "./packages/core/src/index.ts",
      ),
      "@featurelens/adapter-contract": path.resolve(
        __dirname,
        "./packages/adapter-contract/src/index.ts",
      ),
      "@featurelens/storage": path.resolve(
        __dirname,
        "./packages/storage/src/index.ts",
      ),
      "@featurelens/report": path.resolve(
        __dirname,
        "./packages/report/src/index.ts",
      ),
      "@featurelens/impact": path.resolve(
        __dirname,
        "./packages/impact/src/index.ts",
      ),
      "@featurelens/replay": path.resolve(
        __dirname,
        "./packages/replay/src/index.ts",
      ),
      "@featurelens/node-sdk": path.resolve(
        __dirname,
        "./packages/node-sdk/src/index.ts",
      ),
      "@featurelens/vite-plugin": path.resolve(
        __dirname,
        "./packages/vite-plugin/src/index.ts",
      ),
      "@featurelens/recorder": path.resolve(
        __dirname,
        "./packages/recorder/src/index.ts",
      ),
      "@featurelens/local-server": path.resolve(
        __dirname,
        "./packages/local-server/src/index.ts",
      ),
      "@featurelens/cli": path.resolve(
        __dirname,
        "./packages/cli/src/index.ts",
      ),
      "@featurelens/mcp": path.resolve(
        __dirname,
        "./packages/mcp/src/index.ts",
      ),
    },
  },
});
