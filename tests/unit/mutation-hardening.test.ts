import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import zlib from "node:zlib";
import crypto from "node:crypto";
import {
  isPathInsideRoot,
  resolvePathInsideRoot,
  redactObject,
  redactHeaders,
  sanitizeUrl,
  canonicalJsonStringify,
  canonicalWorkflowHash,
  computeCanonicalHash,
} from "@featurelens/core";
import { detectBaselineTampering } from "@featurelens/impact";
import {
  ChangeContractManager,
  BehaviourDiffEngine,
  type ChangeContract,
} from "@featurelens/replay";
import { SafeZip, EvidencePassportManager } from "@featurelens/report";

describe("Mutation Hardening Suite (Core, Impact, Replay, Report)", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-mut-hard-"));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore Windows handle cleanup delay
    }
  });

  it("enforces path-safety containment, null-bytes, allowRoot, and symlink escapes", () => {
    expect(isPathInsideRoot("", "a.ts")).toBe(false);
    expect(isPathInsideRoot(tmpDir, null as unknown as string)).toBe(false);
    expect(isPathInsideRoot(tmpDir + "\0bad", "a.ts")).toBe(false);
    expect(isPathInsideRoot(tmpDir, "a\0.ts")).toBe(false);
    expect(isPathInsideRoot(tmpDir, ".")).toBe(true);
    expect(isPathInsideRoot(tmpDir, "..env")).toBe(true);
    expect(isPathInsideRoot(tmpDir, "..")).toBe(false);
    expect(isPathInsideRoot(tmpDir, "../outside.ts")).toBe(false);
    expect(isPathInsideRoot(tmpDir, "nonexistent/nested/file.ts")).toBe(true);

    expect(() => resolvePathInsideRoot(tmpDir, ".")).toThrow(
      /escapes allowed root/i,
    );
    expect(resolvePathInsideRoot(tmpDir, ".", { allowRoot: true })).toBe(
      path.resolve(tmpDir),
    );
    expect(() => resolvePathInsideRoot(tmpDir, "a\0b")).toThrow(/null-byte/i);
    expect(() => resolvePathInsideRoot("bad\0root", "a")).toThrow(
      /Invalid root/i,
    );

    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-outside-"));
    try {
      const linkPath = path.join(tmpDir, "escape-link");
      fs.symlinkSync(outsideDir, linkPath, "junction");
      expect(isPathInsideRoot(tmpDir, "escape-link/secret.txt")).toBe(false);
      expect(() =>
        resolvePathInsideRoot(tmpDir, "escape-link/secret.txt"),
      ).toThrow(/symlink/i);
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  it("redacts Maps, Sets, prototype-pollution keys, deep objects, and URLs", () => {
    const m = new Map<string, unknown>([
      ["__proto__", { evil: 1 }],
      ["constructor", "bad"],
      ["prototype", "bad"],
      ["apiKey", "secret-123"],
      ["safe", "ok"],
    ]);
    const redactedMap = redactObject(m) as Record<string, unknown>;
    expect(
      Object.prototype.hasOwnProperty.call(redactedMap, "constructor"),
    ).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(redactedMap, "prototype")).toBe(
      false,
    );
    expect(redactedMap.apiKey).toBe("[REDACTED]");
    expect(redactedMap.safe).toBe("ok");

    const obj: Record<string, unknown> = { ok: "yes", password: "pw" };
    Object.defineProperty(obj, "constructor", {
      value: "bad",
      enumerable: true,
    });
    Object.defineProperty(obj, "prototype", {
      value: "bad",
      enumerable: true,
    });
    const redactedObj = redactObject(obj);
    expect(
      Object.prototype.hasOwnProperty.call(redactedObj, "constructor"),
    ).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(redactedObj, "prototype")).toBe(
      false,
    );
    expect(redactedObj.password).toBe("[REDACTED]");
    expect(redactObject(new Set(["tok", { secret: "x" }]))).toEqual([
      "tok",
      { secret: "[REDACTED]" },
    ]);
    expect(redactObject({ a: { b: { c: "deep" } } }, 1)).toEqual({
      a: "[REDACTED]",
    });

    expect(
      sanitizeUrl("https://admin:hunter2@example.com/path?token=abc&ok=1"),
    ).not.toContain("hunter2");
    expect(
      sanitizeUrl("https://admin:hunter2@example.com/path?token=abc&ok=1"),
    ).not.toContain("abc");
    expect(sanitizeUrl("not-a-valid-url")).toBe("not-a-valid-url");
  });

  it("handles canonical JSON edge cases cleanly", () => {
    const dt = new Date("2026-01-01T00:00:00.000Z");
    expect(
      canonicalJsonStringify({
        z: true,
        b: undefined,
        a: [1, undefined, 3, dt, null, 0],
        d: dt,
        n: false,
      }),
    ).toBe(
      '{"a":[1,null,3,"2026-01-01T00:00:00.000Z",null,0],"d":"2026-01-01T00:00:00.000Z","n":false,"z":true}',
    );

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => canonicalJsonStringify(cyclic)).toThrow();
  });

  it("detects every workflow tampering category accurately", () => {
    const baseWf = {
      id: "wf-1",
      featureId: "feat-1",
      name: "Checkout",
      route: "/checkout",
      fixture: {
        id: "fix-1",
        locale: "en-US",
        viewport: { width: 1280, height: 720 },
      },
      steps: [
        {
          id: "s1",
          type: "click",
          target: { kind: "testid", value: "pay" },
        },
        {
          id: "s2",
          type: "assert",
          assertion: {
            kind: "visible",
            target: { kind: "testid", value: "ok" },
          },
        },
      ],
    };
    const baseHash = canonicalWorkflowHash(baseWf as any);
    const baseline = {
      workflowId: "wf-1",
      workflowHash: baseHash,
      workflowDefinition: baseWf as any,
    };

    // 1. Intact
    expect(
      detectBaselineTampering([structuredClone(baseWf) as any], [baseline])
        .intact,
    ).toBe(true);

    // 2. Deleted
    const del = detectBaselineTampering([], [baseline]);
    expect(del.intact).toBe(false);
    expect(del.violations.map((v) => v.type)).toContain("WORKFLOW_DELETED");
    expect(del.violations[0]!.details).toContain("wf-1");

    // 3. Fixture locale, id, and viewport modified individually
    const fixMod = structuredClone(baseWf);
    fixMod.fixture.locale = "fr-FR";
    const fixRes = detectBaselineTampering([fixMod as any], [baseline]);
    expect(fixRes.violations.map((v) => v.type)).toContain("FIXTURE_MODIFIED");
    expect(fixRes.violations[0]!.details).toContain("fixture");

    const fixIdMod = structuredClone(baseWf);
    fixIdMod.fixture.id = "fix-2";
    expect(
      detectBaselineTampering([fixIdMod as any], [baseline]).violations.map(
        (v) => v.type,
      ),
    ).toContain("FIXTURE_MODIFIED");

    const fixVpMod = structuredClone(baseWf);
    fixVpMod.fixture.viewport.width = 800;
    expect(
      detectBaselineTampering([fixVpMod as any], [baseline]).violations.map(
        (v) => v.type,
      ),
    ).toContain("FIXTURE_MODIFIED");

    // 4. Assertion weakened (removed) & modified
    const weakMod = structuredClone(baseWf);
    weakMod.steps = [weakMod.steps[0]!];
    const weakRes = detectBaselineTampering([weakMod as any], [baseline]);
    expect(weakRes.violations.map((v) => v.type)).toEqual(
      expect.arrayContaining(["ASSERTION_MODIFIED", "STEP_MODIFIED"]),
    );
    expect(weakRes.violations[0]!.details).toContain("weakened");
    expect(weakRes.violations[1]!.details).toContain("Step count");

    const assertAltered = structuredClone(baseWf);
    (assertAltered.steps[1] as any).assertion.kind = "hidden";
    const altRes = detectBaselineTampering([assertAltered as any], [baseline]);
    expect(altRes.violations.map((v) => v.type)).toContain(
      "ASSERTION_MODIFIED",
    );
    expect(altRes.violations[0]!.details).toContain("altered");

    // 5. Generic HASH_MISMATCH (route changed without changing steps/fixture)
    const routeMod = structuredClone(baseWf);
    routeMod.route = "/hacked";
    const hashRes = detectBaselineTampering([routeMod as any], [baseline]);
    expect(hashRes.violations.map((v) => v.type)).toContain("HASH_MISMATCH");
    expect(hashRes.violations[0]!.details).toContain(
      "Canonical workflow hash mismatch",
    );
  });

  it("enforces ChangeContractManager lifecycle, sha256, protected invariants & diff evaluation", () => {
    const mgr = new ChangeContractManager();
    const draft: ChangeContract = {
      schemaVersion: 1,
      id: "ctr-1",
      version: 1,
      status: "DRAFT",
      baseRevision: "HEAD~1",
      task: "Update UI copy",
      allowedChanges: [
        { kind: "ui", ref: "btn-label", domains: ["dom", "API"] },
      ],
      protected: [{ workflowId: "wf-1", assertionIds: ["total-price"] }],
      fixtureHash: "fix-hash",
      pathPolicies: [],
    };
    const draftHash = ChangeContractManager.computeHash(draft);

    expect(() => mgr.revoke(draft, "alice", "not approved")).toThrow(
      /Only APPROVED/,
    );
    expect(() => mgr.approve(draft, "alice", "bad hash", "wrong-sha")).toThrow(
      /Optimistic concurrency mismatch/,
    );

    const approved = mgr.approve(draft, "alice", "looks good", draftHash);
    expect(approved.status).toBe("APPROVED");
    expect(approved.sha256).toBe(draftHash);

    // Draft evaluation fails with exact message & empty allowedChangesDetected
    const draftEval = mgr.evaluateDiff(draft, []);
    expect(draftEval.verdict).toBe("FAIL");
    expect(draftEval.violations[0]).toContain("not APPROVED");
    expect(draftEval.allowedChangesDetected).toEqual([]);

    // Tampered sha256 fails with exact message & empty allowedChangesDetected
    const tamperEval = mgr.evaluateDiff(
      { ...approved, sha256: "tampered" },
      [],
    );
    expect(tamperEval.verdict).toBe("FAIL");
    expect(tamperEval.violations[0]).toContain("integrity violation");
    expect(tamperEval.allowedChangesDetected).toEqual([]);

    // Multi-rule allowedChanges (.some vs .every), ref="*" / ref=undefined / kind="api" / FAIL verdict
    const multiContractDraft: ChangeContract = {
      ...draft,
      id: "ctr-multi",
      allowedChanges: [
        { kind: "api", ref: "users", domains: ["api"] },
        { kind: "feature", domains: ["db"] },
        { kind: "api", ref: "*", domains: ["network"] },
      ],
    };
    const multiApproved = mgr.approve(multiContractDraft, "alice", "multi");
    const multiEval = mgr.evaluateDiff(multiApproved, [
      {
        id: "m1",
        domain: "API",
        key: "users.list",
        change: "CHANGED",
        verdict: "PASS",
        reason: "ok",
      },
      {
        id: "m2",
        domain: "API",
        key: "orders.list",
        change: "CHANGED",
        verdict: "PASS",
        reason: "out of ref",
      },
      {
        id: "m3",
        domain: "DB",
        key: "any.table",
        change: "CHANGED",
        verdict: "PASS",
        reason: "feature rule",
      },
      {
        id: "m4",
        domain: "NETWORK",
        key: "req.1",
        change: "CHANGED",
        verdict: "FAIL",
        reason: "regression inside allowed domain",
      },
    ]);
    expect(multiEval.verdict).toBe("FAIL");
    expect(multiEval.allowedChangesDetected).toHaveLength(2);
    expect(multiEval.violations).toHaveLength(2);
    expect(multiEval.violations[1]).toContain("Protected behavior regression");

    // Protected invariant violated
    const evalProtected = mgr.evaluateDiff(approved, [
      {
        id: "d1",
        domain: "DOM",
        key: "total-price",
        change: "CHANGED",
        verdict: "FAIL",
        reason: "changed",
      },
    ]);
    expect(evalProtected.verdict).toBe("FAIL");
    expect(evalProtected.violations[0]).toContain("protected invariant");

    // Unchanged skipped + allowed DOM change passes + unplanned DB change fails
    const evalMixed = mgr.evaluateDiff(approved, [
      {
        id: "d0",
        domain: "DOM",
        key: "unchanged",
        change: "UNCHANGED",
        verdict: "PASS",
        reason: "same",
      },
      {
        id: "d2",
        domain: "DOM",
        key: "btn-label",
        change: "CHANGED",
        verdict: "PASS",
        reason: "copy update",
      },
      {
        id: "d3",
        domain: "DB",
        key: "orders.total",
        change: "CHANGED",
        verdict: "PASS",
        reason: "unplanned",
      },
    ]);
    expect(evalMixed.verdict).toBe("FAIL");
    expect(evalMixed.allowedChangesDetected).toHaveLength(1);
    expect(evalMixed.violations[0]).toContain("Unplanned domain modification");

    // Revoke & disallow re-approval
    const revoked = mgr.revoke(approved, "bob", "rollback");
    expect(revoked.status).toBe("REVOKED");
    expect(() => mgr.approve(revoked, "bob", "retry")).toThrow(/REVOKED/);
  });

  it("checks BehaviourDiffEngine comparability mismatches and full diff counts", () => {
    const engine = new BehaviourDiffEngine();
    const base = {
      id: "snap-1",
      workflowId: "wf-1",
      fixtureHash: "f1",
      viewport: { width: 1280, height: 720 },
      locale: "en-US",
      observations: [
        { domain: "DOM" as const, key: "title", value: "Hello" },
        { domain: "API" as const, key: "status", value: 200 },
        { domain: "DB" as const, key: "row", value: { count: 1 } },
      ],
    };

    const wfIncomp = engine.diff(base, { ...base, workflowId: "wf-2" });
    expect(wfIncomp.summary.incomparable).toBe(1);
    expect(wfIncomp.incomparableReason).toContain("Workflow mismatch");
    expect(wfIncomp.items[0]).toMatchObject({
      domain: "DOM",
      key: "snapshot-comparability",
      change: "INCOMPARABLE",
      verdict: "UNVERIFIED",
    });
    expect(wfIncomp.items[0]!.id.startsWith("diff-")).toBe(true);
    expect(wfIncomp.items[0]!.previousValue).toMatchObject({
      workflowId: "wf-1",
    });
    expect(wfIncomp.items[0]!.currentValue).toMatchObject({
      workflowId: "wf-2",
    });
    expect(engine.diff(base, { ...base, fixtureHash: "f2" }).comparable).toBe(
      false,
    );
    expect(
      engine.diff(base, { ...base, viewport: { width: 800, height: 720 } })
        .comparable,
    ).toBe(false);
    expect(
      engine.diff(base, { ...base, viewport: { width: 1280, height: 600 } })
        .comparable,
    ).toBe(false);
    expect(engine.diff(base, { ...base, locale: "de-DE" }).comparable).toBe(
      false,
    );
    expect(
      engine.diff(
        {
          ...base,
          fixtureHash: undefined,
          viewport: undefined,
          locale: undefined,
        },
        base,
      ).comparable,
    ).toBe(true);
    expect(engine.diff(base, { ...base, locale: "de-DE" }).comparable).toBe(
      false,
    );

    const diffRes = engine.diff(base, {
      ...base,
      id: "snap-2",
      observations: [
        { domain: "DOM", key: "title", value: "Hello" },
        { domain: "API", key: "status", value: 500 },
        { domain: "UI", key: "badge", value: "new" },
      ],
    });
    expect(diffRes.comparable).toBe(true);
    expect(diffRes.summary).toEqual({
      total: 4,
      unchanged: 1,
      changed: 1,
      added: 1,
      removed: 1,
      incomparable: 0,
      passed: 2,
      failed: 2,
    });
  });

  it("enforces SafeZip CRC, quota, traversal, duplicate, symlink, and header guards", () => {
    const packed = SafeZip.pack([
      { name: "a.txt", data: Buffer.from("hello world") },
      { name: "sub/b.txt", data: Buffer.from("featurelens") },
    ]);
    const unpacked = SafeZip.unpack(packed);
    expect(unpacked.map((e) => e.name)).toEqual(["a.txt", "sub/b.txt"]);
    expect(unpacked[0]!.data.toString("utf8")).toBe("hello world");

    // Quota exceeded
    expect(() => SafeZip.unpack(packed, { maxTotalBytes: 5 })).toThrow(
      /exceeded safety limit/i,
    );

    // Deflated (method 8) entry roundtrip + CRC tampering (valid EOCD + CD + LFH)
    const buildSingleEntryZip = (
      name: string,
      method: number,
      comp: Buffer,
      uncompLen: number,
      crcVal: number,
      flags = 0,
    ) => {
      const nBuf = Buffer.from(name, "utf8");
      const lfh = Buffer.alloc(30 + nBuf.length + comp.length);
      lfh.writeUInt32LE(0x04034b50, 0);
      lfh.writeUInt16LE(flags, 6);
      lfh.writeUInt16LE(method, 8);
      lfh.writeUInt32LE(crcVal >>> 0, 14);
      lfh.writeUInt32LE(comp.length, 18);
      lfh.writeUInt32LE(uncompLen, 22);
      lfh.writeUInt16LE(nBuf.length, 26);
      nBuf.copy(lfh, 30);
      comp.copy(lfh, 30 + nBuf.length);

      const cd = Buffer.alloc(46 + nBuf.length);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(flags, 8);
      cd.writeUInt16LE(method, 10);
      cd.writeUInt32LE(crcVal >>> 0, 16);
      cd.writeUInt32LE(comp.length, 20);
      cd.writeUInt32LE(uncompLen, 24);
      cd.writeUInt16LE(nBuf.length, 28);
      nBuf.copy(cd, 46);

      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(1, 8);
      eocd.writeUInt16LE(1, 10);
      eocd.writeUInt32LE(cd.length, 12);
      eocd.writeUInt32LE(lfh.length, 16);
      return Buffer.concat([lfh, cd, eocd]);
    };

    const payload = Buffer.from("compressible data ".repeat(20));
    const compressed = zlib.deflateRawSync(payload);
    const badCrcZip = buildSingleEntryZip(
      "c.txt",
      8,
      compressed,
      payload.length,
      0xdeadbeef,
    );
    expect(() => SafeZip.unpack(badCrcZip)).toThrow(/CRC-32 checksum mismatch/);

    // Truncated / corrupt / unsupported method / streaming flag
    expect(() => SafeZip.unpack(Buffer.from([1, 2, 3, 4]))).toThrow(
      /Corrupt ZIP/,
    );
    const badMethod = buildSingleEntryZip(
      "c.txt",
      99,
      compressed,
      payload.length,
      0xdeadbeef,
    );
    expect(() => SafeZip.unpack(badMethod)).toThrow(/Unsupported compression/);

    const badFlags = buildSingleEntryZip(
      "c.txt",
      8,
      compressed,
      payload.length,
      0xdeadbeef,
      0x08,
    );
    expect(() => SafeZip.unpack(badFlags)).toThrow(/Streaming data-descriptor/);

    // Traversal in entry name
    const travPacked = SafeZip.pack([
      { name: "ok.txt", data: Buffer.from("x") },
    ]);
    const travBuf = Buffer.from(travPacked);
    const idx = travBuf.indexOf("ok.txt");
    const lastIdx = travBuf.lastIndexOf("ok.txt");
    Buffer.from("../bad").copy(travBuf, idx);
    Buffer.from("../bad").copy(travBuf, lastIdx);
    expect(() => SafeZip.unpack(travBuf)).toThrow(/path traversal/i);

    // Symlink external attr in central directory
    const cdIdx = travPacked.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    const symBuf = Buffer.from(travPacked);
    symBuf.writeUInt32LE((0o120777 << 16) >>> 0, cdIdx + 38);
    expect(() => SafeZip.unpack(symBuf)).toThrow(/Symlink entry forbidden/);
  });

  it("enforces EvidencePassportManager file presence, byteSize, duplicates, and schemaVersion", () => {
    const evPath = path.join(tmpDir, "evidence.json");
    const evBytes = Buffer.from(JSON.stringify({ ok: true }));
    fs.writeFileSync(evPath, evBytes);
    const mgr = new EvidencePassportManager();
    const realSha = require("node:crypto")
      .createHash("sha256")
      .update(evBytes)
      .digest("hex");
    const validPassport = mgr.createPassport(
      {
        schemaVersion: 1,
        projectId: "p1",
        sourceCommit: "abc123",
        treeFingerprint: "tree123",
        runId: "r1",
        status: "PASS",
        verifierDigest: "dig1",
        assertionResults: [
          { workflowId: "w1", assertionId: "a1", passed: true },
        ],
        evidenceManifest: [
          {
            relativePath: "evidence.json",
            sha256: realSha,
            byteSize: evBytes.length,
          },
        ],
      },
      { hmacSecret: "my-hmac-secret" },
    );

    expect(
      mgr.verifyPassport(validPassport, tmpDir, {
        hmacSecret: "my-hmac-secret",
      }).valid,
    ).toBe(true);
    const wrongHmac = mgr.verifyPassport(validPassport, tmpDir, {
      hmacSecret: "wrong-secret",
    });
    expect(wrongHmac.valid).toBe(false);
    expect(wrongHmac.errors.join("\n")).toContain("HMAC signature mismatch");

    const shortHmac = mgr.verifyPassport(
      { ...validPassport, signature: "abc" },
      tmpDir,
      { hmacSecret: "my-hmac-secret" },
    );
    expect(shortHmac.valid).toBe(false);
    expect(shortHmac.errors.join("\n")).toContain("HMAC signature mismatch");

    const missingHmac = mgr.verifyPassport(
      { ...validPassport, signature: undefined },
      tmpDir,
      { hmacSecret: "my-hmac-secret" },
    );
    expect(missingHmac.valid).toBe(false);
    expect(missingHmac.errors.join("\n")).toContain(
      "missing expected HMAC attestation signature",
    );

    const missingSha = mgr.verifyPassport(
      { ...validPassport, sha256: "" },
      tmpDir,
    );
    expect(missingSha.valid).toBe(false);
    expect(missingSha.manifestFilesChecked).toBe(0);
    expect(missingSha.manifestFilesVerified).toBe(false);
    expect(missingSha.errors[0]).toContain("missing required SHA-256");

    expect(
      mgr.verifyPassport({ ...validPassport, schemaVersion: 99 as any }, tmpDir)
        .valid,
    ).toBe(false);

    const dupManifest = mgr.verifyPassport(
      {
        ...validPassport,
        evidenceManifest: [
          {
            relativePath: "sub\\evidence.json",
            sha256: realSha,
            byteSize: evBytes.length,
          },
          {
            relativePath: "sub/evidence.json",
            sha256: realSha,
            byteSize: evBytes.length,
          },
        ],
      },
      tmpDir,
    );
    expect(dupManifest.valid).toBe(false);
    expect(dupManifest.errors.join("\n")).toContain(
      "Duplicate manifest path entry",
    );

    const badMeta = mgr.verifyPassport(
      {
        ...validPassport,
        evidenceManifest: [
          {
            relativePath: "evidence.json",
            sha256: "not-hex",
            byteSize: -1,
          },
        ],
      },
      tmpDir,
    );
    expect(badMeta.valid).toBe(false);
    expect(badMeta.errors.join("\n")).toContain("Invalid byteSize");
    expect(badMeta.errors.join("\n")).toContain("Invalid SHA-256 format");
    fs.writeFileSync(evPath, JSON.stringify({ ok: false, extra: "123" }));
    const tamperedEv = mgr.verifyPassport(validPassport, tmpDir);
    expect(tamperedEv.valid).toBe(false);
    expect(tamperedEv.errors.join("\n")).toMatch(/mismatch/i);

    // Missing evidenceBaseDir when requireManifestFiles is enabled + non-empty manifest
    const missingBaseRes = mgr.verifyPassport(validPassport, undefined, {
      requireManifestFiles: true,
    });
    expect(missingBaseRes.valid).toBe(false);
    expect(missingBaseRes.errors.join("\n")).toMatch(
      /Evidence base directory is required/,
    );

    // Traversal path + missing file on disk inside manifest
    const travPassport = mgr.createPassport({
      schemaVersion: 1,
      projectId: "p1",
      sourceCommit: "abc123",
      treeFingerprint: "tree123",
      runId: "r1",
      status: "PASS",
      verifierDigest: "dig1",
      assertionResults: [],
      evidenceManifest: [
        { relativePath: "../escape.json", sha256: realSha, byteSize: 5 },
        { relativePath: "does-not-exist.json", sha256: realSha, byteSize: 5 },
      ],
    });
    const travRes = mgr.verifyPassport(travPassport, tmpDir);
    expect(travRes.valid).toBe(false);
    expect(travRes.errors.join("\n")).toMatch(/Security violation/);
    expect(travRes.errors.join("\n")).toMatch(/Evidence file missing/);
  });

  it("covers classifyImpact GLOBAL, UNKNOWN (dynamic/incomplete/empty), DIRECT (rename), INDIRECT, and summary counts", async () => {
    const { classifyImpact, StaticDependencyGraph } =
      await import("@featurelens/impact");
    const makeWf = (id: string) => ({
      id,
      featureId: "f1",
      name: id,
      route: "/" + id,
      fixture: {
        id: "fx",
        locale: "en",
        viewport: { width: 1280, height: 720 },
      },
      steps: [],
    });
    const workflows = [
      makeWf("wf-direct"),
      makeWf("wf-indirect"),
      makeWf("wf-unknown-empty"),
      makeWf("wf-unknown-dyn"),
      makeWf("wf-clean"),
    ] as any[];

    const graph = new StaticDependencyGraph(tmpDir);
    fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "src/leaf.ts"), "export const x = 1;");
    fs.writeFileSync(
      path.join(tmpDir, "src/parent.ts"),
      "import { x } from './leaf'; export default x;",
    );
    fs.writeFileSync(
      path.join(tmpDir, "src/dyn.ts"),
      "export async function load(p: string) { return import(p); }",
    );
    fs.writeFileSync(
      path.join(tmpDir, "src/dyn-caller.ts"),
      "import { load } from './dyn'; export { load };",
    );
    graph.addFile("src/leaf.ts");
    graph.addFile("src/parent.ts");
    graph.addFile("src/dyn.ts");
    graph.addFile("src/dyn-caller.ts");

    const evidenceMaps = new Map<string, any>([
      ["wf-direct", { observedFiles: ["src/old-name.ts"], incomplete: false }],
      ["wf-indirect", { observedFiles: ["src/parent.ts"], incomplete: false }],
      [
        "wf-unknown-empty",
        { observedFiles: [], incomplete: true, incompleteReason: "No trace" },
      ],
      [
        "wf-unknown-dyn",
        { observedFiles: ["src/dyn-caller.ts"], incomplete: false },
      ],
      ["wf-clean", { observedFiles: ["src/unrelated.ts"], incomplete: false }],
    ]);

    const res = classifyImpact({
      changedFiles: [
        {
          path: "src/new-name.ts",
          oldPath: "src/old-name.ts",
          status: "renamed",
        } as any,
        { path: "src/leaf.ts", status: "modified" } as any,
        { path: "src/dyn.ts", status: "modified" } as any,
      ],
      workflows,
      evidenceMaps,
      staticGraph: graph,
    });

    expect(res.isAllFallback).toBe(false);
    expect(res.summary).toEqual({
      totalWorkflows: 5,
      selectedCount: 4,
      directCount: 1,
      indirectCount: 1,
      globalCount: 0,
      unknownCount: 2,
      noImpactCount: 1,
    });
    expect(
      res.evaluations.find((e) => e.workflow.id === "wf-direct")?.matchedFiles,
    ).toEqual(["src/new-name.ts"]);
    expect(
      res.evaluations.find((e) => e.workflow.id === "wf-unknown-dyn")?.reason,
    ).toContain("dynamic import");

    const globalRes = classifyImpact({
      changedFiles: [{ path: "package.json", status: "modified" } as any],
      workflows,
      evidenceMaps,
      staticGraph: graph,
    });
    expect(globalRes.isAllFallback).toBe(true);
    expect(globalRes.fallbackReason).toContain("package.json");
    expect(globalRes.summary.globalCount).toBe(5);
    expect(globalRes.summary.selectedCount).toBe(5);
  });

  it("covers SafeZip deflate roundtrip, truncated headers/payloads, duplicate entries, and length mismatches", () => {
    // 1. Valid deflate (method 8) roundtrip with real CRC32
    const payload = Buffer.from("featurelens deflate payload ".repeat(10));
    const compressed = zlib.deflateRawSync(payload);
    // Use SafeZip.pack on uncompressed to get CRC32 indirectly or compute CRC32 table
    let crc = 0xffffffff;
    for (const b of payload) {
      crc ^= b;
      for (let k = 0; k < 8; k++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    crc = (crc ^ 0xffffffff) >>> 0;

    const makeZipEntries = (
      specs: Array<{
        name: string;
        method: number;
        comp: Buffer;
        uncompLen: number;
        crcVal: number;
      }>,
    ) => {
      const lfhChunks: Buffer[] = [];
      const cdChunks: Buffer[] = [];
      let offset = 0;
      for (const s of specs) {
        const nBuf = Buffer.from(s.name, "utf8");
        const lfh = Buffer.alloc(30 + nBuf.length + s.comp.length);
        lfh.writeUInt32LE(0x04034b50, 0);
        lfh.writeUInt16LE(s.method, 8);
        lfh.writeUInt32LE(s.crcVal >>> 0, 14);
        lfh.writeUInt32LE(s.comp.length, 18);
        lfh.writeUInt32LE(s.uncompLen, 22);
        lfh.writeUInt16LE(nBuf.length, 26);
        nBuf.copy(lfh, 30);
        s.comp.copy(lfh, 30 + nBuf.length);
        lfhChunks.push(lfh);

        const cd = Buffer.alloc(46 + nBuf.length);
        cd.writeUInt32LE(0x02014b50, 0);
        cd.writeUInt16LE(s.method, 10);
        cd.writeUInt32LE(s.crcVal >>> 0, 16);
        cd.writeUInt32LE(s.comp.length, 20);
        cd.writeUInt32LE(s.uncompLen, 24);
        cd.writeUInt16LE(nBuf.length, 28);
        cd.writeUInt32LE(offset, 42);
        nBuf.copy(cd, 46);
        cdChunks.push(cd);

        offset += lfh.length;
      }
      const cdBuf = Buffer.concat(cdChunks);
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(specs.length, 8);
      eocd.writeUInt16LE(specs.length, 10);
      eocd.writeUInt32LE(cdBuf.length, 12);
      eocd.writeUInt32LE(offset, 16);
      return Buffer.concat([...lfhChunks, cdBuf, eocd]);
    };
    const makeLocal = (
      name: string,
      method: number,
      comp: Buffer,
      uncompLen: number,
      crcVal: number,
    ) => makeZipEntries([{ name, method, comp, uncompLen, crcVal }]);

    const validDeflate = makeLocal("d.txt", 8, compressed, payload.length, crc);
    const out = SafeZip.unpack(validDeflate);
    expect(out[0]!.data.equals(payload)).toBe(true);

    // 2. Deflate bomb exceeding maxOutputLength
    expect(() =>
      SafeZip.unpack(validDeflate, { maxTotalBytes: payload.length }),
    ).not.toThrow();
    expect(() =>
      SafeZip.unpack(makeLocal("bomb.txt", 8, compressed, 10, crc), {
        maxTotalBytes: 20,
      }),
    ).toThrow(/Failed to inflate ZIP entry/i);

    // 3. Uncompressed length mismatch
    expect(() =>
      SafeZip.unpack(
        makeLocal("len.txt", 8, compressed, payload.length + 5, crc),
      ),
    ).toThrow(/uncompressed length mismatch/i);

    // 4. Truncated local header & truncated payload (with valid CD/EOCD pointing into truncated LFH region)
    const buildTruncZip = (lfhPrefix: Buffer, entryName = "x.txt") => {
      const nBuf = Buffer.from(entryName, "utf8");
      const cd = Buffer.alloc(46 + nBuf.length);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(nBuf.length, 28);
      nBuf.copy(cd, 46);
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(1, 8);
      eocd.writeUInt16LE(1, 10);
      eocd.writeUInt32LE(cd.length, 12);
      eocd.writeUInt32LE(lfhPrefix.length, 16);
      return Buffer.concat([lfhPrefix, cd, eocd]);
    };
    const truncHdr = Buffer.alloc(10);
    truncHdr.writeUInt32LE(0x04034b50, 0);
    expect(() => SafeZip.unpack(buildTruncZip(truncHdr))).toThrow(
      /Truncated ZIP local file header/,
    );

    const truncPayload = Buffer.alloc(30);
    truncPayload.writeUInt32LE(0x04034b50, 0);
    truncPayload.writeUInt16LE(50, 26);
    expect(() => SafeZip.unpack(buildTruncZip(truncPayload))).toThrow(
      /Truncated ZIP entry payload/,
    );

    // 5. Duplicate entry
    const one = SafeZip.pack([{ name: "dup.txt", data: Buffer.from("a") }]);
    const dupSpec = {
      name: "dup.txt",
      method: 0,
      comp: Buffer.from("a"),
      uncompLen: 1,
      crcVal: 0xe8b7be43,
    };
    expect(() => SafeZip.unpack(makeZipEntries([dupSpec, dupSpec]))).toThrow(
      /Duplicate entry in ZIP archive/,
    );
    // Quota exact boundary: 11 + 11 = 22 bytes passes, 21 bytes throws
    const twoPacked = SafeZip.pack([
      { name: "one.txt", data: Buffer.from("12345678901") },
      { name: "two.txt", data: Buffer.from("abcdefghijk") },
    ]);
    expect(SafeZip.unpack(twoPacked, { maxTotalBytes: 22 })).toHaveLength(2);
    expect(() => SafeZip.unpack(twoPacked, { maxTotalBytes: 21 })).toThrow(
      /exceeded safety limit/,
    );
    // Leading slash stripped on pack + absolute/null-byte entry names rejected on unpack
    const slashPacked = SafeZip.pack([
      { name: "/leading/slash.txt", data: Buffer.from("hi") },
    ]);
    expect(SafeZip.unpack(slashPacked)[0]!.name).toBe("leading/slash.txt");

    expect(() =>
      SafeZip.unpack(makeLocal("C:/abs.txt", 0, Buffer.from("x"), 1, 0)),
    ).toThrow(/path traversal/i);
    expect(() =>
      SafeZip.unpack(makeLocal("/abs.txt", 0, Buffer.from("x"), 1, 0)),
    ).toThrow(/path traversal/i);
    expect(() =>
      SafeZip.unpack(makeLocal("a\0b.txt", 0, Buffer.from("x"), 1, 0)),
    ).toThrow(/path traversal/i);

    expect(SafeZip.unpack(one)).toHaveLength(1);
  });

  it("kills P1-8 redaction, P2-1 passport Ed25519/file, and P0-5 SafeZip header/CRC/comment mutants", () => {
    const cryptoNode = crypto;
    const zlibNode = zlib;

    // --- 1. redaction.ts survivors ---
    // Multiple unanchored secrets in one string + exact length boundaries
    expect(redactObject("Bearer tok_1+=/~.- and bearer tok2")).toBe(
      "[REDACTED] and [REDACTED]",
    );
    expect(redactObject("abearer keepme")).toBe("abearer keepme");
    expect(redactObject("eyabcdefgh.eypayload.sig_1-2")).toBe("[REDACTED]");
    expect(redactObject("eyabcdefgh.eypayload")).toBe("[REDACTED]");
    expect(redactObject("eyabcdefg.eypayload")).toBe("eyabcdefg.eypayload"); // 7 chars < 8
    expect(
      redactObject(
        "sk-1234 ghp_abc1 gho_xyz2 AKIA12345678 ASIA87654321 xoxb-999",
      ),
    ).toBe("[REDACTED] [REDACTED] [REDACTED] [REDACTED] [REDACTED] [REDACTED]");
    expect(redactObject("sk-123 keep")).toBe("sk-123 keep"); // 3 chars < 4

    const hdrs = redactHeaders({
      Authorization: "Bearer supersecret",
      "X-Csrf-Token": "csrf-val",
      "X-Missing": undefined,
      "X-Trace-List": ["Bearer a1", "clean"],
      "X-Plain": "Bearer b2 ok",
    });
    expect("X-Missing" in hdrs).toBe(false);
    expect(hdrs.Authorization).toBe("[REDACTED]");
    expect(hdrs["X-Csrf-Token"]).toBe("[REDACTED]");
    expect(hdrs["X-Trace-List"]).toEqual(["[REDACTED]", "clean"]);
    expect(hdrs["X-Plain"]).toBe("[REDACTED] ok");

    expect(sanitizeUrl("http://alice:pw@[::bad/path?k=v#frag")).toBe(
      "http://[::bad/path",
    );
    expect(redactObject(42)).toBe(42);
    expect(redactObject(true)).toBe(true);
    expect(redactObject(null)).toBeNull();
    const d = new Date("2026-01-02T03:04:05.000Z");
    expect(redactObject(d)).toBe("2026-01-02T03:04:05.000Z");
    expect(redactObject(/abc/i)).toBe("/abc/i");
    expect(redactObject(new Error("sk-secret1234"))).toEqual({
      name: "Error",
      message: "[REDACTED]",
    });
    expect(redactObject(new Set(["Bearer tokA", "plain"]))).toEqual([
      "[REDACTED]",
      "plain",
    ]);
    const cyc: any = { safe: "ok" };
    cyc.self = cyc;
    expect(redactObject(cyc)).toEqual({ safe: "ok", self: "[Circular]" });
    const sharedDag = { v: "clean" };
    expect(redactObject([sharedDag, sharedDag])).toEqual([
      { v: "clean" },
      { v: "clean" },
    ]);
    expect(redactObject({ a: { b: { c: 1 } } }, 1)).toEqual({
      a: "[REDACTED]",
    });

    // --- 2. passport.ts Ed25519 + lstat/size/empty-manifest survivors ---
    const kp1 = cryptoNode.generateKeyPairSync("ed25519", {
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    const kp2 = cryptoNode.generateKeyPairSync("ed25519", {
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

    const mgr = new EvidencePassportManager();
    const evDir = path.join(tmpDir, "ev");
    fs.mkdirSync(evDir, { recursive: true });
    const evFile = path.join(evDir, "trace.json");
    const evBytes = Buffer.from('{"step":1}');
    fs.writeFileSync(evFile, evBytes);
    const evSha = cryptoNode.createHash("sha256").update(evBytes).digest("hex");

    const basePayload = {
      schemaVersion: 1 as const,
      projectId: "proj-mut",
      sourceCommit: "abc",
      treeFingerprint: "abc",
      runId: "run-1",
      status: "PASSED" as const,
      verifierDigest: "0".repeat(64),
      assertionResults: [],
      evidenceManifest: [
        { relativePath: "trace.json", sha256: evSha, byteSize: evBytes.length },
      ],
    };

    const signedEd = mgr.createPassport(basePayload, {
      ed25519PrivateKeyPem: kp1.privateKey,
      ed25519PublicKeyPem: kp1.publicKey,
      kid: "k-ed-1",
    });
    expect(signedEd.alg).toBe("ed25519");
    expect(signedEd.kid).toBe("k-ed-1");
    expect(signedEd.publicKeyPem).toBe(kp1.publicKey);
    expect(signedEd.signature).toBeTruthy();

    const okEd = mgr.verifyPassport(signedEd, evDir, {
      ed25519PublicKeyPem: kp1.publicKey,
    });
    expect(okEd.valid).toBe(true);
    expect(okEd.manifestFilesChecked).toBe(1);
    expect(okEd.manifestFilesVerified).toBe(true);

    // Signed Ed25519 verified WITHOUT public key must FAIL
    const noPubRes = mgr.verifyPassport(signedEd, evDir);
    expect(noPubRes.valid).toBe(false);
    expect(noPubRes.errors.join(" ")).toMatch(/public key/i);

    // Wrong Ed25519 public key -> UNTRUSTED
    const wrongPubRes = mgr.verifyPassport(signedEd, evDir, {
      ed25519PublicKeyPem: kp2.publicKey,
    });
    expect(wrongPubRes.valid).toBe(false);
    expect(wrongPubRes.errors.join(" ")).toMatch(/signature mismatch/i);

    // Invalid PEM / malformed key -> caught safely
    const badPemRes = mgr.verifyPassport(signedEd, evDir, {
      ed25519PublicKeyPem: "not-a-valid-pem",
    });
    expect(badPemRes.valid).toBe(false);

    // Missing signature when alg is ed25519 or key provided
    const missingSig = { ...signedEd, signature: undefined };
    expect(
      mgr.verifyPassport(missingSig, evDir, {
        ed25519PublicKeyPem: kp1.publicKey,
      }).valid,
    ).toBe(false);

    // HMAC signing + verification paths
    const signedHmac = mgr.createPassport(basePayload, {
      hmacSecret: "sec-123",
      kid: "k-hmac",
    });
    expect(signedHmac.alg).toBe("hmac-sha256");
    expect(signedHmac.kid).toBe("k-hmac");
    expect(
      mgr.verifyPassport(signedHmac, evDir, { hmacSecret: "sec-123" }).valid,
    ).toBe(true);
    expect(
      mgr.verifyPassport(signedHmac, evDir, { hmacSecret: "wrong-sec" }).valid,
    ).toBe(false);

    // Manifest file checks: requireManifestFiles without dir (non-empty vs empty)
    expect(
      mgr.verifyPassport(signedEd, undefined, {
        ed25519PublicKeyPem: kp1.publicKey,
        requireManifestFiles: true,
      }).valid,
    ).toBe(false);
    const emptyPassport = mgr.createPassport({
      ...basePayload,
      evidenceManifest: [],
    });
    expect(
      mgr.verifyPassport(emptyPassport, undefined, {
        requireManifestFiles: true,
      }).valid,
    ).toBe(true);

    // Directory instead of regular file
    fs.mkdirSync(path.join(evDir, "subdir"), { recursive: true });
    const dirPass = mgr.createPassport({
      ...basePayload,
      evidenceManifest: [
        { relativePath: "subdir", sha256: evSha, byteSize: 0 },
      ],
    });
    const dirRes = mgr.verifyPassport(dirPass, evDir);
    expect(dirRes.valid).toBe(false);
    expect(dirRes.errors.join(" ")).toMatch(/regular file/i);

    // Byte size mismatch + missing file + SHA mismatch + invalid hex
    const wrongSizePass = mgr.createPassport({
      ...basePayload,
      evidenceManifest: [
        { relativePath: "trace.json", sha256: evSha, byteSize: 999 },
      ],
    });
    expect(mgr.verifyPassport(wrongSizePass, evDir).valid).toBe(false);

    const wrongShaPass = mgr.createPassport({
      ...basePayload,
      evidenceManifest: [
        {
          relativePath: "trace.json",
          sha256: "f".repeat(64),
          byteSize: evBytes.length,
        },
      ],
    });
    expect(mgr.verifyPassport(wrongShaPass, evDir).valid).toBe(false);

    const missingFilePass = mgr.createPassport({
      ...basePayload,
      evidenceManifest: [
        { relativePath: "nope.json", sha256: evSha, byteSize: 5 },
      ],
    });
    expect(mgr.verifyPassport(missingFilePass, evDir).valid).toBe(false);

    // --- 3. zip-util.ts exact CRC-32 vector + CD/LFH/EOCD extra/comment/method/flag tests ---
    // IEEE 802.3 CRC-32 standard check vector ("123456789" === 0xcbf43926)
    expect(SafeZip.crc32(Buffer.from("123456789", "utf8"))).toBe(0xcbf43926);

    // Pack strips multiple leading slashes and normalizes backslashes, rejects dup normalized paths
    const multiSlash = SafeZip.pack([
      { name: "///dir\\sub\\f.txt", data: Buffer.from("hello") },
    ]);
    expect(SafeZip.unpack(multiSlash)[0]!.name).toBe("dir/sub/f.txt");
    expect(() =>
      SafeZip.pack([
        { name: "a\\b.txt", data: Buffer.from("1") },
        { name: "/a/b.txt", data: Buffer.from("2") },
      ]),
    ).toThrow(/Duplicate archive entry/i);

    // Exact 22-byte empty ZIP vs 21-byte truncated buffer
    const emptyZip = SafeZip.pack([]);
    expect(emptyZip.length).toBe(22);
    expect(SafeZip.unpack(emptyZip)).toEqual([]);
    expect(() => SafeZip.unpack(emptyZip.subarray(0, 21))).toThrow(/EOCD/i);

    // Build custom valid 2-entry ZIP with EOCD comment, CD extra+comment, LFH extra, and stored method=0
    const buildCustomZip = (opts: {
      eocdComment?: Buffer;
      cdExtra?: Buffer;
      cdComment?: Buffer;
      lfhExtra?: Buffer;
      method?: number;
      cdFlags?: number;
      lfhFlags?: number;
      cdCrcOverride?: number;
      lfhCrcOverride?: number;
      cdCompOverride?: number;
      cdUncompOverride?: number;
      extAttrs?: number;
      badCdSig?: boolean;
      badLfhSig?: boolean;
      cdSizeDelta?: number;
    }) => {
      const payload1 = Buffer.from("alpha-payload");
      const payload2 = Buffer.from("beta-payload");
      const m = opts.method ?? 0;
      const d1 = m === 8 ? zlibNode.deflateRawSync(payload1) : payload1;
      const d2 = m === 8 ? zlibNode.deflateRawSync(payload2) : payload2;
      const c1 = SafeZip.crc32(payload1);
      const c2 = SafeZip.crc32(payload2);
      const lfhEx = opts.lfhExtra ?? Buffer.alloc(0);
      const cdEx = opts.cdExtra ?? Buffer.alloc(0);
      const cdCom = opts.cdComment ?? Buffer.alloc(0);
      const eocdCom = opts.eocdComment ?? Buffer.alloc(0);

      const mkRecord = (
        nameStr: string,
        raw: Buffer,
        comp: Buffer,
        crcVal: number,
        off: number,
        isFirst: boolean,
      ) => {
        const nb = Buffer.from(nameStr, "utf8");
        const lfh = Buffer.alloc(30);
        lfh.writeUInt32LE(
          isFirst && opts.badLfhSig ? 0xdeadbeef : 0x04034b50,
          0,
        );
        lfh.writeUInt16LE(20, 4);
        lfh.writeUInt16LE(opts.lfhFlags ?? 0, 6);
        lfh.writeUInt16LE(m, 8);
        lfh.writeUInt32LE(
          isFirst && opts.lfhCrcOverride !== undefined
            ? opts.lfhCrcOverride
            : crcVal,
          14,
        );
        lfh.writeUInt32LE(comp.length, 18);
        lfh.writeUInt32LE(raw.length, 22);
        lfh.writeUInt16LE(nb.length, 26);
        lfh.writeUInt16LE(lfhEx.length, 28);
        const lRec = Buffer.concat([lfh, nb, lfhEx, comp]);

        const cd = Buffer.alloc(46);
        cd.writeUInt32LE(isFirst && opts.badCdSig ? 0xbad00001 : 0x02014b50, 0);
        cd.writeUInt16LE(20, 4);
        cd.writeUInt16LE(20, 6);
        cd.writeUInt16LE(opts.cdFlags ?? 0, 8);
        cd.writeUInt16LE(m, 10);
        cd.writeUInt32LE(
          isFirst && opts.cdCrcOverride !== undefined
            ? opts.cdCrcOverride
            : crcVal,
          16,
        );
        cd.writeUInt32LE(
          isFirst && opts.cdCompOverride !== undefined
            ? opts.cdCompOverride
            : comp.length,
          20,
        );
        cd.writeUInt32LE(
          isFirst && opts.cdUncompOverride !== undefined
            ? opts.cdUncompOverride
            : raw.length,
          24,
        );
        cd.writeUInt16LE(nb.length, 28);
        cd.writeUInt16LE(cdEx.length, 30);
        cd.writeUInt16LE(cdCom.length, 32);
        cd.writeUInt32LE(opts.extAttrs ?? 0, 38);
        cd.writeUInt32LE(off, 42);
        return { lRec, cRec: Buffer.concat([cd, nb, cdEx, cdCom]) };
      };

      const r1 = mkRecord("first.txt", payload1, d1, c1, 0, true);
      const r2 = mkRecord(
        "second.txt",
        payload2,
        d2,
        c2,
        r1.lRec.length,
        false,
      );
      const cdBuf = Buffer.concat([r1.cRec, r2.cRec]);
      const cdOff = r1.lRec.length + r2.lRec.length;
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(2, 8);
      eocd.writeUInt16LE(2, 10);
      eocd.writeUInt32LE(cdBuf.length + (opts.cdSizeDelta ?? 0), 12);
      eocd.writeUInt32LE(cdOff, 16);
      eocd.writeUInt16LE(eocdCom.length, 20);
      return Buffer.concat([r1.lRec, r2.lRec, cdBuf, eocd, eocdCom]);
    };

    // Valid custom ZIP with comments & extra fields on both LFH and CD + EOCD comment
    const customOk = buildCustomZip({
      eocdComment: Buffer.from("eocd-c"),
      cdExtra: Buffer.from("cdex"),
      cdComment: Buffer.from("cdcm"),
      lfhExtra: Buffer.from("lfhx"),
      method: 0,
    });
    const unpackedCustom = SafeZip.unpack(customOk, { maxEntries: 2 });
    expect(
      unpackedCustom.map((e) => [e.name, e.data.toString("utf8")]),
    ).toEqual([
      ["first.txt", "alpha-payload"],
      ["second.txt", "beta-payload"],
    ]);
    expect(() => SafeZip.unpack(customOk, { maxEntries: 1 })).toThrow(
      /maxEntries/i,
    );
    expect(() => SafeZip.unpack(buildCustomZip({ cdFlags: 0x08 }))).toThrow(
      /data-descriptor/i,
    );
    expect(() => SafeZip.unpack(buildCustomZip({ lfhFlags: 0x08 }))).toThrow(
      /data-descriptor/i,
    );
    expect(() =>
      SafeZip.unpack(buildCustomZip({ extAttrs: (0o120777 << 16) >>> 0 })),
    ).toThrow(/Symlink entry/i);
    expect(() => SafeZip.unpack(buildCustomZip({ badCdSig: true }))).toThrow(
      /central directory signature/i,
    );
    expect(() => SafeZip.unpack(buildCustomZip({ badLfhSig: true }))).toThrow(
      /local file header/i,
    );
    expect(() => SafeZip.unpack(buildCustomZip({ cdSizeDelta: 10 }))).toThrow(
      /central directory bounds/i,
    );
    expect(() => SafeZip.unpack(buildCustomZip({ method: 99 }))).toThrow(
      /Unsupported compression/i,
    );
    expect(() =>
      SafeZip.unpack(buildCustomZip({ cdCrcOverride: 0x12345678 })),
    ).toThrow(/metadata mismatch/i);
    expect(() =>
      SafeZip.unpack(
        buildCustomZip({
          cdCrcOverride: 0x12345678,
          lfhCrcOverride: 0x12345678,
        }),
      ),
    ).toThrow(/CRC-32 checksum mismatch/i);
    expect(() => SafeZip.unpack(buildCustomZip({ cdCompOverride: 1 }))).toThrow(
      /metadata mismatch/i,
    );
    expect(() =>
      SafeZip.unpack(buildCustomZip({ cdUncompOverride: 1 })),
    ).toThrow(/metadata mismatch/i);

    // --- 4. canonical.ts remaining survivors (BigInt, fn/symbol, Map, Set, Object sort UTF-16, empty sha256) ---
    expect(() => canonicalJsonStringify(123n)).toThrow(/BigInt/i);
    expect(() => canonicalJsonStringify(Number.NaN)).toThrow(/Non-finite/i);
    expect(() => canonicalJsonStringify(Number.POSITIVE_INFINITY)).toThrow(
      /Non-finite/i,
    );
    expect(canonicalJsonStringify(() => {})).toBe("null");
    expect(canonicalJsonStringify(Symbol("sym"))).toBe("null");
    expect(canonicalJsonStringify([undefined, () => {}, Symbol("s")])).toBe(
      "[null,null,null]",
    );
    expect(
      canonicalJsonStringify({
        z: 1,
        A: 2,
        a: 3,
        m: 4,
        skipFn: () => {},
        skipSym: Symbol("k"),
        skipUndef: undefined,
      }),
    ).toBe('{"A":2,"a":3,"m":4,"z":1}');

    const sortedMap = new Map<unknown, unknown>([
      ["b", 1],
      ["a", 2],
      ["skipU", undefined],
      ["skipFn", () => {}],
      ["skipSym", Symbol("s")],
      ["c", 3],
    ]);
    expect(canonicalJsonStringify(sortedMap)).toBe('{"a":2,"b":1,"c":3}');
    expect(canonicalJsonStringify(new Set(["z", "a", "m"]))).toBe(
      '["a","m","z"]',
    );
    expect(computeCanonicalHash({})).toBe(
      "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a",
    );

    // --- 5. zip-util.ts remaining survivors (65535 limit, UTF-8 names, truncated CD/LFH, polyglot name, raw header offsets, remainingQuota) ---
    expect(() => SafeZip.pack(new Array(65536) as any)).toThrow(/65535/i);
    const utfZip = SafeZip.pack([
      { name: "café/données.txt", data: Buffer.from("ü", "utf8") },
    ]);
    expect(SafeZip.unpack(utfZip)[0]!.name).toBe("café/données.txt");

    // Verify exact SafeZip.pack header byte offsets (LFH=30, CD, EOCD)
    const rawPack = SafeZip.pack([
      { name: "x.txt", data: Buffer.from("hello-zip") },
    ]);
    expect(rawPack.readUInt16LE(4)).toBe(20); // LFH version needed
    expect(rawPack.readUInt16LE(6)).toBe(0); // LFH flags
    expect(rawPack.readUInt16LE(8)).toBe(8); // LFH method
    expect(rawPack.readUInt16LE(10)).toBe(0); // LFH time
    expect(rawPack.readUInt16LE(12)).toBe(0); // LFH date
    expect(rawPack.readUInt16LE(28)).toBe(0); // LFH extra len
    const cdOffRaw = rawPack.readUInt32LE(rawPack.length - 6);
    expect(rawPack.readUInt16LE(cdOffRaw + 4)).toBe(20); // CD version made by
    expect(rawPack.readUInt16LE(cdOffRaw + 6)).toBe(20); // CD version needed
    expect(rawPack.readUInt16LE(cdOffRaw + 8)).toBe(0); // CD flags
    expect(rawPack.readUInt16LE(cdOffRaw + 10)).toBe(8); // CD method
    expect(rawPack.readUInt16LE(cdOffRaw + 12)).toBe(0); // CD time
    expect(rawPack.readUInt16LE(cdOffRaw + 14)).toBe(0); // CD date
    expect(rawPack.readUInt16LE(cdOffRaw + 30)).toBe(0); // CD extra len
    expect(rawPack.readUInt16LE(cdOffRaw + 32)).toBe(0); // CD comment len
    expect(rawPack.readUInt16LE(cdOffRaw + 34)).toBe(0); // CD disk start
    expect(rawPack.readUInt16LE(cdOffRaw + 36)).toBe(0); // CD internal attrs
    expect(rawPack.readUInt32LE(cdOffRaw + 38)).toBe(0); // CD external attrs
    const eocdRaw = rawPack.length - 22;
    expect(rawPack.readUInt16LE(eocdRaw + 4)).toBe(0); // EOCD disk num
    expect(rawPack.readUInt16LE(eocdRaw + 6)).toBe(0); // EOCD cd disk
    expect(rawPack.readUInt16LE(eocdRaw + 8)).toBe(1); // EOCD disk entries
    expect(rawPack.readUInt16LE(eocdRaw + 20)).toBe(0); // EOCD comment len

    // Missing EOCD on >=22 byte non-ZIP buffer
    expect(() => SafeZip.unpack(Buffer.alloc(32, 0xaa))).toThrow(
      /missing End of Central Directory/i,
    );

    // Regex & path-normalization boundaries in SafeZip.unpack (trailing "/" allowed, ":" not at index 1 allowed, "..\\evil.txt" rejected)
    expect(
      SafeZip.unpack(
        SafeZip.pack([{ name: "folder/", data: Buffer.alloc(0) }]),
      )[0]!.name,
    ).toBe("folder/");
    expect(
      SafeZip.unpack(
        SafeZip.pack([{ name: "dir/col:on.txt", data: Buffer.from("a") }]),
      )[0]!.name,
    ).toBe("dir/col:on.txt");
    const bsZip = Buffer.from(
      SafeZip.pack([{ name: "xx/evil.txt", data: Buffer.from("a") }]),
    );
    const bsCd = bsZip.readUInt32LE(bsZip.length - 6);
    bsZip.write("..\\", 30, "utf8");
    bsZip.write("..\\", bsCd + 46, "utf8");
    expect(() => SafeZip.unpack(bsZip)).toThrow(/traversal/i);

    // Multi-entry remainingQuota check: 10 + 10 = 20 > maxTotalBytes=15 fails on second entry (10 > 15-10)
    const two10 = SafeZip.pack([
      { name: "f1.txt", data: Buffer.from("0123456789") },
      { name: "f2.txt", data: Buffer.from("abcdefghij") },
    ]);
    expect(() => SafeZip.unpack(two10, { maxTotalBytes: 15 })).toThrow(
      /safety limit/i,
    );

    // Truncated CD header (cdSize=40 < 46), truncated CD entry (cdNameLen=99), polyglot LFH != CD name
    const base1 = SafeZip.pack([{ name: "same.txt", data: Buffer.from("hi") }]);
    const poly = Buffer.from(base1);
    const polyCd = poly.readUInt32LE(poly.length - 6);
    poly.write("diff.txt", 30, "utf8");
    expect(() => SafeZip.unpack(poly)).toThrow(/polyglot mismatch/i);

    const truncCdHdr = Buffer.from(base1);
    truncCdHdr.writeUInt32LE(40, truncCdHdr.length - 10); // cdSize = 40 < 46
    expect(() => SafeZip.unpack(truncCdHdr)).toThrow(
      /Truncated ZIP central directory header/i,
    );

    const truncCdEntry = Buffer.from(base1);
    truncCdEntry.writeUInt16LE(200, polyCd + 28); // cdNameLen = 200 exceeds cdSize
    expect(() => SafeZip.unpack(truncCdEntry)).toThrow(
      /Truncated ZIP central directory entry/i,
    );

    const truncPayload = Buffer.from(base1);
    truncPayload.writeUInt16LE(200, 26); // lfhNameLen = 200 pushes nameEnd past cdOffset
    expect(() => SafeZip.unpack(truncPayload)).toThrow(
      /Truncated ZIP entry payload/i,
    );
  });
});
