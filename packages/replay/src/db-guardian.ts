import { DatabaseSync } from "node:sqlite";

export interface ColumnDef {
  name: string;
  type: string;
  nullable: boolean;
  hasDefault: boolean;
}

export interface TableDef {
  name: string;
  columns: ColumnDef[];
}

export interface DbSchemaSnapshot {
  tables: TableDef[];
}

export interface DbSchemaViolation {
  table: string;
  column?: string;
  type:
    "DROPPED_COLUMN" | "DROPPED_TABLE" | "TYPE_CHANGED" | "NON_NULL_NO_DEFAULT";
  message: string;
  breaking: boolean;
}

export interface DbGuardianResult {
  verdict: "PASS" | "FAIL";
  violations: DbSchemaViolation[];
  additiveChanges: string[];
}

export function inspectSqliteSchema(dbPath: string): DbSchemaSnapshot {
  const db = new DatabaseSync(dbPath);
  try {
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as Array<{ name: string }>;

    const defs: TableDef[] = [];
    for (const tbl of tables) {
      const escapedName = tbl.name.replace(/"/g, '""');
      const cols = db
        .prepare(`PRAGMA table_info("${escapedName}")`)
        .all() as Array<{
        name: string;
        type: string;
        notnull: number;
        dflt_value: unknown;
      }>;
      defs.push({
        name: tbl.name,
        columns: cols.map((c) => ({
          name: c.name,
          type: c.type || "ANY",
          nullable: c.notnull === 0,
          hasDefault: c.dflt_value !== null && c.dflt_value !== undefined,
        })),
      });
    }
    return { tables: defs };
  } finally {
    db.close();
  }
}

export class DbContractGuardian {
  public evaluateMigration(
    baseline: DbSchemaSnapshot,
    candidate: DbSchemaSnapshot,
  ): DbGuardianResult {
    const violations: DbSchemaViolation[] = [];
    const additiveChanges: string[] = [];

    const baseTableMap = new Map(baseline.tables.map((t) => [t.name, t]));
    const candTableMap = new Map(candidate.tables.map((t) => [t.name, t]));

    for (const [tableName, baseTable] of baseTableMap) {
      const candTable = candTableMap.get(tableName);
      if (!candTable) {
        violations.push({
          table: tableName,
          type: "DROPPED_TABLE",
          message: `Table '${tableName}' was dropped`,
          breaking: true,
        });
        continue;
      }

      const baseColMap = new Map(baseTable.columns.map((c) => [c.name, c]));
      const candColMap = new Map(candTable.columns.map((c) => [c.name, c]));

      for (const [colName, baseCol] of baseColMap) {
        const candCol = candColMap.get(colName);
        if (!candCol) {
          violations.push({
            table: tableName,
            column: colName,
            type: "DROPPED_COLUMN",
            message: `Column '${colName}' in table '${tableName}' was dropped`,
            breaking: true,
          });
        } else {
          if (candCol.type.toUpperCase() !== baseCol.type.toUpperCase()) {
            violations.push({
              table: tableName,
              column: colName,
              type: "TYPE_CHANGED",
              message: `Column '${colName}' type changed from '${baseCol.type}' to '${candCol.type}'`,
              breaking: true,
            });
          }
          if (baseCol.nullable && !candCol.nullable && !candCol.hasDefault) {
            violations.push({
              table: tableName,
              column: colName,
              type: "NON_NULL_NO_DEFAULT",
              message: `Column '${colName}' narrowed from NULL to NOT NULL without default`,
              breaking: true,
            });
          }
        }
      }

      for (const [colName, candCol] of candColMap) {
        if (!baseColMap.has(colName)) {
          if (!candCol.nullable && !candCol.hasDefault) {
            violations.push({
              table: tableName,
              column: colName,
              type: "NON_NULL_NO_DEFAULT",
              message: `Additive column '${colName}' in table '${tableName}' is NOT NULL with no default`,
              breaking: true,
            });
          } else {
            additiveChanges.push(
              `Added safe column '${colName}' (${candCol.type}) to '${tableName}'`,
            );
          }
        }
      }
    }

    for (const [tableName] of candTableMap) {
      if (!baseTableMap.has(tableName)) {
        additiveChanges.push(`Added new table '${tableName}'`);
      }
    }

    const verdict = violations.some((v) => v.breaking) ? "FAIL" : "PASS";

    return {
      verdict,
      violations,
      additiveChanges,
    };
  }
}
