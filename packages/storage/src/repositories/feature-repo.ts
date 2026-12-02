import { DatabaseManager } from "../db.js";
import crypto from "node:crypto";

export interface FeatureRecord {
  id: string;
  project_id: string;
  name: string;
  description: string;
  created_at: string;
  archived_at: string | null;
}

export class FeatureRepository {
  private db: DatabaseManager;

  constructor(db: DatabaseManager) {
    this.db = db;
  }

  public create(
    projectId: string,
    name: string,
    description: string,
  ): FeatureRecord {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const stmt = this.db.prepare(
      "INSERT INTO features (id, project_id, name, description, created_at, archived_at) VALUES (?, ?, ?, ?, ?, NULL)",
    );
    stmt.run(id, projectId, name, description, createdAt);

    return {
      id,
      project_id: projectId,
      name,
      description,
      created_at: createdAt,
      archived_at: null,
    };
  }

  public getById(id: string): FeatureRecord | null {
    const stmt = this.db.prepare("SELECT * FROM features WHERE id = ?");
    const row = stmt.get(id) as FeatureRecord | undefined;
    return row ?? null;
  }

  public listByProject(
    projectId: string,
    includeArchived = false,
  ): FeatureRecord[] {
    const sql = includeArchived
      ? "SELECT * FROM features WHERE project_id = ? ORDER BY created_at DESC"
      : "SELECT * FROM features WHERE project_id = ? AND archived_at IS NULL ORDER BY created_at DESC";
    const stmt = this.db.prepare(sql);
    return stmt.all(projectId) as unknown as FeatureRecord[];
  }

  public archive(id: string): void {
    const archivedAt = new Date().toISOString();
    const stmt = this.db.prepare(
      "UPDATE features SET archived_at = ? WHERE id = ?",
    );
    stmt.run(archivedAt, id);
  }
}
