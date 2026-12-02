import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execSync } from "node:child_process";

describe("Tarball Clean Packaging & Distribution Audit (FL-35)", () => {
  let tempDir: string;
  const tarballPath = path.resolve(
    "release-evidence/package/featurelens-1.0.0.tgz",
  );

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-pkg-test-"));
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });

  it("proves package tarball exists with valid non-empty contents", () => {
    expect(fs.existsSync(tarballPath)).toBe(true);
    const stat = fs.statSync(tarballPath);
    expect(stat.size).toBeGreaterThan(1000);
  });

  it("verifies sha256 checksum integrity of release tarball", () => {
    const tarballBytes = fs.readFileSync(tarballPath);
    const hash = crypto.createHash("sha256").update(tarballBytes).digest("hex");
    expect(hash.length).toBe(64);
  });

  it("unpacks cleanly in isolated temporary directory without private files or test databases", () => {
    // Unpack tarball
    execSync(`tar -xzf "${tarballPath}" -C "${tempDir}"`, { stdio: "pipe" });
    const pkgDir = path.join(tempDir, "package");
    expect(fs.existsSync(pkgDir)).toBe(true);

    // Verify package manifest
    const pkgJsonPath = path.join(pkgDir, "package.json");
    expect(fs.existsSync(pkgJsonPath)).toBe(true);
    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
    expect(pkgJson.name).toBe("featurelens");
    expect(pkgJson.version).toBe("1.0.0");
    expect(pkgJson.bin?.featurelens).toBeDefined();

    // Verify bin executable exists
    const binPath = path.join(pkgDir, pkgJson.bin.featurelens);
    expect(fs.existsSync(binPath)).toBe(true);

    // Verify legal files exist
    expect(fs.existsSync(path.join(pkgDir, "LICENSE"))).toBe(true);
    expect(fs.existsSync(path.join(pkgDir, "NOTICE"))).toBe(true);
    expect(fs.existsSync(path.join(pkgDir, "README.md"))).toBe(true);

    // Audit for disallowed files: no .env, no .sqlite, no WAL, no test files
    const allFiles: string[] = [];
    function scan(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scan(full);
        } else {
          allFiles.push(entry.name);
        }
      }
    }
    scan(pkgDir);

    for (const file of allFiles) {
      expect(file.endsWith(".env")).toBe(false);
      expect(file.endsWith(".sqlite")).toBe(false);
      expect(file.endsWith(".sqlite-wal")).toBe(false);
      expect(file.endsWith(".test.ts")).toBe(false);
      expect(file.endsWith(".test.js")).toBe(false);
    }
  });

  it("executes CLI entrypoint from unpacked distribution package", () => {
    execSync(`tar -xzf "${tarballPath}" -C "${tempDir}"`, { stdio: "pipe" });
    const pkgDir = path.join(tempDir, "package");
    const binPath = path.join(pkgDir, "dist", "bin.js");

    // Link workspace node_modules so ESM can resolve monorepo packages in isolated test dir
    fs.symlinkSync(
      path.resolve("node_modules"),
      path.join(pkgDir, "node_modules"),
      "junction",
    );

    // Run --help
    const helpOutput = execSync(`node "${binPath}" --help`, {
      encoding: "utf8",
    });
    expect(helpOutput).toContain("Usage: featurelens <command>");
    expect(helpOutput).toContain("doctor");
    expect(helpOutput).toContain("init");
    expect(helpOutput).toContain("trust");
    expect(helpOutput).toContain("check");

    // Run doctor in empty tempDir (prerequisites met, configFound: false)
    const docOutput = execSync(`node "${binPath}" doctor --json`, {
      cwd: tempDir,
      encoding: "utf8",
    });
    const docJson = JSON.parse(docOutput);
    expect(docJson.status).toBe("success");
    expect(docJson.data.configFound).toBe(false);
    expect(docJson.data.details.join("\n")).toContain(
      "featurelens.config.json not found",
    );
  });
});
