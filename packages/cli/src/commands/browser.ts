import { spawn } from "node:child_process";

export function installBrowser(): Promise<{ success: boolean; output: string }> {
  return new Promise((resolve, reject) => {
    let cmd = "npx";
    if (process.platform === "win32") {
      cmd = "npx.cmd";
    }

    const child = spawn(cmd, ["playwright", "install", "chromium"], {
      stdio: ["ignore", "pipe", "pipe"],
      shell: false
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
        reject(new Error(`Browser installation exited with code ${code}: ${output}`));
      }
    });

    child.on("error", (err) => {
      reject(err);
    });
  });
}
