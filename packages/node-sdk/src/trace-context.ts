import crypto from "node:crypto";

export interface TraceContext {
  version?: string;
  traceId: string;
  spanId: string;
  traceFlags: string;
  parentSpanId?: string;
}

const ALL_ZEROS_TRACE = "00000000000000000000000000000000";
const ALL_ZEROS_SPAN = "0000000000000000";

/**
 * W3C Trace Context Traceparent parsing and formatting:
 * Format: 00-{traceId}-{spanId}-{traceFlags}
 * Example: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
 */
export function parseTraceParent(
  header: string | undefined | null,
): TraceContext | null {
  if (!header || typeof header !== "string") return null;
  const match = header
    .trim()
    .match(/^([a-f0-9]{2})-([a-f0-9]{32})-([a-f0-9]{16})-([a-f0-9]{2})$/i);
  if (!match) return null;

  const version = match[1]!.toLowerCase();
  const traceId = match[2]!.toLowerCase();
  const spanId = match[3]!.toLowerCase();
  const traceFlags = match[4]!.toLowerCase();

  // Validate non-all-zero values and reject invalid W3C version ff
  if (
    version === "ff" ||
    traceId === ALL_ZEROS_TRACE ||
    spanId === ALL_ZEROS_SPAN
  ) {
    return null;
  }

  return {
    version,
    traceId,
    spanId,
    traceFlags,
  };
}

export const parseTraceparent = parseTraceParent;

export function formatTraceParent(context: TraceContext): string {
  return `00-${context.traceId}-${context.spanId}-${context.traceFlags || "01"}`;
}

export const formatTraceparent = formatTraceParent;

export function extractTraceContext(
  headers: Record<string, string | string[] | undefined> | undefined | null,
): TraceContext | null {
  if (!headers) return null;
  const raw =
    headers["traceparent"] || headers["Traceparent"] || headers["TRACEPARENT"];
  const header = Array.isArray(raw) ? raw[0] : raw;
  return parseTraceParent(header);
}

export function createTraceContext(parent?: TraceContext | null): TraceContext {
  const traceId = parent?.traceId || crypto.randomBytes(16).toString("hex");
  const spanId = crypto.randomBytes(8).toString("hex");
  return {
    traceId,
    spanId,
    traceFlags: "01",
    parentSpanId: parent?.spanId,
  };
}
