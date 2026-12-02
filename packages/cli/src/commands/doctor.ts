import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import net from "node:net";

export interface DoctorResult {
  nodeVersion: string;
  nodeSupported: boolean;
  gitInstalled: boolean;
  gitVersion: string | null;
  chromiumInstalled: boolean;
  configFound: boolean;
  configValid: boolean;
  portsAvailable: boolean;
  permissionsOk: boolean;
  prerequisitesMet: boolean;
  details: string[];
}

export function checkPortAvailable(
  port: number,
  host = "127.0.0.1",
): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

export async function runDoctor(projectDir: string): Promise<DoctorResult> {
  const details: string[] = [];

  // 1. Node.js Check (Node 24 LTS supported)
  const nodeVersion = process.version;
  const major = parseInt(nodeVersion.slice(1).split(".")[0] || "0", 10);
  const nodeSupported = major >= 22; // Node 22/24 LTS with native SQLite
  if (nodeSupported) {
    details.push(`Node.js ${nodeVersion} supported.`);
  } else {
    details.push(
      `Node.js ${nodeVersion} not supported (requires >= v22.0.0, recommended v24 LTS).`,
    );
  }

  // 2. Git Check
  let gitInstalled = false;
  let gitVersion: string | null = null;
  try {
    const out = execFileSync("git", ["--version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    gitInstalled = true;
    gitVersion = out.trim();
    details.push(`Git: ${gitVersion}`);
  } catch {
    details.push("Git executable not found in PATH.");
  }

  // 3. Chromium Check (Playwright browser)
  let chromiumInstalled = false;
  try {
    // Check if Playwright Chromium can be launched or found
    const pw = await import("playwright");
    const browserPath = pw.chromium.executablePath();
    if (browserPath && fs.existsSync(browserPath)) {
      chromiumInstalled = true;
      details.push(`Chromium executable found: ${browserPath}`);
    } else {
      details.push(
        "Chromium executable missing. Run 'featurelens browser install'.",
      );
    }
  } catch {
    details.push(
      "Chromium browser not detected. Run 'featurelens browser install'.",
    );
  }

  // 4. Config Check
  const configPath = path.join(projectDir, "featurelens.config.json");
  let configFound = false;
  let configValid = false;
  if (fs.existsSync(configPath)) {
    configFound = true;
    try {
      const content = JSON.parse(fs.readFileSync(configPath, "utf8"));
      if (content.schemaVersion === 1 && content.app && content.app.baseUrl) {
        configValid = true;
        details.push("featurelens.config.json is valid.");
      } else {
        details.push("featurelens.config.json has invalid schema.");
      }
    } catch {
      details.push("featurelens.config.json is malformed JSON.");
    }
  } else {
    details.push("featurelens.config.json not found. Run 'featurelens init'.");
  }

  // 5. Port Availability Check (test loopback ports e.g. 5173, 4000)
  const port4000Ok = await checkPortAvailable(4000);
  const portsAvailable = port4000Ok;
  details.push(
    `Workbench loopback port availability: ${portsAvailable ? "OK" : "Port in use"}`,
  );

  // 6. Permissions Check
  let permissionsOk = false;
  try {
    const testDir = path.join(projectDir, ".featurelens-test-perm");
    fs.mkdirSync(testDir, { recursive: true });
    fs.rmdirSync(testDir);
    permissionsOk = true;
    details.push("Workspace disk permissions: Read/Write OK");
  } catch {
    details.push("Workspace disk permissions: Access denied");
  }

  const prerequisitesMet = nodeSupported && gitInstalled && permissionsOk;

  return {
    nodeVersion,
    nodeSupported,
    gitInstalled,
    gitVersion,
    chromiumInstalled,
    configFound,
    configValid,
    portsAvailable,
    permissionsOk,
    prerequisitesMet,
    details,
  };
}
