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
} from "@featurelens/storage";
import { FeatureLensConfig, computeCanonicalHash } from "@featurelens/core";

describe("Graphite UI Transformation Gates (G-01 through G-20)", () => {
  let tempDir: string;
  let db: DatabaseManager;
  let server: LocalServer;
  let serverUrl: string;
  let browser: Browser;
  let page: Page;

  const uiEvidenceDir = path.resolve("release-evidence/graphite/ui/after");

  beforeAll(async () => {
    fs.mkdirSync(uiEvidenceDir, { recursive: true });
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-graphite-gates-"));
    fs.mkdirSync(path.join(tempDir, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, "src/App.tsx"),
      `import { CheckoutButton } from "./CheckoutButton";\nexport function App() { return <CheckoutButton />; }\n`,
      "utf8",
    );
    fs.writeFileSync(
      path.join(tempDir, "src/CheckoutButton.tsx"),
      `export function CheckoutButton() { return <button data-testid="pay">Pay</button>; }\n`,
      "utf8",
    );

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
    new ProjectRepository(db).createOrGet(
      tempDir,
      computeCanonicalHash(config),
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
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(serverUrl);
    await page.waitForSelector("header");
    await page.waitForTimeout(150);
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
  }, 60000);

  it("G-01 & G-04: Verifies reachability via rail navigation and keyboard-operated Command Palette", async () => {
    expect(
      await page.locator("h1:has-text('Workspace Overview')").isVisible(),
    ).toBe(true);

    await page.keyboard.press("Control+k");
    await page.waitForTimeout(50);
    const paletteInput = page.locator("input[placeholder*='Type a page']");
    expect(await paletteInput.isVisible()).toBe(true);

    await paletteInput.fill("Release Intelligence");
    await page.waitForTimeout(50);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(100);
    expect(
      await page.locator("h1:has-text('Release Intelligence')").isVisible(),
    ).toBe(true);
  });

  it("G-03 & G-14: Verifies semantic design tokens, absence of version pill badge, and keyboard focus", async () => {
    const hasCanvasVar = await page.evaluate(() => {
      const styles = getComputedStyle(document.documentElement);
      return Boolean(
        styles.getPropertyValue("--canvas") &&
        styles.getPropertyValue("--surface"),
      );
    });
    expect(hasCanvasVar).toBe(true);

    // Ensure no Graphite/v5 badge pill next to wordmark
    const headerText = await page.locator("header").textContent();
    expect(headerText).not.toContain("Graphite");

    const themeBtn = page.getByRole("button", { name: "Toggle theme" });
    await themeBtn.focus();
    expect(await themeBtn.evaluate((el) => document.activeElement === el)).toBe(
      true,
    );
  });

  it("G-08: Verifies Living Architecture Graph provenance and inspector binding on live project files", async () => {
    await page.getByRole("button", { name: "Graph" }).click();
    await page.waitForTimeout(150);
    expect(
      await page
        .locator("h1:has-text('Living Architecture Graph')")
        .isVisible(),
    ).toBe(true);

    const fileNode = page
      .locator("button:has-text('src/CheckoutButton.tsx')")
      .first();
    expect(await fileNode.isVisible()).toBe(true);
    await fileNode.click();
    await page.waitForTimeout(100);

    expect(await page.locator("text=Provenance: STATIC").isVisible()).toBe(
      true,
    );
  });

  it("G-10 & G-11: Verifies Change Impact Radar, Change Contracts, and Root Cause Assistant views", async () => {
    await page.getByRole("button", { name: "Changes" }).click();
    await page.waitForTimeout(100);
    expect(
      await page.locator("h1:has-text('Git Impact & Risks')").isVisible(),
    ).toBe(true);

    await page.getByRole("button", { name: "Contracts" }).click();
    await page.waitForTimeout(100);
    expect(
      await page.locator("h1:has-text('Change Contracts')").isVisible(),
    ).toBe(true);

    await page.getByRole("button", { name: "Regressions" }).click();
    await page.waitForTimeout(100);
    expect(
      await page
        .locator("h1:has-text('Regressions & Incident Diagnosis')")
        .isVisible(),
    ).toBe(true);
  });

  it("G-13: Verifies responsive reflow with zero horizontal overflow across 1024x768 and 390x844", async () => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(100);
    expect(await page.locator("nav").isVisible()).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);
    expect(await page.locator("main").isVisible()).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    await page.setViewportSize({ width: 1440, height: 900 });
  });

  it("G-15: Captures upgraded workspace screenshot for Graphite release evidence", async () => {
    const screenshotPath = path.join(
      uiEvidenceDir,
      "graphite_workspace_1440x900_light.png",
    );
    await page.getByRole("button", { name: "Workspace" }).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: screenshotPath });
    expect(fs.existsSync(screenshotPath)).toBe(true);
  });
});
