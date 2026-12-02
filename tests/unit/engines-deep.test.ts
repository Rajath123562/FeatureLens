import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  BugTimeMachine,
  RepairArena,
  validatePatchSecurity,
} from "@featurelens/impact";
import {
  VisualRegressionEngine,
  PerformanceRegressionEngine,
  AccessibilityRegressionEngine,
  FlakyTestAnalyzer,
  inspectSqliteSchema,
} from "@featurelens/replay";
import {
  EvidencePassportManager,
  PRFeatureReviewEngine,
  SecurityRegressionScanner,
} from "@featurelens/report";
import { DatabaseManager } from "@featurelens/storage";

function makeMinimalPng(
  width: number,
  height: number,
  fillByte: number,
): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4, "ascii");
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr[16] = 8;
  ihdr[17] = 2;
  const payload = Buffer.alloc(16, fillByte);
  return Buffer.concat([sig, ihdr, payload]);
}

describe("Engines Deep Coverage (Visual, Perf, A11y, Flaky, TimeMachine, Arena, Passport, PR)", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-engines-deep-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
  });

  it("evaluates VisualRegressionEngine, PerformanceRegressionEngine, A11y diff, FlakyTestAnalyzer, and inspectSqliteSchema", async () => {
    const vis = new VisualRegressionEngine();
    const img1 = path.join(tmpDir, "a.png");
    const img2 = path.join(tmpDir, "b.png");
    const imgBig = path.join(tmpDir, "c.png");
    fs.writeFileSync(img1, makeMinimalPng(100, 100, 1));
    fs.writeFileSync(img2, makeMinimalPng(100, 100, 99));
    fs.writeFileSync(imgBig, makeMinimalPng(200, 100, 1));

    expect(
      vis.compareScreenshots({ baselinePath: img1, candidatePath: img1 })
        .status,
    ).toBe("UNCHANGED");
    expect(
      vis.compareScreenshots({
        baselinePath: img1,
        candidatePath: img2,
        tolerancePct: 1,
      }).verdict,
    ).toBe("FAIL");
    expect(
      vis.compareScreenshots({ baselinePath: img1, candidatePath: imgBig })
        .status,
    ).toBe("INCOMPARABLE");
    expect(
      vis.compareScreenshots({
        baselinePath: path.join(tmpDir, "missing.png"),
        candidatePath: img1,
      }).status,
    ).toBe("INCOMPARABLE");

    const perf = new PerformanceRegressionEngine();
    expect(
      perf.compareTimings({
        baselineSamplesMs: [10, 12, 11],
        candidateSamplesMs: [10, 11, 12],
        baselineEnvHash: "a",
        candidateEnvHash: "b",
      }).status,
    ).toBe("INCOMPARABLE");
    expect(
      perf.compareTimings({
        baselineSamplesMs: [10, 10, 10],
        candidateSamplesMs: [50, 55, 60],
        maxDegradationPct: 20,
      }).status,
    ).toBe("FAIL");
    expect(
      perf.compareTimings({
        baselineSamplesMs: [10, 11, 12],
        candidateSamplesMs: [11, 12, 13],
      }).status,
    ).toBe("PASS");

    const a11y = new AccessibilityRegressionEngine();
    expect(
      a11y.diffViolations(
        [],
        [{ id: "color-contrast", impact: "serious", nodesCount: 1 }],
      ).verdict,
    ).toBe("FAIL");
    expect(
      a11y.diffViolations(
        [{ id: "color-contrast", impact: "serious", nodesCount: 1 }],
        [{ id: "color-contrast", impact: "serious", nodesCount: 1 }],
      ).verdict,
    ).toBe("PASS");

    const flaky = new FlakyTestAnalyzer();
    let count = 0;
    const flakyRes = await flaky.analyze("wf-1", 3, async () => {
      count++;
      return { outcome: count % 2 === 0 ? "PASS" : "FAIL" };
    });
    expect(flakyRes.classification).toBe("FLAKY");
    expect(flakyRes.releaseEligible).toBe(false);

    const sqlPath = path.join(tmpDir, "schema.sqlite");
    const db = new DatabaseManager({ path: sqlPath });
    db.exec(
      "CREATE TABLE orders (id INTEGER PRIMARY KEY, total REAL NOT NULL)",
    );
    db.close();
    const schema = inspectSqliteSchema(sqlPath);
    expect(schema.tables.some((t) => t.name === "orders")).toBe(true);
  });

  it("verifies EvidencePassport HMAC signatures, manifest file checksums, byteSize mismatch, and SecurityRegressionScanner", () => {
    const evDir = path.join(tmpDir, "ev");
    fs.mkdirSync(evDir, { recursive: true });
    const fBytes = Buffer.from('{"ok":true}', "utf8");
    fs.writeFileSync(path.join(evDir, "run.json"), fBytes);
    const fSha = crypto.createHash("sha256").update(fBytes).digest("hex");

    const mgr = new EvidencePassportManager();
    const pass = mgr.createPassport(
      {
        schemaVersion: 1,
        projectId: "p1",
        sourceCommit: "head1",
        treeFingerprint: "tree1",
        runId: "r1",
        status: "PASSED",
        verifierDigest: "vd",
        assertionResults: [],
        evidenceManifest: [
          {
            relativePath: "run.json",
            byteSize: fBytes.length,
            sha256: fSha,
            mime: "application/json",
          },
        ],
      },
      { hmacSecret: "top-secret-hmac" },
    );

    expect(
      mgr.verifyPassport(pass, evDir, { hmacSecret: "top-secret-hmac" }).valid,
    ).toBe(true);
    expect(
      mgr.verifyPassport(pass, evDir, { hmacSecret: "wrong-hmac" }).valid,
    ).toBe(false);
    expect(mgr.verifyPassport(pass, path.join(tmpDir, "nope")).valid).toBe(
      false,
    );

    fs.writeFileSync(path.join(evDir, "run.json"), '{"ok":false}');
    expect(mgr.verifyPassport(pass, evDir).valid).toBe(false);

    const scanner = new SecurityRegressionScanner();
    const findings = scanner.scanFiles([
      {
        filePath: "src/server.ts",
        previousContent: "router.post('/x', requireAuth, handler);",
        content:
          "router.post('/x', handler);\nconst h = dangerouslySetInnerHTML: x;\ndb.query(`SELECT * FROM u WHERE id=${id}`);",
      },
    ]);
    expect(findings.length).toBeGreaterThanOrEqual(2);
    const pr = new PRFeatureReviewEngine().generateReport({
      projectId: "p1",
      baseRef: "main",
      headRef: "feat",
      changedFiles: ["src/server.ts"],
      affectedFeatures: [
        {
          id: "f1",
          name: "Auth",
          riskLevel: "HIGH",
          status: "FAILED",
          reasons: ["changed"],
        },
      ],
      unverifiedEntries: [
        { kind: "ROUTE", name: "POST /x", filePath: "src/server.ts", line: 1 },
      ],
      contractsEvaluated: [
        {
          contractId: "c1",
          status: "APPROVED",
          decision: "BLOCK",
          violations: ["v1"],
        },
      ],
      securityFindings: findings,
    });
    expect(pr.riskSummary.overallRisk).toBe("CRITICAL");
    expect(new PRFeatureReviewEngine().serializeCanonical(pr)).toContain(
      "featurelens-pr-report/v1",
    );
  });

  it("runs BugTimeMachine bisect and RepairArena worktree validation on real git repo", async () => {
    const repoDir = path.join(tmpDir, "repo");
    fs.mkdirSync(repoDir, { recursive: true });
    execFileSync("git", ["init"], { cwd: repoDir });
    execFileSync("git", ["config", "user.email", "test@example.com"], {
      cwd: repoDir,
    });
    execFileSync("git", ["config", "user.name", "Tester"], { cwd: repoDir });

    fs.writeFileSync(path.join(repoDir, "app.txt"), "v1\n");
    execFileSync("git", ["add", "."], { cwd: repoDir });
    execFileSync("git", ["commit", "-m", "c1"], { cwd: repoDir });
    const c1 = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repoDir,
      encoding: "utf8",
    }).trim();

    fs.writeFileSync(path.join(repoDir, "app.txt"), "v2-broken\n");
    execFileSync("git", ["add", "."], { cwd: repoDir });
    execFileSync("git", ["commit", "-m", "c2"], { cwd: repoDir });

    fs.writeFileSync(path.join(repoDir, "app.txt"), "v3-broken\n");
    execFileSync("git", ["add", "."], { cwd: repoDir });
    execFileSync("git", ["commit", "-m", "c3"], { cwd: repoDir });
    const c3 = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repoDir,
      encoding: "utf8",
    }).trim();

    const tm = new BugTimeMachine();
    const res = await tm.investigate({
      repoRoot: repoDir,
      goodRef: c1,
      badRef: c3,
      testCommitFn: async (wtDir) => {
        const content = fs.readFileSync(path.join(wtDir, "app.txt"), "utf8");
        return content.includes("broken") ? "FAIL" : "PASS";
      },
    });
    expect(res.status).toBe("FOUND_FIRST_BAD");
    expect(res.firstBadCommit).toBeDefined();

    expect(validatePatchSecurity("GIT binary patch\n")).toContain("Binary");
    const arena = new RepairArena();
    expect(arena.evaluateCandidates([], {}).verdict).toBe("NO_RECOMMENDATION");
  });

  it("P1-6 StaticDependencyGraph resolves ESM .js->.ts, tsconfig paths/baseUrl, and skips import type", async () => {
    const { StaticDependencyGraph } = await import("@featurelens/impact");
    fs.mkdirSync(path.join(tmpDir, "src/auth"), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          baseUrl: ".",
          paths: { "@app/*": ["src/*"] },
        },
      }),
    );
    fs.writeFileSync(path.join(tmpDir, "src/util.ts"), "export const u = 1;\n");
    fs.writeFileSync(
      path.join(tmpDir, "src/types.ts"),
      "export interface Foo { a: string }\n",
    );
    fs.writeFileSync(
      path.join(tmpDir, "src/auth/session.ts"),
      "export const s = 1;\n",
    );
    fs.writeFileSync(
      path.join(tmpDir, "src/entry.ts"),
      `import { u } from "./util.js";\nimport { s } from "@app/auth/session";\nimport type { Foo } from "./types.js";\nexport const x = u + s;\n`,
    );

    const graph = new StaticDependencyGraph(tmpDir);
    graph.addFile("src/util.ts");
    graph.addFile("src/types.ts");
    graph.addFile("src/auth/session.ts");
    const entryNode = graph.addFile("src/entry.ts");

    expect(entryNode.imports).toContain("src/util.ts");
    expect(entryNode.imports).toContain("src/auth/session.ts");
    expect(entryNode.imports).not.toContain("src/types.ts");
  });
});
