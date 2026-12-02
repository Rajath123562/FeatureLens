import { DatabaseManager } from "../db.js";
import { V1_SCHEMA_SQL } from "./v1.js";
import { V2_SCHEMA_SQL } from "./v2.js";

export const CURRENT_SCHEMA_VERSION = 2;

export class MigrationManager {
  private db: DatabaseManager;

  constructor(db: DatabaseManager) {
    this.db = db;
  }

  public getCurrentVersion(): number {
    try {
      const stmt = this.db.prepare("SELECT value FROM meta WHERE key = 'schema_version'");
      const row = stmt.get() as { value: string } | undefined;
      return row ? parseInt(row.value, 10) : 0;
    } catch {
      return 0;
    }
  }

  public migrate(targetVersion: number = 1): void {
    const current = this.getCurrentVersion();
    if (current > CURRENT_SCHEMA_VERSION) {
      throw new Error(`Database schema version ${current} is newer than application version ${CURRENT_SCHEMA_VERSION}. Please update FeatureLens.`);
    }

    if (current < 1 && targetVersion >= 1) {
      this.db.transaction(() => {
        this.db.exec(V1_SCHEMA_SQL);
        const stmt = this.db.prepare(
          "INSERT OR REPLACE INTO meta (key, value, schema_version) VALUES ('schema_version', '1', 1)"
        );
        stmt.run();
      });
    }

    if (current < 2 && targetVersion >= 2) {
      this.db.transaction(() => {
        this.db.exec(V2_SCHEMA_SQL);
        const stmt = this.db.prepare(
          "INSERT OR REPLACE INTO meta (key, value, schema_version) VALUES ('schema_version', '2', 2)"
        );
        stmt.run();
      });
    }
  }

  public migrateToLatest(): void {
    this.migrate(CURRENT_SCHEMA_VERSION);
  }
}
