import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { chromium, Browser, Page } from "playwright";
import { LocalServer } from "@featurelens/local-server";
import {
  DatabaseManager,
  MigrationManager,
  ArtifactStore,
  ProjectRepository,
  FeatureRepository,
} from "@featurelens/storage";
import { FeatureLensConfig, computeCanonicalHash } from "@featurelens/core";
import { AccessibilityRegressionEngine } from "@featurelens/replay";

describe("Workbench WCAG 2.2 AA Accessibility Audit via real axe-core (G-16)", () => {
  let tempDir: string;
  let db: DatabaseManager;
  let server: LocalServer;
  let serverUrl: string;
  let browser: Browser;
  let page: Page;

  const screenshotDir = path.resolve(
    "release-evidence/ultimate-audit/screenshots",
  );

  beforeAll(async () => {
    fs.mkdirSync(screenshotDir, { recursive: true });
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-a11y-test-"));
    db = new DatabaseManager({ path: path.join(tempDir, "fl.sqlite") });
    new MigrationManager(db).migrateToLatest();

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
    const proj = new ProjectRepository(db).createOrGet(
      tempDir,
      computeCanonicalHash(config),
    );
    new FeatureRepository(db).create(
      proj.id,
      "Checkout Flow",
      "Protected checkout flow",
    );

    server = new LocalServer({
      projectDir: tempDir,
      config,
      db,
      artifactStore: new ArtifactStore(path.join(tempDir, "artifacts")),
    });
    const started = await server.start();
    serverUrl = started.url;

    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-gpu"],
    });
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      bypassCSP: true,
    });
    page = await ctx.newPage();
    await page.goto(serverUrl);
    await page.waitForSelector("header");
  });

  afterAll(async () => {
    await browser?.close().catch(() => {});
    await server?.stop().catch(() => {});
    try {
      db?.close();
    } catch {}
    try {
      fs.rmSync(tempDir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    } catch {}
  });

  it("passes real axe-core audit with zero serious/critical violations in Light & Dark themes", async () => {
    const engine = new AccessibilityRegressionEngine();
    const pagesToCheck = [
      "Workspace",
      "Features",
      "Changes",
      "Runs",
      "Settings",
    ];

    for (const themeMode of ["light", "dark"] as const) {
      if (themeMode === "dark") {
        await page.getByRole("button", { name: "Toggle theme" }).click();
        await page.waitForTimeout(80);
      }

      for (const navName of pagesToCheck) {
        await page.getByRole("button", { name: navName, exact: true }).click();
        await page.waitForTimeout(80);
        const violations = await engine.auditPage(page);
        const blocking = violations.filter(
          (v) => v.impact === "critical" || v.impact === "serious",
        );
        expect(
          blocking,
          `Found blocking a11y violations on ${navName} (${themeMode}): ${JSON.stringify(blocking)}`,
        ).toEqual([]);
      }

      await page
        .getByRole("button", { name: "Workspace", exact: true })
        .click();
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.screenshot({
        path: path.join(screenshotDir, `workbench-${themeMode}-1440x900.png`),
      });
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.screenshot({
        path: path.join(screenshotDir, `workbench-${themeMode}-1280x720.png`),
      });
      await page.setViewportSize({ width: 1440, height: 900 });
    }
  });
});
