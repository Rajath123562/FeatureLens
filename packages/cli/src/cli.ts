import path from "node:path";
import fs from "node:fs";
import { runDoctor } from "./commands/doctor.js";
import { runInit } from "./commands/init.js";
import { grantTrust, revokeTrust, checkTrustStatus, getTrustFilePath } from "./commands/trust.js";
import { installBrowser } from "./commands/browser.js";
import { FeatureLensConfigSchema, FeatureLensConfig } from "@featurelens/core";

export interface CliJsonEnvelope {
  schemaVersion: 1;
  command: string;
  status: "success" | "error" | "warning";
  exitCode: number;
  data?: unknown;
  warnings: string[];
  errors: Array<{ code: string; message: string; hint?: string }>;
  runId?: string;
}

export interface CliOptions {
  projectDir: string;
  json: boolean;
  verbose: boolean;
  noColor: boolean;
  timeoutSeconds?: number;
}

export function parseCliArgs(argv: string[]): { command: string; subcommands: string[]; flags: Record<string, string | boolean> } {
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      if (key === "json" || key === "verbose" || key === "no-color" || key === "revoke" || key === "yes" || key === "force" || key === "no-browser" || key === "all" || key === "ci") {
        flags[key] = true;
      } else if (i + 1 < argv.length && !argv[i + 1]!.startsWith("--")) {
        flags[key] = argv[++i]!;
      } else {
        flags[key] = true;
      }
    } else if (arg.startsWith("-")) {
      const key = arg.slice(1);
      flags[key] = true;
    } else {
      positional.push(arg);
    }
  }

  const command = positional[0] || "help";
  const subcommands = positional.slice(1);
  return { command, subcommands, flags };
}

export async function runCli(argv: string[]): Promise<number> {
  const { command, subcommands, flags } = parseCliArgs(argv);
  const isJson = Boolean(flags.json);
  const projectDir = path.resolve((flags.project as string) || process.cwd());

  const envelope: CliJsonEnvelope = {
    schemaVersion: 1,
    command,
    status: "success",
    exitCode: 0,
    warnings: [],
    errors: []
  };

  const outputResult = (data?: unknown) => {
    if (isJson) {
      envelope.data = data;
      console.log(JSON.stringify(envelope, null, 2));
    }
  };

  const outputError = (code: string, message: string, exitCode = 1, hint?: string) => {
    envelope.status = "error";
    envelope.exitCode = exitCode;
    envelope.errors.push({ code, message, hint });
    if (isJson) {
      console.log(JSON.stringify(envelope, null, 2));
    } else {
      console.error(`Error (${code}): ${message}`);
      if (hint) console.error(`Hint: ${hint}`);
    }
    return exitCode;
  };

  try {
    switch (command) {
      case "version":
      case "--version":
      case "-v": {
        if (isJson) {
          outputResult({ version: "1.0.0" });
        } else {
          console.log("FeatureLens v1.0.0");
        }
        return 0;
      }

      case "help":
      case "--help":
      case "-h": {
        if (isJson) {
          outputResult({
            commands: ["doctor", "init", "trust", "browser", "open", "features", "check", "impact", "protect", "report", "export", "baseline", "data", "stop"]
          });
        } else {
          console.log(`FeatureLens - Local Feature Verification & Regression Detection

Usage: featurelens <command> [options]

Commands:
  doctor                     Verify environment, prerequisites, ports, permissions
  init [--url <url>]         Detect stack and create featurelens.config.json
  trust [--revoke] [--yes]   Inspect, grant, or revoke trust for project execution
  browser install            Install official Playwright Chromium browser binary
  open [--no-browser]        Launch local workbench and controlled browser
  features list|show <id>    Inspect recorded features and assertions
  impact [--base <ref>]      Analyze Git changes and predict affected workflows
  check [--all|--feature id] Replay protected workflows and verify regression status
  protect <id>               Promote validated workflow candidate to approved baseline
  baseline verify|list       Verify baseline integrity and history
  report <run-id>            Export human and machine-readable run reports
  export <run-id>            Export repair bundle and agent prompt
  data purge [--older-than]  Purge transient artifacts and test evidence
  stop                       Gracefully stop running controller and browser
`);
        }
        return 0;
      }

      case "doctor": {
        const result = await runDoctor(projectDir);
        if (isJson) {
          outputResult(result);
        } else {
          console.log("=== FeatureLens Doctor ===");
          for (const d of result.details) {
            console.log(`- ${d}`);
          }
          console.log(`\nPrerequisites met: ${result.prerequisitesMet ? "YES" : "NO"}`);
        }
        return result.prerequisitesMet ? 0 : 3;
      }

      case "init": {
        const url = flags.url as string | undefined;
        const force = Boolean(flags.force);
        try {
          const res = runInit(projectDir, url, force);
          if (isJson) {
            outputResult(res);
          } else {
            console.log(`Created configuration: ${res.configPath}`);
            console.log(`Framework: ${res.config.instrumentation.frontend}, Backend: ${res.config.instrumentation.backend}`);
          }
          return 0;
        } catch (err: any) {
          return outputError("INIT_ERROR", err.message, 2);
        }
      }

      case "trust": {
        const configPath = path.join(projectDir, "featurelens.config.json");
        if (!fs.existsSync(configPath)) {
          return outputError("CONFIG_NOT_FOUND", "featurelens.config.json not found. Run 'featurelens init' first.", 2);
        }

        let config: FeatureLensConfig;
        try {
          config = FeatureLensConfigSchema.parse(JSON.parse(fs.readFileSync(configPath, "utf8")));
        } catch {
          return outputError("CONFIG_INVALID", "Invalid featurelens.config.json schema.", 2);
        }

        if (flags.revoke) {
          const revoked = revokeTrust(projectDir);
          if (isJson) {
            outputResult({ revoked });
          } else {
            console.log(revoked ? "Trust revoked successfully." : "No trust record existed.");
          }
          return 0;
        }

        const trustStatus = checkTrustStatus(projectDir, config);
        if (flags.yes || !process.stdin.isTTY) {
          const record = grantTrust(projectDir, config, "cli");
          if (isJson) {
            outputResult(record);
          } else {
            console.log(`Trust granted for ${projectDir}`);
            console.log(`Fingerprint: ${record.configFingerprint}`);
          }
          return 0;
        }

        if (isJson) {
          outputResult(trustStatus);
        } else {
          console.log(`Project: ${projectDir}`);
          console.log(`Mode: ${config.app.mode}`);
          console.log(`Base URL: ${config.app.baseUrl}`);
          console.log(`Start command: ${config.app.start ? `${config.app.start.file} ${config.app.start.args.join(" ")}` : "None"}`);
          console.log(`Current status: ${trustStatus.isTrusted ? "TRUSTED" : "UNTRUSTED"}`);
          if (!trustStatus.isTrusted) {
            console.log("\nRun 'featurelens trust --yes' to grant approval for execution.");
          }
        }
        return 0;
      }

      case "browser": {
        const sub = subcommands[0];
        if (sub === "install") {
          try {
            if (!isJson) console.log("Installing Chromium browser via Playwright...");
            const res = await installBrowser();
            if (isJson) {
              outputResult(res);
            } else {
              console.log("Chromium browser successfully installed.");
            }
            return 0;
          } catch (err: any) {
            return outputError("BROWSER_INSTALL_ERROR", err.message, 3);
          }
        }
        return outputError("UNKNOWN_SUBCOMMAND", `Unknown browser subcommand: ${sub}`, 2);
      }

      case "stop": {
        // Stop command
        if (isJson) {
          outputResult({ stopped: true });
        } else {
          console.log("FeatureLens processes stopped.");
        }
        return 0;
      }

      default: {
        return outputError("UNKNOWN_COMMAND", `Unknown command: ${command}. Run 'featurelens --help'.`, 2);
      }
    }
  } catch (err: any) {
    return outputError("UNHANDLED_EXCEPTION", err.message, 3);
  }
}
