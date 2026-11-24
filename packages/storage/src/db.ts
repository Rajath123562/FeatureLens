import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export interface DatabaseOptions {
  path?: string;
  inMemory?: boolean;
}

export class DatabaseManager {
  private db: DatabaseSync;
  public readonly filePath: string;

  constructor(options: DatabaseOptions = {}) {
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
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const result = fn();
      this.db.exec("COMMIT;");
      return result;
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }

  public close(): void {
    this.db.close();
  }

  public backup(targetPath: string): void {
    if (this.filePath === ":memory:") {
      throw new Error("Cannot backup an in-memory database via file copy");
    }
    this.db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    const targetDir = path.dirname(path.resolve(targetPath));
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
    }
    fs.copyFileSync(this.filePath, targetPath);
  }

  public static restore(sourceBackupPath: string, targetPath: string): void {
    if (!fs.existsSync(sourceBackupPath)) {
      throw new Error(`Backup source file does not exist: ${sourceBackupPath}`);
    }
    const targetDir = path.dirname(path.resolve(targetPath));
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
    }
    if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
    if (fs.existsSync(`${targetPath}-wal`)) fs.unlinkSync(`${targetPath}-wal`);
    if (fs.existsSync(`${targetPath}-shm`)) fs.unlinkSync(`${targetPath}-shm`);
    fs.copyFileSync(sourceBackupPath, targetPath);
  }
}
