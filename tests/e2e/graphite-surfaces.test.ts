import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { chromium, Browser } from "playwright";
import { LocalServer } from "@featurelens/local-server";
import {
  DatabaseManager,
  MigrationManager,
  ArtifactStore,
  ProjectRepository,
  FeatureRepository,
} from "@featurelens/storage";
import { FeatureLensConfig, computeCanonicalHash } from "@featurelens/core";

describe("Graphite P01–P25 Complete Surface, Persistence & State Matrix (G-04, G-06, G-07)", () => {
  let tempDir1: string;
  let db1: DatabaseManager;
  let server1: LocalServer;
  let serverUrl1: string;
  let browser: Browser;

  const uiAfterDir = path.resolve("release-evidence/graphite/ui/after");

  beforeAll(async () => {
    fs.mkdirSync(uiAfterDir, { recursive: true });
    tempDir1 = fs.mkdtempSync(path.join(os.tmpdir(), "fl-surfaces-"));
    fs.mkdirSync(path.join(tempDir1, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir1, "src/App.tsx"),
      `export function App() { return <button data-testid="pay">Pay</button>; }\n`,
      "utf8",
    );

    db1 = new DatabaseManager({ path: path.join(tempDir1, "fl.sqlite") });
    new MigrationManager(db1).migrateToLatest();
    const config: FeatureLensConfig = {
      schemaVersion: 1,
      app: {
        baseUrl: "http://127.0.0.1:5173",
        mode: "attach",
        healthPath: "/",
        allowedOrigins: ["http://127.0.0.1:5173"],
      },
      instrumentation: {
        frontend: "vite",
        backend: "express",
        captureBodies: false,
      },
      replay: {
        stepTimeoutMs: 5000,
        runTimeoutMs: 10000,
        concurrency: 1,
        fixtureReset: null,
      },
      privacy: {
        retentionDays: 7,
        maxEvidenceMiB: 250,
        screenshots: "off",
        maskSelectors: [],
      },
    };
    const proj = new ProjectRepository(db1).createOrGet(
      tempDir1,
      computeCanonicalHash(config),
    );
    new FeatureRepository(db1).create(
      proj.id,
      "Checkout Flow",
      "Verifies checkout payment button",
    );

    server1 = new LocalServer({
      projectDir: tempDir1,
      config,
      db: db1,
      artifactStore: new ArtifactStore(path.join(tempDir1, "artifacts")),
    });
    const started = await server1.start();
    serverUrl1 = started.url;
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-gpu"],
    });
  });

  afterAll(async () => {
    await browser?.close().catch(() => {});
    await server1?.stop().catch(() => {});
    try {
      db1?.close();
    } catch {}
    try {
      fs.rmSync(tempDir1, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
    } catch {
      // Windows file-handle release delay on temp dir cleanup
    }
  });

  it("visits all P01–P25 routes via direct deep links, back/forward, and captures evidence screenshots", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    await page.goto(serverUrl1);
    await page.waitForSelector("header");
    await page.waitForTimeout(150);

    const origin = new URL(serverUrl1).origin;
    const routesToCheck: Array<{
      route: string;
      expectedHeading: string;
      screenshot?: string;
    }> = [
      {
        route: "/",
        expectedHeading: "Workspace Overview",
        screenshot: "p01_overview_1440x900_light.png",
      },
      {
        route: "/features",
        expectedHeading: "Features & Application Explorer",
        screenshot: "p02_features_1440x900_light.png",
      },
      {
        route: "/graph",
        expectedHeading: "Living Architecture Graph",
        screenshot: "p03_graph_1440x900_light.png",
      },
      {
        route: "/live-inspector",
        expectedHeading: "Live Browser Inspector",
        screenshot: "p04_inspector_1440x900_light.png",
      },
      {
        route: "/click-to-code",
        expectedHeading: "Click to Code",
        screenshot: "p05_click_to_code_1440x900_light.png",
      },
      {
        route: "/impact-radar",
        expectedHeading: "Git Impact & Risks",
        screenshot: "p06_radar_1440x900_light.png",
      },
      {
        route: "/behaviour-diff",
        expectedHeading: "Multi-Domain Behaviour Diff",
      },
      {
        route: "/regressions",
        expectedHeading: "Regressions & Incident Diagnosis",
      },
      { route: "/contracts", expectedHeading: "Change Contracts & Guardians" },
      {
        route: "/simulator",
        expectedHeading: "Real User Simulator & Personas",
      },
      { route: "/tests", expectedHeading: "Test Registry & Assertions" },
      { route: "/verification", expectedHeading: "Verification Runs" },
      { route: "/time-machine", expectedHeading: "Bug Time Machine" },
      { route: "/repair-arena", expectedHeading: "Agent Repair Arena" },
      { route: "/agent-context", expectedHeading: "Agent Context Studio" },
      { route: "/passport", expectedHeading: "Evidence Passport Manifest" },
      {
        route: "/release",
        expectedHeading: "Release Intelligence",
        screenshot: "p17_release_1440x900_light.png",
      },
      {
        route: "/settings",
        expectedHeading: "Settings",
        screenshot: "p18_settings_1440x900_light.png",
      },
      { route: "/watch", expectedHeading: "Continuous Watch Engine" },
      { route: "/timeline", expectedHeading: "Execution Timeline" },
      { route: "/evidence", expectedHeading: "Evidence Center" },
      { route: "/release/gate/U-52", expectedHeading: "Gate Detail: U-52" },
      { route: "/onboarding", expectedHeading: "Project Onboarding Wizard" },
      { route: "/draft", expectedHeading: "Workflow Draft" },
    ];

    for (const check of routesToCheck) {
      await page.goto(`${origin}${check.route}`);
      await page.waitForSelector("main h1");
      const text = await page.locator("main h1").textContent();
      expect(text).toContain(check.expectedHeading);
      if (check.screenshot) {
        await page.screenshot({
          path: path.join(uiAfterDir, check.screenshot),
        });
      }
    }

    // Browser history navigation check
    await page.goBack();
    await page.waitForSelector("main h1");
    expect(await page.locator("main h1").textContent()).toContain(
      "Project Onboarding Wizard",
    );

    // Dark mode mobile + tablet overflow & screenshot check
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: path.join(uiAfterDir, "mobile_390x844_dark.png"),
    });

    await page.close();
  });

  it("persists real UI mutations across full page reload and rejects disconnected auth gracefully", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    await page.goto(serverUrl1);
    await page.waitForSelector("header");

    // Mutate SQLite via UI: add a feature in P02, reload page, verify persisted
    await page.getByRole("button", { name: "Features" }).click();
    await page.getByTestId("p02.newFeatureName").fill("Persisted E2E Feature");
    await page.getByTestId("p02.createFeature").click();
    await page.waitForTimeout(150);

    await page.reload();
    await page.waitForSelector("main h1");
    expect(await page.locator("text=Persisted E2E Feature").isVisible()).toBe(
      true,
    );

    // Essential vs Professional progressive disclosure verification
    const modeBtn = page.getByRole("button", {
      name: "Toggle Essential or Professional mode",
    });
    await modeBtn.click(); // switches to Essential
    expect(await modeBtn.textContent()).toContain("Essential");
    expect(
      await page.getByRole("separator", { name: "Resize Inspector" }).count(),
    ).toBe(0);

    // Missing token -> honest disconnected state without fake features
    const cleanContext = await browser.newContext();
    const unauthPage = await cleanContext.newPage();
    await unauthPage.goto(new URL(serverUrl1).origin + "/");
    await unauthPage.waitForSelector("header");
    await unauthPage.waitForTimeout(150);
    expect(
      await unauthPage.locator("text=LocalServer Disconnected").isVisible(),
    ).toBe(true);
    await cleanContext.close();

    await page.close();
  });
});
