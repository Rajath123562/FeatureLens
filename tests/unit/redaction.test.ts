import { describe, it, expect } from "vitest";
import {
  redactHeaders,
  sanitizeUrl,
  redactObject,
  REDACTED_VALUE,
} from "@featurelens/core";

describe("Redaction Primitives (FL-20)", () => {
  it("redacts sensitive HTTP headers", () => {
    const headers = {
      Authorization: "Bearer super-secret-token",
      Cookie: "session_id=12345",
      "Content-Type": "application/json",
      "X-Api-Key": "my-api-key-999",
      Accept: "text/html",
    };

    const sanitized = redactHeaders(headers);
    expect(sanitized["Authorization"]).toBe(REDACTED_VALUE);
    expect(sanitized["Cookie"]).toBe(REDACTED_VALUE);
    expect(sanitized["X-Api-Key"]).toBe(REDACTED_VALUE);
    expect(sanitized["Content-Type"]).toBe("application/json");
    expect(sanitized["Accept"]).toBe("text/html");
  });

  it("sanitizes URLs by removing query parameters and hash fragments", () => {
    const raw = "http://localhost:3000/api/users?token=secret123#profile";
    const cleaned = sanitizeUrl(raw);
    expect(cleaned).toBe("http://localhost:3000/api/users");
  });

  it("recursively redacts sensitive keys and credentials in objects", () => {
    const payload = {
      username: "alice",
      password: "plaintext-password",
      nested: {
        apiKey: "sk-proj-123456",
        safeValue: 42,
        tokens: ["tok_abc123"],
      },
      publicInfo: "visible",
    };

    const redacted = redactObject(payload);
    expect(redacted.password).toBe(REDACTED_VALUE);
    expect(redacted.nested.apiKey).toBe(REDACTED_VALUE);
    expect(redacted.nested.safeValue).toBe(42);
    expect(redacted.publicInfo).toBe("visible");
  });

  it("prevents prototype pollution during redaction traversal", () => {
    const payload = JSON.parse(
      '{"__proto__": {"admin": true}, "name": "normal"}',
    );
    const redacted = redactObject(payload);
    expect(Object.prototype.hasOwnProperty("admin")).toBe(false);
    expect(redacted.name).toBe("normal");
  });

  it("P1-8 redacts embedded JWTs/Bearer/API keys in prose, custom header values, malformed URLs, and cyclic objects", () => {
    // 1. Embedded secret in error string
    const errOut = redactObject({
      message:
        "Auth failed with eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig and sk-proj-abc12345!",
    });
    expect(errOut.message).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(errOut.message).not.toContain("sk-proj-abc12345");
    expect(errOut.message).toContain(REDACTED_VALUE);

    // 2. Bearer token inside non-sensitive header
    const hdrOut = redactHeaders({ "X-Custom-Header": "Bearer topsecret99" });
    expect(hdrOut["X-Custom-Header"]).not.toContain("topsecret99");
    expect(hdrOut["X-Custom-Header"]).toContain(REDACTED_VALUE);

    // 3. Malformed URL fallback strips //user:pass@
    expect(
      sanitizeUrl("http://admin:hunter2@bad host:999/p?q=1"),
    ).not.toContain("hunter2");

    // 4. Cyclic object does not infinite-recurse
    const cyclic: Record<string, unknown> = { ok: 1 };
    cyclic.self = cyclic;
    const cycOut = redactObject(cyclic) as Record<string, unknown>;
    expect(cycOut.ok).toBe(1);
    expect(cycOut.self).toBe("[Circular]");
  });
});
