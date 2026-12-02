import crypto from "node:crypto";

function serializeCanonical(value: unknown, seen: WeakSet<object>): string {
  if (typeof value === "bigint") {
    throw new TypeError("BigInt values are not supported in canonical JSON");
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new TypeError(
      `Non-finite number (${value}) is not supported in canonical JSON`,
    );
  }
  if (
    value === undefined ||
    typeof value === "function" ||
    typeof value === "symbol"
  ) {
    return "null";
  }

  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (seen.has(value)) {
    throw new Error("Circular reference detected in canonicalJsonStringify");
  }

  const candidate = value as { toJSON?: () => unknown };
  if (typeof candidate.toJSON === "function") {
    const jsonVal = candidate.toJSON();
    if (jsonVal !== value) {
      return serializeCanonical(jsonVal, seen);
    }
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const elements = value.map((el) => serializeCanonical(el, seen));
      return `[${elements.join(",")}]`;
    }

    if (value instanceof Map) {
      const entries = Array.from(value.entries())
        .map(([k, v]) => [String(k), v] as const)
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      const parts: string[] = [];
      for (const [k, v] of entries) {
        if (
          v === undefined ||
          typeof v === "function" ||
          typeof v === "symbol"
        ) {
          continue;
        }
        parts.push(`${JSON.stringify(k)}:${serializeCanonical(v, seen)}`);
      }
      return `{${parts.join(",")}}`;
    }

    if (value instanceof Set) {
      const items = Array.from(value.values())
        .map((v) => serializeCanonical(v, seen))
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      return `[${items.join(",")}]`;
    }

    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const entries: string[] = [];
    for (const k of keys) {
      const v = obj[k];
      if (v === undefined || typeof v === "function" || typeof v === "symbol") {
        continue;
      }
      entries.push(`${JSON.stringify(k)}:${serializeCanonical(v, seen)}`);
    }
    return `{${entries.join(",")}}`;
  } finally {
    seen.delete(value);
  }
}

/**
 * Deterministically serializes a value into canonical JSON:
 * - Object keys are sorted lexicographically and undefined fields omitted.
 * - Array element order is preserved and undefined elements map to null.
 * - Handles Date/toJSON objects, Map/Set, and rejects cyclic references.
 */
export function canonicalJsonStringify(value: unknown): string {
  return serializeCanonical(value, new WeakSet<object>());
}

/**
 * Computes the SHA-256 hash of a value using canonical JSON serialization.
 */
export function computeCanonicalHash(value: unknown): string {
  const serialized = canonicalJsonStringify(value);
  return crypto.createHash("sha256").update(serialized, "utf8").digest("hex");
}

export const canonicalWorkflowHash = computeCanonicalHash;
