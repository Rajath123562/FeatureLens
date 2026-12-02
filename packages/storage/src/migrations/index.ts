import { DatabaseManager } from "../db.js";
import { V1_SCHEMA_SQL } from "./v1.js";
import { V2_SCHEMA_SQL } from "./v2.js";
import { V3_SCHEMA_SQL } from "./v3.js";

export const CURRENT_SCHEMA_VERSION = 3;

export class MigrationManager {
  private db: DatabaseManager;

  constructor(db: DatabaseManager) {
    this.db = db;
  }

  public getCurrentVersion(): number {
    try {
      const stmt = this.db.prepare(
        "SELECT value FROM meta WHERE key = 'schema_version'",
      );
      const row = stmt.get() as { value: string } | undefined;
      if (!row) return 0;
      const parsed = Number.parseInt(row.value, 10);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new Error(`Corrupted schema_version value in meta: ${row.value}`);
      }
      return parsed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/no such table/i.test(msg)) {
        return 0;
      }
      throw err;
    }
  }

  public migrate(targetVersion: number = 1): void {
    if (
      !Number.isInteger(targetVersion) ||
      targetVersion < 1 ||
      targetVersion > CURRENT_SCHEMA_VERSION
    ) {
      throw new Error(
        `Unsupported migration targetVersion=${targetVersion}; supported 1..${CURRENT_SCHEMA_VERSION}`,
      );
    }

    const current = this.getCurrentVersion();
    if (current > CURRENT_SCHEMA_VERSION) {
      throw new Error(
        `Database schema version ${current} is newer than application version ${CURRENT_SCHEMA_VERSION}. Please update FeatureLens.`,
      );
    }

    if (current < 1 && targetVersion >= 1) {
      this.db.transaction(() => {
        this.db.exec(V1_SCHEMA_SQL);
        const stmt = this.db.prepare(
          "INSERT OR REPLACE INTO meta (key, value, schema_version) VALUES ('schema_version', '1', 1)",
        );
        stmt.run();
      });
    }

    if (current < 2 && targetVersion >= 2) {
      this.db.transaction(() => {
        this.db.exec(V2_SCHEMA_SQL);
        const stmt = this.db.prepare(
          "INSERT OR REPLACE INTO meta (key, value, schema_version) VALUES ('schema_version', '2', 2)",
        );
        stmt.run();
      });
    }

    if (current < 3 && targetVersion >= 3) {
      this.db.transaction(() => {
        this.db.exec(V3_SCHEMA_SQL);
        const stmt = this.db.prepare(
          "INSERT OR REPLACE INTO meta (key, value, schema_version) VALUES ('schema_version', '3', 3)",
        );
        stmt.run();
      });
    }
  }

  public migrateToLatest(): void {
    this.migrate(CURRENT_SCHEMA_VERSION);
  }
}
