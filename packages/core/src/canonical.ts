import crypto from "node:crypto";

/**
 * Deterministically serializes a value into canonical JSON:
 * - Object keys are sorted lexicographically.
 * - Array element order is preserved.
 * - No trailing spaces, standard JSON escaping.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    const elements = value.map((el) => canonicalJsonStringify(el));
    return `[${elements.join(",")}]`;
  }

  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`);
  return `{${entries.join(",")}}`;
}

/**
 * Computes the SHA-256 hash of a value using canonical JSON serialization.
 */
export function computeCanonicalHash(value: unknown): string {
  const serialized = canonicalJsonStringify(value);
  return crypto.createHash("sha256").update(serialized, "utf8").digest("hex");
}

export const canonicalWorkflowHash = computeCanonicalHash;

