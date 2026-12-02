import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import * as corePkg from "@featurelens/core";
import { FeatureLensConfigSchema } from "@featurelens/core";
import { ProcessSupervisor } from "../../packages/cli/src/supervisor.js";

describe("P0-1 ProcessSupervisor Command & Path Injection Defenses", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-sup-inj-"));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore Windows cleanup delay
    }
  });

  function makeSupervisor(args: string[], cwd?: string) {
    const config = FeatureLensConfigSchema.parse({
      schemaVersion: 1,
      projectRoot: tmpDir,
      app: {
        mode: "managed",
        baseUrl: "http://127.0.0.1:49999",
        allowedOrigins: ["http://127.0.0.1:49999"],
        start: {
          file: "npm",
          args,
          cwd,
        },
      },
      instrumentation: {},
      replay: {},
      privacy: {},
    });
    return new ProcessSupervisor(config, true, tmpDir);
  }

  it("rejects shell metacharacters in args (& calc.exe) before spawn", async () => {
    const sup = makeSupervisor(["run", "dev & calc.exe"]);
    await expect(sup.start()).rejects.toThrow(
      /metacharacter|shell|unsafe|invalid/i,
    );
  });

  it("rejects pipe metacharacters in args (| whoami) before spawn", async () => {
    const sup = makeSupervisor(["| whoami"]);
    await expect(sup.start()).rejects.toThrow(
      /metacharacter|shell|unsafe|invalid/i,
    );
  });

  it("rejects path-escaping cwd (../../) before spawn", async () => {
    const sup = makeSupervisor(["run", "dev"], "../../");
    await expect(sup.start()).rejects.toThrow(/escapes|root|invalid/i);
  });

  it("P2-B: resolves yarn/pnpm JS entrypoints via process.execPath on Windows and rejects raw .cmd fallback", async () => {
    const resolver = (corePkg as any).resolveSpawnCommand as
      | ((
          file: string,
          args: string[],
          opts?: {
            platform?: NodeJS.Platform;
            execPath?: string;
            envPath?: string;
          },
        ) => { executable: string; args: string[] })
      | undefined;
    expect(typeof resolver).toBe("function");

    const fakeNodeDir = path.join(tmpDir, "nodejs");
    const yarnBinDir = path.join(tmpDir, "yarn-bin");
    const pnpmBinDir = path.join(tmpDir, "pnpm-bin");
    const emptyBinDir = path.join(tmpDir, "empty-bin");
    fs.mkdirSync(fakeNodeDir, { recursive: true });
    fs.mkdirSync(yarnBinDir, { recursive: true });
    fs.mkdirSync(pnpmBinDir, { recursive: true });
    fs.mkdirSync(emptyBinDir, { recursive: true });

    const fakeNodeExe = path.join(fakeNodeDir, "node.exe");
    const yarnJs = path.join(yarnBinDir, "yarn.js");
    const pnpmCjs = path.join(pnpmBinDir, "pnpm.cjs");
    fs.writeFileSync(fakeNodeExe, "");
    fs.writeFileSync(yarnJs, "// yarn");
    fs.writeFileSync(pnpmCjs, "// pnpm");

    const resolvedYarn = resolver!("yarn", ["dev"], {
      platform: "win32",
      execPath: fakeNodeExe,
      envPath: yarnBinDir,
    });
    expect(resolvedYarn.executable).toBe(fakeNodeExe);
    expect(resolvedYarn.args).toEqual([yarnJs, "dev"]);

    const resolvedPnpm = resolver!("pnpm", ["dev"], {
      platform: "win32",
      execPath: fakeNodeExe,
      envPath: pnpmBinDir,
    });
    expect(resolvedPnpm.executable).toBe(fakeNodeExe);
    expect(resolvedPnpm.args).toEqual([pnpmCjs, "dev"]);

    expect(() =>
      resolver!("yarn", ["dev"], {
        platform: "win32",
        execPath: fakeNodeExe,
        envPath: emptyBinDir,
      }),
    ).toThrow(/app\.start\.file.*node/i);
  });
});
