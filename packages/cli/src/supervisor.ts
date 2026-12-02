import { spawn, ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import {
  FeatureLensConfig,
  resolvePathInsideRoot,
  resolveSpawnCommand,
} from "@featurelens/core";

const UNSAFE_SHELL_METACHARS = /[&|<>^%!()\r\n\0]/;

export interface SupervisorStatus {
  mode: "attach" | "managed";
  pid: number | null;
  healthy: boolean;
  error?: string;
}

export class ProcessSupervisor {
  private config: FeatureLensConfig;
  private childProcess: ChildProcess | null = null;
  private isTrusted: boolean;
  private projectRoot: string;

  constructor(
    configOrOptions: any,
    maybeTrusted?: boolean,
    maybeProjectRoot?: string,
  ) {
    if (configOrOptions.config) {
      this.config = configOrOptions.config;
      this.isTrusted = configOrOptions.isTrusted ?? false;
      this.projectRoot =
        configOrOptions.projectRoot ||
        (this.config as any).projectRoot ||
        process.cwd();
    } else {
      this.config = configOrOptions;
      this.isTrusted = maybeTrusted ?? false;
      this.projectRoot =
        maybeProjectRoot || (this.config as any).projectRoot || process.cwd();
    }
  }

  public async startApp(): Promise<SupervisorStatus> {
    return this.start();
  }

  public async stopApp(): Promise<void> {
    this.stop();
  }

  public isRunning(): boolean {
    return this.childProcess !== null && !this.childProcess.killed;
  }

  public async start(): Promise<SupervisorStatus> {
    if (this.config.app.mode === "attach") {
      // In attach mode, FeatureLens NEVER starts the target application process
      const healthy = await this.checkHealth();
      return {
        mode: "attach",
        pid: null,
        healthy,
      };
    }

    // Managed mode: strictly requires explicit trust approval
    if (!this.isTrusted) {
      throw new Error(
        "Cannot start managed application process: project is not trusted. Run 'featurelens trust' first.",
      );
    }

    if (!this.config.app.start) {
      throw new Error("Managed mode requires 'app.start' configuration.");
    }

    const { file, args, cwd } = this.config.app.start;
    if (UNSAFE_SHELL_METACHARS.test(file)) {
      throw new Error(`Unsafe shell metacharacter in executable: ${file}`);
    }
    for (const arg of args) {
      if (UNSAFE_SHELL_METACHARS.test(arg)) {
        throw new Error(
          `Unsafe shell metacharacter in command argument: ${arg}`,
        );
      }
    }

    const safeCwd = cwd
      ? resolvePathInsideRoot(this.projectRoot, cwd, { allowRoot: true })
      : this.projectRoot;

    // Minimal allowlisted environment (Spec 13: never dump host secrets into child process)
    const safeEnv: Record<string, string> = {
      NODE_ENV: "development",
      FEATURELENS_DEV: "1",
    };
    for (const key of [
      "PATH",
      "Path",
      "SystemRoot",
      "ComSpec",
      "TEMP",
      "TMP",
      "HOME",
      "USERPROFILE",
    ]) {
      if (process.env[key]) safeEnv[key] = process.env[key]!;
    }

    const resolvedSpawn = resolveSpawnCommand(file, args, {
      envPath: safeEnv.PATH || safeEnv.Path || "",
    });
    const spawnExe = resolvedSpawn.executable;
    const spawnArgs = resolvedSpawn.args;

    this.childProcess = spawn(spawnExe, spawnArgs, {
      cwd: safeCwd,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
      detached: process.platform !== "win32",
      env: safeEnv,
    });

    const pid = this.childProcess.pid ?? null;
    let spawnError: string | undefined;
    let exitedCode: number | null = null;

    this.childProcess.stdout?.resume();
    this.childProcess.stderr?.resume();
    this.childProcess.once("error", (err) => {
      spawnError = err.message;
    });
    this.childProcess.once("exit", (code) => {
      exitedCode = code;
    });

    // Wait for health check with timeout, aborting immediately on early crash/error
    const start = Date.now();
    let healthy = false;
    while (Date.now() - start < 30000) {
      if (spawnError || exitedCode !== null) {
        break;
      }
      if (await this.checkHealth()) {
        healthy = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    return {
      mode: "managed",
      pid,
      healthy,
      ...(spawnError
        ? { error: spawnError }
        : exitedCode !== null
          ? { error: `Process exited with code ${exitedCode}` }
          : {}),
    };
  }

  public checkHealth(): Promise<boolean> {
    return new Promise((resolve) => {
      try {
        const url = new URL(
          this.config.app.healthPath,
          this.config.app.baseUrl,
        );
        const host = url.hostname.toLowerCase();
        const isLoopback =
          host === "127.0.0.1" ||
          host === "localhost" ||
          host === "::1" ||
          host === "[::1]";
        if (
          !isLoopback ||
          (url.protocol !== "http:" && url.protocol !== "https:")
        ) {
          resolve(false);
          return;
        }
        const client = url.protocol === "https:" ? https : http;
        const req = client.get(url, { timeout: 3000 }, (res) => {
          res.resume();
          resolve((res.statusCode ?? 500) < 500);
        });
        req.on("error", () => resolve(false));
        req.on("timeout", () => {
          req.destroy();
          resolve(false);
        });
      } catch {
        resolve(false);
      }
    });
  }

  private async waitForHealth(timeoutMs: number): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const isHealthy = await this.checkHealth();
      if (isHealthy) return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  }

  public stop(): void {
    if (this.childProcess && !this.childProcess.killed) {
      if (process.platform === "win32" && this.childProcess.pid) {
        // Kill process tree on Windows safely
        try {
          spawn(
            "taskkill",
            ["/PID", this.childProcess.pid.toString(), "/T", "/F"],
            { shell: false },
          );
        } catch {
          this.childProcess.kill("SIGTERM");
        }
      } else if (this.childProcess.pid) {
        const pid = this.childProcess.pid;
        try {
          process.kill(-pid, "SIGTERM");
        } catch {
          try {
            this.childProcess.kill("SIGTERM");
          } catch {
            // already dead
          }
        }
        const killTimer = setTimeout(() => {
          try {
            process.kill(-pid, "SIGKILL");
          } catch {
            try {
              process.kill(pid, "SIGKILL");
            } catch {
              // already exited
            }
          }
        }, 3000);
        killTimer.unref();
      } else {
        this.childProcess.kill("SIGTERM");
      }
      this.childProcess = null;
    }
  }
}
