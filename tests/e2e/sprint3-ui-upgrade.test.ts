import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { chromium, Browser } from "playwright";
import { FeatureLensConfig, computeCanonicalHash } from "@featurelens/core";
import {
  DatabaseManager,
  MigrationManager,
  ProjectRepository,
  FeatureRepository,
  ArtifactStore,
} from "@featurelens/storage";
import { LocalServer } from "@featurelens/local-server";

describe("Sprint 3 Headless Graphite Workbench Upgrades (P03/P22/P13/P14/@tanstack/react-table)", () => {
  let tempDir: string;
  let db: DatabaseManager;
  let server: LocalServer;
  let browser: Browser;
  let serverUrl: string;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-s3-ui-"));
    fs.mkdirSync(path.join(tempDir, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, "src", "App.tsx"),
      "export function App() { return <h1>Shop</h1>; }\n",
    );
    const config: FeatureLensConfig = {
      schemaVersion: 1,
      app: {
        mode: "attach",
        baseUrl: "http://127.0.0.1:5173",
        healthPath: "/",
        allowedOrigins: ["http://127.0.0.1:5173"],
      },
      instrumentation: {
        frontend: "vite",
        backend: "none",
        captureBodies: false,
      },
      replay: {
        stepTimeoutMs: 5000,
        runTimeoutMs: 30000,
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
    db = new DatabaseManager({ path: path.join(tempDir, "fl.sqlite") });
    new MigrationManager(db).migrateToLatest();
    const project = new ProjectRepository(db).createOrGet(
      tempDir,
      computeCanonicalHash(config),
    );
    new FeatureRepository(db).create(
      project.id,
      "Checkout Flow",
      "Verify checkout order totals",
    );

    server = new LocalServer({
      projectDir: tempDir,
      config,
      db,
      artifactStore: new ArtifactStore(path.join(tempDir, "artifacts")),
      port: 0,
    });
    const started = await server.start();
    serverUrl = started.url;
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-gpu"],
    });
  }, 30000);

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
        retryDelay: 50,
      });
    } catch {}
  });

  it("renders @xyflow/react on P03, cmdk P22 on Ctrl+K, @tanstack/react-table sort on P02, and real P13/P14 controls", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    await page.goto(serverUrl);
    await page.waitForSelector("header");

    // 1. P22 cmdk Command Palette opens via Ctrl+K and navigates cleanly
    await page.keyboard.press("Control+k");
    await page.waitForSelector("[cmdk-root]");
    await page.locator("[cmdk-input]").fill("Graph");
    await page.locator("[cmdk-item]").first().click();
    await page.waitForSelector(".react-flow");
    expect(await page.locator(".react-flow__controls").count()).toBe(1);
    expect(await page.locator(".react-flow__minimap").count()).toBe(1);

    // 2. P02 @tanstack/react-table sortable header
    await page.getByRole("button", { name: "Features", exact: true }).click();
    const sortBtn = page.getByRole("button", { name: /Feature Name/i });
    await sortBtn.click();
    expect(
      await page.locator("th[aria-sort]").first().getAttribute("aria-sort"),
    ).toBeTruthy();

    // 3. P13 Time Machine has live bisect launcher (P3-2)
    await page
      .getByRole("button", { name: "Time Machine", exact: true })
      .click();
    expect(await page.getByTestId("p13.startBisect").isVisible()).toBe(true);

    // 4. P14 Repair Arena renders react-diff-viewer-continued and has no manual outcome overrides
    await page
      .getByRole("button", { name: "Repair Arena", exact: true })
      .click();
    expect(await page.getByTestId("p14.evaluate").isVisible()).toBe(true);
    expect(await page.locator(".fl-diff-viewer table").count()).toBeGreaterThan(
      0,
    );

    await page.close();
  }, 30000);
});
