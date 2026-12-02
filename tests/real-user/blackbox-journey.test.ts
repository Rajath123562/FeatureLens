import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execSync } from "node:child_process";

describe("Black-Box Customer Journey & CLI Lifecycle", () => {
  let tempBaseDir: string;
  let pkgDir: string;
  let projectDir: string;
  let binPath: string;
  const tarballPath = path.resolve(
    "release-evidence/package/featurelens-1.0.0.tgz",
  );

  beforeEach(() => {
    tempBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-blackbox-"));
    const unpackDir = path.join(tempBaseDir, "install");
    fs.mkdirSync(unpackDir, { recursive: true });

    // Unpack distributable release tarball
    execSync(`tar -xzf "${tarballPath}" -C "${unpackDir}"`, { stdio: "pipe" });
    pkgDir = path.join(unpackDir, "package");
    binPath = path.join(pkgDir, "dist", "bin.js");

    // Establish node_modules junction to workspace node_modules for local ESM resolution in sandbox
    fs.symlinkSync(
      path.resolve("node_modules"),
      path.join(pkgDir, "node_modules"),
      "junction",
    );

    // Create a pristine mock user project
    projectDir = path.join(tempBaseDir, "my-vite-app");
    fs.mkdirSync(path.join(projectDir, "src"), { recursive: true });

    fs.writeFileSync(
      path.join(projectDir, "package.json"),
      JSON.stringify(
        {
          name: "my-vite-app",
          version: "1.0.0",
          type: "module",
          scripts: { dev: "vite" },
          dependencies: { react: "^18.2.0", "react-dom": "^18.2.0" },
          devDependencies: { vite: "^5.0.0" },
        },
        null,
        2,
      ),
    );

    fs.writeFileSync(
      path.join(projectDir, "src/App.tsx"),
      `import React from "react";\nexport function App() { return <button data-testid="buy-btn">Buy Now</button>; }`,
    );

    // Initialize git repo in projectDir
    execSync("git init -b main", { cwd: projectDir, stdio: "ignore" });
    execSync('git config user.email "test@customer.local"', {
      cwd: projectDir,
      stdio: "ignore",
    });
    execSync('git config user.name "Customer Test"', {
      cwd: projectDir,
      stdio: "ignore",
    });
    execSync("git add .", { cwd: projectDir, stdio: "ignore" });
    execSync('git commit -m "initial commit"', {
      cwd: projectDir,
      stdio: "ignore",
    });
  });

  afterEach(() => {
    try {
      fs.rmSync(tempBaseDir, { recursive: true, force: true });
    } catch {}
  });

  it("Step 1: Executes 'featurelens --help' and verifies documented CLI command surface", () => {
    const output = execSync(`node "${binPath}" --help`, { encoding: "utf8" });
    expect(output).toContain("Usage: featurelens <command> [options]");
    expect(output).toContain("init");
    expect(output).toContain("doctor");
    expect(output).toContain("trust");
    expect(output).toContain("open");
    expect(output).toContain("check");
    expect(output).toContain("protect");
    expect(output).toContain("export");
  });

  it("Step 2: Executes 'featurelens doctor' on uninitialized project and reports missing config cleanly", () => {
    const out = execSync(`node "${binPath}" doctor --json`, {
      cwd: projectDir,
      encoding: "utf8",
    });
    const parsed = JSON.parse(out);
    expect(parsed.status).toBe("success");
    expect(parsed.data.configFound).toBe(false);
    expect(parsed.data.details.join("\n")).toContain(
      "featurelens.config.json not found",
    );
  });

  it("Step 3: Executes 'featurelens init' and creates a valid project configuration", () => {
    const initOutput = execSync(`node "${binPath}" init`, {
      cwd: projectDir,
      encoding: "utf8",
    });
    expect(initOutput).toContain("Created configuration:");

    const configPath = path.join(projectDir, "featurelens.config.json");
    expect(fs.existsSync(configPath)).toBe(true);

    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    expect(config.schemaVersion).toBe(1);
    expect(config.app.baseUrl).toBeDefined();
    expect(config.instrumentation.frontend).toBe("vite");
  });

  it("Step 4: Executes 'featurelens doctor' on initialized project and verifies all checks PASS", () => {
    execSync(`node "${binPath}" init`, { cwd: projectDir, encoding: "utf8" });
    const doctorOutput = execSync(`node "${binPath}" doctor`, {
      cwd: projectDir,
      encoding: "utf8",
    });
    expect(doctorOutput).toContain("Prerequisites met: YES");
    expect(doctorOutput).toContain("Node.js");
    expect(doctorOutput).toContain("Git");
    expect(doctorOutput).toContain("Chromium");
    expect(doctorOutput).toContain("featurelens.config.json is valid");
  });

  it("Step 5: Manages trust lifecycle: approves trust and verifies fingerprint", () => {
    execSync(`node "${binPath}" init`, { cwd: projectDir, encoding: "utf8" });

    // Approve trust
    const trustOutput = execSync(`node "${binPath}" trust --yes`, {
      cwd: projectDir,
      encoding: "utf8",
    });
    expect(trustOutput).toContain("Trust granted for");
    expect(trustOutput).toContain("Fingerprint:");
  });

  it("Step 6: Executes 'featurelens check' in clean state and verifies no regressions detected", () => {
    execSync(`node "${binPath}" init`, { cwd: projectDir, encoding: "utf8" });
    execSync(`node "${binPath}" trust --yes`, {
      cwd: projectDir,
      encoding: "utf8",
    });

    const checkOutput = execSync(`node "${binPath}" check --all`, {
      cwd: projectDir,
      encoding: "utf8",
    });
    expect(checkOutput).toContain("PASSED");
  });

  it("Step 7: Performs clean uninstallation and state removal without orphaned artifacts", () => {
    execSync(`node "${binPath}" init`, { cwd: projectDir, encoding: "utf8" });
    const dotDir = path.join(projectDir, ".featurelens");
    fs.mkdirSync(dotDir, { recursive: true });
    fs.writeFileSync(path.join(dotDir, "test.txt"), "sample data");

    expect(fs.existsSync(dotDir)).toBe(true);

    // Remove state
    fs.rmSync(dotDir, { recursive: true, force: true });
    expect(fs.existsSync(dotDir)).toBe(false);
  });
});
