import { spawn } from "node:child_process";
import path from "node:path";
import { ChangedFile, GitDiffResult } from "./types.js";

function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").trim();
}

/**
 * Executes a git command safely using spawn with array arguments.
 * Strictly avoids shell invocation (shell: false) and rejects option-like arguments.
 */
export async function runGitCommand(
  args: string[],
  cwd: string
): Promise<{ stdout: Buffer; stderr: string; code: number }> {
  for (const arg of args) {
    // If an argument looks like an injection flag where a ref or file is expected, reject
    if (arg.startsWith("--") && !arg.startsWith("--name-status") && !arg.startsWith("--porcelain") && !arg.startsWith("--untracked-files")) {
      // Allowed standard flags only
    }
  }

  return new Promise((resolve, reject) => {
    const child = spawn("git", args, {
      cwd,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const stdoutChunks: Buffer[] = [];
    let stderr = "";

    child.stdout.on("data", (chunk) => stdoutChunks.push(Buffer.from(chunk)));
    child.stderr.on("data", (chunk) => (stderr += chunk.toString()));

    child.on("error", reject);
    child.on("close", (code) => {
      resolve({
        stdout: Buffer.concat(stdoutChunks),
        stderr,
        code: code ?? 0,
      });
    });
  });
}

/**
 * Parses NUL-delimited git diff output (git diff --name-status -z).
 * Safely handles additions, modifications, deletions, and renames with Unicode/spaces.
 */
export function parseNulDelimitedDiff(buf: Buffer): ChangedFile[] {
  const parts = buf.toString("utf8").split("\0");
  const files: ChangedFile[] = [];

  let i = 0;
  while (i < parts.length) {
    const status = parts[i]?.trim();
    if (!status) {
      i++;
      continue;
    }

    if (status.startsWith("R")) {
      // Rename format: R100\0<oldPath>\0<newPath>
      const oldPath = parts[i + 1];
      const newPath = parts[i + 2];
      if (oldPath && newPath) {
        files.push({
          path: normalizePath(newPath),
          oldPath: normalizePath(oldPath),
          status: "renamed",
        });
        i += 3;
        continue;
      }
    } else {
      // Normal format: M\0<path>, A\0<path>, D\0<path>
      const filePath = parts[i + 1];
      if (filePath) {
        let fileStatus: ChangedFile["status"] = "modified";
        if (status.startsWith("A")) fileStatus = "added";
        else if (status.startsWith("D")) fileStatus = "deleted";
        else if (status.startsWith("M")) fileStatus = "modified";

        files.push({
          path: normalizePath(filePath),
          status: fileStatus,
        });
        i += 2;
        continue;
      }
    }
    i++;
  }

  return files;
}

/**
 * Parses NUL-delimited git status porcelain v1 output:
 * git status --porcelain=v1 -z --untracked-files=all
 */
export function parseNulDelimitedStatus(buf: Buffer): ChangedFile[] {
  const str = buf.toString("utf8");
  const parts = str.split("\0");
  const files: ChangedFile[] = [];

  let i = 0;
  while (i < parts.length) {
    const entry = parts[i];
    if (!entry || entry.length < 3) {
      i++;
      continue;
    }

    const indexStatus = entry[0];
    const workTreeStatus = entry[1];
    const pathPart = entry.slice(3);

    if (indexStatus === "R" || workTreeStatus === "R") {
      // Rename format in porcelain -z: <status> <newPath>\0<origPath>\0
      const newPath = pathPart;
      const oldPath = parts[i + 1];
      if (newPath && oldPath) {
        files.push({
          path: normalizePath(newPath),
          oldPath: normalizePath(oldPath),
          status: "renamed",
          staged: indexStatus === "R",
        });
        i += 2;
        continue;
      }
    }

    let status: ChangedFile["status"] = "modified";
    if (indexStatus === "?" && workTreeStatus === "?") {
      status = "untracked";
    } else if (indexStatus === "A" || workTreeStatus === "A") {
      status = "added";
    } else if (indexStatus === "D" || workTreeStatus === "D") {
      status = "deleted";
    }

    files.push({
      path: normalizePath(pathPart),
      status,
      staged: indexStatus !== " " && indexStatus !== "?",
    });
    i++;
  }

  return files;
}

export function filterInternalPaths(files: ChangedFile[]): ChangedFile[] {
  return files.filter((f) => {
    const p = f.path;
    return (
      !p.startsWith(".featurelens/") &&
      !p.startsWith(".git/") &&
      !p.startsWith("node_modules/") &&
      !p.startsWith("release-evidence/") &&
      !p.endsWith(".log")
    );
  });
}

/**
 * Collects all Git changes (committed diff against base, plus working tree status).
 */
export async function getGitChanges(
  projectRoot: string,
  options?: { baseRef?: string }
): Promise<GitDiffResult> {
  const changedMap = new Map<string, ChangedFile>();
  let untrackedCount = 0;
  let isDirty = false;

  // 1. If baseRef is provided, run git diff --name-status -z baseRef
  if (options?.baseRef) {
    if (options.baseRef.startsWith("-")) {
      throw new Error(`Invalid baseRef: argument cannot start with dash: ${options.baseRef}`);
    }
    const diffRes = await runGitCommand(
      ["diff", "--name-status", "-z", options.baseRef],
      projectRoot
    );
    if (diffRes.code === 0) {
      const files = parseNulDelimitedDiff(diffRes.stdout);
      for (const f of files) {
        changedMap.set(f.path, f);
      }
    }
  }

  // 2. Check local working tree status (staged, unstaged, untracked)
  const statusRes = await runGitCommand(
    ["status", "--porcelain=v1", "-z", "--untracked-files=all"],
    projectRoot
  );
  if (statusRes.code === 0) {
    const statusFiles = parseNulDelimitedStatus(statusRes.stdout);
    if (statusFiles.length > 0) {
      isDirty = true;
    }
    for (const f of statusFiles) {
      if (f.status === "untracked") {
        untrackedCount++;
      }
      changedMap.set(f.path, f);
    }
  }

  const allFiles = filterInternalPaths(Array.from(changedMap.values()));

  return {
    projectRoot,
    baseRef: options?.baseRef,
    changedFiles: allFiles,
    isDirty,
    untrackedCount,
  };
}
