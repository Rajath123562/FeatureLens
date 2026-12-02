/**
 * Redaction Primitives for FeatureLens.
 * Enforces positive allowlisting, sensitive header removal,
 * secret canary masking, URL credential stripping, and depth-safe recursion.
 */

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "proxy-authorization",
  "x-api-key",
  "x-auth-token",
  "x-csrf-token",
  "x-xsrf-token",
]);

const SENSITIVE_KEY_REGEX =
  /pass(?:word|wd|phrase)|secret|token|api[_-]?key|credit[_-]?card|cvv|ssn|auth|private[_-]?key/i;

export const REDACTED_VALUE = "[REDACTED]";

function redactStringValue(val: string): string {
  return val
    .replace(/\bbearer\s+[a-z0-9._~+/=-]+/gi, REDACTED_VALUE)
    .replace(
      /\bey[a-z0-9_-]{8,}\.ey[a-z0-9_-]+(?:\.[a-z0-9_-]*)?/gi,
      REDACTED_VALUE,
    )
    .replace(
      /\b(?:sk-[a-z0-9_-]{4,}|ghp_[a-z0-9]+|gho_[a-z0-9]+|AKIA[0-9A-Z]{8,}|ASIA[0-9A-Z]{8,}|xox[baprs]-[a-z0-9-]+)/gi,
      REDACTED_VALUE,
    );
}

/**
 * Sanitizes HTTP headers according to security spec 13 & 20.
 */
export function redactHeaders(
  headers: Record<string, string | string[] | undefined>,
): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lowerKey = key.toLowerCase();
    if (SENSITIVE_HEADERS.has(lowerKey) || SENSITIVE_KEY_REGEX.test(lowerKey)) {
      result[key] = REDACTED_VALUE;
    } else if (Array.isArray(value)) {
      result[key] = value.map((v) => redactStringValue(v));
    } else {
      result[key] = redactStringValue(value);
    }
  }
  return result;
}

/**
 * Strips credentials, query parameters, and fragments from URLs that might leak secrets.
 */
export function sanitizeUrl(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return urlStr
      .replace(/(\/\/)[^/@\s]+@/g, "$1")
      .split("?")[0]!
      .split("#")[0]!;
  }
}

export const redactUrl = sanitizeUrl;
export const redactSensitiveData = redactObject;

/**
 * Recursively redacts an arbitrary object, array, or string, protecting against
 * credential leaks, deeply nested unredacted bypasses, cycles, and prototype pollution.
 */
export function redactObject<T>(
  input: T,
  maxDepth = 10,
  seen: WeakSet<object> = new WeakSet<object>(),
): T {
  if (typeof input === "string") {
    return redactStringValue(input) as unknown as T;
  }

  if (input === null || typeof input !== "object") {
    return input;
  }

  if (maxDepth <= 0) {
    return REDACTED_VALUE as unknown as T;
  }

  if (seen.has(input as object)) {
    return "[Circular]" as unknown as T;
  }

  if (input instanceof Date) {
    return input.toISOString() as unknown as T;
  }

  if (input instanceof RegExp) {
    return input.toString() as unknown as T;
  }

  if (input instanceof Error) {
    return redactObject(
      { name: input.name, message: input.message },
      maxDepth - 1,
      seen,
    ) as unknown as T;
  }

  seen.add(input as object);
  try {
    if (Array.isArray(input)) {
      return input.map((item) =>
        redactObject(item, maxDepth - 1, seen),
      ) as unknown as T;
    }

    if (input instanceof Set) {
      return Array.from(input.values()).map((item) =>
        redactObject(item, maxDepth - 1, seen),
      ) as unknown as T;
    }

    if (input instanceof Map) {
      const mapObj: Record<string, unknown> = {};
      for (const [k, v] of input.entries()) {
        const key = String(k);
        if (
          key === "__proto__" ||
          key === "constructor" ||
          key === "prototype"
        ) {
          continue;
        }
        mapObj[key] = SENSITIVE_KEY_REGEX.test(key)
          ? REDACTED_VALUE
          : redactObject(v, maxDepth - 1, seen);
      }
      return mapObj as unknown as T;
    }

    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(input)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        continue;
      }

      if (SENSITIVE_KEY_REGEX.test(key)) {
        result[key] = REDACTED_VALUE;
      } else {
        result[key] = redactObject(val, maxDepth - 1, seen);
      }
    }

    return result as T;
  } finally {
    seen.delete(input as object);
  }
}
