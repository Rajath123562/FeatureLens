import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export interface DatabaseOptions {
  path?: string;
  inMemory?: boolean;
}

export class DatabaseManager {
  private db: DatabaseSync;
  public readonly filePath: string;
  private txDepth = 0;

  constructor(options: DatabaseOptions = {}) {
    if (!options.inMemory && options.path === "") {
      throw new Error("Database path cannot be empty string");
    }

    if (options.inMemory || !options.path) {
      this.filePath = ":memory:";
      this.db = new DatabaseSync(":memory:");
    } else {
      this.filePath = path.resolve(options.path);
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      }
      this.db = new DatabaseSync(this.filePath);
    }

    this.configurePragmas();
  }

  private configurePragmas(): void {
    if (this.filePath !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL;");
    }
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.db.exec("PRAGMA synchronous = NORMAL;");
  }

  public getRawDb(): DatabaseSync {
    return this.db;
  }

  public exec(sql: string): void {
    this.db.exec(sql);
  }

  public prepare(sql: string) {
    return this.db.prepare(sql);
  }

  public transaction<T>(fn: () => T): T {
    if (this.txDepth === 0) {
      this.db.exec("BEGIN IMMEDIATE;");
      this.txDepth = 1;
      try {
        const result = fn();
        this.db.exec("COMMIT;");
        return result;
      } catch (err) {
        try {
          this.db.exec("ROLLBACK;");
        } catch {
          // ignore secondary rollback failure
        }
        throw err;
      } finally {
        this.txDepth = 0;
      }
    }

    const spName = `sp_${this.txDepth}`;
    this.txDepth += 1;
    this.db.exec(`SAVEPOINT ${spName};`);
    try {
      const result = fn();
      this.db.exec(`RELEASE SAVEPOINT ${spName};`);
      return result;
    } catch (err) {
      try {
        this.db.exec(`ROLLBACK TO SAVEPOINT ${spName};`);
        this.db.exec(`RELEASE SAVEPOINT ${spName};`);
      } catch {
        // ignore secondary savepoint rollback error
      }
      throw err;
    } finally {
      this.txDepth -= 1;
    }
  }

  public close(): void {
    if (this.filePath !== ":memory:") {
      try {
        this.db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
      } catch {
        // ignore if already closed or busy during teardown
      }
    }
    try {
      this.db.close();
    } catch {
      // ignore if already closed
    }
  }

  public backup(targetPath: string): void {
    if (this.filePath === ":memory:") {
      throw new Error("Cannot backup an in-memory database via file copy");
    }
    const ck = this.db.prepare("PRAGMA wal_checkpoint(TRUNCATE);").get() as
      { busy?: number } | undefined;
    if (ck && typeof ck.busy === "number" && ck.busy !== 0) {
      throw new Error(
        "Database WAL checkpoint was busy; backup skipped to prevent partial copy",
      );
    }

    const absTarget = path.resolve(targetPath);
    const targetDir = path.dirname(absTarget);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
    }
    const tmpTarget = `${absTarget}.tmp-${crypto.randomBytes(6).toString("hex")}`;
    try {
      fs.copyFileSync(this.filePath, tmpTarget);
      fs.renameSync(tmpTarget, absTarget);
    } finally {
      try {
        if (fs.existsSync(tmpTarget)) fs.unlinkSync(tmpTarget);
      } catch {
        // ignore cleanup
      }
    }
  }

  public static restore(sourceBackupPath: string, targetPath: string): void {
    if (!fs.existsSync(sourceBackupPath)) {
      throw new Error(`Backup source file does not exist: ${sourceBackupPath}`);
    }
    const headerBuf = Buffer.alloc(16);
    const fd = fs.openSync(sourceBackupPath, "r");
    try {
      const read = fs.readSync(fd, headerBuf, 0, 16, 0);
      if (
        read < 16 ||
        !headerBuf.toString("utf8").startsWith("SQLite format 3")
      ) {
        throw new Error(
          `Backup source is not a valid SQLite file: ${sourceBackupPath}`,
        );
      }
    } finally {
      fs.closeSync(fd);
    }

    const absTarget = path.resolve(targetPath);
    const targetDir = path.dirname(absTarget);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
    }

    const stagedPath = `${absTarget}.restore-${crypto.randomBytes(6).toString("hex")}`;
    fs.copyFileSync(sourceBackupPath, stagedPath);
    try {
      if (fs.existsSync(`${absTarget}-wal`)) fs.unlinkSync(`${absTarget}-wal`);
      if (fs.existsSync(`${absTarget}-shm`)) fs.unlinkSync(`${absTarget}-shm`);
      fs.renameSync(stagedPath, absTarget);
    } catch (err) {
      try {
        if (fs.existsSync(stagedPath)) fs.unlinkSync(stagedPath);
      } catch {
        // ignore cleanup
      }
      throw err;
    }
  }
}

/**
 * Unifies the per-project SQLite database location across CLI, LocalServer, and MCP
 * (.featurelens/featurelens.sqlite), checkpointing and migrating legacy featurelens.db non-destructively.
 */
export function resolveProjectDbPath(projectDir: string): string {
  const flDir = path.resolve(projectDir, ".featurelens");
  fs.mkdirSync(flDir, { recursive: true, mode: 0o700 });
  const canonicalPath = path.join(flDir, "featurelens.sqlite");
  const legacyPath = path.join(flDir, "featurelens.db");
  if (!fs.existsSync(canonicalPath) && fs.existsSync(legacyPath)) {
    try {
      const legacyDb = new DatabaseSync(legacyPath);
      try {
        legacyDb.exec("PRAGMA wal_checkpoint(TRUNCATE);");
      } finally {
        legacyDb.close();
      }
    } catch {
      // proceed with copy if legacy db has no WAL or cannot be checkpointed
    }
    const tmpCopyPath = `${canonicalPath}.migrate-${crypto.randomBytes(6).toString("hex")}`;
    fs.copyFileSync(legacyPath, tmpCopyPath);
    try {
      const fd = fs.openSync(tmpCopyPath, "r");
      try {
        const header = Buffer.alloc(16);
        const bytesRead = fs.readSync(fd, header, 0, 16, 0);
        const magic = header.subarray(0, bytesRead).toString("utf8");
        if (magic !== "SQLite format 3\0") {
          throw new Error(
            "Legacy database failed SQLite magic header validation",
          );
        }
      } finally {
        fs.closeSync(fd);
      }
      try {
        fs.chmodSync(tmpCopyPath, 0o600);
      } catch {
        // Windows best-effort
      }
      fs.renameSync(tmpCopyPath, canonicalPath);
    } catch (err) {
      try {
        if (fs.existsSync(tmpCopyPath)) fs.unlinkSync(tmpCopyPath);
      } catch {
        // ignore cleanup
      }
      throw err;
    }
  }
  return canonicalPath;
}
