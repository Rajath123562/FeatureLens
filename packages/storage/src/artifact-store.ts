import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { resolvePathInsideRoot } from "@featurelens/core";

export interface SaveArtifactOptions {
  relativePath: string;
  content: string | Buffer;
  mime: string;
  runId?: string;
  sessionId?: string;
}

export interface StoredArtifactInfo {
  id: string;
  relativePath: string;
  absolutePath: string;
  sha256: string;
  size: number;
  mime: string;
}

export class ArtifactStore {
  public readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
    if (!fs.existsSync(this.rootDir)) {
      fs.mkdirSync(this.rootDir, { recursive: true, mode: 0o700 });
    }
  }

  public resolveSafePath(relativePath: string): string {
    try {
      return resolvePathInsideRoot(this.rootDir, relativePath, {
        allowRoot: false,
      });
    } catch (err) {
      throw new Error(
        `Path traversal attempt rejected: ${relativePath} (${err instanceof Error ? err.message : String(err)})`,
      );
    }
  }

  public resolvePath(relativePath: string): string {
    return this.resolveSafePath(relativePath);
  }

  public saveArtifact(options: SaveArtifactOptions): StoredArtifactInfo {
    const targetPath = this.resolveSafePath(options.relativePath);
    const targetDir = path.dirname(targetPath);

    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
    }

    const data = Buffer.isBuffer(options.content)
      ? options.content
      : Buffer.from(options.content, "utf8");
    const sha256 = crypto.createHash("sha256").update(data).digest("hex");
    const size = data.length;

    const tempFile = path.join(
      targetDir,
      `.tmp-${crypto.randomBytes(8).toString("hex")}`,
    );
    try {
      fs.writeFileSync(tempFile, data, { mode: 0o600 });
      fs.renameSync(tempFile, targetPath);
    } finally {
      try {
        if (fs.existsSync(tempFile)) {
          fs.unlinkSync(tempFile);
        }
      } catch {
        // ignore temp cleanup failure
      }
    }

    const id = crypto.randomUUID();
    return {
      id,
      relativePath: options.relativePath,
      absolutePath: targetPath,
      sha256,
      size,
      mime: options.mime,
    };
  }

  public readArtifact(relativePath: string): Buffer {
    const targetPath = this.resolveSafePath(relativePath);
    if (!fs.existsSync(targetPath)) {
      throw new Error(`Artifact not found: ${relativePath}`);
    }
    return fs.readFileSync(targetPath);
  }

  public deleteArtifact(relativePath: string): boolean {
    const targetPath = this.resolveSafePath(relativePath);
    if (!fs.existsSync(targetPath)) {
      return false;
    }
    fs.unlinkSync(targetPath);
    return true;
  }

  public purgeOlderThan(
    days: number,
    dryRun = false,
  ): { deletedCount: number; freedBytes: number } {
    if (!Number.isFinite(days) || days < 0) {
      throw new Error(`Invalid retention days: ${days}`);
    }
    const thresholdMs = Date.now() - days * 24 * 60 * 60 * 1000;
    let deletedCount = 0;
    let freedBytes = 0;

    const scanDir = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scanDir(fullPath);
        } else if (entry.isFile()) {
          try {
            const stats = fs.statSync(fullPath);
            if (stats.mtimeMs < thresholdMs) {
              freedBytes += stats.size;
              deletedCount += 1;
              if (!dryRun) {
                fs.unlinkSync(fullPath);
              }
            }
          } catch (err) {
            if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
              throw err;
            }
          }
        }
      }
    };

    scanDir(this.rootDir);
    return { deletedCount, freedBytes };
  }
}
