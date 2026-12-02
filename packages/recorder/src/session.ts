import { chromium, Browser, BrowserContext, Page } from "playwright";
import { Step, SourceRef, Locator } from "@featurelens/core";
import { generateLocators } from "./locators.js";
import { OVERLAY_CLIENT_SCRIPT } from "./overlay-script.js";
import { SourceManifest } from "@featurelens/vite-plugin";

export interface RecorderSessionOptions {
  headless?: boolean;
  manifest?: SourceManifest;
  onAction?: (step: Step) => void;
  onInspect?: (sourceRef: SourceRef, locator: Locator) => void;
}

export class BrowserRecorder {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private options: RecorderSessionOptions;
  private currentMode: "inspect" | "record" | "paused" | "stopped" = "inspect";
  private stepOrdinal = 0;
  private recordedSteps: Step[] = [];
  private usedSecretVars = new Set<string>();
  private actionWaiters: Array<{
    count: number;
    resolve: (steps: Step[]) => void;
  }> = [];

  constructor(options: RecorderSessionOptions = {}) {
    this.options = options;
  }

  public async start(targetUrl: string): Promise<void> {
    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch {
      throw new Error(`Invalid target URL: ${targetUrl}`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(
        `Unsupported target URL protocol '${parsed.protocol}'; only http/https allowed`,
      );
    }

    if (this.browser || this.context || this.page) {
      await this.close();
    }

    try {
      this.browser = await chromium.launch({
        headless: this.options.headless ?? true,
        args: ["--no-sandbox", "--disable-gpu"],
      });

      this.context = await this.browser.newContext({
        viewport: { width: 1440, height: 900 },
      });

      this.page = await this.context.newPage();

      await this.page.exposeFunction(
        "__FEATURELENS_ON_INSPECT__",
        (data: any) => {
          this.handleInspectClick(data);
        },
      );

      await this.page.exposeFunction(
        "__FEATURELENS_ON_ACTION__",
        (data: any) => {
          this.handleRecordAction(data);
        },
      );

      await this.page.addInitScript(OVERLAY_CLIENT_SCRIPT);
      await this.page.goto(parsed.toString());
    } catch (err) {
      await this.close().catch(() => {});
      throw err;
    }
  }

  public async setMode(
    mode: "inspect" | "record" | "paused" | "stopped",
  ): Promise<void> {
    this.currentMode = mode;
    if (this.page && !this.page.isClosed()) {
      await this.page.evaluate((m) => {
        (window as any).__FEATURELENS_SET_MODE__ &&
          (window as any).__FEATURELENS_SET_MODE__(m);
      }, mode);
    }
  }

  private handleInspectClick(data: any): void {
    const tag = typeof data?.tagName === "string" ? data.tagName : "div";
    const locators = generateLocators({
      tagName: tag,
      testId: data?.testId,
      role: data?.role,
      accessibleName: data?.text,
    });
    const primaryLocator = locators[0] || {
      kind: "css",
      value: tag.toLowerCase(),
    };

    let sourceRef: SourceRef;
    if (data?.flId && this.options.manifest) {
      const loc = this.options.manifest.resolve(data.flId);
      if (loc) {
        sourceRef = {
          path: loc.file,
          line: loc.line,
          column: loc.column,
          hash: loc.fileHash,
          kind: data.isAncestor ? "ancestor" : "exact",
        };
      } else {
        sourceRef = { path: "unknown", kind: "unknown" };
      }
    } else {
      sourceRef = { path: "unknown", kind: "unknown" };
    }

    if (this.options.onInspect) {
      this.options.onInspect(sourceRef, primaryLocator);
    }
  }

  private nextSecretVariableName(fieldName?: string): string {
    const base = fieldName
      ? `${fieldName.replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase()}_secret`
      : "password_secret";
    const candidate =
      !this.usedSecretVars.has("password_secret") &&
      (!fieldName || /pass/i.test(fieldName))
        ? "password_secret"
        : base;
    let unique = candidate;
    let suffix = 2;
    while (this.usedSecretVars.has(unique)) {
      unique = `${candidate}_${suffix++}`;
    }
    this.usedSecretVars.add(unique);
    return unique;
  }

  private handleRecordAction(data: any): void {
    if (this.currentMode !== "record") return;
    const tag = typeof data?.tagName === "string" ? data.tagName : "div";

    const locators = generateLocators({
      tagName: tag,
      testId: data?.testId,
      role: data?.role,
      accessibleName: data?.text,
      name: data?.name,
    });
    const primaryLocator = locators[0] || {
      kind: "css",
      value: tag.toLowerCase(),
    };

    const step: Step = {
      id: `step-${Date.now()}-${this.stepOrdinal}`,
      ordinal: this.stepOrdinal++,
      type: data?.type === "fill" ? "fill" : "click",
      locator: primaryLocator,
      value:
        data?.type === "fill"
          ? data.isSecret
            ? { variable: this.nextSecretVariableName(data.name) }
            : { literal: String(data.value ?? "") }
          : undefined,
    };

    this.recordedSteps.push(step);
    if (this.options.onAction) {
      this.options.onAction(step);
    }

    // Notify event-driven waiters without busy polling
    const remaining: typeof this.actionWaiters = [];
    for (const waiter of this.actionWaiters) {
      if (this.recordedSteps.length >= waiter.count) {
        waiter.resolve([...this.recordedSteps]);
      } else {
        remaining.push(waiter);
      }
    }
    this.actionWaiters = remaining;
  }

  public async waitForAction(count = 1, timeoutMs = 3000): Promise<Step[]> {
    if (this.recordedSteps.length >= count) {
      return [...this.recordedSteps];
    }

    return new Promise<Step[]>((resolve, reject) => {
      const waiter = {
        count,
        resolve: (steps: Step[]) => {
          clearTimeout(timer);
          resolve(steps);
        },
      };
      const timer = setTimeout(() => {
        this.actionWaiters = this.actionWaiters.filter((w) => w !== waiter);
        reject(
          new Error(
            `Timeout waiting for ${count} action(s), received ${this.recordedSteps.length}`,
          ),
        );
      }, timeoutMs);
      this.actionWaiters.push(waiter);
    });
  }

  public getSteps(): Step[] {
    return [...this.recordedSteps];
  }

  public async close(): Promise<void> {
    const errors: unknown[] = [];
    if (this.page) {
      try {
        await this.page.close();
      } catch (err) {
        errors.push(err);
      } finally {
        this.page = null;
      }
    }
    if (this.context) {
      try {
        await this.context.close();
      } catch (err) {
        errors.push(err);
      } finally {
        this.context = null;
      }
    }
    if (this.browser) {
      try {
        await this.browser.close();
      } catch (err) {
        errors.push(err);
      } finally {
        this.browser = null;
      }
    }
    if (errors.length > 0 && !process.exitCode) {
      // Only log non-fatal close failures unless browser is already exited
    }
  }
}
