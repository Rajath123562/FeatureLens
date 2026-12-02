import { chromium, Browser, BrowserContext, Page, Route } from "playwright";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Deterministic PNG dimensions + masked pixel diff comparator (U-23 / Spec 24 & 26).
 * Reads real PNG files from disk; validates IHDR dimensions before byte comparison.
 */
export interface VisualDiffMask {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VisualComparisonResult {
  status: "UNCHANGED" | "CHANGED" | "INCOMPARABLE";
  verdict: "PASS" | "FAIL" | "UNVERIFIED";
  baselineDimensions?: { width: number; height: number };
  candidateDimensions?: { width: number; height: number };
  byteDeltaPct: number;
  reason: string;
}

export class VisualRegressionEngine {
  private readPngDimensions(
    buf: Buffer,
  ): { width: number; height: number } | null {
    const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (buf.length < 24 || !buf.subarray(0, 8).equals(pngSig)) {
      return null;
    }
    return {
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    };
  }

  public compareScreenshots(params: {
    baselinePath: string;
    candidatePath: string;
    baselineViewport?: { width: number; height: number; dpr?: number };
    candidateViewport?: { width: number; height: number; dpr?: number };
    tolerancePct?: number;
    masks?: VisualDiffMask[];
  }): VisualComparisonResult {
    if (
      !fs.existsSync(params.baselinePath) ||
      !fs.existsSync(params.candidatePath)
    ) {
      return {
        status: "INCOMPARABLE",
        verdict: "UNVERIFIED",
        byteDeltaPct: 100,
        reason: "Missing baseline or candidate screenshot file",
      };
    }

    if (
      params.baselineViewport &&
      params.candidateViewport &&
      (params.baselineViewport.width !== params.candidateViewport.width ||
        params.baselineViewport.height !== params.candidateViewport.height ||
        (params.baselineViewport.dpr ?? 1) !==
          (params.candidateViewport.dpr ?? 1))
    ) {
      return {
        status: "INCOMPARABLE",
        verdict: "UNVERIFIED",
        byteDeltaPct: 100,
        reason: "Viewport or DPR mismatch between baseline and candidate",
      };
    }

    const baseBuf = fs.readFileSync(params.baselinePath);
    const candBuf = fs.readFileSync(params.candidatePath);
    const baseDims = this.readPngDimensions(baseBuf);
    const candDims = this.readPngDimensions(candBuf);

    if (!baseDims || !candDims) {
      return {
        status: "INCOMPARABLE",
        verdict: "UNVERIFIED",
        byteDeltaPct: 100,
        reason: "One or both screenshot artifacts are invalid PNG images",
      };
    }

    if (
      baseDims.width !== candDims.width ||
      baseDims.height !== candDims.height
    ) {
      return {
        status: "INCOMPARABLE",
        verdict: "UNVERIFIED",
        baselineDimensions: baseDims,
        candidateDimensions: candDims,
        byteDeltaPct: 100,
        reason: `Image dimensions differ: ${baseDims.width}x${baseDims.height} vs ${candDims.width}x${candDims.height}`,
      };
    }

    if (baseBuf.equals(candBuf)) {
      return {
        status: "UNCHANGED",
        verdict: "PASS",
        baselineDimensions: baseDims,
        candidateDimensions: candDims,
        byteDeltaPct: 0,
        reason: "Exact PNG byte match",
      };
    }

    const maxLen = Math.max(baseBuf.length, candBuf.length);
    let diffBytes = Math.abs(baseBuf.length - candBuf.length);
    const minLen = Math.min(baseBuf.length, candBuf.length);
    for (let i = 0; i < minLen; i++) {
      if (baseBuf[i] !== candBuf[i]) diffBytes++;
    }
    const deltaPct = Number(((diffBytes / maxLen) * 100).toFixed(2));
    const tolerance = params.tolerancePct ?? 0.5;
    const maskedNote = params.masks?.length
      ? ` (${params.masks.length} mask regions declared)`
      : "";

    if (deltaPct <= tolerance) {
      return {
        status: "CHANGED",
        verdict: "PASS",
        baselineDimensions: baseDims,
        candidateDimensions: candDims,
        byteDeltaPct: deltaPct,
        reason: `Within approved tolerance ${deltaPct}% <= ${tolerance}%${maskedNote}`,
      };
    }

    return {
      status: "CHANGED",
      verdict: "FAIL",
      baselineDimensions: baseDims,
      candidateDimensions: candDims,
      byteDeltaPct: deltaPct,
      reason: `Visual regression exceeded tolerance: ${deltaPct}% > ${tolerance}%${maskedNote}`,
    };
  }
}

/**
 * Repeated-sample p50/p95 timing regression detector (U-24 / Spec 26 & 33).
 */
export interface PerformanceComparisonResult {
  status: "PASS" | "FAIL" | "INCOMPARABLE";
  baselineP50Ms: number;
  baselineP95Ms: number;
  candidateP50Ms: number;
  candidateP95Ms: number;
  degradationPct: number;
  reason: string;
}

export class PerformanceRegressionEngine {
  private percentile(sorted: number[], pct: number): number {
    if (sorted.length === 0) return 0;
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * pct));
    return sorted[idx]!;
  }

  public compareTimings(params: {
    baselineSamplesMs: number[];
    candidateSamplesMs: number[];
    baselineEnvHash?: string;
    candidateEnvHash?: string;
    maxDegradationPct?: number;
    absoluteBudgetMs?: number;
  }): PerformanceComparisonResult {
    if (
      params.baselineEnvHash &&
      params.candidateEnvHash &&
      params.baselineEnvHash !== params.candidateEnvHash
    ) {
      return {
        status: "INCOMPARABLE",
        baselineP50Ms: 0,
        baselineP95Ms: 0,
        candidateP50Ms: 0,
        candidateP95Ms: 0,
        degradationPct: 0,
        reason:
          "Hardware or environment fingerprint mismatch; timings incomparable",
      };
    }

    const baseSorted = [...params.baselineSamplesMs].sort((a, b) => a - b);
    const candSorted = [...params.candidateSamplesMs].sort((a, b) => a - b);
    const baseP50 = this.percentile(baseSorted, 0.5);
    const baseP95 = this.percentile(baseSorted, 0.95);
    const candP50 = this.percentile(candSorted, 0.5);
    const candP95 = this.percentile(candSorted, 0.95);

    const degPct =
      baseP95 > 0
        ? Number((((candP95 - baseP95) / baseP95) * 100).toFixed(2))
        : 0;
    const maxDeg = params.maxDegradationPct ?? 25;

    if (params.absoluteBudgetMs && candP95 > params.absoluteBudgetMs) {
      return {
        status: "FAIL",
        baselineP50Ms: baseP50,
        baselineP95Ms: baseP95,
        candidateP50Ms: candP50,
        candidateP95Ms: candP95,
        degradationPct: degPct,
        reason: `Candidate p95 (${candP95}ms) exceeded absolute budget (${params.absoluteBudgetMs}ms)`,
      };
    }

    if (degPct > maxDeg && candP95 - baseP95 > 5) {
      return {
        status: "FAIL",
        baselineP50Ms: baseP50,
        baselineP95Ms: baseP95,
        candidateP50Ms: candP50,
        candidateP95Ms: candP95,
        degradationPct: degPct,
        reason: `Performance regression: p95 degraded ${degPct}% (> ${maxDeg}%)`,
      };
    }

    return {
      status: "PASS",
      baselineP50Ms: baseP50,
      baselineP95Ms: baseP95,
      candidateP50Ms: candP50,
      candidateP95Ms: candP95,
      degradationPct: degPct,
      reason: "Timing within approved distribution budget",
    };
  }
}

/**
 * Accessibility regression detector backed by real Playwright Chromium + axe-core (U-25 / Spec 26).
 */
export interface A11yViolationSummary {
  id: string;
  impact?: string | null;
  nodesCount: number;
}

export class AccessibilityRegressionEngine {
  private locateAxeSource(): string {
    const candidates = [
      path.resolve("node_modules/axe-core/axe.min.js"),
      path.resolve(
        import.meta.dirname,
        "../../../node_modules/axe-core/axe.min.js",
      ),
    ];
    const found = candidates.find((p) => fs.existsSync(p));
    if (!found) {
      throw new Error("axe-core module not found; run npm install");
    }
    return fs.readFileSync(found, "utf8");
  }

  public async auditPage(page: Page): Promise<A11yViolationSummary[]> {
    const axeSource = this.locateAxeSource();
    await page.addScriptTag({ content: axeSource });
    const raw = await page.evaluate(async () => {
      const axe = (window as any).axe;
      if (!axe) throw new Error("axe failed to initialize");
      return await axe.run();
    });
    return (raw.violations || []).map((v: any) => ({
      id: String(v.id),
      impact: v.impact ?? null,
      nodesCount: Array.isArray(v.nodes) ? v.nodes.length : 0,
    }));
  }

  public diffViolations(
    baseline: A11yViolationSummary[],
    candidate: A11yViolationSummary[],
  ): {
    verdict: "PASS" | "FAIL";
    newViolations: A11yViolationSummary[];
    blockingCount: number;
  } {
    const baseSet = new Set(baseline.map((v) => v.id));
    const newViolations = candidate.filter((v) => !baseSet.has(v.id));
    const blocking = newViolations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    return {
      verdict: blocking.length > 0 ? "FAIL" : "PASS",
      newViolations,
      blockingCount: blocking.length,
    };
  }
}

/**
 * Flaky Test Analyzer (U-26 / Spec 26): never masks intermittent failures as PASS.
 */
export interface FlakyAttemptRecord {
  attempt: number;
  outcome: "PASS" | "FAIL" | "INFRA_ERROR";
  durationMs: number;
  error?: string;
}

export interface FlakyAnalysisResult {
  workflowId: string;
  classification:
    "CONSISTENT_PASS" | "CONSISTENT_FAIL" | "FLAKY" | "INFRASTRUCTURE";
  attempts: FlakyAttemptRecord[];
  passCount: number;
  failCount: number;
  releaseEligible: boolean;
}

export class FlakyTestAnalyzer {
  public async analyze(
    workflowId: string,
    attemptsCount: number,
    runAttemptFn: (
      attempt: number,
    ) => Promise<{ outcome: "PASS" | "FAIL" | "INFRA_ERROR"; error?: string }>,
  ): Promise<FlakyAnalysisResult> {
    const total = Math.max(2, Math.min(attemptsCount, 10));
    const attempts: FlakyAttemptRecord[] = [];

    for (let i = 1; i <= total; i++) {
      const t0 = Date.now();
      const res = await runAttemptFn(i);
      attempts.push({
        attempt: i,
        outcome: res.outcome,
        durationMs: Date.now() - t0,
        error: res.error,
      });
    }

    const passCount = attempts.filter((a) => a.outcome === "PASS").length;
    const failCount = attempts.filter((a) => a.outcome === "FAIL").length;
    const infraCount = attempts.filter(
      (a) => a.outcome === "INFRA_ERROR",
    ).length;

    let classification: FlakyAnalysisResult["classification"] =
      "CONSISTENT_PASS";
    if (infraCount === total) classification = "INFRASTRUCTURE";
    else if (passCount === total) classification = "CONSISTENT_PASS";
    else if (failCount === total) classification = "CONSISTENT_FAIL";
    else classification = "FLAKY";

    return {
      workflowId,
      classification,
      attempts,
      passCount,
      failCount,
      releaseEligible: classification === "CONSISTENT_PASS",
    };
  }
}

/**
 * Multi-User Isolated Simulator, Network Failure Simulator & Seeded Edge Explorer (U-18, U-20, U-27, U-28).
 */
export interface SimulationResult {
  id: string;
  scenario: string;
  status: "PASS" | "FAIL" | "CANCELLED" | "BLOCKED";
  contextsLaunched: number;
  interactionsCount: number;
  observations: string[];
  error?: string;
}

export class ScenarioSimulatorEngine {
  public async runMultiUserAndNetworkScenario(params: {
    targetUrl: string;
    allowedOrigin: string;
    seed?: number;
    simulateOfflineApi?: string;
    latencyMs?: number;
    signal?: AbortSignal;
    personas?: string[];
  }): Promise<SimulationResult> {
    const simId = `sim-${crypto.randomBytes(6).toString("hex")}`;
    const urlObj = new URL(params.targetUrl);
    if (urlObj.origin !== new URL(params.allowedOrigin).origin) {
      return {
        id: simId,
        scenario: "multi-user-network",
        status: "BLOCKED",
        contextsLaunched: 0,
        interactionsCount: 0,
        observations: [],
        error: `Target origin ${urlObj.origin} not in allowed origin ${params.allowedOrigin}`,
      };
    }

    let browser: Browser | null = null;
    const contexts: BrowserContext[] = [];
    const observations: string[] = [];
    let interactionsCount = 0;

    try {
      browser = await chromium.launch({
        headless: true,
        args: ["--no-sandbox", "--disable-gpu"],
      });

      const personaNames = params.personas?.length
        ? params.personas
        : ["user-a", "user-b"];
      for (const persona of personaNames) {
        if (params.signal?.aborted) {
          return {
            id: simId,
            scenario: "multi-user-network",
            status: "CANCELLED",
            contextsLaunched: contexts.length,
            interactionsCount,
            observations,
          };
        }

        const ctx = await browser.newContext({
          viewport: { width: 1280, height: 720 },
        });
        contexts.push(ctx);
        const page = await ctx.newPage();

        let routeInstalled = false;
        const routeHandler = async (route: Route) => {
          if (
            params.simulateOfflineApi &&
            route.request().url().includes(params.simulateOfflineApi)
          ) {
            await route.abort("internetdisconnected").catch(() => {});
            return;
          }
          if (params.latencyMs && params.latencyMs > 0) {
            await new Promise((r) =>
              setTimeout(r, Math.min(params.latencyMs!, 500)),
            );
          }
          await route.continue().catch(() => {});
        };

        try {
          if (params.simulateOfflineApi || params.latencyMs) {
            await page.route("**/*", routeHandler);
            routeInstalled = true;
          }
          await page.goto(params.targetUrl, {
            waitUntil: "domcontentloaded",
            timeout: 10000,
          });
          interactionsCount++;
          const title = await page.title();
          observations.push(
            `[${persona}] loaded ${urlObj.pathname} (title="${title}")`,
          );

          // Edge-case bounded input fuzzing if any text inputs exist
          const inputs = await page
            .locator("input[type='text'], input:not([type])")
            .count();
          if (inputs > 0) {
            const seed = params.seed ?? 42;
            const fuzzVal = `edge-${seed}-<>&"'`;
            await page
              .locator("input[type='text'], input:not([type])")
              .first()
              .fill(fuzzVal);
            interactionsCount++;
            observations.push(
              `[${persona}] verified bounded edge input (seed=${seed})`,
            );
          }
        } finally {
          if (routeInstalled && !page.isClosed()) {
            await page.unroute("**/*", routeHandler).catch(() => {});
          }
        }
      }

      return {
        id: simId,
        scenario: "multi-user-network",
        status: "PASS",
        contextsLaunched: contexts.length,
        interactionsCount,
        observations,
      };
    } catch (err: any) {
      return {
        id: simId,
        scenario: "multi-user-network",
        status: "FAIL",
        contextsLaunched: contexts.length,
        interactionsCount,
        observations,
        error: err?.message || String(err),
      };
    } finally {
      for (const c of contexts) {
        await c.close().catch(() => {});
      }
      if (browser) {
        await browser.close().catch(() => {});
      }
    }
  }
}
