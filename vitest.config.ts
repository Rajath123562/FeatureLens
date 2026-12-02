import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    testTimeout: 30000,
    hookTimeout: 20000,
    maxWorkers: 2,
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      lines: 85,
      branches: 85,
      functions: 85,
      statements: 85,
    },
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
      "@featurelens/mcp": path.resolve(
        __dirname,
        "./packages/mcp/src/index.ts",
      ),
      "@featurelens/cli": path.resolve(
        __dirname,
        "./packages/cli/src/index.ts",
      ),
    },
  },
});
