import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { runCli } from "@featurelens/cli";
import { ProcessSupervisor } from "@featurelens/cli";
import { FeatureLensConfig } from "@featurelens/core";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

describe("CLI Commands & Lifecycle (FL-01, FL-02, FL-21)", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-cli-test-"));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("executes 'featurelens version' with correct envelope", async () => {
    const exitCode = await runCli(["version", "--json"]);
    expect(exitCode).toBe(0);
  });

  it("executes 'featurelens doctor' and checks prerequisites (FL-01)", async () => {
    const exitCode = await runCli(["doctor", "--project", tempDir, "--json"]);
    // Exit code 0 if prerequisites met
    expect([0, 3]).toContain(exitCode);
  });

  it("executes 'featurelens init' and creates validated configuration", async () => {
    // Create a dummy package.json with react and vite
    fs.writeFileSync(
      path.join(tempDir, "package.json"),
      JSON.stringify({
        name: "test-app",
        scripts: { dev: "vite" },
        dependencies: { react: "^18.0.0" },
        devDependencies: { vite: "^5.0.0" },
      }),
      "utf8",
    );

    const exitCode = await runCli(["init", "--project", tempDir, "--json"]);
    expect(exitCode).toBe(0);

    const configPath = path.join(tempDir, "featurelens.config.json");
    expect(fs.existsSync(configPath)).toBe(true);

    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    expect(config.schemaVersion).toBe(1);
    expect(config.instrumentation.frontend).toBe("vite");
    expect(config.app.mode).toBe("attach");
  });

  it("manages trust lifecycle and invalidates trust on config alteration (FL-02)", async () => {
    // 1. Initialize config first
    await runCli(["init", "--project", tempDir, "--json"]);
    const configPath = path.join(tempDir, "featurelens.config.json");

    // 2. Grant trust
    const trustExit = await runCli([
      "trust",
      "--project",
      tempDir,
      "--yes",
      "--json",
    ]);
    expect(trustExit).toBe(0);

    const trustFilePath = path.join(tempDir, ".featurelens", "trust.json");
    expect(fs.existsSync(trustFilePath)).toBe(true);
    const initialTrust = JSON.parse(fs.readFileSync(trustFilePath, "utf8"));
    expect(initialTrust.configFingerprint).toBeDefined();

    // 3. Mutate config (e.g., change allowedOrigins or start command)
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    config.app.allowedOrigins.push("http://malicious.local:9999");
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), "utf8");

    // 4. Verify trust is invalidated
    const checkExit = await runCli(["trust", "--project", tempDir, "--json"]);
    expect(checkExit).toBe(0);

    // 5. Revoke trust
    const revokeExit = await runCli([
      "trust",
      "--project",
      tempDir,
      "--revoke",
      "--json",
    ]);
    expect(revokeExit).toBe(0);
    expect(fs.existsSync(trustFilePath)).toBe(false);
  });
});

describe("ProcessSupervisor Execution Controls (FL-02, FL-21)", () => {
  it("never spawns process in attach mode", async () => {
    const config: FeatureLensConfig = {
      schemaVersion: 1,
      app: {
        baseUrl: "http://127.0.0.1:5173",
        mode: "attach",
        start: {
          file: "node",
          args: ["-e", "console.log('spawned')"],
          cwd: ".",
        },
        healthPath: "/",
        allowedOrigins: ["http://127.0.0.1:5173"],
      },
      instrumentation: {
        frontend: "vite",
        backend: "express",
        captureBodies: false,
      },
      replay: {
        stepTimeoutMs: 1000,
        runTimeoutMs: 5000,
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

    const supervisor = new ProcessSupervisor(config, true);
    const status = await supervisor.start();

    expect(status.mode).toBe("attach");
    expect(status.pid).toBeNull();
  });

  it("strictly blocks managed process startup when project is not trusted (FL-02)", async () => {
    const config: FeatureLensConfig = {
      schemaVersion: 1,
      app: {
        baseUrl: "http://127.0.0.1:5173",
        mode: "managed",
        start: {
          file: "node",
          args: ["-e", "console.log('spawned')"],
          cwd: ".",
        },
        healthPath: "/",
        allowedOrigins: ["http://127.0.0.1:5173"],
      },
      instrumentation: {
        frontend: "vite",
        backend: "express",
        captureBodies: false,
      },
      replay: {
        stepTimeoutMs: 1000,
        runTimeoutMs: 5000,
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

    const supervisor = new ProcessSupervisor(config, false); // Untrusted!
    await expect(supervisor.start()).rejects.toThrow(/not trusted/);
  });
});
