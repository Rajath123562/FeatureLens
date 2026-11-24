import { spawn, ChildProcess } from "node:child_process";
import http from "node:http";
import https from "node:https";
import { FeatureLensConfig } from "@featurelens/core";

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

  constructor(configOrOptions: any, maybeTrusted?: boolean) {
    if (configOrOptions.config) {
      this.config = configOrOptions.config;
      this.isTrusted = configOrOptions.isTrusted ?? false;
    } else {
      this.config = configOrOptions;
      this.isTrusted = maybeTrusted ?? false;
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
        healthy
      };
    }

    // Managed mode: strictly requires explicit trust approval
    if (!this.isTrusted) {
      throw new Error("Cannot start managed application process: project is not trusted. Run 'featurelens trust' first.");
    }

    if (!this.config.app.start) {
      throw new Error("Managed mode requires 'app.start' configuration.");
    }

    const { file, args, cwd } = this.config.app.start;

    // Platform-safe executable resolution on Windows
    let executable = file;
    if (process.platform === "win32" && (file === "npm" || file === "npx" || file === "yarn" || file === "pnpm")) {
      executable = `${file}.cmd`;
    }

    // Strict array-argument spawn without shell interpolation
    this.childProcess = spawn(executable, args, {
      cwd: cwd || process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
      env: { ...process.env, NODE_ENV: "development", FEATURELENS_DEV: "1" }
    });

    const pid = this.childProcess.pid ?? null;

    // Wait for health check with timeout
    const healthy = await this.waitForHealth(30000);

    return {
      mode: "managed",
      pid,
      healthy
    };
  }

  public checkHealth(): Promise<boolean> {
    return new Promise((resolve) => {
      try {
        const url = new URL(this.config.app.healthPath, this.config.app.baseUrl);
        const client = url.protocol === "https:" ? https : http;
        const req = client.get(url, { timeout: 3000 }, (res) => {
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
          spawn("taskkill", ["/PID", this.childProcess.pid.toString(), "/T", "/F"], { shell: false });
        } catch {
          this.childProcess.kill("SIGTERM");
        }
      } else {
        this.childProcess.kill("SIGTERM");
      }
      this.childProcess = null;
    }
  }
}
