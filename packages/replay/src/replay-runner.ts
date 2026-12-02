import { chromium, Browser, Page } from "playwright";
import { Workflow, Step, canonicalWorkflowHash } from "@featurelens/core";
import { resolveLocator } from "./locator-resolver.js";
import { evaluateAssertion } from "./assertions.js";
import {
  ReplayOptions,
  WorkflowExecutionResult,
  StepExecutionResult,
} from "./types.js";

export class ReplayRunner {
  private browser: Browser | null = null;

  public async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }

  /**
   * Replays a workflow end-to-end on a real Playwright Chromium page.
   * Enforces:
   * - No arbitrary JS eval steps.
   * - No fixed sleep calls for synchronization.
   * - Allowlisted base URL and origins only.
   * - Strictly records assertion results and durations.
   * - Handles element not found / ambiguous locators.
   */
  public async runWorkflow(
    workflow: Workflow,
    options: ReplayOptions,
  ): Promise<WorkflowExecutionResult> {
    const startedAt = new Date().toISOString();
    const startTime = Date.now();
    const stepResults: StepExecutionResult[] = [];
    const responseLog: {
      method: string;
      url: string;
      status: number;
      bodyJson?: any;
    }[] = [];

    // Verify workflow has at least 1 step and at least 1 assertion (Spec 06)
    if (!workflow.steps || workflow.steps.length === 0) {
      return {
        workflowId: workflow.id,
        workflowHash: canonicalWorkflowHash(workflow),
        status: "BLOCKED",
        durationMs: 0,
        stepResults: [],
        error: "Workflow contains zero steps",
        startedAt,
        completedAt: new Date().toISOString(),
      };
    }

    const hasAssertion = workflow.steps.some(
      (s) => s.type === "assert" || s.assertion,
    );
    if (!hasAssertion) {
      return {
        workflowId: workflow.id,
        workflowHash: canonicalWorkflowHash(workflow),
        status: "BLOCKED",
        durationMs: 0,
        stepResults: [],
        error:
          "Workflow contains zero assertions; at least one assertion is mandatory for protection",
        startedAt,
        completedAt: new Date().toISOString(),
      };
    }

    const allowlist = options.allowlistOrigins || [
      new URL(options.baseUrl).origin,
    ];
    let page: Page;
    let ownsBrowser = false;

    if (options.page) {
      page = options.page;
    } else {
      ownsBrowser = true;
      if (!this.browser) {
        const launchArgs = ["--disable-gpu"];
        const needsNoSandbox =
          process.env.CI === "true" ||
          (typeof process.getuid === "function" && process.getuid() === 0);
        if (needsNoSandbox) {
          launchArgs.push("--no-sandbox");
        }
        this.browser = await chromium.launch({
          headless: options.headless !== false,
          args: launchArgs,
        });
      }
      const context = await this.browser.newContext({
        viewport: workflow.fixture?.viewport || { width: 1280, height: 720 },
        locale: workflow.fixture?.locale || "en-US",
      });
      page = await context.newPage();
    }

    let blockedByAllowlist: string | null = null;
    const routeTarget = options.page ? page : page.context();
    const allowlistRouteHandler = async (route: any) => {
      const reqUrl: string = route.request().url();
      if (
        reqUrl.startsWith("data:") ||
        reqUrl.startsWith("blob:") ||
        reqUrl.startsWith("about:")
      ) {
        await route.fallback().catch(() => {});
        return;
      }
      try {
        const origin = new URL(reqUrl).origin;
        if (!allowlist.includes(origin)) {
          blockedByAllowlist = `Blocked disallowed origin '${origin}' (url: ${reqUrl})`;
          await route.abort("blockedbyclient").catch(() => {});
          return;
        }
      } catch {
        blockedByAllowlist = `Blocked invalid request URL: ${reqUrl}`;
        await route.abort("blockedbyclient").catch(() => {});
        return;
      }
      await route.fallback().catch(() => {});
    };
    if (options.hermetic?.harPath) {
      await routeTarget.routeFromHAR(options.hermetic.harPath, {
        update: false,
        notFound: "abort",
      });
    }
    await routeTarget.route("**/*", allowlistRouteHandler);

    if (options.hermetic?.fixedIsoTime) {
      const fixedMs = Date.parse(options.hermetic.fixedIsoTime);
      if (Number.isFinite(fixedMs)) {
        await page.clock?.install({ time: fixedMs });
        await page.clock?.setFixedTime?.(fixedMs);
      }
    }
    if (typeof options.hermetic?.prngSeed === "number") {
      await page.addInitScript((seed: number) => {
        let s = seed >>> 0;
        Math.random = () => {
          s = (s + 0x6d2b79f5) >>> 0;
          let t = Math.imul(s ^ (s >>> 15), 1 | s);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      }, options.hermetic.prngSeed);
    }

    const responseListener = async (response: any) => {
      try {
        const url = response.url();
        const method = response.request().method();
        const status = response.status();
        let bodyJson: any = undefined;

        const contentType = response.headers()["content-type"] || "";
        if (contentType.includes("application/json")) {
          bodyJson = await response.json().catch(() => undefined);
        }

        if (responseLog.length >= 500) {
          responseLog.shift();
        }
        responseLog.push({ method, url, status, bodyJson });
      } catch {
        // Safe ignore on closed page
      }
    };

    page.on("response", responseListener);

    let overallStatus: "PASS" | "FAIL" | "BLOCKED" = "PASS";
    let workflowError: string | undefined;

    const stepTimeoutMs = options.stepTimeoutMs ?? 10000;
    const runTimeoutMs = options.runTimeoutMs ?? 60000;

    try {
      for (let i = 0; i < workflow.steps.length; i++) {
        const step = workflow.steps[i]!;
        const stepStartTime = Date.now();

        // Check run timeout budget
        if (Date.now() - startTime > runTimeoutMs) {
          overallStatus = "BLOCKED";
          workflowError = `Workflow exceeded run timeout limit of ${runTimeoutMs}ms`;
          stepResults.push({
            stepId: step.id,
            ordinal: step.ordinal,
            type: step.type,
            status: "BLOCKED",
            durationMs: Date.now() - stepStartTime,
            error: workflowError,
          });
          break;
        }

        if (options.onStepProgress) {
          options.onStepProgress(step, i, workflow.steps.length);
        }

        try {
          switch (step.type) {
            case "goto": {
              const targetUrl = step.value?.literal || "/";
              const resolvedUrl = new URL(
                targetUrl,
                options.baseUrl,
              ).toString();
              const targetOrigin = new URL(resolvedUrl).origin;

              if (!allowlist.includes(targetOrigin)) {
                throw new Error(
                  `Navigation origin "${targetOrigin}" is not in allowlist: ${allowlist.join(", ")}`,
                );
              }

              await page.goto(resolvedUrl, {
                waitUntil: "domcontentloaded",
                timeout: stepTimeoutMs,
              });

              stepResults.push({
                stepId: step.id,
                ordinal: step.ordinal,
                type: "goto",
                status: "PASS",
                durationMs: Date.now() - stepStartTime,
              });
              break;
            }

            case "click": {
              if (!step.locator)
                throw new Error("Step 'click' requires a locator");
              const { locator, candidateUsed, fallbackUsed } =
                await resolveLocator(page, step.locator, {
                  timeoutMs: stepTimeoutMs,
                });

              await locator.click({ timeout: stepTimeoutMs });

              stepResults.push({
                stepId: step.id,
                ordinal: step.ordinal,
                type: "click",
                status: "PASS",
                durationMs: Date.now() - stepStartTime,
                locatorUsed: candidateUsed,
                fallbackUsed,
              });
              break;
            }

            case "fill": {
              if (!step.locator)
                throw new Error("Step 'fill' requires a locator");
              const { locator, candidateUsed, fallbackUsed } =
                await resolveLocator(page, step.locator, {
                  timeoutMs: stepTimeoutMs,
                });

              let textToFill = step.value?.literal ?? "";
              if (step.value?.variable && options.variables) {
                const varVal = options.variables[step.value.variable];
                if (varVal !== undefined) {
                  textToFill = varVal;
                }
              }

              await locator.fill(textToFill, { timeout: stepTimeoutMs });

              stepResults.push({
                stepId: step.id,
                ordinal: step.ordinal,
                type: "fill",
                status: "PASS",
                durationMs: Date.now() - stepStartTime,
                locatorUsed: candidateUsed,
                fallbackUsed,
              });
              break;
            }

            case "select": {
              if (!step.locator)
                throw new Error("Step 'select' requires a locator");
              const { locator, candidateUsed, fallbackUsed } =
                await resolveLocator(page, step.locator, {
                  timeoutMs: stepTimeoutMs,
                });

              const val = step.value?.literal ?? "";
              await locator.selectOption(val, { timeout: stepTimeoutMs });

              stepResults.push({
                stepId: step.id,
                ordinal: step.ordinal,
                type: "select",
                status: "PASS",
                durationMs: Date.now() - stepStartTime,
                locatorUsed: candidateUsed,
                fallbackUsed,
              });
              break;
            }

            case "check": {
              if (!step.locator)
                throw new Error("Step 'check' requires a locator");
              const { locator, candidateUsed, fallbackUsed } =
                await resolveLocator(page, step.locator, {
                  timeoutMs: stepTimeoutMs,
                });

              await locator.check({ timeout: stepTimeoutMs });

              stepResults.push({
                stepId: step.id,
                ordinal: step.ordinal,
                type: "check",
                status: "PASS",
                durationMs: Date.now() - stepStartTime,
                locatorUsed: candidateUsed,
                fallbackUsed,
              });
              break;
            }

            case "uncheck": {
              if (!step.locator)
                throw new Error("Step 'uncheck' requires a locator");
              const { locator, candidateUsed, fallbackUsed } =
                await resolveLocator(page, step.locator, {
                  timeoutMs: stepTimeoutMs,
                });

              await locator.uncheck({ timeout: stepTimeoutMs });

              stepResults.push({
                stepId: step.id,
                ordinal: step.ordinal,
                type: "uncheck",
                status: "PASS",
                durationMs: Date.now() - stepStartTime,
                locatorUsed: candidateUsed,
                fallbackUsed,
              });
              break;
            }

            case "assert": {
              const assertion = step.assertion;
              if (!assertion)
                throw new Error(
                  "Step 'assert' requires an assertion definition",
                );

              const evalResult = await evaluateAssertion(page, assertion, {
                responseLog,
                variables: options.variables,
                timeoutMs: stepTimeoutMs,
              });

              const stepDuration = Date.now() - stepStartTime;

              if (evalResult.pass) {
                stepResults.push({
                  stepId: step.id,
                  ordinal: step.ordinal,
                  type: "assert",
                  status: "PASS",
                  durationMs: stepDuration,
                  expected: evalResult.expected,
                  actual: evalResult.actual,
                });
              } else {
                overallStatus = "FAIL";
                workflowError = evalResult.error || "Assertion failed";
                stepResults.push({
                  stepId: step.id,
                  ordinal: step.ordinal,
                  type: "assert",
                  status: "FAIL",
                  durationMs: stepDuration,
                  expected: evalResult.expected,
                  actual: evalResult.actual,
                  error: evalResult.error,
                });
                // Stop further execution on assertion failure
                break;
              }
              break;
            }

            default:
              throw new Error(`Unsupported action type: ${(step as any).type}`);
          }
        } catch (err: any) {
          const stepDuration = Date.now() - stepStartTime;
          const isInfrastructureError =
            Boolean(blockedByAllowlist) ||
            err.name === "TargetClosedError" ||
            err.message?.includes("Target closed") ||
            err.message?.includes("Navigation origin") ||
            err.message?.includes("ERR_BLOCKED_BY_CLIENT") ||
            err.message?.includes("browser has been closed");

          const status = isInfrastructureError ? "BLOCKED" : "FAIL";
          overallStatus = status;
          workflowError =
            blockedByAllowlist || err.message || "Step execution error";

          stepResults.push({
            stepId: step.id,
            ordinal: step.ordinal,
            type: step.type,
            status,
            durationMs: stepDuration,
            error: workflowError,
          });

          // Break on step failure
          break;
        }
      }
    } finally {
      page.off("response", responseListener);
      await routeTarget.unroute("**/*", allowlistRouteHandler).catch(() => {});
      if (ownsBrowser && page) {
        await page
          .context()
          .close()
          .catch(() => {});
      }
    }

    const completedAt = new Date().toISOString();
    return {
      workflowId: workflow.id,
      workflowHash: canonicalWorkflowHash(workflow),
      status: overallStatus,
      durationMs: Date.now() - startTime,
      stepResults,
      error: workflowError,
      startedAt,
      completedAt,
    };
  }
}
