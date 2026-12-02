import fs from "node:fs";
import path from "node:path";

export interface ResolvedSpawnCommand {
  executable: string;
  args: string[];
}

export interface ResolveSpawnOptions {
  platform?: NodeJS.Platform;
  execPath?: string;
  envPath?: string;
}

const WIN_PACKAGE_MANAGERS = new Set(["npm", "npx", "yarn", "pnpm"]);

function candidateJsRelPaths(tool: string): string[] {
  switch (tool) {
    case "npm":
    case "npx":
      return [path.join("node_modules", "npm", "bin", `${tool}-cli.js`)];
    case "yarn":
      return [
        "yarn.js",
        "yarn.cjs",
        path.join("node_modules", "yarn", "bin", "yarn.js"),
        path.join("node_modules", "yarn", "bin", "yarn.cjs"),
        path.join("..", "node_modules", "yarn", "bin", "yarn.js"),
        path.join("..", "node_modules", "yarn", "bin", "yarn.cjs"),
        path.join("node_modules", "@yarnpkg", "cli-dist", "bin", "yarn.js"),
        path.join(
          "..",
          "node_modules",
          "@yarnpkg",
          "cli-dist",
          "bin",
          "yarn.js",
        ),
        path.join("node_modules", "corepack", "dist", "yarn.js"),
        path.join("..", "node_modules", "corepack", "dist", "yarn.js"),
      ];
    case "pnpm":
      return [
        "pnpm.cjs",
        "pnpm.js",
        path.join("node_modules", "pnpm", "bin", "pnpm.cjs"),
        path.join("node_modules", "pnpm", "bin", "pnpm.js"),
        path.join("..", "node_modules", "pnpm", "bin", "pnpm.cjs"),
        path.join("..", "node_modules", "pnpm", "bin", "pnpm.js"),
        path.join("node_modules", "corepack", "dist", "pnpm.js"),
        path.join("..", "node_modules", "corepack", "dist", "pnpm.js"),
      ];
    default:
      return [];
  }
}

/**
 * Resolves package-manager commands on Windows directly to their JS CLI entrypoint
 * executed via Node (`execPath`) under `shell: false`, avoiding `cmd.exe` BatBadBut
 * argument injection and Node 24 `.cmd` `EINVAL` failures.
 */
export function resolveSpawnCommand(
  file: string,
  args: string[],
  options?: ResolveSpawnOptions,
): ResolvedSpawnCommand {
  const platform = options?.platform ?? process.platform;
  if (platform !== "win32" || !WIN_PACKAGE_MANAGERS.has(file)) {
    return { executable: file, args };
  }

  const execPath = options?.execPath ?? process.execPath;
  const searchDirs: string[] = [path.dirname(execPath)];
  const envPath =
    options?.envPath ?? process.env.PATH ?? process.env.Path ?? "";
  for (const segment of envPath.split(path.delimiter)) {
    const trimmed = segment.trim();
    if (trimmed) searchDirs.push(trimmed);
  }

  const relCandidates = candidateJsRelPaths(file);
  for (const dir of searchDirs) {
    for (const rel of relCandidates) {
      const candidate = path.resolve(dir, rel);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return { executable: execPath, args: [candidate, ...args] };
      }
    }
  }

  throw new Error(
    `Cannot resolve JS CLI entrypoint for '${file}' on Windows without cmd.exe shell. Configure app.start.file to "node" with the script path in app.start.args.`,
  );
}
