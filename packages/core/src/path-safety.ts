import fs from "node:fs";
import path from "node:path";

function isRelativeContained(rel: string): boolean {
  if (rel === "") return true;
  if (rel === ".." || rel.startsWith(".." + path.sep)) return false;
  if (path.isAbsolute(rel)) return false;
  return true;
}

function resolveNearestRealPath(targetPath: string): string {
  let cursor = path.resolve(targetPath);
  const tailSegments: string[] = [];
  while (!fs.existsSync(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      return path.resolve(targetPath);
    }
    tailSegments.unshift(path.basename(cursor));
    cursor = parent;
  }
  const realBase = fs.realpathSync(cursor);
  return path.join(realBase, ...tailSegments);
}

/**
 * Checks whether targetPath resolves inside rootDir without prefix-collision,
 * null-byte injection, traversal escapes, or symlink escapes outside rootDir.
 */
export function isPathInsideRoot(rootDir: string, targetPath: string): boolean {
  if (
    !rootDir ||
    typeof rootDir !== "string" ||
    typeof targetPath !== "string"
  ) {
    return false;
  }
  if (rootDir.includes("\0") || targetPath.includes("\0")) {
    return false;
  }

  const normalizedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(normalizedRoot, targetPath);
  const rel = path.relative(normalizedRoot, resolvedTarget);
  if (!isRelativeContained(rel)) {
    return false;
  }

  // Symlink / junction escape defense when root exists on disk
  try {
    if (fs.existsSync(normalizedRoot)) {
      const realRoot = fs.realpathSync(normalizedRoot);
      const realTarget = resolveNearestRealPath(resolvedTarget);
      const realRel = path.relative(realRoot, realTarget);
      return isRelativeContained(realRel);
    }
  } catch {
    return false;
  }

  return true;
}

/**
 * Resolves a relative or candidate path inside rootDir, throwing if it escapes rootDir,
 * contains null bytes, traverses via symlink, or (by default) resolves to rootDir itself.
 */
export function resolvePathInsideRoot(
  rootDir: string,
  candidatePath: string,
  options: { allowRoot?: boolean } = {},
): string {
  if (typeof candidatePath !== "string" || candidatePath.includes("\0")) {
    throw new Error(`Invalid or null-byte path: ${candidatePath}`);
  }
  if (typeof rootDir !== "string" || rootDir.includes("\0")) {
    throw new Error("Invalid root directory");
  }

  const normalizedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(normalizedRoot, candidatePath);
  const rel = path.relative(normalizedRoot, resolvedTarget);

  if (!isRelativeContained(rel) || (!options.allowRoot && rel === "")) {
    throw new Error(`Path escapes allowed root directory: ${candidatePath}`);
  }

  if (fs.existsSync(normalizedRoot)) {
    const realRoot = fs.realpathSync(normalizedRoot);
    const realTarget = resolveNearestRealPath(resolvedTarget);
    const realRel = path.relative(realRoot, realTarget);
    if (
      !isRelativeContained(realRel) ||
      (!options.allowRoot && realRel === "")
    ) {
      throw new Error(
        `Path escapes allowed root directory via symlink: ${candidatePath}`,
      );
    }
  }

  return resolvedTarget;
}
