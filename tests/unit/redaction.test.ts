import { describe, it, expect } from "vitest";
import { redactHeaders, sanitizeUrl, redactObject, REDACTED_VALUE } from "@featurelens/core";

describe("Redaction Primitives (FL-20)", () => {
  it("redacts sensitive HTTP headers", () => {
    const headers = {
      "Authorization": "Bearer super-secret-token",
      "Cookie": "session_id=12345",
      "Content-Type": "application/json",
      "X-Api-Key": "my-api-key-999",
      "Accept": "text/html"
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
        tokens: ["tok_abc123"]
      },
      publicInfo: "visible"
    };

    const redacted = redactObject(payload);
    expect(redacted.password).toBe(REDACTED_VALUE);
    expect(redacted.nested.apiKey).toBe(REDACTED_VALUE);
    expect(redacted.nested.safeValue).toBe(42);
    expect(redacted.publicInfo).toBe("visible");
  });

  it("prevents prototype pollution during redaction traversal", () => {
    const payload = JSON.parse('{"__proto__": {"admin": true}, "name": "normal"}');
    const redacted = redactObject(payload);
    expect(Object.prototype.hasOwnProperty("admin")).toBe(false);
    expect(redacted.name).toBe("normal");
  });
});
