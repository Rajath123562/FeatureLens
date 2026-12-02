import { spawn } from "node:child_process";
import path from "node:path";

export function installBrowser(): Promise<{
  success: boolean;
  output: string;
}> {
  return new Promise((resolve, reject) => {
    const pwCli = path.resolve("node_modules/playwright/cli.js");
    const child = spawn(process.execPath, [pwCli, "install", "chromium"], {
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    });

    let output = "";
    child.stdout.on("data", (d) => {
      output += d.toString();
    });
    child.stderr.on("data", (d) => {
      output += d.toString();
    });

    child.on("close", (code) => {
      if (code === 0) {
        resolve({ success: true, output });
      } else {
        reject(
          new Error(`Browser installation exited with code ${code}: ${output}`),
        );
      }
    });

    child.on("error", (err) => {
      reject(err);
    });
  });
}
