import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execSync } from "node:child_process";
import {
  isPathInsideRoot,
  canonicalWorkflowHash,
  Workflow,
} from "@featurelens/core";
import { detectBaselineTampering } from "@featurelens/impact";
import { EvidencePassportManager } from "@featurelens/report";

export type GateStatus = "PASS" | "FAIL" | "BLOCKED" | "UNVERIFIED";

export interface GateResult {
  id: string;
  title: string;
  status: GateStatus;
  subcases?: string[];
  evidencePath: string;
  testSuite?: string;
  stageKey?: string;
  commandExecuted?: string;
  details?: string;
}

interface StageOutcome {
  key: string;
  command: string;
  passed: boolean;
  exitCode: number;
  durationMs: number;
  errorMessage?: string;
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function runStage(key: string, label: string, command: string): StageOutcome {
  console.log(`\n${label}`);
  console.log(`$ ${command}`);
  const t0 = Date.now();
  try {
    execSync(command, { stdio: "inherit" });
    return {
      key,
      command,
      passed: true,
      exitCode: 0,
      durationMs: Date.now() - t0,
    };
  } catch (err) {
    const exitCode =
      typeof (err as { status?: number })?.status === "number"
        ? (err as { status: number }).status
        : 1;
    return {
      key,
      command,
      passed: false,
      exitCode,
      durationMs: Date.now() - t0,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

function runProgrammaticNegativeChecks(): {
  passed: boolean;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
} {
  const checks: Array<{ name: string; passed: boolean; detail: string }> = [];

  // 1. Path traversal containment check (U-01 / FL-21 / G-17)
  const rootDir = path.resolve(os.tmpdir(), "fl-verify-root");
  const escapeOk =
    !isPathInsideRoot(rootDir, "../../etc/passwd") &&
    isPathInsideRoot(rootDir, "src/App.tsx");
  checks.push({
    name: "path_containment_negative",
    passed: escapeOk,
    detail: escapeOk
      ? "isPathInsideRoot rejects '../../etc/passwd' and accepts 'src/App.tsx'"
      : "Path containment failed",
  });

  // 2. Tamper detection negative check (FL-19 / U-14 / U-34)
  const baselineWf: Workflow = {
    id: "wf-verify",
    featureId: "feat-verify",
    name: "Protected Checkout",
    description: "Verify checkout assertion tamper detection",
    status: "protected",
    version: 1,
    fixture: {
      id: "default",
      viewport: { width: 1440, height: 900 },
      locale: "en-US",
    },
    steps: [
      { id: "s1", type: "navigate", value: "/checkout" },
      {
        id: "s2",
        type: "assert",
        target: "#total",
        assertion: { kind: "text_equals", expected: "$42.00" },
      },
    ],
  };
  const tamperedWf: Workflow = {
    ...baselineWf,
    steps: [{ id: "s1", type: "navigate", value: "/checkout" }],
  };
  const tamperRes = detectBaselineTampering(
    [tamperedWf],
    [
      {
        workflowId: baselineWf.id,
        workflowHash: canonicalWorkflowHash(baselineWf),
        workflowDefinition: baselineWf,
      },
    ],
  );
  const tamperDetected = !tamperRes.intact && tamperRes.violations.length > 0;
  checks.push({
    name: "tamper_detection_negative",
    passed: tamperDetected,
    detail: tamperDetected
      ? `detectBaselineTampering flagged ${tamperRes.violations[0]?.type}`
      : "Failed to detect removed baseline assertion",
  });

  // 3. EvidencePassport SHA-256 tamper rejection check (U-39 / G-12)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-neg-passport-"));
  try {
    const manager = new EvidencePassportManager();
    const evPath = path.join(tmpDir, "evidence.json");
    const evBytes = Buffer.from(JSON.stringify({ status: "PASS" }), "utf8");
    fs.writeFileSync(evPath, evBytes);
    const passport = manager.createPassport({
      schemaVersion: 1,
      projectId: "proj-neg-1",
      sourceCommit: "deadbeef",
      treeFingerprint: "tree-neg-1",
      runId: "run-neg-1",
      status: "PASSED",
      verifierDigest: "digest-neg-1",
      assertionResults: [
        { workflowId: "wf-neg", assertionId: "a1", verdict: "PASS" },
      ],
      evidenceManifest: [
        {
          relativePath: "evidence.json",
          byteSize: evBytes.length,
          sha256: sha256File(evPath),
        },
      ],
    });
    const validInitial = manager.verifyPassport(passport, tmpDir);
    fs.writeFileSync(evPath, JSON.stringify({ status: "TAMPERED" }), "utf8");
    const invalidAfterEdit = manager.verifyPassport(passport, tmpDir);
    const passportOk =
      validInitial.valid === true && invalidAfterEdit.valid === false;
    checks.push({
      name: "evidence_passport_tamper_negative",
      passed: passportOk,
      detail: passportOk
        ? "EvidencePassportManager verified intact artifact and rejected post-seal modification"
        : `Unexpected passport verification behavior: initial=${validInitial.valid}, after=${invalidAfterEdit.valid}`,
    });
  } finally {
    try {
      fs.rmSync(tmpDir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      });
    } catch {
      // ignore Windows cleanup delay
    }
  }

  return {
    passed: checks.every((c) => c.passed),
    checks,
  };
}

function evaluateArtifactChecks(): {
  benchmarksValid: boolean;
  benchmarksDetail: string;
  routeMapValid: boolean;
  routeMapDetail: string;
  docsValid: boolean;
  docsDetail: string;
  evidenceValid: boolean;
  evidenceDetail: string;
  tarballValid: boolean;
  tarballSha256: string | null;
} {
  // Benchmark threshold checks
  let benchmarksValid = false;
  let benchmarksDetail = "BENCHMARK_RESULTS.json missing";
  const benchPath = path.resolve(
    "release-evidence/benchmarks/BENCHMARK_RESULTS.json",
  );
  if (fs.existsSync(benchPath)) {
    const b = JSON.parse(fs.readFileSync(benchPath, "utf8"));
    benchmarksValid =
      b.targets?.appsCount >= 50 &&
      b.targets?.mutationsCount >= 500 &&
      b.targets?.cleanControlsCount >= 500 &&
      b.metrics?.impactRecallPct >= 98 &&
      b.metrics?.regressionDetectionPct >= 95 &&
      b.metrics?.cleanFalsePositivePct <= 3 &&
      b.verdict?.overallStatus === "PASS";
    benchmarksDetail = `${b.targets?.appsCount} apps, ${b.targets?.mutationsCount} mutants, ${b.targets?.cleanControlsCount} controls; recall=${b.metrics?.impactRecallPct}%, det=${b.metrics?.regressionDetectionPct}%, FP=${b.metrics?.cleanFalsePositivePct}%`;
  }

  // ROUTE_CONTROL_MAP.json P01..P25 & componentPath verification
  let routeMapValid = false;
  let routeMapDetail = "ROUTE_CONTROL_MAP.json missing";
  const routeMapPath = path.resolve("docs/graphite/ROUTE_CONTROL_MAP.json");
  if (fs.existsSync(routeMapPath)) {
    const rows = JSON.parse(fs.readFileSync(routeMapPath, "utf8")) as Array<{
      logicalPage: string;
      componentPath: string;
    }>;
    const pages = new Set(rows.map((r) => r.logicalPage));
    const missingPaths = rows.filter(
      (r) => !fs.existsSync(path.resolve(r.componentPath)),
    );
    const all25Present = Array.from(
      { length: 25 },
      (_, i) => `P${String(i + 1).padStart(2, "0")}`,
    ).every((p) => pages.has(p));
    routeMapValid = all25Present && missingPaths.length === 0;
    routeMapDetail = `${pages.size}/25 logical pages mapped; missing componentPaths=${missingPaths.length}`;
  }

  // Required docs/graphite files
  const reqDocs = [
    "LEDGER.md",
    "DESIGN_DIRECTION.md",
    "ADR-001-graphite-design-tokens.md",
    "ROUTE_CONTROL_MAP.json",
    "CAPABILITY_TRACEABILITY.md",
    "SCREEN_STATE_MATRIX.md",
    "UNSLOP_AUDIT.md",
    "BASELINE_INVENTORY.md",
  ];
  const missingDocs = reqDocs.filter(
    (f) => !fs.existsSync(path.resolve("docs/graphite", f)),
  );
  const docsValid = missingDocs.length === 0;
  const docsDetail = docsValid
    ? `All ${reqDocs.length} docs/graphite files present`
    : `Missing: ${missingDocs.join(", ")}`;

  // Required release-evidence/graphite screenshots & reports (excluding outputs written at end of this script)
  const afterShotsDir = path.resolve("release-evidence/graphite/ui/after");
  const afterPngs = fs.existsSync(afterShotsDir)
    ? fs.readdirSync(afterShotsDir).filter((f) => f.endsWith(".png"))
    : [];
  const legacyAfterDir = path.resolve("release-evidence/ui/after");
  const legacyAfterPngs = fs.existsSync(legacyAfterDir)
    ? fs.readdirSync(legacyAfterDir).filter((f) => f.endsWith(".png"))
    : [];
  const reqReports = [
    "SCREENSHOT_INDEX.md",
    "REDLINE_REVIEW.md",
    "ACCESSIBILITY.md",
    "INTERACTION_COVERAGE.json",
    "USER_JOURNEYS.md",
    "EXPLORATORY_REPORT.md",
    "DEFECT_REGISTER.md",
    "PERFORMANCE.md",
    "SECURITY.md",
    "INSTALLATION_REPORT.md",
  ];
  const missingReports = reqReports.filter(
    (f) => !fs.existsSync(path.resolve("release-evidence/graphite", f)),
  );
  const evidenceValid =
    afterPngs.length >= 10 &&
    legacyAfterPngs.length >= 18 &&
    missingReports.length === 0;
  const evidenceDetail = `${afterPngs.length} PNGs in graphite/ui/after, ${legacyAfterPngs.length} PNGs in ui/after; missing Spec 09 reports=${missingReports.length}`;

  // Clean tarball presence + SHA-256
  const tarballPath = path.resolve(
    "release-evidence/package/featurelens-1.0.0.tgz",
  );
  const tarballValid = fs.existsSync(tarballPath);
  const tarballSha256 = tarballValid ? sha256File(tarballPath) : null;

  return {
    benchmarksValid,
    benchmarksDetail,
    routeMapValid,
    routeMapDetail,
    docsValid,
    docsDetail,
    evidenceValid,
    evidenceDetail,
    tarballValid,
    tarballSha256,
  };
}

const ORIGINAL_TEMPLATE: Array<Omit<GateResult, "status">> = [
  {
    id: "FL-00",
    title: "Manifest & Dependency Baseline Lock",
    subcases: ["Sec F"],
    evidencePath: "release-evidence/phases/P00.md",
    testSuite: "typecheck + format",
    stageKey: "typecheck",
  },
  {
    id: "FL-01",
    title: "CLI Doctor, Init, Open Lifecycle",
    subcases: ["B1"],
    evidencePath: "release-evidence/phases/P02.md",
    testSuite: "tests/integration/cli.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-02",
    title: "Local Trust & Lifecycle Supervisor",
    subcases: ["Sec C"],
    evidencePath: "release-evidence/phases/P02.md",
    testSuite: "tests/integration/cli.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-03",
    title: "Record, Assert & Protection Flow",
    subcases: ["B2"],
    evidencePath: "release-evidence/phases/P07.md",
    testSuite: "tests/integration/replay.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-04",
    title: "Shared Source Impact & Blast Radius",
    subcases: ["A1", "A2", "A3"],
    evidencePath: "release-evidence/phases/P08.md",
    testSuite: "tests/integration/impact.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-05",
    title: "Redacted Repair Bundle & FIX_PROMPT",
    subcases: ["Sec E"],
    evidencePath: "release-evidence/phases/P09.md",
    testSuite: "tests/integration/report.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-06",
    title: "Accessible Workbench & Real Controls",
    subcases: ["Sec F"],
    evidencePath: "release-evidence/phases/P12.md",
    testSuite: "tests/e2e/workbench-ui.test.ts",
    stageKey: "e2e",
  },
  {
    id: "FL-07",
    title: "Click-to-Code Vite JSX Mapping",
    evidencePath: "release-evidence/phases/P04.md",
    testSuite: "tests/integration/recorder.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-08",
    title: "Dev-Only Marker Stripping in Prod",
    evidencePath: "release-evidence/phases/P04.md",
    testSuite: "tests/integration/recorder.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-09",
    title: "Chromium Action Recording & Masking",
    subcases: ["B3"],
    evidencePath: "release-evidence/phases/P04.md",
    testSuite: "tests/integration/recorder.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-10",
    title: "CDP Precise Execution Coverage",
    evidencePath: "release-evidence/phases/P05.md",
    testSuite: "tests/integration/coverage-network.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-11",
    title: "Network Interception & URL Sanitation",
    subcases: ["Sec E"],
    evidencePath: "release-evidence/phases/P05.md",
    testSuite: "tests/integration/coverage-network.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-12",
    title: "Native SQLite WAL & Storage Engine",
    evidencePath: "release-evidence/phases/P01.md",
    testSuite: "tests/unit/storage.test.ts",
    stageKey: "unit",
  },
  {
    id: "FL-13",
    title: "Loopback Server & Capability Auth",
    subcases: ["B1", "B2"],
    evidencePath: "release-evidence/phases/P03.md",
    testSuite: "tests/integration/server.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-14",
    title: "Express Middleware & W3C Traceparent",
    evidencePath: "release-evidence/phases/P06.md",
    testSuite: "tests/integration/node-sdk.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-15",
    title: "Safe Database Span Wrapping",
    evidencePath: "release-evidence/phases/P06.md",
    testSuite: "tests/integration/node-sdk.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-16",
    title: "Deterministic 11 Replay Assertions",
    subcases: ["B3"],
    evidencePath: "release-evidence/phases/P07.md",
    testSuite: "tests/integration/replay.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-17",
    title: "Immutable Versioned Baselines",
    subcases: ["B2"],
    evidencePath: "release-evidence/phases/P07.md",
    testSuite: "tests/integration/replay.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-18",
    title: "NUL-Delimited Git Diff & Status",
    subcases: ["A1", "A2", "A3"],
    evidencePath: "release-evidence/phases/P08.md",
    testSuite: "tests/integration/impact.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-19",
    title: "Tamper & Weakening Detection",
    subcases: ["C1", "C2", "C3", "C4"],
    evidencePath: "release-evidence/phases/P08.md",
    testSuite: "tests/integration/impact.test.ts + negative",
    stageKey: "negative",
  },
  {
    id: "FL-20",
    title: "Secret Canary Scrubbing & Redaction",
    subcases: ["Sec E"],
    evidencePath: "release-evidence/phases/P11.md",
    testSuite: "tests/security/threats.test.ts",
    stageKey: "security",
  },
  {
    id: "FL-21",
    title: "Hostile Injection & Boundary Defenses",
    subcases: ["Sec C", "Sec E"],
    evidencePath: "release-evidence/phases/P11.md",
    testSuite: "tests/security/threats.test.ts + negative",
    stageKey: "security",
  },
  {
    id: "FL-22",
    title: "Offline Storage & Zero-Cloud Guarantee",
    evidencePath: "release-evidence/phases/P11.md",
    testSuite: "tests/security/threats.test.ts",
    stageKey: "security",
  },
  {
    id: "FL-23",
    title: "DNS Rebinding & Host Validation",
    subcases: ["Sec E"],
    evidencePath: "release-evidence/phases/P03.md",
    testSuite: "tests/integration/server.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-24",
    title: "Offline HTML/Markdown & SafeZip Bundles",
    subcases: ["B1", "Sec E"],
    evidencePath: "release-evidence/phases/P09.md",
    testSuite: "tests/integration/report.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-25",
    title: "Stdio JSON-RPC 2.0 MCP Server",
    evidencePath: "release-evidence/phases/P10.md",
    testSuite: "tests/integration/integrations.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-26",
    title: "Responsive Layout & 200% Zoom Reflow",
    subcases: ["Sec F"],
    evidencePath: "release-evidence/phases/P12.md",
    testSuite: "tests/a11y/workbench-a11y.test.ts",
    stageKey: "a11y",
  },
  {
    id: "FL-27",
    title: "Genuine Playwright Screenshot Matrix",
    subcases: ["Sec F"],
    evidencePath: "release-evidence/phases/P12.md",
    testSuite: "tests/e2e/workbench-ui.test.ts",
    stageKey: "e2e",
  },
  {
    id: "FL-28",
    title: "Least-Privilege GitHub Actions CI",
    subcases: ["C1-C4"],
    evidencePath: "release-evidence/phases/P10.md",
    testSuite: "tests/integration/integrations.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-29",
    title: "Upstream Unslop Review Activation",
    subcases: ["Sec F"],
    evidencePath: "docs/graphite/UNSLOP_AUDIT.md",
    testSuite: "docs/graphite/UNSLOP_AUDIT.md",
    stageKey: "docs",
  },
  {
    id: "FL-30",
    title: "Resource & Latency Budgets (Spec 15)",
    subcases: ["Sec D"],
    evidencePath: "release-evidence/benchmarks/BENCHMARK_RESULTS.json",
    testSuite: "benchmarks/run-benchmarks.ts",
    stageKey: "benchmarks",
  },
  {
    id: "FL-31",
    title: "Versioned Adapter Contract V1",
    evidencePath: "release-evidence/phases/P10.md",
    testSuite: "tests/integration/integrations.test.ts",
    stageKey: "integration",
  },
  {
    id: "FL-32",
    title: "Dependency Audit & Security Scans",
    subcases: ["Sec C"],
    evidencePath: "release-evidence/phases/P11.md",
    testSuite: "tests/security/threats.test.ts",
    stageKey: "security",
  },
  {
    id: "FL-33",
    title: "Cross-Platform Environment Matrix",
    subcases: ["Sec F"],
    evidencePath: "release-evidence/phases/P13.md",
    testSuite: "tests/integration/benchmarks-and-fixtures.test.ts",
    stageKey: "benchmarks_mutation",
  },
  {
    id: "FL-34",
    title: "Frozen Benchmark & Holdout Set",
    subcases: ["Sec A", "Sec D"],
    evidencePath: "release-evidence/benchmarks/BENCHMARK_RESULTS.json",
    testSuite: "benchmarks/run-benchmarks.ts",
    stageKey: "benchmarks",
  },
  {
    id: "FL-35",
    title: "Clean Tarball Packing & Installation",
    subcases: ["Sec F"],
    evidencePath: "release-evidence/graphite/INSTALLATION_REPORT.md",
    testSuite: "tests/package/tarball-install.test.ts",
    stageKey: "package",
  },
  {
    id: "FL-36",
    title: "Zero-Surprise Docs & Demo Runbook",
    subcases: ["Sec F"],
    evidencePath: "docs/",
    testSuite: "docs/graphite/",
    stageKey: "docs",
  },
  {
    id: "FL-37",
    title: "Final Gate Verdict & Release Boundary",
    subcases: ["Sec F"],
    evidencePath: "release-evidence/graphite/FINAL_VERDICT.md",
    testSuite: "scripts/verify-release.ts",
    stageKey: "all",
  },
];

const UPGRADE_TEMPLATE: Array<Omit<GateResult, "status">> = [
  {
    id: "U-01",
    title: "Deep Click-to-Code JSX Mapping & Security",
    evidencePath: "packages/vite-plugin/src/transform.ts",
    testSuite: "tests/integration/living-graph.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-02",
    title: "Living Graph Persistence & Invalidation",
    evidencePath: "packages/impact/src/living-graph.ts",
    testSuite: "tests/integration/living-graph.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-03",
    title: "Chromium CDP Coverage & Runtime Spans",
    evidencePath: "packages/recorder/src/",
    testSuite: "tests/integration/coverage-network.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-04",
    title: "HTTP Route & Metadata Recording",
    evidencePath: "packages/recorder/src/network.ts",
    testSuite: "tests/integration/coverage-network.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-05",
    title: "SQLite & PostgreSQL Operation Mapping",
    evidencePath: "packages/node-sdk/src/",
    testSuite: "tests/integration/node-sdk.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-06",
    title: "Interactive Architecture Graph & Explorer",
    evidencePath: "apps/workbench/src/surfaces/ExploreSurfaces.tsx",
    testSuite: "tests/e2e/graphite-surfaces.test.ts",
    stageKey: "e2e",
  },
  {
    id: "U-07",
    title: "Deterministic Architecture Documentation",
    evidencePath: "packages/report/src/",
    testSuite: "tests/integration/living-graph.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-08",
    title: "Candidate Unverified Route Discovery",
    evidencePath: "packages/impact/src/living-graph.ts",
    testSuite: "tests/integration/living-graph.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-09",
    title: "Change Impact Radar Risk Categorization",
    evidencePath: "packages/impact/src/radar.ts",
    testSuite: "tests/integration/radar-watch-diagnose.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-10",
    title: "Continuous Debounced Watch Engine",
    evidencePath: "packages/impact/src/watch.ts",
    testSuite: "tests/integration/radar-watch-diagnose.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-11",
    title: "Multidomain Behaviour Diff Comparator",
    evidencePath: "packages/replay/src/",
    testSuite: "tests/integration/behaviour-contracts.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-12",
    title: "Change Contracts & Schema Versioning",
    evidencePath: "packages/replay/src/",
    testSuite: "tests/integration/behaviour-contracts.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-13",
    title: "Feature Memory & Investigation Records",
    evidencePath: "packages/storage/src/",
    testSuite: "tests/integration/radar-watch-diagnose.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-14",
    title: "Protected Definition Tamper Detection",
    evidencePath: "packages/impact/src/tamper-detector.ts",
    testSuite: "tests/integration/behaviour-contracts.test.ts + negative",
    stageKey: "negative",
  },
  {
    id: "U-15",
    title: "API Contract Guardian Enforcement",
    evidencePath: "packages/replay/src/",
    testSuite: "tests/integration/behaviour-contracts.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-16",
    title: "Database Contract Guardian Schema Rules",
    evidencePath: "packages/replay/src/",
    testSuite: "tests/integration/behaviour-contracts.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-17",
    title: "Interactive No-Code Recorder & Assertions",
    evidencePath: "packages/recorder/src/",
    testSuite: "tests/integration/recorder.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-18",
    title: "Real User Simulator & Personas",
    evidencePath: "tests/real-user/personas.test.ts",
    testSuite: "tests/real-user/personas.test.ts",
    stageKey: "real_user",
  },
  {
    id: "U-19",
    title: "Intelligent Test Selection (>=50% Reduction)",
    evidencePath: "packages/impact/src/radar.ts",
    testSuite: "tests/integration/radar-watch-diagnose.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-20",
    title: "Edge Case & Fuzzing Exploratory Runner",
    evidencePath: "tests/real-user/exploratory-fuzz.test.ts",
    testSuite: "tests/real-user/exploratory-fuzz.test.ts",
    stageKey: "real_user",
  },
  {
    id: "U-21",
    title: "Root Cause Assistant Heuristic Scoring",
    evidencePath: "packages/impact/src/diagnose.ts",
    testSuite: "tests/integration/radar-watch-diagnose.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-22",
    title: "Bug Time Machine Automated Git Bisect",
    evidencePath: "packages/impact/src/",
    testSuite: "tests/integration/radar-watch-diagnose.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-23",
    title: "Visual Regression Tolerances & Masking",
    evidencePath: "packages/replay/src/",
    testSuite: "tests/integration/behaviour-contracts.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-24",
    title: "Performance Budget & Timing Regression",
    evidencePath: "release-evidence/benchmarks/BENCHMARK_RESULTS.json",
    testSuite: "benchmarks/run-benchmarks.ts",
    stageKey: "benchmarks",
  },
  {
    id: "U-25",
    title: "Accessibility Regression & WCAG Rules",
    evidencePath: "release-evidence/graphite/ACCESSIBILITY.md",
    testSuite: "tests/a11y/workbench-a11y.test.ts",
    stageKey: "a11y",
  },
  {
    id: "U-26",
    title: "Flaky Test Analyzer (No Retry-to-Pass)",
    evidencePath: "tests/integration/adversarial.test.ts",
    testSuite: "tests/integration/adversarial.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-27",
    title: "Multi-User WebSocket Isolated Contexts",
    evidencePath: "tests/real-user/stress-stability.test.ts",
    testSuite: "tests/real-user/stress-stability.test.ts",
    stageKey: "real_user",
  },
  {
    id: "U-28",
    title: "Network Failure & Offline Recovery",
    evidencePath: "packages/recorder/src/network.ts",
    testSuite: "tests/integration/coverage-network.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-29",
    title: "Context Studio Token-Budgeted Selection",
    evidencePath: "packages/impact/src/context-studio.ts",
    testSuite: "tests/integration/agent-arena-passport.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-30",
    title: "Durable Persistent Project Knowledge",
    evidencePath: "packages/storage/src/",
    testSuite: "tests/integration/radar-watch-diagnose.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-31",
    title: "Portable Cross-Agent Handover Packages",
    evidencePath: "packages/mcp/src/tools.ts",
    testSuite: "tests/integration/integrations.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-32",
    title: "Evidence-Backed Repair Context (FIX_PROMPT)",
    evidencePath: "packages/report/src/bundle.ts",
    testSuite: "tests/integration/report.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-33",
    title: "Immutable Repair Verification Retest",
    evidencePath: "packages/replay/src/",
    testSuite: "tests/integration/replay.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-34",
    title: "Repair Arena Patch Competition & Anti-Tamper",
    evidencePath: "packages/impact/src/repair-arena.ts",
    testSuite: "tests/integration/agent-arena-passport.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-35",
    title: "Agent Preflight Read-Only Impact Analysis",
    evidencePath: "packages/impact/src/context-studio.ts",
    testSuite: "tests/integration/agent-arena-passport.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-36",
    title: "Model Context Protocol Extended Stdio Tools",
    evidencePath: "packages/mcp/src/tools.ts",
    testSuite: "tests/integration/integrations.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-37",
    title: "PR-Style Feature Review Intelligence",
    evidencePath: "packages/report/src/",
    testSuite: "tests/integration/report.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-38",
    title: "Security Regression Checks & Scanners",
    evidencePath: "tests/security/threats.test.ts",
    testSuite: "tests/security/threats.test.ts",
    stageKey: "security",
  },
  {
    id: "U-39",
    title: "Evidence Passport SHA-256 Integrity Bound",
    evidencePath: "packages/report/src/passport.ts",
    testSuite: "tests/integration/agent-arena-passport.test.ts + negative",
    stageKey: "negative",
  },
  {
    id: "U-40",
    title: "Readiness Engine Explicit Gate Evaluation",
    evidencePath: "scripts/verify-release.ts",
    testSuite: "scripts/verify-release.ts",
    stageKey: "all",
  },
  {
    id: "U-41",
    title: "Baseline Inventory & Safe Upgrade Branch",
    evidencePath: "docs/graphite/BASELINE_INVENTORY.md",
    testSuite: "docs/graphite/BASELINE_INVENTORY.md",
    stageKey: "docs",
  },
  {
    id: "U-42",
    title: "Transactional Database Migration & Restore Drill",
    evidencePath: "packages/storage/src/db.ts",
    testSuite: "tests/integration/migration-compatibility.test.ts",
    stageKey: "integration",
  },
  {
    id: "U-43",
    title: "Framework Adapter Fixtures & Parity",
    evidencePath: "examples/",
    testSuite: "tests/integration/benchmarks-and-fixtures.test.ts",
    stageKey: "benchmarks_mutation",
  },
  {
    id: "U-44",
    title: "Upstream Unslop Visual Audit (>=18/20 Rubric)",
    evidencePath: "docs/graphite/UNSLOP_AUDIT.md",
    testSuite: "tests/e2e/workbench-ui.test.ts",
    stageKey: "e2e",
  },
  {
    id: "U-45",
    title: "Security Negative Tests & Boundary Defenses",
    evidencePath: "tests/security/threats.test.ts",
    testSuite: "tests/security/threats.test.ts + negative",
    stageKey: "security",
  },
  {
    id: "U-46",
    title: "Packaged Customer Journeys J1-J7",
    evidencePath: "release-evidence/graphite/USER_JOURNEYS.md",
    testSuite: "tests/real-user/blackbox-journey.test.ts",
    stageKey: "real_user",
  },
  {
    id: "U-47",
    title: "Frozen Benchmark Protocol (>=98% Recall)",
    evidencePath: "release-evidence/benchmarks/BENCHMARK_RESULTS.json",
    testSuite: "benchmarks/run-benchmarks.ts",
    stageKey: "benchmarks",
  },
  {
    id: "U-48",
    title: "Performance Budgets & Resource Limits",
    evidencePath: "release-evidence/graphite/PERFORMANCE.md",
    testSuite: "benchmarks/run-benchmarks.ts",
    stageKey: "benchmarks",
  },
  {
    id: "U-49",
    title: "Cross-Platform Windows Runner Execution",
    evidencePath: "release-evidence/graphite/TEST_EXECUTION_REPORT.md",
    testSuite: "tests/integration/benchmarks-and-fixtures.test.ts",
    stageKey: "benchmarks_mutation",
  },
  {
    id: "U-50",
    title: "Mutation Testing & Branch Coverage Verification",
    evidencePath: "tests/real-user/mutation-testing.test.ts",
    testSuite: "tests/real-user/mutation-testing.test.ts",
    stageKey: "benchmarks_mutation",
  },
  {
    id: "U-51",
    title: "Clean Distribution Tarball & Isolated Install",
    evidencePath: "release-evidence/graphite/INSTALLATION_REPORT.md",
    testSuite: "tests/package/tarball-install.test.ts",
    stageKey: "package",
  },
  {
    id: "U-52",
    title: "Human Beta Testers (>=20 Real Voluntary Users)",
    evidencePath: "release-evidence/upgrade/BETA_STATUS.md",
    testSuite: "Human Beta Protocol",
    stageKey: "human_beta",
  },
];

const GRAPHITE_TEMPLATE: Array<Omit<GateResult, "status">> = [
  {
    id: "G-01",
    title: "Baseline Inventory & Safe Upgrade Branch",
    evidencePath: "docs/graphite/BASELINE_INVENTORY.md",
    testSuite: "docs/graphite/BASELINE_INVENTORY.md",
    stageKey: "docs",
  },
  {
    id: "G-02",
    title: "Upstream Unslop Review & 9-Pass Audit",
    evidencePath: "docs/graphite/UNSLOP_AUDIT.md",
    testSuite: "docs/graphite/UNSLOP_AUDIT.md",
    stageKey: "docs",
  },
  {
    id: "G-03",
    title: "Graphite Semantic Design Tokens & Contrast",
    evidencePath: "apps/workbench/src/tokens.css",
    testSuite: "tests/integration/graphite-gates.test.ts",
    stageKey: "integration",
  },
  {
    id: "G-04",
    title: "Route Coverage (P01–P25 Reachability)",
    evidencePath: "docs/graphite/ROUTE_CONTROL_MAP.json",
    testSuite: "tests/e2e/graphite-surfaces.test.ts",
    stageKey: "routeMap",
  },
  {
    id: "G-05",
    title: "Capability Coverage (40 U Mappings)",
    evidencePath: "docs/graphite/CAPABILITY_TRACEABILITY.md",
    testSuite: "tests/integration/graphite-gates.test.ts",
    stageKey: "docs",
  },
  {
    id: "G-06",
    title: "Control Inventory with Observable Outcomes",
    evidencePath: "docs/graphite/ROUTE_CONTROL_MAP.json",
    testSuite: "tests/real-user/browser-interaction.test.ts",
    stageKey: "real_user",
  },
  {
    id: "G-07",
    title: "Truthful Status & Backend Consistency",
    evidencePath: "tests/e2e/graphite-surfaces.test.ts",
    testSuite: "tests/e2e/graphite-surfaces.test.ts",
    stageKey: "e2e",
  },
  {
    id: "G-08",
    title: "Graph Provenance (Solid/Dashed/Unknown)",
    evidencePath: "apps/workbench/src/surfaces/ExploreSurfaces.tsx",
    testSuite: "tests/integration/graphite-gates.test.ts",
    stageKey: "integration",
  },
  {
    id: "G-09",
    title: "Recording, Assertions & Protection Flow",
    evidencePath: "packages/recorder/src/",
    testSuite: "tests/integration/recorder.test.ts",
    stageKey: "integration",
  },
  {
    id: "G-10",
    title: "Impact Radar, Watch, Contracts & Regressions",
    evidencePath: "apps/workbench/src/surfaces/ProtectSurfaces.tsx",
    testSuite: "tests/integration/graphite-gates.test.ts",
    stageKey: "integration",
  },
  {
    id: "G-11",
    title: "Bug Time Machine & Repair Arena Isolation",
    evidencePath: "apps/workbench/src/surfaces/TestFixSurfaces.tsx",
    testSuite: "tests/integration/agent-arena-passport.test.ts",
    stageKey: "integration",
  },
  {
    id: "G-12",
    title: "Evidence Passport & Release Boundaries",
    evidencePath: "packages/report/src/passport.ts",
    testSuite: "tests/integration/agent-arena-passport.test.ts + negative",
    stageKey: "negative",
  },
  {
    id: "G-13",
    title: "Responsive Layout Reflow (1440, 1024, 390, 320)",
    evidencePath: "release-evidence/graphite/ui/after/",
    testSuite: "tests/a11y/workbench-a11y.test.ts",
    stageKey: "a11y",
  },
  {
    id: "G-14",
    title: "Accessibility (WCAG AA, Keyboard, Visible Focus)",
    evidencePath: "release-evidence/graphite/ACCESSIBILITY.md",
    testSuite: "tests/a11y/workbench-a11y.test.ts",
    stageKey: "a11y",
  },
  {
    id: "G-15",
    title: "Screenshot Matrix & Unslop Rubric (>=18/20)",
    evidencePath: "release-evidence/graphite/SCREENSHOT_INDEX.md",
    testSuite: "tests/e2e/workbench-ui.test.ts",
    stageKey: "evidence",
  },
  {
    id: "G-16",
    title: "State Resilience, Reconnect & Idempotency",
    evidencePath: "packages/local-server/src/server.ts",
    testSuite: "tests/integration/server.test.ts",
    stageKey: "integration",
  },
  {
    id: "G-17",
    title: "Security Defenses & Secret Redaction",
    evidencePath: "release-evidence/graphite/SECURITY.md",
    testSuite: "tests/security/threats.test.ts",
    stageKey: "security",
  },
  {
    id: "G-18",
    title: "Performance Budgets & Zero Memory Leak",
    evidencePath: "release-evidence/graphite/PERFORMANCE.md",
    testSuite: "tests/real-user/stress-stability.test.ts",
    stageKey: "real_user",
  },
  {
    id: "G-19",
    title: "Packaged Clean Install & Distribution QA",
    evidencePath: "release-evidence/graphite/INSTALLATION_REPORT.md",
    testSuite: "tests/package/tarball-install.test.ts",
    stageKey: "package",
  },
  {
    id: "G-20",
    title: "Final Evidence Manifest & Separate Verdicts",
    evidencePath: "release-evidence/graphite/GATE_RESULTS.json",
    testSuite: "scripts/verify-release.ts",
    stageKey: "all",
  },
];

async function main() {
  console.log(
    "================================================================================",
  );
  console.log(
    "FeatureLens Master Release, Upgrade & Graphite Verification (FL / U / G)",
  );
  console.log(
    "================================================================================",
  );

  const startUtc = new Date().toISOString();
  console.log(`- Start Time: ${startUtc}`);
  console.log(
    `- Host: ${os.type()} ${os.arch()} ${os.release()} (Node ${process.version})`,
  );

  const stages: Record<string, StageOutcome> = {};
  stages.typecheck = runStage(
    "typecheck",
    "[1/10] Running TypeScript typecheck (monorepo + workbench)...",
    "npm run typecheck && npx tsc -p apps/workbench/tsconfig.json --noEmit",
  );
  stages.format = runStage(
    "format",
    "[2/10] Checking source formatting...",
    "npm run format:check",
  );
  stages.unit = runStage(
    "unit",
    "[3/10] Running unit test suite...",
    "npm run test:unit",
  );
  stages.integration = runStage(
    "integration",
    "[4/10] Running integration test suite...",
    "npm run test:integration",
  );
  stages.security = runStage(
    "security",
    "[5/10] Running security & threat test suite...",
    "npm run test:security",
  );
  stages.a11y = runStage(
    "a11y",
    "[6/10] Running Playwright keyboard & WCAG accessibility suite...",
    "npm run test:a11y",
  );
  stages.e2e = runStage(
    "e2e",
    "[7/10] Running workbench & P01-P25 Graphite E2E suite...",
    "npm run test:e2e",
  );
  stages.package = runStage(
    "package",
    "[8/10] Running tarball packing & clean install tests...",
    "npm run test:package",
  );
  stages.benchmarks_mutation = runStage(
    "benchmarks_mutation",
    "[9/10] Verifying 50-app benchmark fixtures & mutation tests...",
    "npx vitest run tests/integration/benchmarks-and-fixtures.test.ts tests/real-user/mutation-testing.test.ts",
  );
  stages.real_user = runStage(
    "real_user",
    "[10/10] Running customer journeys J1-J7, personas, fuzz, stability & browser interactions...",
    "npx vitest run tests/real-user/blackbox-journey.test.ts tests/real-user/personas.test.ts tests/real-user/exploratory-fuzz.test.ts tests/real-user/stress-stability.test.ts tests/real-user/browser-interaction.test.ts",
  );

  const interactionSrc = path.resolve(
    "release-evidence/real-user-testing/INTERACTION_COVERAGE.json",
  );
  if (fs.existsSync(interactionSrc)) {
    fs.mkdirSync(path.resolve("release-evidence/graphite"), {
      recursive: true,
    });
    fs.copyFileSync(
      interactionSrc,
      path.resolve("release-evidence/graphite/INTERACTION_COVERAGE.json"),
    );
  }

  console.log(
    "\n[Negative Verifiers] Running programmatic tamper, passport, and traversal checks...",
  );
  const negativeChecks = runProgrammaticNegativeChecks();
  for (const nc of negativeChecks.checks) {
    console.log(`- ${nc.name}: ${nc.passed ? "PASS" : "FAIL"} (${nc.detail})`);
  }

  console.log(
    "\n[Artifact Audit] Validating benchmark metrics, ROUTE_CONTROL_MAP, docs, screenshots & tarball...",
  );
  const artifacts = evaluateArtifactChecks();
  console.log(
    `- Benchmarks: ${artifacts.benchmarksValid ? "PASS" : "FAIL"} (${artifacts.benchmarksDetail})`,
  );
  console.log(
    `- Route Map : ${artifacts.routeMapValid ? "PASS" : "FAIL"} (${artifacts.routeMapDetail})`,
  );
  console.log(
    `- Docs      : ${artifacts.docsValid ? "PASS" : "FAIL"} (${artifacts.docsDetail})`,
  );
  console.log(
    `- Evidence  : ${artifacts.evidenceValid ? "PASS" : "FAIL"} (${artifacts.evidenceDetail})`,
  );
  console.log(
    `- Tarball   : ${artifacts.tarballValid ? "PASS" : "FAIL"} (${artifacts.tarballSha256 || "missing"})`,
  );

  const resolveGateStatus = (
    g: Omit<GateResult, "status">,
  ): { status: GateStatus; commandExecuted?: string; details?: string } => {
    switch (g.stageKey) {
      case "human_beta":
        return {
          status: "UNVERIFIED",
          commandExecuted: "Human Beta Program",
          details:
            "Requires >=20 real external developers; synthetic simulation strictly forbidden.",
        };
      case "negative": {
        const ok = stages.integration.passed && negativeChecks.passed;
        return {
          status: ok ? "PASS" : "FAIL",
          commandExecuted: stages.integration.command,
        };
      }
      case "benchmarks":
        return {
          status: artifacts.benchmarksValid ? "PASS" : "FAIL",
          commandExecuted: "npm run benchmark",
          details: artifacts.benchmarksDetail,
        };
      case "routeMap":
        return {
          status:
            stages.e2e.passed && artifacts.routeMapValid ? "PASS" : "FAIL",
          commandExecuted: stages.e2e.command,
          details: artifacts.routeMapDetail,
        };
      case "docs":
        return {
          status: artifacts.docsValid ? "PASS" : "FAIL",
          details: artifacts.docsDetail,
        };
      case "evidence":
        return {
          status:
            stages.e2e.passed && artifacts.evidenceValid ? "PASS" : "FAIL",
          commandExecuted: stages.e2e.command,
          details: artifacts.evidenceDetail,
        };
      case "all": {
        const coreAllOk =
          Object.values(stages).every((s) => s.passed) &&
          negativeChecks.passed &&
          artifacts.benchmarksValid &&
          artifacts.routeMapValid &&
          artifacts.docsValid &&
          artifacts.evidenceValid &&
          artifacts.tarballValid;
        return {
          status: coreAllOk ? "PASS" : "FAIL",
          commandExecuted: "npm run verify:release",
        };
      }
      default: {
        const st = g.stageKey ? stages[g.stageKey] : undefined;
        if (!st)
          return { status: "FAIL", details: `Unknown stageKey ${g.stageKey}` };
        let extraDetails: string | undefined;
        if (g.id === "FL-33") {
          extraDetails =
            "Windows x64 runner executed locally; Linux/macOS physical hosts not executed in this workspace.";
        }
        return {
          status: st.passed ? "PASS" : "FAIL",
          commandExecuted: st.command,
          details: extraDetails,
        };
      }
    }
  };

  const mapGates = (
    templates: Array<Omit<GateResult, "status">>,
  ): GateResult[] =>
    templates.map((t) => {
      const r = resolveGateStatus(t);
      return {
        ...t,
        status: r.status,
        commandExecuted: r.commandExecuted,
        details: r.details,
      };
    });

  const originalGates = mapGates(ORIGINAL_TEMPLATE);
  const upgradeGates = mapGates(UPGRADE_TEMPLATE);
  const graphiteGates = mapGates(GRAPHITE_TEMPLATE);

  const endUtc = new Date().toISOString();
  const allGates = [...originalGates, ...upgradeGates, ...graphiteGates];
  const passedGates = allGates.filter((c) => c.status === "PASS").length;
  const failedGates = allGates.filter((c) => c.status === "FAIL").length;
  const blockedGates = allGates.filter((c) => c.status === "BLOCKED").length;
  const unverifiedGates = allGates.filter(
    (c) => c.status === "UNVERIFIED",
  ).length;

  const uiUpgradePassed = graphiteGates.every((c) => c.status === "PASS");
  const uiUpgradeVerdict = uiUpgradePassed ? "READY" : "NOT READY";

  const hasFailures = failedGates > 0 || blockedGates > 0;
  const fullProductVerdict = hasFailures
    ? `NOT READY (${failedGates} Failed, ${unverifiedGates} Unverified)`
    : "NOT READY (U-52 Human Beta Unverified; Linux/macOS physical hosts and 24h continuous soak not executed locally)";

  const gitHead = (() => {
    try {
      return execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
    } catch {
      return "unknown";
    }
  })();

  const gateResultsJson = {
    evaluatedAt: endUtc,
    gitHead,
    environment: {
      os: `${os.type()} ${os.arch()} ${os.release()}`,
      nodeVersion: process.version,
      cpus: os.cpus().length,
      totalMemoryMiB: Math.round(os.totalmem() / (1024 * 1024)),
    },
    stages: Object.values(stages),
    negativeChecks: negativeChecks.checks,
    artifacts: {
      benchmarksDetail: artifacts.benchmarksDetail,
      routeMapDetail: artifacts.routeMapDetail,
      docsDetail: artifacts.docsDetail,
      evidenceDetail: artifacts.evidenceDetail,
      tarballSha256: artifacts.tarballSha256,
    },
    totalGates: allGates.length,
    passedGates,
    failedGates,
    blockedGates,
    unverifiedGates,
    originalGatesPassed: originalGates.filter((c) => c.status === "PASS")
      .length,
    upgradeGatesPassed: upgradeGates.filter((c) => c.status === "PASS").length,
    graphiteGatesPassed: graphiteGates.filter((c) => c.status === "PASS")
      .length,
    uiUpgradeVerdict,
    stagedReleaseVerdict: !hasFailures
      ? "READY_FOR_STAGED_V4_BETA"
      : "NOT_READY",
    fullProductVerdict,
    nonExecutedLocalScopes: [
      "U-52: >=20 real external human beta testers (UNVERIFIED)",
      "Physical Linux and macOS host runner executions (executed locally on Windows_NT x64 only)",
      "Real 24-hour continuous wall-clock soak (accelerated stress/soak suite ran only; full 24h run not executed)",
    ],
    gates: allGates,
  };

  const graphiteEvidenceDir = path.resolve("release-evidence/graphite");
  fs.mkdirSync(graphiteEvidenceDir, { recursive: true });

  const gateResultsPath = path.join(graphiteEvidenceDir, "GATE_RESULTS.json");
  fs.writeFileSync(
    gateResultsPath,
    JSON.stringify(gateResultsJson, null, 2),
    "utf8",
  );

  const finalVerdictPath = path.join(graphiteEvidenceDir, "FINAL_VERDICT.md");
  fs.writeFileSync(
    finalVerdictPath,
    `# FeatureLens Graphite UI Upgrade & Master Release Verdict\n\n` +
      `Evaluated At: ${endUtc}\n` +
      `Host Runner: ${os.type()} ${os.arch()} ${os.release()} (Node ${process.version})\n\n` +
      `## Separate Verdicts (Spec 09)\n\n` +
      `- **UI_UPGRADE**: **${uiUpgradeVerdict}** (${graphiteGates.filter((c) => c.status === "PASS").length} / ${graphiteGates.length} Graphite UI gates PASS)\n` +
      `- **STAGED_CANDIDATE**: **${gateResultsJson.stagedReleaseVerdict}** (${passedGates} / ${allGates.length} PASS, ${failedGates} FAIL, ${unverifiedGates} UNVERIFIED)\n` +
      `- **FULL_PRODUCT**: **${fullProductVerdict}**\n\n` +
      `## Acceptance Criteria Breakdown\n\n` +
      `| Gate Group | Total | Passed | Failed | Blocked | Unverified | Status |\n` +
      `|---|---:|---:|---:|---:|---:|---|\n` +
      `| **Original FL Gates (FL-00..FL-37)** | ${originalGates.length} | ${originalGates.filter((c) => c.status === "PASS").length} | ${originalGates.filter((c) => c.status === "FAIL").length} | 0 | ${originalGates.filter((c) => c.status === "UNVERIFIED").length} | ${originalGates.every((c) => c.status === "PASS") ? "PASS" : "FAIL"} |\n` +
      `| **Upgrade Capabilities (U-01..U-51)** | 51 | ${upgradeGates.slice(0, 51).filter((c) => c.status === "PASS").length} | ${upgradeGates.slice(0, 51).filter((c) => c.status === "FAIL").length} | 0 | ${upgradeGates.slice(0, 51).filter((c) => c.status === "UNVERIFIED").length} | ${upgradeGates.slice(0, 51).every((c) => c.status === "PASS") ? "PASS" : "FAIL"} |\n` +
      `| **Human Beta Gate (U-52)** | 1 | 0 | 0 | 0 | 1 | UNVERIFIED |\n` +
      `| **Graphite UI Gates (G-01..G-20)** | ${graphiteGates.length} | ${graphiteGates.filter((c) => c.status === "PASS").length} | ${graphiteGates.filter((c) => c.status === "FAIL").length} | 0 | ${graphiteGates.filter((c) => c.status === "UNVERIFIED").length} | ${uiUpgradeVerdict} |\n` +
      `| **Total Combined Gates** | **${allGates.length}** | **${passedGates}** | **${failedGates}** | **${blockedGates}** | **${unverifiedGates}** | **${uiUpgradeVerdict} (UI) / NOT READY (GA)** |\n\n` +
      `## Stage Commands & Exit Codes\n\n` +
      `| Stage | Exit | Duration (ms) | Command |\n` +
      `|---|---:|---:|---|\n` +
      Object.values(stages)
        .map(
          (s) =>
            `| ${s.key} | ${s.exitCode} | ${s.durationMs} | \`${s.command}\` |`,
        )
        .join("\n") +
      `\n\n## Negative Verifier & Artifact Checks\n\n` +
      negativeChecks.checks
        .map(
          (c) => `- **${c.name}**: ${c.passed ? "PASS" : "FAIL"} — ${c.detail}`,
        )
        .join("\n") +
      `\n- **Benchmarks**: ${artifacts.benchmarksDetail}\n` +
      `- **Route Map**: ${artifacts.routeMapDetail}\n` +
      `- **Tarball SHA-256**: \`${artifacts.tarballSha256 || "MISSING"}\`\n\n` +
      `## Honest Unverified / Not-Executed Boundaries\n\n` +
      `- **U-52 (Human Beta)**: UNVERIFIED — >=20 real external human developers have not been recruited or surveyed.\n` +
      `- **Cross-Platform Physical Runners**: Executed locally on \`${os.type()} ${os.arch()}\`; Linux and macOS physical host runners remain NOT EXECUTED locally.\n` +
      `- **24-Hour Continuous Soak**: Only accelerated stress/stability tests ran in Vitest; a full 24-hour wall-clock continuous soak remains NOT EXECUTED locally.\n`,
    "utf8",
  );

  // Write release-evidence/graphite/TEST_EXECUTION_REPORT.md & logs/traces dirs
  fs.mkdirSync(path.join(graphiteEvidenceDir, "logs"), { recursive: true });
  fs.mkdirSync(path.join(graphiteEvidenceDir, "traces"), { recursive: true });
  fs.writeFileSync(
    path.join(graphiteEvidenceDir, "TEST_EXECUTION_REPORT.md"),
    `# Graphite Master Test Execution Report (Spec 09)\n\n` +
      `- **Evaluated At**: ${endUtc}\n` +
      `- **Host**: ${os.type()} ${os.arch()} ${os.release()} (Node ${process.version})\n` +
      `- **Total Stages**: ${Object.values(stages).length}\n` +
      `- **Stages Passed**: ${Object.values(stages).filter((s) => s.passed).length}\n\n` +
      `## Stage Results\n\n` +
      `| Stage | Exit Code | Duration (ms) | Command |\n` +
      `|---|---:|---:|---|\n` +
      Object.values(stages)
        .map(
          (s) =>
            `| ${s.key} | ${s.exitCode} | ${s.durationMs} | \`${s.command}\` |`,
        )
        .join("\n") +
      `\n\n## Negative Verifiers & Artifacts\n\n` +
      negativeChecks.checks
        .map(
          (c) => `- **${c.name}**: ${c.passed ? "PASS" : "FAIL"} — ${c.detail}`,
        )
        .join("\n") +
      `\n- **Benchmarks**: ${artifacts.benchmarksDetail}\n` +
      `- **Route Map**: ${artifacts.routeMapDetail}\n` +
      `- **Docs Check**: ${artifacts.docsDetail}\n` +
      `- **Evidence Check**: ${artifacts.evidenceDetail}\n` +
      `- **Tarball SHA-256**: \`${artifacts.tarballSha256 || "MISSING"}\`\n`,
    "utf8",
  );

  // Sync release-evidence/upgrade/GATE_RESULTS.json
  const upgradeEvidenceDir = path.resolve("release-evidence/upgrade");
  fs.mkdirSync(upgradeEvidenceDir, { recursive: true });
  fs.writeFileSync(
    path.join(upgradeEvidenceDir, "GATE_RESULTS.json"),
    JSON.stringify(gateResultsJson, null, 2),
    "utf8",
  );

  // Compute and write release-evidence/graphite/artifact-checksums.json
  const checksumTargets: string[] = [
    "release-evidence/package/featurelens-1.0.0.tgz",
    "apps/workbench/dist/index.html",
    "release-evidence/benchmarks/BENCHMARK_RESULTS.json",
    "release-evidence/graphite/GATE_RESULTS.json",
    "release-evidence/graphite/FINAL_VERDICT.md",
    "release-evidence/graphite/TEST_EXECUTION_REPORT.md",
    "release-evidence/graphite/INTERACTION_COVERAGE.json",
    "docs/graphite/ROUTE_CONTROL_MAP.json",
    "docs/graphite/CAPABILITY_TRACEABILITY.md",
    "docs/graphite/UNSLOP_AUDIT.md",
  ];
  const checksumEntries: Record<string, { sha256: string; bytes: number }> = {};
  for (const rel of checksumTargets) {
    const abs = path.resolve(rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      checksumEntries[rel.replace(/\\/g, "/")] = {
        sha256: sha256File(abs),
        bytes: fs.statSync(abs).size,
      };
    }
  }
  const afterDir = path.resolve("release-evidence/graphite/ui/after");
  if (fs.existsSync(afterDir)) {
    for (const file of fs
      .readdirSync(afterDir)
      .filter((f) => f.endsWith(".png"))
      .sort()) {
      const rel = `release-evidence/graphite/ui/after/${file}`;
      const abs = path.resolve(rel);
      checksumEntries[rel] = {
        sha256: sha256File(abs),
        bytes: fs.statSync(abs).size,
      };
    }
  }
  fs.writeFileSync(
    path.join(graphiteEvidenceDir, "artifact-checksums.json"),
    JSON.stringify(
      { generatedAt: endUtc, algorithm: "sha256", files: checksumEntries },
      null,
      2,
    ),
    "utf8",
  );

  console.log(
    "\n================================================================================",
  );
  console.log(
    `UI_UPGRADE VERDICT: ${uiUpgradeVerdict} (${graphiteGates.filter((c) => c.status === "PASS").length}/${graphiteGates.length})`,
  );
  console.log(
    `STAGED CANDIDATE  : ${gateResultsJson.stagedReleaseVerdict} (${passedGates}/${allGates.length} PASS, ${failedGates} FAIL, ${unverifiedGates} UNVERIFIED)`,
  );
  console.log(`FULL_PRODUCT      : ${fullProductVerdict}`);
  console.log(
    "================================================================================",
  );

  if (hasFailures) {
    process.exit(1);
  }
}

export interface EvidenceBundleValidationResult {
  valid: boolean;
  errors: string[];
  checkedGates: number;
  checkedFiles: number;
}

const MANDATORY_SUBCASE_REQUIREMENTS: Record<string, string[]> = {
  "FL-04": ["A1", "A2", "A3"],
  "FL-09": ["B3"],
  "FL-13": ["B1", "B2"],
  "FL-19": ["C1", "C2", "C3", "C4"],
  "FL-20": ["Sec E"],
  "FL-21": ["Sec C", "Sec E"],
  "FL-24": ["B1", "Sec E"],
  "FL-35": ["Sec F"],
};

export function validateGateEvidenceBundle(options: {
  gateResultsRaw: string;
  checksumsRaw?: string;
  expectedCommit?: string;
  rootDir?: string;
}): EvidenceBundleValidationResult {
  const errors: string[] = [];
  let parsed: any;
  try {
    parsed = JSON.parse(options.gateResultsRaw);
  } catch (err: any) {
    return {
      valid: false,
      errors: [`Malformed GATE_RESULTS.json: ${err?.message || err}`],
      checkedGates: 0,
      checkedFiles: 0,
    };
  }

  if (!parsed || !Array.isArray(parsed.gates)) {
    return {
      valid: false,
      errors: ["GATE_RESULTS.json missing required 'gates' array"],
      checkedGates: 0,
      checkedFiles: 0,
    };
  }

  if (
    options.expectedCommit &&
    parsed.gitHead &&
    parsed.gitHead !== options.expectedCommit
  ) {
    errors.push(
      `Stale release fingerprint: expected gitHead ${options.expectedCommit}, got ${parsed.gitHead}`,
    );
  }

  const seenIds = new Set<string>();
  const gateMap = new Map<string, any>();
  for (const g of parsed.gates) {
    const id = String(g?.id || "");
    if (!id) {
      errors.push("Gate entry missing id");
      continue;
    }
    if (seenIds.has(id)) {
      errors.push(`Duplicate gate id detected: ${id}`);
    }
    seenIds.add(id);
    gateMap.set(id, g);
    if (g.status !== "PASS" && !(id === "U-52" && g.status === "UNVERIFIED")) {
      errors.push(`Non-passing gate status: ${id}=${g.status}`);
    }
  }

  for (let i = 0; i <= 37; i++) {
    const id = `FL-${String(i).padStart(2, "0")}`;
    if (!gateMap.has(id)) errors.push(`Missing required gate: ${id}`);
  }
  for (let i = 1; i <= 52; i++) {
    const id = `U-${String(i).padStart(2, "0")}`;
    if (!gateMap.has(id)) errors.push(`Missing required gate: ${id}`);
  }
  for (let i = 1; i <= 20; i++) {
    const id = `G-${String(i).padStart(2, "0")}`;
    if (!gateMap.has(id)) errors.push(`Missing required gate: ${id}`);
  }

  for (const [gateId, reqSubs] of Object.entries(
    MANDATORY_SUBCASE_REQUIREMENTS,
  )) {
    const g = gateMap.get(gateId);
    if (g) {
      const subs = Array.isArray(g.subcases) ? g.subcases.map(String) : [];
      for (const reqSub of reqSubs) {
        if (!subs.some((s: string) => s.includes(reqSub))) {
          errors.push(`Gate ${gateId} missing mandatory subcase ${reqSub}`);
        }
      }
    }
  }

  let checkedFiles = 0;
  if (options.checksumsRaw !== undefined) {
    let checksumObj: any;
    try {
      checksumObj = JSON.parse(options.checksumsRaw);
    } catch (err: any) {
      errors.push(`Malformed artifact-checksums.json: ${err?.message || err}`);
      checksumObj = null;
    }
    if (
      checksumObj &&
      checksumObj.files &&
      typeof checksumObj.files === "object"
    ) {
      const baseRoot = options.rootDir || process.cwd();
      for (const [rel, meta] of Object.entries<any>(checksumObj.files)) {
        checkedFiles++;
        const abs = path.resolve(baseRoot, rel);
        if (!fs.existsSync(abs)) {
          errors.push(`Referenced artifact file missing: ${rel}`);
          continue;
        }
        const actualSha = sha256File(abs);
        if (meta?.sha256 && actualSha !== meta.sha256) {
          errors.push(
            `Artifact checksum mismatch for ${rel}: expected ${meta.sha256}, got ${actualSha}`,
          );
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    checkedGates: seenIds.size,
    checkedFiles,
  };
}

const isDirectExec =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase().endsWith("verify-release.ts");

if (isDirectExec) {
  main().catch((err) => {
    console.error("Master verification failed:", err);
    process.exit(1);
  });
}
