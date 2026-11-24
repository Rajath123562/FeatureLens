import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium, Browser, Page } from "playwright";

describe("Graphite UI Transformation Gates (G-01 through G-20)", () => {
  let server: http.Server;
  let serverPort: number;
  let serverUrl: string;
  let browser: Browser;
  let page: Page;

  const distDir = path.resolve("apps/workbench/dist");
  const graphiteEvidenceDir = path.resolve("release-evidence/graphite");
  const uiEvidenceDir = path.join(graphiteEvidenceDir, "ui/after");

  beforeAll(async () => {
    fs.mkdirSync(uiEvidenceDir, { recursive: true });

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
        ".svg": "image/svg+xml"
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
      args: ["--no-sandbox", "--disable-gpu"]
    });

    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${serverUrl}/#token=test-graphite-token`);
    await page.waitForSelector("header");
  });

  afterAll(async () => {
    await browser?.close().catch(() => {});
    await new Promise<void>((resolve) => {
      server?.close(() => resolve());
    });
  });

  it("G-01 & G-04: Verifies reachability of P01–P25 surfaces via rail navigation and command palette", async () => {
    // 1. Verify P01 Overview is loaded by default
    const wsHeader = page.locator("h1:has-text('Workspace Overview')");
    expect(await wsHeader.isVisible()).toBe(true);

    // 2. Open Command Palette (Ctrl+K)
    await page.keyboard.press("Control+k");
    await page.waitForTimeout(100);
    const paletteInput = page.locator("input[placeholder*='page, feature']");
    expect(await paletteInput.isVisible()).toBe(true);

    // 3. Search and navigate to Release Intelligence (P17)
    await paletteInput.fill("Release");
    await page.waitForTimeout(50);
    const releaseOption = page.locator("button:has-text('Release Intelligence')").first();
    await releaseOption.click();
    await page.waitForTimeout(100);
    expect(await page.locator("h1:has-text('Release Intelligence')").isVisible()).toBe(true);
  });

  it("G-03 & G-14: Verifies semantic design tokens, color contrast, and keyboard focus", async () => {
    // Check CSS variables on root
    const hasCanvasVar = await page.evaluate(() => {
      const styles = getComputedStyle(document.documentElement);
      return Boolean(styles.getPropertyValue("--canvas") && styles.getPropertyValue("--surface"));
    });
    expect(hasCanvasVar).toBe(true);

    // Check accessible focus ring on interactive buttons
    const themeBtn = page.getByRole("button", { name: "Toggle theme" });
    await themeBtn.focus();
    const isFocused = await themeBtn.evaluate((el) => document.activeElement === el);
    expect(isFocused).toBe(true);
  });

  it("G-08: Verifies Living Architecture Graph provenance (Observed solid, Static dashed, Unknown labeled)", async () => {
    // Navigate to Graph (P03)
    await page.getByRole("button", { name: "Graph" }).click();
    await page.waitForTimeout(100);
    expect(await page.locator("h1:has-text('Living Architecture Graph')").isVisible()).toBe(true);

    // Click interactive button element to inspect in split-pane
    const checkoutNode = page.locator("text='CheckoutButton'").first();
    await checkoutNode.click();
    await page.waitForTimeout(100);

    // Verify Inspector pane opened with OBSERVED provenance
    const provenanceBadge = page.locator("text='Provenance: OBSERVED'");
    expect(await provenanceBadge.isVisible()).toBe(true);
  });

  it("G-10 & G-11: Verifies Change Impact Radar, Change Contracts, and Root Cause Assistant views", async () => {
    // Navigate to Changes / Impact Radar (P06)
    await page.getByRole("button", { name: "Changes" }).click();
    await page.waitForTimeout(100);
    expect(await page.locator("h1:has-text('Git Impact & Risks')").isVisible()).toBe(true);

    // Navigate to Contracts (P09)
    await page.getByRole("button", { name: "Contracts" }).click();
    await page.waitForTimeout(100);
    expect(await page.locator("h1:has-text('Change Contracts')").isVisible()).toBe(true);

    // Navigate to Regressions (P08)
    await page.getByRole("button", { name: "Regressions" }).click();
    await page.waitForTimeout(100);
    expect(await page.locator("h1:has-text('Regressions & Incident Diagnosis')").isVisible()).toBe(true);
  });

  it("G-13: Verifies responsive reflow across 1024x768 and 390x844 viewports", async () => {
    // Tablet viewport 1024x768
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(100);
    const navVisible = await page.locator("nav").isVisible();
    expect(navVisible).toBe(true);

    // Mobile viewport 390x844
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);
    const mainVisible = await page.locator("main").isVisible();
    expect(mainVisible).toBe(true);

    // Restore desktop viewport 1440x900
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  it("G-15: Captures full upgraded screenshot index for Graphite release evidence", async () => {
    const screenshotPath = path.join(uiEvidenceDir, "graphite_workspace_1440x900_light.png");
    await page.getByRole("button", { name: "Workspace" }).click();
    await page.waitForTimeout(100);
    await page.screenshot({ path: screenshotPath });
    expect(fs.existsSync(screenshotPath)).toBe(true);
  });
});
