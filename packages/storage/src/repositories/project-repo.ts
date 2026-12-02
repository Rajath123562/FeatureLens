import { DatabaseManager } from "../db.js";
import crypto from "node:crypto";

export interface ProjectRecord {
  id: string;
  canonical_root: string;
  config_hash: string;
  created_at: string;
}

export class ProjectRepository {
  private db: DatabaseManager;

  constructor(db: DatabaseManager) {
    this.db = db;
  }

  public createOrGet(canonicalRoot: string, configHash: string): ProjectRecord {
    return this.db.transaction(() => {
      const existing = this.getByRoot(canonicalRoot);
      if (existing) {
        if (existing.config_hash !== configHash) {
          this.updateConfigHash(existing.id, configHash);
          existing.config_hash = configHash;
        }
        return existing;
      }

      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const stmt = this.db.prepare(
        "INSERT INTO projects (id, canonical_root, config_hash, created_at) VALUES (?, ?, ?, ?)",
      );
      stmt.run(id, canonicalRoot, configHash, createdAt);

      return {
        id,
        canonical_root: canonicalRoot,
        config_hash: configHash,
        created_at: createdAt,
      };
    });
  }

  public getByRoot(canonicalRoot: string): ProjectRecord | null {
    const stmt = this.db.prepare(
      "SELECT * FROM projects WHERE canonical_root = ?",
    );
    const row = stmt.get(canonicalRoot) as ProjectRecord | undefined;
    return row ?? null;
  }

  public getById(id: string): ProjectRecord | null {
    const stmt = this.db.prepare("SELECT * FROM projects WHERE id = ?");
    const row = stmt.get(id) as ProjectRecord | undefined;
    return row ?? null;
  }

  public updateConfigHash(id: string, configHash: string): void {
    const stmt = this.db.prepare(
      "UPDATE projects SET config_hash = ? WHERE id = ?",
    );
    stmt.run(configHash, id);
  }
}
