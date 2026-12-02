import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { chromium, Browser, BrowserContext, Page } from "playwright";
import { CoverageCollector, NetworkCollector } from "@featurelens/recorder";
import http from "node:http";

describe("CDP Coverage Collection (FL-10)", () => {
  let server: http.Server;
  let port: number;
  let serverUrl: string;
  let browser: Browser;
  let page: Page;

  beforeEach(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/app.js") {
        res.writeHead(200, { "Content-Type": "application/javascript" });
        res.end(`
          function add(a, b) { return a + b; }
          function unused() { return "not run"; }
          window.result = add(10, 20);
        `);
        return;
      }

      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`
        <!DOCTYPE html>
        <html>
          <head><script src="/app.js"></script></head>
          <body><h1>Test Coverage Page</h1></body>
        </html>
      `);
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address() as any;
        port = addr.port;
        serverUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();
  });

  afterEach(async () => {
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("collects real CDP execution coverage and maps executed function ranges", async () => {
    const collector = new CoverageCollector(page, process.cwd());
    await collector.start();

    await page.goto(serverUrl);
    const result = await page.evaluate(() => (window as any).result);
    expect(result).toBe(30);

    const coverage = await collector.stop();
    expect(coverage.length).toBeGreaterThan(0);

    const appEntry = coverage.find((c) => c.url.includes("/app.js"));
    expect(appEntry).toBeDefined();
    expect(appEntry?.ranges.length).toBeGreaterThan(0);
    expect(appEntry?.completeness).toBe("COMPLETE");
  });
});

describe("Network Request Observation & Correlation (FL-11)", () => {
  let server: http.Server;
  let port: number;
  let serverUrl: string;
  let browser: Browser;
  let page: Page;

  beforeEach(async () => {
    server = http.createServer((req, res) => {
      if (req.url?.startsWith("/api/data")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok" }));
        return;
      }

      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`
        <!DOCTYPE html>
        <html>
          <body>
            <button id="btn-fetch" onclick="fetch('/api/data?secretToken=12345#ref')">Fetch API</button>
            <button id="btn-external" onclick="fetch('http://unapproved.evil.com/leak').catch(() => {})">Leak External</button>
          </body>
        </html>
      `);
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address() as any;
        port = addr.port;
        serverUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();
  });

  afterEach(async () => {
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("sanitizes URLs, records request status, and blocks external origins (FL-11)", async () => {
    const collector = new NetworkCollector(page, [serverUrl]);
    collector.attach();

    await page.goto(serverUrl);

    // 1. Fetch internal approved route with query token
    await page.click("#btn-fetch");
    await page.waitForTimeout(200);

    const obs = collector.getObservations();
    const dataReq = obs.find((o) => o.url.includes("/api/data"));
    expect(dataReq).toBeDefined();
    expect(dataReq?.method).toBe("GET");
    expect(dataReq?.status).toBe(200);
    expect(dataReq?.blocked).toBe(false);
    // Query parameters stripped
    expect(dataReq?.url).not.toContain("secretToken");
    expect(dataReq?.url).not.toContain("#ref");

    // 2. Fetch external unapproved route -> must be blocked
    await page.click("#btn-external");
    await page.waitForTimeout(200);

    const updatedObs = collector.getObservations();
    const externalReq = updatedObs.find((o) =>
      o.origin.includes("unapproved.evil.com"),
    );
    expect(externalReq).toBeDefined();
    expect(externalReq?.blocked).toBe(true);
    expect(externalReq?.status).toBe(0);
  });
});
