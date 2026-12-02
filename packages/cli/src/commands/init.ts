import fs from "node:fs";
import path from "node:path";
import { FeatureLensConfig, FeatureLensConfigSchema } from "@featurelens/core";

export interface StackDetection {
  framework: "react-vite" | "generic";
  backend: "express" | "generic" | "none";
  defaultUrl: string;
  defaultStart?: { file: string; args: string[]; cwd: string };
  confidence: "high" | "medium" | "low";
}

export function detectProjectStack(projectDir: string): StackDetection {
  const pkgPath = path.join(projectDir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    return {
      framework: "generic",
      backend: "none",
      defaultUrl: "http://127.0.0.1:5173",
      confidence: "low",
    };
  }

  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };

    const isReact = Boolean(deps["react"] || deps["react-dom"]);
    const isVite = Boolean(deps["vite"]);
    const isExpress = Boolean(deps["express"]);

    let framework: "react-vite" | "generic" = "generic";
    if (isReact && isVite) {
      framework = "react-vite";
    }

    let backend: "express" | "generic" | "none" = "none";
    if (isExpress) {
      backend = "express";
    }

    let defaultUrl = "http://127.0.0.1:5173";
    let defaultStart: { file: string; args: string[]; cwd: string } | undefined;

    if (pkg.scripts?.dev) {
      defaultStart = { file: "npm", args: ["run", "dev"], cwd: "." };
    } else if (pkg.scripts?.start) {
      defaultStart = { file: "npm", args: ["start"], cwd: "." };
    }

    return {
      framework,
      backend,
      defaultUrl,
      defaultStart,
      confidence: framework === "react-vite" ? "high" : "medium",
    };
  } catch {
    return {
      framework: "generic",
      backend: "none",
      defaultUrl: "http://127.0.0.1:5173",
      confidence: "low",
    };
  }
}

export function runInit(
  projectDir: string,
  customUrl?: string,
  force = false,
): { created: boolean; configPath: string; config: FeatureLensConfig } {
  const configPath = path.join(projectDir, "featurelens.config.json");
  if (fs.existsSync(configPath) && !force) {
    throw new Error(
      `featurelens.config.json already exists in ${projectDir}. Use --force to overwrite.`,
    );
  }

  const stack = detectProjectStack(projectDir);
  const baseUrl = customUrl || stack.defaultUrl;

  const rawConfig: FeatureLensConfig = {
    schemaVersion: 1,
    app: {
      baseUrl,
      mode: "attach",
      start: stack.defaultStart,
      healthPath: "/",
      allowedOrigins: [baseUrl],
    },
    instrumentation: {
      frontend: stack.framework === "react-vite" ? "vite" : "generic",
      backend: stack.backend,
      captureBodies: false,
    },
    replay: {
      stepTimeoutMs: 10000,
      runTimeoutMs: 120000,
      concurrency: 1,
      fixtureReset: null,
    },
    privacy: {
      retentionDays: 7,
      maxEvidenceMiB: 250,
      screenshots: "off",
      maskSelectors: [],
    },
  };

  const parsedConfig = FeatureLensConfigSchema.parse(rawConfig);
  fs.writeFileSync(configPath, JSON.stringify(parsedConfig, null, 2), "utf8");

  return {
    created: true,
    configPath,
    config: parsedConfig,
  };
}
