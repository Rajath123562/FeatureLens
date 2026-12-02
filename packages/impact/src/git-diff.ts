import { spawn } from "node:child_process";
import { ChangedFile, GitDiffResult } from "./types.js";

function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").trim();
}

const ALLOWED_GIT_FLAGS = new Set([
  "--name-status",
  "--porcelain=v1",
  "--porcelain",
  "--untracked-files=all",
  "--untracked-files",
  "--detach",
  "--force",
  "--first-parent",
  "--reverse",
  "--check",
  "--cached",
  "--stat",
  "--short",
  "--verify",
  "-z",
  "-f",
  "-n",
]);

/**
 * Executes a git command safely using spawn with array arguments.
 * Strictly avoids shell invocation (shell: false) and rejects disallowed flags before `--`.
 */
export async function runGitCommand(
  args: string[],
  cwd: string,
): Promise<{ stdout: Buffer; stderr: string; code: number }> {
  let seenDoubleDash = false;
  for (const arg of args) {
    if (arg === "--") {
      seenDoubleDash = true;
      continue;
    }
    if (!seenDoubleDash && arg.startsWith("-")) {
      const flagKey = arg.split("=")[0]!;
      const allowed =
        ALLOWED_GIT_FLAGS.has(arg) ||
        ALLOWED_GIT_FLAGS.has(flagKey) ||
        /^-\d+$/.test(arg) ||
        /^--pretty=/.test(arg);
      if (!allowed) {
        throw new Error(`Disallowed or unsafe git option rejected: ${arg}`);
      }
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
 * Collects all Git changes (committed diff against baseRef plus staged/unstaged/untracked working tree).
 */
export async function getGitChanges(
  projectRoot: string,
  options?: { baseRef?: string },
): Promise<GitDiffResult> {
  const changedMap = new Map<string, ChangedFile>();
  let untrackedCount = 0;
  let isDirty = false;

  if (options?.baseRef) {
    if (options.baseRef.startsWith("-")) {
      throw new Error(
        `Invalid baseRef: argument cannot start with dash: ${options.baseRef}`,
      );
    }
    const diffRes = await runGitCommand(
      ["diff", "--name-status", "-z", options.baseRef, "--"],
      projectRoot,
    );
    if (diffRes.code !== 0) {
      throw new Error(
        `Failed to resolve git diff for baseRef '${options.baseRef}': ${diffRes.stderr.trim()}`,
      );
    }
    const files = parseNulDelimitedDiff(diffRes.stdout);
    for (const f of files) {
      changedMap.set(f.path, f);
    }
  }

  const statusRes = await runGitCommand(
    ["status", "--porcelain=v1", "-z", "--untracked-files=all"],
    projectRoot,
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
