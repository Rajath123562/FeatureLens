import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { validateGateEvidenceBundle } from "../../scripts/verify-release.js";

function buildValidGates(): any[] {
  const gates: any[] = [];
  for (let i = 0; i <= 37; i++) {
    const id = `FL-${String(i).padStart(2, "0")}`;
    const subcases =
      id === "FL-04"
        ? ["A1", "A2", "A3"]
        : id === "FL-09"
          ? ["B3"]
          : id === "FL-13"
            ? ["B1", "B2"]
            : id === "FL-19"
              ? ["C1", "C2", "C3", "C4"]
              : id === "FL-20"
                ? ["Sec E"]
                : id === "FL-21"
                  ? ["Sec C", "Sec E"]
                  : id === "FL-24"
                    ? ["B1", "Sec E"]
                    : id === "FL-35"
                      ? ["Sec F"]
                      : undefined;
    gates.push({ id, title: id, status: "PASS", subcases, evidencePath: "ok" });
  }
  for (let i = 1; i <= 52; i++) {
    const id = `U-${String(i).padStart(2, "0")}`;
    gates.push({
      id,
      title: id,
      status: id === "U-52" ? "UNVERIFIED" : "PASS",
      evidencePath: "ok",
    });
  }
  for (let i = 1; i <= 20; i++) {
    const id = `G-${String(i).padStart(2, "0")}`;
    gates.push({ id, title: id, status: "PASS", evidencePath: "ok" });
  }
  return gates;
}

describe("Release Verifier Negative Enforcement (verify-release.ts)", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-vr-neg-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("accepts a complete valid 110-gate evidence bundle with matching checksums", () => {
    const logPath = path.join(tmpDir, "unit.log");
    fs.writeFileSync(logPath, "ok\n", "utf8");
    const sha = crypto
      .createHash("sha256")
      .update(fs.readFileSync(logPath))
      .digest("hex");

    const res = validateGateEvidenceBundle({
      gateResultsRaw: JSON.stringify({
        gitHead: "abc123",
        gates: buildValidGates(),
      }),
      checksumsRaw: JSON.stringify({ files: { "unit.log": { sha256: sha } } }),
      expectedCommit: "abc123",
      rootDir: tmpDir,
    });
    expect(res.valid).toBe(true);
    expect(res.checkedGates).toBe(110);
  });

  it("rejects malformed JSON, missing gates, duplicate gates, missing subcases, failed gates, stale commit, and wrong checksums", () => {
    expect(
      validateGateEvidenceBundle({ gateResultsRaw: "{bad json" }).valid,
    ).toBe(false);

    const missingGate = buildValidGates().filter((g) => g.id !== "FL-10");
    expect(
      validateGateEvidenceBundle({
        gateResultsRaw: JSON.stringify({ gates: missingGate }),
      }).valid,
    ).toBe(false);

    const dupGate = [...buildValidGates(), { id: "FL-00", status: "PASS" }];
    expect(
      validateGateEvidenceBundle({
        gateResultsRaw: JSON.stringify({ gates: dupGate }),
      }).valid,
    ).toBe(false);

    const missingSub = buildValidGates().map((g) =>
      g.id === "FL-21" ? { ...g, subcases: ["Sec C"] } : g,
    );
    expect(
      validateGateEvidenceBundle({
        gateResultsRaw: JSON.stringify({ gates: missingSub }),
      }).valid,
    ).toBe(false);

    const failedGate = buildValidGates().map((g) =>
      g.id === "G-05" ? { ...g, status: "FAIL" } : g,
    );
    expect(
      validateGateEvidenceBundle({
        gateResultsRaw: JSON.stringify({ gates: failedGate }),
      }).valid,
    ).toBe(false);

    expect(
      validateGateEvidenceBundle({
        gateResultsRaw: JSON.stringify({
          gitHead: "old",
          gates: buildValidGates(),
        }),
        expectedCommit: "new",
      }).valid,
    ).toBe(false);

    const logPath = path.join(tmpDir, "unit.log");
    fs.writeFileSync(logPath, "tampered", "utf8");
    const wrongChecksum = validateGateEvidenceBundle({
      gateResultsRaw: JSON.stringify({ gates: buildValidGates() }),
      checksumsRaw: JSON.stringify({
        files: { "unit.log": { sha256: "0".repeat(64) } },
      }),
      rootDir: tmpDir,
    });
    expect(wrongChecksum.valid).toBe(false);

    const missingLog = validateGateEvidenceBundle({
      gateResultsRaw: JSON.stringify({ gates: buildValidGates() }),
      checksumsRaw: JSON.stringify({
        files: { "missing.log": { sha256: "0".repeat(64) } },
      }),
      rootDir: tmpDir,
    });
    expect(missingLog.valid).toBe(false);
  });
});
