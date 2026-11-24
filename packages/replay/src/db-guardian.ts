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
  type: "DROPPED_COLUMN" | "DROPPED_TABLE" | "TYPE_CHANGED" | "NON_NULL_NO_DEFAULT";
  message: string;
  breaking: boolean;
}

export interface DbGuardianResult {
  verdict: "PASS" | "FAIL";
  violations: DbSchemaViolation[];
  additiveChanges: string[];
}

export class DbContractGuardian {
  /**
   * Compares candidate database schema against baseline schema.
   * Enforces zero breaking migrations (dropped columns, non-null without default, type changes).
   */
  public evaluateMigration(baseline: DbSchemaSnapshot, candidate: DbSchemaSnapshot): DbGuardianResult {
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
          breaking: true
        });
        continue;
      }

      const baseColMap = new Map(baseTable.columns.map((c) => [c.name, c]));
      const candColMap = new Map(candTable.columns.map((c) => [c.name, c]));

      // 1. Check for dropped columns
      for (const [colName, baseCol] of baseColMap) {
        const candCol = candColMap.get(colName);
        if (!candCol) {
          violations.push({
            table: tableName,
            column: colName,
            type: "DROPPED_COLUMN",
            message: `Column '${colName}' in table '${tableName}' was dropped`,
            breaking: true
          });
        } else {
          // Check for incompatible type change
          if (candCol.type.toUpperCase() !== baseCol.type.toUpperCase()) {
            violations.push({
              table: tableName,
              column: colName,
              type: "TYPE_CHANGED",
              message: `Column '${colName}' type changed from '${baseCol.type}' to '${candCol.type}'`,
              breaking: true
            });
          }
        }
      }

      // 2. Check for additive columns
      for (const [colName, candCol] of candColMap) {
        if (!baseColMap.has(colName)) {
          // If new column is NOT NULL and has NO default, it breaks existing inserts
          if (!candCol.nullable && !candCol.hasDefault) {
            violations.push({
              table: tableName,
              column: colName,
              type: "NON_NULL_NO_DEFAULT",
              message: `Additive column '${colName}' in table '${tableName}' is NOT NULL with no default`,
              breaking: true
            });
          } else {
            additiveChanges.push(`Added safe column '${colName}' (${candCol.type}) to '${tableName}'`);
          }
        }
      }
    }

    const verdict = violations.some((v) => v.breaking) ? "FAIL" : "PASS";

    return {
      verdict,
      violations,
      additiveChanges
    };
  }
}
