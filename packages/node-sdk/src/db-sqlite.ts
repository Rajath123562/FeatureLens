import { getActiveTraceContext, BackendSpanPayload } from "./annotation.js";
import { createTraceContext } from "./trace-context.js";
import { globalCollectorClient, CollectorClient } from "./collector-client.js";

export type SqlOperationType =
  | "SELECT"
  | "INSERT"
  | "UPDATE"
  | "DELETE"
  | "CREATE"
  | "TRANSACTION"
  | "OTHER";

/**
 * Extracts SQL operation type and target table without logging SQL query text or parameters.
 */
export function parseSqlOperation(sql: string): { operation: SqlOperationType; table?: string } {
  const trimmed = sql.trim();
  const match = trimmed.match(
    /^(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?|BEGIN|COMMIT|ROLLBACK)\s+([a-zA-Z0-9_"`]+)?/i
  );

  if (!match) {
    // Check for CREATE TABLE without initial regex match
    if (/^CREATE\s+TABLE/i.test(trimmed)) {
      const tblMatch = trimmed.match(/^CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+([a-zA-Z0-9_"`]+)/i);
      return { operation: "CREATE", table: tblMatch ? tblMatch[1]?.replace(/[`"]/g, "") : undefined };
    }
    return { operation: "OTHER" };
  }

  const opWord = match[1]!.toUpperCase();
  let operation: SqlOperationType = "OTHER";

  if (opWord.startsWith("SELECT")) operation = "SELECT";
  else if (opWord.startsWith("INSERT")) operation = "INSERT";
  else if (opWord.startsWith("UPDATE")) operation = "UPDATE";
  else if (opWord.startsWith("DELETE")) operation = "DELETE";
  else if (opWord.startsWith("CREATE")) operation = "CREATE";
  else if (opWord === "BEGIN" || opWord === "COMMIT" || opWord === "ROLLBACK") operation = "TRANSACTION";

  let table: string | undefined;
  if (operation === "SELECT") {
    const fromMatch = trimmed.match(/\bFROM\s+([a-zA-Z0-9_"`]+)/i);
    table = fromMatch ? fromMatch[1]?.replace(/[`"]/g, "") : undefined;
  } else if (match[2]) {
    table = match[2].replace(/[`"]/g, "");
  }

  return { operation, table };
}

export interface WrapSqliteOptions {
  client?: CollectorClient;
}

/**
 * Wraps a SQLite database instance (e.g. node:sqlite DatabaseSync)
 * to record database operation spans safely without recording SQL text, bindings, or rows.
 */
export function wrapSqliteDatabase<T extends { prepare(sql: string): any; exec(sql: string): any }>(
  db: T,
  options?: WrapSqliteOptions
): T {
  const client = options?.client || globalCollectorClient;
  const originalPrepare = db.prepare.bind(db);
  const originalExec = db.exec.bind(db);

  db.prepare = function (sql: string) {
    const { operation, table } = parseSqlOperation(sql);
    const stmt = originalPrepare(sql);

    const wrapMethod = (origMethod: Function, methodName: string) => {
      return function (...args: any[]) {
        const parent = getActiveTraceContext();
        const ctx = createTraceContext(parent);
        const startTime = Date.now();
        let errorMsg: string | undefined;

        try {
          return origMethod.apply(stmt, args);
        } catch (err: any) {
          errorMsg = err.name || "DbError";
          throw err;
        } finally {
          const endTime = Date.now();
          const span: BackendSpanPayload = {
            traceId: ctx.traceId,
            spanId: ctx.spanId,
            parentSpanId: parent?.spanId,
            name: `DB ${operation} ${table || ""}`.trim(),
            kind: "DB",
            dbOperation: operation,
            dbTable: table,
            startTimeMs: startTime,
            durationMs: endTime - startTime,
            attributes: {
              "db.system": "sqlite",
              "db.operation": operation,
              "db.table": table,
            },
            error: errorMsg,
          };
          client.enqueue(span);
        }
      };
    };

    if (typeof stmt.run === "function") stmt.run = wrapMethod(stmt.run.bind(stmt), "run");
    if (typeof stmt.all === "function") stmt.all = wrapMethod(stmt.all.bind(stmt), "all");
    if (typeof stmt.get === "function") stmt.get = wrapMethod(stmt.get.bind(stmt), "get");

    return stmt;
  };

  db.exec = function (sql: string) {
    const { operation, table } = parseSqlOperation(sql);
    const parent = getActiveTraceContext();
    const ctx = createTraceContext(parent);
    const startTime = Date.now();
    let errorMsg: string | undefined;

    try {
      return originalExec(sql);
    } catch (err: any) {
      errorMsg = err.name || "DbError";
      throw err;
    } finally {
      const endTime = Date.now();
      const span: BackendSpanPayload = {
        traceId: ctx.traceId,
        spanId: ctx.spanId,
        parentSpanId: parent?.spanId,
        name: `DB ${operation} ${table || ""}`.trim(),
        kind: "DB",
        dbOperation: operation,
        dbTable: table,
        startTimeMs: startTime,
        durationMs: endTime - startTime,
        attributes: {
          "db.system": "sqlite",
          "db.operation": operation,
          "db.table": table,
        },
        error: errorMsg,
      };
      client.enqueue(span);
    }
  };

  return db;
}
