import { AsyncLocalStorage } from "node:async_hooks";
import { SourceRef } from "@featurelens/core";
import { TraceContext, createTraceContext } from "./trace-context.js";
import { globalCollectorClient, CollectorClient } from "./collector-client.js";

export interface FeatureSpanOptions {
  name: string;
  sourceRef?: SourceRef;
  client?: CollectorClient;
}

export interface BackendSpanPayload {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: "SERVER" | "HTTP" | "HANDLER" | "DB" | "INTERNAL";
  route?: string;
  method?: string;
  status?: number;
  dbOperation?:
    | "SELECT"
    | "INSERT"
    | "UPDATE"
    | "DELETE"
    | "TRANSACTION"
    | "CREATE"
    | "OTHER";
  dbTable?: string;
  sourceRef?: SourceRef;
  startTimeMs: number;
  durationMs: number;
  attributes: Record<string, string | number | boolean | undefined>;
  error?: string;
}

export type BackendSpan = BackendSpanPayload;

// AsyncLocalStorage for rock-solid concurrency isolation across async operations
const asyncLocalStorage = new AsyncLocalStorage<TraceContext>();

export function getActiveTraceContext(): TraceContext | null {
  return asyncLocalStorage.getStore() || null;
}

export const getCurrentSpanContext = getActiveTraceContext;

export function runInTraceContext<T>(context: TraceContext, fn: () => T): T {
  return asyncLocalStorage.run(context, fn);
}

export function setActiveTraceContext(ctx: TraceContext | null): void {
  if (ctx) {
    asyncLocalStorage.enterWith(ctx);
  }
}

/**
 * Explicit source annotation wrapper for server functions.
 */
export async function withFeatureSpan<T>(
  nameOrOptions: string | FeatureSpanOptions,
  optionsOrFn: any,
  maybeFn?: any,
): Promise<T> {
  let name: string;
  let sourceRef: SourceRef | undefined;
  let client: CollectorClient = globalCollectorClient;
  let fn: () => Promise<T> | T;

  if (typeof nameOrOptions === "string") {
    name = nameOrOptions;
    if (typeof optionsOrFn === "function") {
      fn = optionsOrFn;
    } else {
      if (optionsOrFn?.client) client = optionsOrFn.client;
      if (optionsOrFn?.sourceRef) sourceRef = optionsOrFn.sourceRef;
      fn = maybeFn;
    }
  } else {
    name = nameOrOptions.name;
    sourceRef = nameOrOptions.sourceRef;
    if (nameOrOptions.client) client = nameOrOptions.client;
    fn = optionsOrFn;
  }

  if (typeof fn !== "function") {
    throw new TypeError("withFeatureSpan: execution target must be a function");
  }

  const parent = getActiveTraceContext();
  const ctx = createTraceContext(parent);

  const startTime = Date.now();
  let errorMsg: string | undefined;

  return asyncLocalStorage.run(ctx, async () => {
    try {
      return await fn();
    } catch (err: any) {
      errorMsg = err?.name || "Error";
      throw err;
    } finally {
      const endTime = Date.now();
      const span: BackendSpanPayload = {
        traceId: ctx.traceId,
        spanId: ctx.spanId,
        parentSpanId: parent?.spanId,
        name,
        kind: "HANDLER",
        sourceRef,
        startTimeMs: startTime,
        durationMs: endTime - startTime,
        attributes: {
          "featurelens.name": name,
        },
        error: errorMsg,
      };
      client.enqueue(span);
    }
  });
}
