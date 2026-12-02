import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import { chromium, Browser, Page } from "playwright";
import { Workflow, canonicalWorkflowHash } from "@featurelens/core";
import {
  ReplayRunner,
  resolveLocator,
  evaluateAssertion,
  AmbiguousLocatorError,
  LocatorNotFoundError,
  BaselineManager,
  CandidateTamperedError,
  BaselineApprovalError,
} from "../../packages/replay/src/index.js";

describe("Replay & Protection Engine (FL-03, FL-16, FL-17, Spec 20 B2)", () => {
  let server: http.Server;
  let serverPort: number;
  let serverUrl: string;
  let browser: Browser;
  let page: Page;

  const testHtml = `
    <!DOCTYPE html>
    <html>
      <head><title>Replay Test App</title></head>
      <body>
        <h1 data-testid="page-title">FeatureLens Replay Test</h1>
        <div class="user-info">Welcome,   Alice  Smith!  </div>
        <input type="text" id="username" name="user_name" data-testid="user-input" value="alice" />
        <input type="password" id="password" name="user_pass" placeholder="Enter password" />
        <label for="newsletter">Subscribe to updates</label>
        <input type="checkbox" id="newsletter" checked />
        <select id="role-select">
          <option value="admin">Admin</option>
          <option value="user" selected>User</option>
        </select>
        <button data-testid="submit-btn" role="button" aria-label="Submit Form">Submit</button>
        <button class="multi-btn">Duplicate 1</button>
        <button class="multi-btn">Duplicate 2</button>
        <div id="hidden-box" style="display: none;">Hidden Content</div>
        <ul id="item-list">
          <li>Item 1</li>
          <li>Item 2</li>
          <li>Item 3</li>
        </ul>
        <script>
          document.getElementById('submit-btn').addEventListener('click', () => {
            fetch('/api/submit', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name: 'alice' })
            });
          });
        </script>
      </body>
    </html>
  `;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const pathname = (req.url || "/").split("?")[0];
      if (pathname === "/" || pathname === "/app") {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(testHtml);
      } else if (pathname === "/api/submit" && req.method === "POST") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({ success: true, user: { id: 42, role: "member" } }),
        );
      } else {
        res.writeHead(404);
        res.end("Not Found");
      }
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
    page = await browser.newPage();
    await page.goto(`${serverUrl}/`);
  });

  afterAll(async () => {
    await page?.close().catch(() => {});
    await browser.close().catch(() => {});
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }, 60000);

  describe("Locator Resolution & Fallback (FL-09, FL-16)", () => {
    it("resolves unique locators across testid, label, role, attribute and css", async () => {
      // testid
      const res1 = await resolveLocator(page, {
        kind: "testid",
        value: "page-title",
      });
      expect(res1.fallbackUsed).toBe(false);
      expect(await res1.locator.textContent()).toBe("FeatureLens Replay Test");

      // label
      const res2 = await resolveLocator(page, {
        kind: "label",
        value: "Subscribe to updates",
      });
      expect(await res2.locator.isChecked()).toBe(true);

      // role
      const res3 = await resolveLocator(page, {
        kind: "role",
        value: "button",
        text: "Submit Form",
      });
      expect(await res3.locator.count()).toBe(1);

      // attribute
      const res4 = await resolveLocator(page, {
        kind: "attribute",
        value: "[placeholder='Enter password']",
      });
      expect(await res4.locator.count()).toBe(1);

      // css
      const res5 = await resolveLocator(page, {
        kind: "css",
        value: ".user-info",
      });
      expect(await res5.locator.count()).toBe(1);
    });

    it("throws AmbiguousLocatorError when locator matches multiple elements without clicking first (Spec 06)", async () => {
      await expect(
        resolveLocator(page, { kind: "css", value: ".multi-btn" }),
      ).rejects.toThrow(AmbiguousLocatorError);
    });

    it("falls back to secondary candidate when primary candidate is missing", async () => {
      const candidates = [
        { kind: "testid" as const, value: "non-existent-testid" },
        { kind: "css" as const, value: "[data-testid='submit-btn']" },
      ];
      const res = await resolveLocator(page, candidates);
      expect(res.fallbackUsed).toBe(true);
      expect(res.candidateUsed.kind).toBe("css");
    });

    it("throws LocatorNotFoundError when all candidates fail", async () => {
      await expect(
        resolveLocator(page, [
          { kind: "testid", value: "missing-1" },
          { kind: "css", value: ".missing-2" },
        ]),
      ).rejects.toThrow(LocatorNotFoundError);
    });
  });

  describe("Assertion Evaluation Engine (FL-16)", () => {
    it("evaluates visible and hidden assertions", async () => {
      const vis = await evaluateAssertion(page, {
        type: "visible",
        target: { kind: "testid", value: "page-title" },
        expected: true,
      });
      expect(vis.pass).toBe(true);

      const hid = await evaluateAssertion(page, {
        type: "hidden",
        target: { kind: "css", value: "#hidden-box" },
        expected: true,
      });
      expect(hid.pass).toBe(true);
    });

    it("evaluates text_equals with whitespace normalization", async () => {
      const textRes = await evaluateAssertion(page, {
        type: "text_equals",
        target: { kind: "css", value: ".user-info" },
        expected: "Welcome, Alice Smith!",
      });
      expect(textRes.pass).toBe(true);
      expect(textRes.actual).toBe("Welcome, Alice Smith!");
    });

    it("evaluates text_contains", async () => {
      const containsRes = await evaluateAssertion(page, {
        type: "text_contains",
        target: { kind: "css", value: ".user-info" },
        expected: "Alice Smith",
      });
      expect(containsRes.pass).toBe(true);
    });

    it("evaluates url_path stripping query parameters", async () => {
      await page.goto(`${serverUrl}/app?token=super-secret-12345`);
      const urlRes = await evaluateAssertion(page, {
        type: "url_path",
        expected: "/app",
      });
      expect(urlRes.pass).toBe(true);
      expect(urlRes.actual).toBe("/app");
    });

    it("evaluates value_equals including variable interpolation", async () => {
      const valRes = await evaluateAssertion(
        page,
        {
          type: "value_equals",
          target: { kind: "testid", value: "user-input" },
          expected: "$TEST_USER",
        },
        { variables: { TEST_USER: "alice" } },
      );
      expect(valRes.pass).toBe(true);
    });

    it("evaluates element_count", async () => {
      const countRes = await evaluateAssertion(page, {
        type: "element_count",
        target: { kind: "css", value: "#item-list li" },
        expected: 3,
      });
      expect(countRes.pass).toBe(true);
      expect(countRes.actual).toBe(3);
    });

    it("evaluates enabled and checked DOM states", async () => {
      const enabledRes = await evaluateAssertion(page, {
        type: "enabled",
        target: { kind: "testid", value: "submit-btn" },
        expected: true,
      });
      expect(enabledRes.pass).toBe(true);

      const checkedRes = await evaluateAssertion(page, {
        type: "checked",
        target: { kind: "label", value: "Subscribe to updates" },
        expected: true,
      });
      expect(checkedRes.pass).toBe(true);
    });

    it("evaluates network response_status and response_field_equals with JSON pointer", async () => {
      const mockLog = [
        {
          method: "POST",
          url: "http://127.0.0.1/api/submit",
          status: 200,
          bodyJson: { success: true, user: { id: 42, role: "member" } },
        },
      ];

      const statusRes = await evaluateAssertion(
        page,
        {
          type: "response_status",
          expected: 200,
          pointer: "POST /api/submit",
        },
        { responseLog: mockLog },
      );
      expect(statusRes.pass).toBe(true);

      const fieldRes = await evaluateAssertion(
        page,
        {
          type: "response_field_equals",
          expected: "member",
          pointer: "/user/role",
        },
        { responseLog: mockLog },
      );
      expect(fieldRes.pass).toBe(true);
    });
  });

  describe("Replay Runner Execution (FL-16)", () => {
    it("runs complete workflow successfully and returns PASS verdict", async () => {
      const runner = new ReplayRunner();

      const workflow: Workflow = {
        schemaVersion: 1,
        id: "wf-login-flow",
        featureId: "feat-auth",
        version: 1,
        name: "Login Workflow",
        fixture: {
          id: "default-fixture",
          viewport: { width: 1280, height: 720 },
        },
        required: true,
        declaredDependencies: [],
        steps: [
          {
            id: "s1",
            ordinal: 0,
            type: "goto",
            value: { literal: "/app" },
          },
          {
            id: "s2",
            ordinal: 1,
            type: "fill",
            locator: { kind: "testid", value: "user-input" },
            value: { literal: "bob" },
          },
          {
            id: "s3",
            ordinal: 2,
            type: "click",
            locator: { kind: "testid", value: "submit-btn" },
          },
          {
            id: "s4",
            ordinal: 3,
            type: "assert",
            assertion: {
              type: "value_equals",
              target: { kind: "testid", value: "user-input" },
              expected: "bob",
            },
          },
        ],
      };

      const result = await runner.runWorkflow(workflow, {
        baseUrl: serverUrl,
        headless: true,
      });

      expect(result.status).toBe("PASS");
      expect(result.stepResults.length).toBe(4);
      expect(result.stepResults.every((s) => s.status === "PASS")).toBe(true);

      await runner.close();
    });

    it("stops on assertion mismatch and returns FAIL without silent retry", async () => {
      const runner = new ReplayRunner();

      const failingWorkflow: Workflow = {
        schemaVersion: 1,
        id: "wf-failing-flow",
        featureId: "feat-test",
        version: 1,
        name: "Failing Workflow",
        fixture: { id: "default-fixture" },
        required: true,
        declaredDependencies: [],
        steps: [
          { id: "s1", ordinal: 0, type: "goto", value: { literal: "/" } },
          {
            id: "s2",
            ordinal: 1,
            type: "assert",
            assertion: {
              type: "text_equals",
              target: { kind: "testid", value: "page-title" },
              expected: "Completely Wrong Title",
            },
          },
        ],
      };

      const result = await runner.runWorkflow(failingWorkflow, {
        baseUrl: serverUrl,
        headless: true,
      });

      expect(result.status).toBe("FAIL");
      expect(result.error).toContain("Text mismatch");

      await runner.close();
    });

    it("blocks workflow navigating outside allowlisted origin", async () => {
      const runner = new ReplayRunner();

      const externalWorkflow: Workflow = {
        schemaVersion: 1,
        id: "wf-external-flow",
        featureId: "feat-test",
        version: 1,
        name: "External Nav",
        fixture: { id: "default-fixture" },
        required: true,
        declaredDependencies: [],
        steps: [
          {
            id: "s1",
            ordinal: 0,
            type: "goto",
            value: { literal: "https://evil.example.com" },
          },
          {
            id: "s2",
            ordinal: 1,
            type: "assert",
            assertion: { type: "url_path", expected: "/" },
          },
        ],
      };

      const result = await runner.runWorkflow(externalWorkflow, {
        baseUrl: serverUrl,
        allowlistOrigins: [serverUrl],
        headless: true,
      });

      expect(result.status).toBe("BLOCKED");
      expect(result.error).toContain("not in allowlist");

      await runner.close();
    });
  });

  describe("Baseline Protection & Tamper Detection (FL-03, FL-17, Spec 20 B2)", () => {
    const validWorkflow: Workflow = {
      schemaVersion: 1,
      id: "wf-checkout",
      featureId: "feat-checkout",
      version: 1,
      name: "Checkout flow",
      fixture: { id: "fix-store" },
      required: true,
      declaredDependencies: [],
      steps: [
        { id: "s1", ordinal: 0, type: "goto", value: { literal: "/" } },
        {
          id: "s2",
          ordinal: 1,
          type: "assert",
          assertion: { type: "url_path", expected: "/" },
        },
      ],
    };

    it("approves valid passed candidate and creates immutable baseline v1 (FL-03, FL-17)", async () => {
      const manager = new BaselineManager();
      const workflowHash = canonicalWorkflowHash(validWorkflow);

      const lastRunResult = {
        workflowId: validWorkflow.id,
        workflowHash,
        status: "PASS" as const,
        durationMs: 150,
        stepResults: [],
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
      };

      const baseline = await manager.approveBaseline({
        workflow: validWorkflow,
        lastRunResult,
        reason: "Initial tested baseline approved by lead",
        approvedBy: "alice",
        idempotencyKey: "req-1",
      });

      expect(baseline.version).toBe(1);
      expect(baseline.workflowHash).toBe(workflowHash);
      expect(baseline.approvedBy).toBe("alice");

      // Idempotency check: duplicate approval returns same record
      const dup = await manager.approveBaseline({
        workflow: validWorkflow,
        lastRunResult,
        reason: "Duplicate approval attempt",
        approvedBy: "alice",
        idempotencyKey: "req-1",
      });
      expect(dup.version).toBe(1);
      expect(dup.approvedAt).toBe(baseline.approvedAt);
    });

    it("rejects approval if candidate workflow failed replay (FL-03: no force-pass)", async () => {
      const manager = new BaselineManager();
      const workflowHash = canonicalWorkflowHash(validWorkflow);

      const failedRun = {
        workflowId: validWorkflow.id,
        workflowHash,
        status: "FAIL" as const,
        durationMs: 150,
        stepResults: [],
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
      };

      await expect(
        manager.approveBaseline({
          workflow: validWorkflow,
          lastRunResult: failedRun,
          reason: "Attempting force-pass",
          approvedBy: "bob",
        }),
      ).rejects.toThrow(BaselineApprovalError);
    });

    it("rejects approval if candidate was tampered between validation and approval (Spec 20 B2)", async () => {
      const manager = new BaselineManager();
      const originalHash = canonicalWorkflowHash(validWorkflow);

      const runResult = {
        workflowId: validWorkflow.id,
        workflowHash: originalHash,
        status: "PASS" as const,
        durationMs: 150,
        stepResults: [],
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
      };

      // Tamper workflow by altering a step after the test run
      const tamperedWorkflow: Workflow = {
        ...validWorkflow,
        steps: [
          ...validWorkflow.steps,
          {
            id: "s3-injected",
            ordinal: 2,
            type: "click",
            locator: { kind: "css", value: "#malicious" },
          },
        ],
      };

      await expect(
        manager.approveBaseline({
          workflow: tamperedWorkflow,
          lastRunResult: runResult,
          reason: "Approved after hidden modification",
          approvedBy: "mallory",
        }),
      ).rejects.toThrow(CandidateTamperedError);
    });

    it("increments version and marks previous version superseded on subsequent approval", async () => {
      const manager = new BaselineManager();
      const workflowHash = canonicalWorkflowHash(validWorkflow);

      const runResult = {
        workflowId: validWorkflow.id,
        workflowHash,
        status: "PASS" as const,
        durationMs: 100,
        stepResults: [],
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
      };

      const b1 = await manager.approveBaseline({
        workflow: validWorkflow,
        lastRunResult: runResult,
        reason: "Version 1",
        approvedBy: "alice",
      });
      expect(b1.version).toBe(1);

      const b2 = await manager.approveBaseline({
        workflow: validWorkflow,
        lastRunResult: runResult,
        reason: "Version 2 update",
        approvedBy: "alice",
      });
      expect(b2.version).toBe(2);

      const hist = manager.getBaselineHistory(validWorkflow.id);
      expect(hist.length).toBe(2);
      expect(hist[0]?.supersededBy).toBe(2);
      expect(hist[1]?.supersededBy).toBeUndefined();
    });

    it("P1-7 blocks HTTP 302 redirect to disallowed external/localhost origin via context.route", async () => {
      let evilHit = false;
      const evilServer = http.createServer((_req, res) => {
        evilHit = true;
        res.writeHead(200);
        res.end("evil-secret");
      });
      await new Promise<void>((r) =>
        evilServer.listen(0, "127.0.0.1", () => r()),
      );
      const evilPort = (evilServer.address() as any).port;

      const redirServer = http.createServer((req, res) => {
        if (req.url === "/redir") {
          res.writeHead(302, {
            Location: `http://127.0.0.1:${evilPort}/secret`,
          });
          res.end();
          return;
        }
        res.writeHead(200);
        res.end("ok");
      });
      await new Promise<void>((r) =>
        redirServer.listen(0, "127.0.0.1", () => r()),
      );
      const port = (redirServer.address() as any).port;
      const redirBase = `http://127.0.0.1:${port}`;
      const runner = new ReplayRunner();
      try {
        const res = await runner.runWorkflow(
          {
            schemaVersion: 1,
            id: "wf-redir",
            featureId: "f1",
            version: 1,
            name: "Redirect SSRF Guard",
            fixture: {
              id: "fx",
              name: "default",
              locale: "en-US",
              viewport: { width: 1280, height: 720 },
              resetStrategy: "none",
            },
            steps: [
              {
                id: "s1",
                ordinal: 0,
                type: "goto",
                value: { kind: "literal", literal: "/redir" },
              },
            ],
          } as any,
          {
            baseUrl: redirBase,
            allowlistOrigins: [redirBase],
            stepTimeoutMs: 5000,
          },
        );
        expect(res.status).toBe("BLOCKED");
        expect(evilHit).toBe(false);
      } finally {
        await runner.close();
        await new Promise<void>((r) => redirServer.close(() => r()));
        await new Promise<void>((r) => evilServer.close(() => r()));
      }
    });
  });
});
