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

const wrappedDatabases = new WeakSet<object>();

function cleanIdent(raw?: string): string | undefined {
  if (!raw) return undefined;
  return raw.replace(/[`"[\]]/g, "");
}

/**
 * Extracts SQL operation type and target table without logging SQL query text or parameters.
 */
export function parseSqlOperation(sql: string): {
  operation: SqlOperationType;
  table?: string;
} {
  // Strip leading SQL comments (-- ... or /* ... */)
  let stripped = sql.trim();
  while (stripped.startsWith("--") || stripped.startsWith("/*")) {
    if (stripped.startsWith("--")) {
      const nl = stripped.indexOf("\n");
      stripped = nl === -1 ? "" : stripped.slice(nl + 1).trim();
    } else {
      const end = stripped.indexOf("*/");
      stripped = end === -1 ? "" : stripped.slice(end + 2).trim();
    }
  }

  if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(stripped)) {
    return { operation: "TRANSACTION" };
  }

  if (/^WITH\b/i.test(stripped)) {
    const selectFrom = stripped.match(
      /\bSELECT\b[\s\S]*?\bFROM\s+([a-zA-Z0-9_."`[\]-]+)/i,
    );
    if (selectFrom) {
      return { operation: "SELECT", table: cleanIdent(selectFrom[1]) };
    }
  }

  const insertMatch = stripped.match(
    /^(?:INSERT(?:\s+OR\s+(?:REPLACE|IGNORE|ABORT|FAIL|ROLLBACK))?|REPLACE)\s+INTO\s+([a-zA-Z0-9_."`[\]-]+)/i,
  );
  if (insertMatch) {
    return { operation: "INSERT", table: cleanIdent(insertMatch[1]) };
  }

  const createMatch = stripped.match(
    /^CREATE\s+(?:TEMP(?:ORARY)?\s+)?TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+([a-zA-Z0-9_."`[\]-]+)/i,
  );
  if (createMatch) {
    return { operation: "CREATE", table: cleanIdent(createMatch[1]) };
  }

  const match = stripped.match(
    /^(SELECT|UPDATE|DELETE\s+FROM)\s+([a-zA-Z0-9_."`[\]-]+)?/i,
  );
  if (!match) {
    return { operation: "OTHER" };
  }

  const opWord = match[1]!.toUpperCase();
  if (opWord.startsWith("SELECT")) {
    const fromMatch = stripped.match(/\bFROM\s+([a-zA-Z0-9_."`[\]-]+)/i);
    return { operation: "SELECT", table: cleanIdent(fromMatch?.[1]) };
  }
  if (opWord.startsWith("UPDATE")) {
    return { operation: "UPDATE", table: cleanIdent(match[2]) };
  }
  if (opWord.startsWith("DELETE")) {
    return { operation: "DELETE", table: cleanIdent(match[2]) };
  }

  return { operation: "OTHER" };
}

export interface WrapSqliteOptions {
  client?: CollectorClient;
}

function recordDbSpan(
  client: CollectorClient,
  operation: SqlOperationType,
  table: string | undefined,
  startTime: number,
  errorMsg?: string,
) {
  const parent = getActiveTraceContext();
  const ctx = createTraceContext(parent);
  const span: BackendSpanPayload = {
    traceId: ctx.traceId,
    spanId: ctx.spanId,
    parentSpanId: parent?.spanId,
    name: `DB ${operation} ${table || ""}`.trim(),
    kind: "DB",
    dbOperation: operation,
    dbTable: table,
    startTimeMs: startTime,
    durationMs: Date.now() - startTime,
    attributes: {
      "db.system": "sqlite",
      "db.operation": operation,
      "db.table": table,
    },
    error: errorMsg,
  };
  client.enqueue(span);
}

/**
 * Wraps a SQLite database instance (e.g. node:sqlite DatabaseSync) idempotently
 * to record database operation spans safely without recording SQL text, bindings, or rows.
 */
export function wrapSqliteDatabase<
  T extends { prepare(sql: string): any; exec(sql: string): any },
>(db: T, options?: WrapSqliteOptions): T {
  if (wrappedDatabases.has(db as unknown as object)) {
    return db;
  }
  wrappedDatabases.add(db as unknown as object);

  const client = options?.client || globalCollectorClient;
  const originalPrepare = db.prepare.bind(db);
  const originalExec = db.exec.bind(db);

  db.prepare = function (sql: string) {
    const { operation, table } = parseSqlOperation(sql);
    const stmt = originalPrepare(sql);

    const wrapMethod = (origMethod: (...a: any[]) => any) => {
      return function (...args: any[]) {
        const startTime = Date.now();
        let errorMsg: string | undefined;
        try {
          return origMethod.apply(stmt, args);
        } catch (err: any) {
          errorMsg = err?.name || "DbError";
          throw err;
        } finally {
          recordDbSpan(client, operation, table, startTime, errorMsg);
        }
      };
    };

    if (typeof stmt.run === "function") stmt.run = wrapMethod(stmt.run);
    if (typeof stmt.all === "function") stmt.all = wrapMethod(stmt.all);
    if (typeof stmt.get === "function") stmt.get = wrapMethod(stmt.get);
    if (typeof stmt.iterate === "function")
      stmt.iterate = wrapMethod(stmt.iterate);

    return stmt;
  };

  db.exec = function (sql: string) {
    const { operation, table } = parseSqlOperation(sql);
    const startTime = Date.now();
    let errorMsg: string | undefined;
    try {
      return originalExec(sql);
    } catch (err: any) {
      errorMsg = err?.name || "DbError";
      throw err;
    } finally {
      recordDbSpan(client, operation, table, startTime, errorMsg);
    }
  };

  return db;
}
