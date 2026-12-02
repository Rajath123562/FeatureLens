import { describe, it, expect } from "vitest";
import {
  canonicalJsonStringify,
  computeCanonicalHash,
} from "@featurelens/core";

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

  it("P1-10 enforces RFC 8785 UTF-16 code-unit sort for Maps, canonical Set sort, DAG sharing, and rejects BigInt/NaN", () => {
    // "A" (65) must come before "b" (98) under UTF-16 code-unit order
    const m = new Map<string, number>([
      ["b", 1],
      ["A", 2],
    ]);
    expect(canonicalJsonStringify(m)).toBe('{"A":2,"b":1}');

    // Sets sort canonically regardless of insertion order
    expect(canonicalJsonStringify(new Set(["b", "a"]))).toBe('["a","b"]');

    // Shared non-cyclic DAG object must serialize identically
    const shared = { id: 1 };
    expect(canonicalJsonStringify({ x: shared, y: shared })).toBe(
      '{"x":{"id":1},"y":{"id":1}}',
    );

    expect(() => canonicalJsonStringify(BigInt(1))).toThrow(
      /BigInt|non-finite/i,
    );
    expect(() => canonicalJsonStringify(Number.NaN)).toThrow(/non-finite|NaN/i);
    expect(() => canonicalJsonStringify(Number.POSITIVE_INFINITY)).toThrow(
      /non-finite|Infinity/i,
    );
  });
});
