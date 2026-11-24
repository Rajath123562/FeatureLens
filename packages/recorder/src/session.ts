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

  constructor(options: RecorderSessionOptions = {}) {
    this.options = options;
  }

  public async start(targetUrl: string): Promise<void> {
    this.browser = await chromium.launch({
      headless: this.options.headless ?? true
    });

    this.context = await this.browser.newContext({
      viewport: { width: 1440, height: 900 }
    });

    this.page = await this.context.newPage();

    // Expose binding for inspect clicks
    await this.page.exposeFunction("__FEATURELENS_ON_INSPECT__", (data: any) => {
      this.handleInspectClick(data);
    });

    // Expose binding for recorded actions
    await this.page.exposeFunction("__FEATURELENS_ON_ACTION__", (data: any) => {
      this.handleRecordAction(data);
    });

    // Inject overlay script before document load
    await this.page.addInitScript(OVERLAY_CLIENT_SCRIPT);

    await this.page.goto(targetUrl);
  }

  public async setMode(mode: "inspect" | "record" | "paused" | "stopped"): Promise<void> {
    this.currentMode = mode;
    if (this.page && !this.page.isClosed()) {
      await this.page.evaluate((m) => {
        (window as any).__FEATURELENS_SET_MODE__ && (window as any).__FEATURELENS_SET_MODE__(m);
      }, mode);
    }
  }

  private handleInspectClick(data: any): void {
    const locators = generateLocators({
      tagName: data.tagName,
      testId: data.testId,
      role: data.role,
      accessibleName: data.text
    });
    const primaryLocator = locators[0] || { kind: "css", value: data.tagName.toLowerCase() };

    let sourceRef: SourceRef;
    if (data.flId && this.options.manifest) {
      const loc = this.options.manifest.resolve(data.flId);
      if (loc) {
        sourceRef = {
          path: loc.file,
          line: loc.line,
          column: loc.column,
          hash: loc.fileHash,
          kind: data.isAncestor ? "ancestor" : "exact"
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

  private handleRecordAction(data: any): void {
    if (this.currentMode !== "record") return;

    const locators = generateLocators({
      tagName: data.tagName,
      testId: data.testId,
      role: data.role,
      accessibleName: data.text,
      name: data.name
    });
    const primaryLocator = locators[0] || { kind: "css", value: data.tagName.toLowerCase() };

    const step: Step = {
      id: `step-${Date.now()}-${this.stepOrdinal}`,
      ordinal: this.stepOrdinal++,
      type: data.type === "fill" ? "fill" : "click",
      locator: primaryLocator,
      value: data.type === "fill"
        ? data.isSecret
          ? { variable: "password_secret" }
          : { literal: data.value }
        : undefined
    };

    this.recordedSteps.push(step);
    if (this.options.onAction) {
      this.options.onAction(step);
    }
  }

  public async waitForAction(count = 1, timeoutMs = 3000): Promise<Step[]> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (this.recordedSteps.length >= count) {
        return this.recordedSteps;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`Timeout waiting for ${count} action(s), received ${this.recordedSteps.length}`);
  }

  public getSteps(): Step[] {
    return [...this.recordedSteps];
  }

  public async close(): Promise<void> {
    if (this.page) {
      await this.page.close().catch(() => {});
      this.page = null;
    }
    if (this.context) {
      await this.context.close().catch(() => {});
      this.context = null;
    }
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }
}
