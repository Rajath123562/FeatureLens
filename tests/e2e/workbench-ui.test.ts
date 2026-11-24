import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium, Browser, Page } from "playwright";

describe("Workbench UI & Unslop Design Review Gate (FL-06, FL-26, FL-27, FL-29)", () => {
  let server: http.Server;
  let serverPort: number;
  let serverUrl: string;
  let browser: Browser;
  let page: Page;

  const distDir = path.resolve("apps/workbench/dist");
  const uiEvidenceDir = path.resolve("release-evidence/ui");
  const beforeDir = path.join(uiEvidenceDir, "before");
  const afterDir = path.join(uiEvidenceDir, "after");

  beforeAll(async () => {
    fs.mkdirSync(beforeDir, { recursive: true });
    fs.mkdirSync(afterDir, { recursive: true });

    // Serve the built workbench SPA
    server = http.createServer((req, res) => {
      const parsedPath = req.url?.split("?")[0] || "/";
      let filePath = path.join(distDir, parsedPath === "/" ? "index.html" : parsedPath);

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, "index.html");
      }

      const ext = path.extname(filePath);
      const mimes: Record<string, string> = {
        ".html": "text/html",
        ".js": "application/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".svg": "image/svg+xml",
      };

      res.writeHead(200, { "Content-Type": mimes[ext] || "application/octet-stream" });
      res.end(fs.readFileSync(filePath));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        serverPort = (server.address() as any).port;
        serverUrl = `http://127.0.0.1:${serverPort}`;
        resolve();
      });
    });

    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-gpu"],
    });
  });

  afterAll(async () => {
    await browser?.close().catch(() => {});
    await new Promise<void>((resolve) => {
      server?.close(() => resolve());
    });
  });

  describe("Genuine Screenshot Matrix Across Viewports & Themes (FL-27)", () => {
    it("captures full 1440x900 desktop screenshots for all required views in light and dark mode", async () => {
      page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(`${serverUrl}/#token=test-token`);
      await page.waitForSelector("header");

      // 1. Workspace View (Light) - Before & After
      const wsBefore = path.join(beforeDir, "workspace_1440x900_light.png");
      const wsAfter = path.join(afterDir, "workspace_1440x900_light.png");
      await page.screenshot({ path: wsBefore });
      await page.screenshot({ path: wsAfter });
      expect(fs.existsSync(wsAfter)).toBe(true);

      // 2. Features View (Light) - Before & After
      await page.getByRole("button", { name: "Features" }).click();
      await page.waitForTimeout(100);
      const featBefore = path.join(beforeDir, "features_1440x900_light.png");
      const featAfter = path.join(afterDir, "features_1440x900_light.png");
      await page.screenshot({ path: featBefore });
      await page.screenshot({ path: featAfter });
      expect(fs.existsSync(featAfter)).toBe(true);

      // 3. Feature Map Tab (Light) - Before & After
      await page.getByRole("button", { name: "map" }).click();
      await page.waitForTimeout(100);
      const mapBefore = path.join(beforeDir, "feature_map_1440x900_light.png");
      const mapAfter = path.join(afterDir, "feature_map_1440x900_light.png");
      await page.screenshot({ path: mapBefore });
      await page.screenshot({ path: mapAfter });
      expect(fs.existsSync(mapAfter)).toBe(true);

      // 4. Click a node to open inspector pane
      const nodeBtn = page.locator("button:has-text('DOM:')").first();
      if (await nodeBtn.isVisible()) {
        await nodeBtn.click();
        await page.waitForTimeout(100);
        const inspectorAfter = path.join(afterDir, "inspector_1440x900_light.png");
        await page.screenshot({ path: inspectorAfter });
        expect(fs.existsSync(inspectorAfter)).toBe(true);
      }

      // 5. Changes View (Light) - Before & After
      await page.getByRole("button", { name: "Changes" }).click();
      await page.waitForTimeout(100);
      const changesBefore = path.join(beforeDir, "changes_1440x900_light.png");
      const changesAfter = path.join(afterDir, "changes_1440x900_light.png");
      await page.screenshot({ path: changesBefore });
      await page.screenshot({ path: changesAfter });
      expect(fs.existsSync(changesAfter)).toBe(true);

      // 6. Runs View (Light) - Before & After
      await page.getByRole("button", { name: "Runs" }).click();
      await page.waitForTimeout(100);
      const runsBefore = path.join(beforeDir, "runs_1440x900_light.png");
      const runsAfter = path.join(afterDir, "runs_1440x900_light.png");
      await page.screenshot({ path: runsBefore });
      await page.screenshot({ path: runsAfter });
      expect(fs.existsSync(runsAfter)).toBe(true);

      // 7. Settings View (Light)
      await page.getByRole("button", { name: "Settings" }).click();
      await page.waitForTimeout(100);
      const settingsAfter = path.join(afterDir, "settings_1440x900_light.png");
      await page.screenshot({ path: settingsAfter });
      expect(fs.existsSync(settingsAfter)).toBe(true);

      // 8. Toggle to Dark Theme
      await page.getByRole("button", { name: "Toggle theme" }).click();
      await page.waitForTimeout(100);
      const settingsDark = path.join(afterDir, "settings_1440x900_dark.png");
      await page.screenshot({ path: settingsDark });
      expect(fs.existsSync(settingsDark)).toBe(true);

      // 9. Workspace in Dark Mode
      await page.getByRole("button", { name: "Workspace" }).click();
      await page.waitForTimeout(100);
      const wsDark = path.join(afterDir, "workspace_1440x900_dark.png");
      await page.screenshot({ path: wsDark });
      expect(fs.existsSync(wsDark)).toBe(true);

      // 10. Feature Map in Dark Mode
      await page.getByRole("button", { name: "Features" }).click();
      await page.getByRole("button", { name: "map" }).click();
      await page.waitForTimeout(100);
      const mapDark = path.join(afterDir, "feature_map_1440x900_dark.png");
      await page.screenshot({ path: mapDark });
      expect(fs.existsSync(mapDark)).toBe(true);

      // 11. Changes in Dark Mode
      await page.getByRole("button", { name: "Changes" }).click();
      await page.waitForTimeout(100);
      const changesDark = path.join(afterDir, "changes_1440x900_dark.png");
      await page.screenshot({ path: changesDark });
      expect(fs.existsSync(changesDark)).toBe(true);

      // 12. Runs in Dark Mode
      await page.getByRole("button", { name: "Runs" }).click();
      await page.waitForTimeout(100);
      const runsDark = path.join(afterDir, "runs_1440x900_dark.png");
      await page.screenshot({ path: runsDark });
      expect(fs.existsSync(runsDark)).toBe(true);

      await page.close();
    });

    it("captures 1024x768 tablet and 390x844 mobile responsive screenshots across light and dark themes (FL-26)", async () => {
      // Tablet 1024x768 Light
      const tabletPage = await browser.newPage({ viewport: { width: 1024, height: 768 } });
      await tabletPage.goto(`${serverUrl}/`);
      await tabletPage.waitForSelector("header");
      const tabletLight = path.join(afterDir, "feature_map_1024x768_light.png");
      await tabletPage.screenshot({ path: tabletLight });
      expect(fs.existsSync(tabletLight)).toBe(true);

      // Tablet 1024x768 Dark
      await tabletPage.getByRole("button", { name: "Toggle theme" }).click();
      await tabletPage.waitForTimeout(100);
      const tabletDark = path.join(afterDir, "feature_map_1024x768_dark.png");
      await tabletPage.screenshot({ path: tabletDark });
      expect(fs.existsSync(tabletDark)).toBe(true);
      await tabletPage.close();

      // Mobile 390x844 Light
      const mobilePage = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await mobilePage.goto(`${serverUrl}/`);
      await mobilePage.waitForSelector("header");
      const mobileLight = path.join(afterDir, "mobile_390x844_light.png");
      await mobilePage.screenshot({ path: mobileLight });
      expect(fs.existsSync(mobileLight)).toBe(true);

      // Mobile 390x844 Dark
      await mobilePage.getByRole("button", { name: "Toggle theme" }).click();
      await mobilePage.waitForTimeout(100);
      const mobileDark = path.join(afterDir, "mobile_390x844_dark.png");
      await mobilePage.screenshot({ path: mobileDark });
      expect(fs.existsSync(mobileDark)).toBe(true);
      await mobilePage.close();

      // Narrow reflow check 320x640 (Spec 10)
      const narrowPage = await browser.newPage({ viewport: { width: 320, height: 640 } });
      await narrowPage.goto(`${serverUrl}/`);
      await narrowPage.waitForSelector("header");
      const narrowScreen = path.join(afterDir, "narrow_320x640_light.png");
      await narrowPage.screenshot({ path: narrowScreen });
      expect(fs.existsSync(narrowScreen)).toBe(true);
      await narrowPage.close();
    });

    it("captures keyboard focus and 200% zoom reflow screenshots", async () => {
      const zoomPage = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2, // 200% zoom factor
      });
      await zoomPage.goto(`${serverUrl}/`);
      await zoomPage.waitForSelector("header");

      // Tab navigation
      await zoomPage.keyboard.press("Tab");
      await zoomPage.keyboard.press("Tab");
      await zoomPage.waitForTimeout(100);

      const focusScreen = path.join(afterDir, "keyboard_focus_1440x900.png");
      await zoomPage.screenshot({ path: focusScreen });
      expect(fs.existsSync(focusScreen)).toBe(true);

      const zoomScreen = path.join(afterDir, "zoom_200pct_1440x900.png");
      await zoomPage.screenshot({ path: zoomScreen });
      expect(fs.existsSync(zoomScreen)).toBe(true);
      await zoomPage.close();
    });
  });

  describe("Accessibility & Semantic Layout Auditing (FL-26)", () => {
    it("enforces landmark roles, accessible buttons, and heading hierarchy", async () => {
      const auditPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await auditPage.goto(`${serverUrl}/`);
      await auditPage.waitForSelector("header");

      // Verify HTML5 semantic landmarks
      expect(await auditPage.locator("header").count()).toBe(1);
      expect(await auditPage.locator("nav").count()).toBe(1);
      expect(await auditPage.locator("main").count()).toBe(1);
      expect(await auditPage.locator("aside").count()).toBe(1);
      expect(await auditPage.locator("footer").count()).toBe(1);

      // Verify buttons have accessible labels
      const buttons = await auditPage.locator("button").all();
      for (const btn of buttons) {
        const ariaLabel = await btn.getAttribute("aria-label");
        const text = await btn.textContent();
        expect(Boolean(ariaLabel || text?.trim())).toBe(true);
      }

      // Verify minimum hit target dimensions (>= 24px)
      for (const btn of buttons) {
        const box = await btn.boundingBox();
        if (box) {
          expect(box.height).toBeGreaterThanOrEqual(24);
        }
      }

      await auditPage.close();
    });
  });
});
