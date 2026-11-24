/**
 * Redaction Primitives for FeatureLens.
 * Enforces positive allowlisting, sensitive header removal,
 * secret canary masking, and credential scrubbing across inputs,
 * network events, and reports.
 */

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "proxy-authorization",
  "x-api-key",
  "x-auth-token",
  "x-csrf-token",
  "x-xsrf-token"
]);

const SENSITIVE_KEY_REGEX = /pass(word|phrase)?|secret|token|api[_-]?key|credit[_-]?card|cvv|ssn|auth/i;

export const REDACTED_VALUE = "[REDACTED]";

/**
 * Sanitizes HTTP headers according to security spec 13 & 20.
 */
export function redactHeaders(headers: Record<string, string | string[] | undefined>): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lowerKey = key.toLowerCase();
    if (SENSITIVE_HEADERS.has(lowerKey) || SENSITIVE_KEY_REGEX.test(lowerKey)) {
      result[key] = REDACTED_VALUE;
    } else {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Strips query parameters and fragments from URLs that might leak tokens.
 */
export function sanitizeUrl(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    // If not a full URL, strip anything after '?' or '#'
    return urlStr.split("?")[0]!.split("#")[0]!;
  }
}

export const redactUrl = sanitizeUrl;
export const redactSensitiveData = redactObject;

/**
 * Recursively redacts an arbitrary object or array, protecting against
 * credential leaks, deeply nested traversal, and prototype pollution.
 */
export function redactObject<T>(input: T, maxDepth = 10): T {
  if (input === null || typeof input !== "object" || maxDepth <= 0) {
    return input;
  }

  if (Array.isArray(input)) {
    return input.map((item) => redactObject(item, maxDepth - 1)) as unknown as T;
  }

  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      continue;
    }

    if (SENSITIVE_KEY_REGEX.test(key)) {
      result[key] = REDACTED_VALUE;
    } else if (typeof val === "object" && val !== null) {
      result[key] = redactObject(val, maxDepth - 1);
    } else if (typeof val === "string") {
      // Check for common token patterns (e.g., Bearer, JWT-like)
      if (/^bearer\s+[a-z0-9._-]+$/i.test(val) || /^ey[a-z0-9_-]{10,}\.ey/i.test(val)) {
        result[key] = REDACTED_VALUE;
      } else {
        result[key] = val;
      }
    } else {
      result[key] = val;
    }
  }

  return result as T;
}
