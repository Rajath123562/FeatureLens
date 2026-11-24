import { describe, it, expect } from "vitest";
import { canonicalJsonStringify, computeCanonicalHash } from "@featurelens/core";

describe("Canonical JSON Serialization & Hashing (FL-17, FL-19)", () => {
  it("produces identical JSON regardless of key order", () => {
    const objA = { z: 1, a: 2, m: { y: "hello", x: "world" } };
    const objB = { a: 2, m: { x: "world", y: "hello" }, z: 1 };

    const strA = canonicalJsonStringify(objA);
    const strB = canonicalJsonStringify(objB);

    expect(strA).toBe(strB);
    expect(strA).toBe('{"a":2,"m":{"x":"world","y":"hello"},"z":1}');
  });

  it("produces identical SHA-256 hash for identical data structures", () => {
    const objA = { b: [1, 2, 3], a: "test" };
    const objB = { a: "test", b: [1, 2, 3] };

    const hashA = computeCanonicalHash(objA);
    const hashB = computeCanonicalHash(objB);

    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[a-f0-9]{64}$/);
  });

  it("detects modification in array order or values", () => {
    const arr1 = { items: ["step1", "step2"] };
    const arr2 = { items: ["step2", "step1"] };

    expect(computeCanonicalHash(arr1)).not.toBe(computeCanonicalHash(arr2));
  });
});
