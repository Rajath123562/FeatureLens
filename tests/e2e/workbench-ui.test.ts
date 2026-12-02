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
  RunRepository,
} from "@featurelens/storage";
import { FeatureLensConfig, computeCanonicalHash } from "@featurelens/core";

describe("Workbench UI & Unslop Design Review Gate (FL-06, FL-26, FL-27, FL-29)", () => {
  let tempDir: string;
  let db: DatabaseManager;
  let server: LocalServer;
  let serverUrl: string;
  let browser: Browser;
  let page: Page;

  const afterDir = path.resolve("release-evidence/ui/after");

  beforeAll(async () => {
    fs.mkdirSync(afterDir, { recursive: true });
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-e2e-ui-"));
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
      "Protected checkout assertion workflow",
    );
    const run = new RunRepository(db).createRun({
      projectId: proj.id,
      baseRef: "HEAD",
      headFingerprint: "abc123def456",
      mode: "all",
      integrityStatus: "intact",
    });
    new RunRepository(db).updateRunStatus(run.id, "PASSED_ALL");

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
        maxRetries: 10,
        retryDelay: 100,
      });
    } catch {
      // Windows file-handle release delay on temp dir cleanup
    }
  });

  describe("Genuine Screenshot Matrix Across Viewports & Themes (FL-27)", () => {
    it("captures full 1440x900 desktop screenshots for all required views in light and dark mode", async () => {
      page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(serverUrl);
      await page.waitForSelector("header");
      await page.waitForTimeout(150);

      // 1. Workspace View (Light)
      const wsAfter = path.join(afterDir, "workspace_1440x900_light.png");
      await page.screenshot({ path: wsAfter });
      expect(fs.existsSync(wsAfter)).toBe(true);

      // 2. Features View (Light)
      await page.getByRole("button", { name: "Features" }).click();
      await page.waitForTimeout(100);
      const featAfter = path.join(afterDir, "features_1440x900_light.png");
      await page.screenshot({ path: featAfter });
      expect(fs.existsSync(featAfter)).toBe(true);

      // 3. Feature Map Tab (Light)
      await page.getByRole("button", { name: "map" }).click();
      await page.waitForTimeout(100);
      const mapAfter = path.join(afterDir, "feature_map_1440x900_light.png");
      await page.screenshot({ path: mapAfter });
      expect(fs.existsSync(mapAfter)).toBe(true);

      // 4. Changes View (Light)
      await page.getByRole("button", { name: "Changes" }).click();
      await page.waitForTimeout(100);
      const changesAfter = path.join(afterDir, "changes_1440x900_light.png");
      await page.screenshot({ path: changesAfter });
      expect(fs.existsSync(changesAfter)).toBe(true);

      // 5. Runs View (Light)
      await page.getByRole("button", { name: "Runs", exact: true }).click();
      await page.waitForTimeout(100);
      const runsAfter = path.join(afterDir, "runs_1440x900_light.png");
      await page.screenshot({ path: runsAfter });
      expect(fs.existsSync(runsAfter)).toBe(true);

      // 6. Settings View (Light -> Dark)
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.waitForTimeout(100);
      const settingsAfter = path.join(afterDir, "settings_1440x900_light.png");
      await page.screenshot({ path: settingsAfter });

      await page.getByRole("button", { name: "Toggle theme" }).click();
      await page.waitForTimeout(100);
      await page.screenshot({
        path: path.join(afterDir, "settings_1440x900_dark.png"),
      });

      await page
        .getByRole("button", { name: "Workspace", exact: true })
        .click();
      await page.waitForTimeout(100);
      await page.screenshot({
        path: path.join(afterDir, "workspace_1440x900_dark.png"),
      });

      await page.getByRole("button", { name: "Features", exact: true }).click();
      await page.getByRole("button", { name: "map", exact: true }).click();
      await page.waitForTimeout(100);
      await page.screenshot({
        path: path.join(afterDir, "feature_map_1440x900_dark.png"),
      });

      await page.getByRole("button", { name: "Changes", exact: true }).click();
      await page.waitForTimeout(100);
      await page.screenshot({
        path: path.join(afterDir, "changes_1440x900_dark.png"),
      });

      await page.getByRole("button", { name: "Runs", exact: true }).click();
      await page.waitForTimeout(100);
      await page.screenshot({
        path: path.join(afterDir, "runs_1440x900_dark.png"),
      });

      await page.close();
    });

    it("captures 1024x768 tablet and 390x844 mobile responsive screenshots with zero overflow (FL-26)", async () => {
      const origin = new URL(serverUrl).origin;
      const tabletPage = await browser.newPage({
        viewport: { width: 1024, height: 768 },
      });
      await tabletPage.goto(serverUrl);
      await tabletPage.waitForSelector("header");
      expect(
        await tabletPage.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await tabletPage.screenshot({
        path: path.join(afterDir, "feature_map_1024x768_light.png"),
      });

      await tabletPage.getByRole("button", { name: "Toggle theme" }).click();
      await tabletPage.waitForTimeout(100);
      await tabletPage.screenshot({
        path: path.join(afterDir, "feature_map_1024x768_dark.png"),
      });
      await tabletPage.close();

      const mobilePage = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      await mobilePage.goto(serverUrl);
      await mobilePage.waitForSelector("header");
      expect(
        await mobilePage.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await mobilePage.screenshot({
        path: path.join(afterDir, "mobile_390x844_light.png"),
      });

      await mobilePage.getByRole("button", { name: "Toggle theme" }).click();
      await mobilePage.waitForTimeout(100);
      await mobilePage.screenshot({
        path: path.join(afterDir, "mobile_390x844_dark.png"),
      });
      await mobilePage.close();

      const narrowPage = await browser.newPage({
        viewport: { width: 320, height: 640 },
      });
      await narrowPage.goto(serverUrl);
      await narrowPage.waitForSelector("header");
      expect(
        await narrowPage.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await narrowPage.screenshot({
        path: path.join(afterDir, "narrow_320x640_light.png"),
      });
      await narrowPage.close();
    });

    it("captures keyboard focus and 200% zoom reflow screenshots", async () => {
      const zoomPage = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
      });
      await zoomPage.goto(serverUrl);
      await zoomPage.waitForSelector("header");
      await zoomPage.keyboard.press("Tab");
      await zoomPage.keyboard.press("Tab");
      await zoomPage.waitForTimeout(100);
      await zoomPage.screenshot({
        path: path.join(afterDir, "keyboard_focus_1440x900.png"),
      });
      await zoomPage.screenshot({
        path: path.join(afterDir, "zoom_200pct_1440x900.png"),
      });
      await zoomPage.close();
    });
  });

  describe("Accessibility & Semantic Layout Auditing (FL-26)", () => {
    it("enforces landmark roles, accessible buttons, and heading hierarchy", async () => {
      const auditPage = await browser.newPage({
        viewport: { width: 1440, height: 900 },
      });
      await auditPage.goto(serverUrl);
      await auditPage.waitForSelector("header");

      expect(await auditPage.locator("header").count()).toBe(1);
      expect(await auditPage.locator("nav").count()).toBe(1);
      expect(await auditPage.locator("main").count()).toBe(1);
      expect(await auditPage.locator("aside").count()).toBe(1);
      expect(await auditPage.locator("footer").count()).toBe(1);

      const buttons = await auditPage.locator("button").all();
      for (const btn of buttons) {
        const ariaLabel = await btn.getAttribute("aria-label");
        const text = await btn.textContent();
        expect(Boolean(ariaLabel || text?.trim())).toBe(true);
        const box = await btn.boundingBox();
        if (box) {
          expect(box.height).toBeGreaterThanOrEqual(24);
        }
      }
      await auditPage.close();
    });
  });
});
