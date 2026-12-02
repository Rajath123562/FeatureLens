import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { transformJsxSource, SourceManifest } from "@featurelens/vite-plugin";
import { generateLocators, BrowserRecorder } from "@featurelens/recorder";
import http from "node:http";

describe("Vite JSX Transformation & Production Cleanliness (FL-07, FL-08)", () => {
  it("injects data-fl-id on JSX host elements in development mode", () => {
    const manifest = new SourceManifest();
    const sourceCode = `
export function CheckoutButton() {
  return (
    <div className="btn-container">
      <button data-testid="checkout-btn" onClick={() => {}}>
        <span>Place Order</span>
      </button>
    </div>
  );
}
    `.trim();

    const result = transformJsxSource(
      sourceCode,
      "src/components/CheckoutButton.tsx",
      manifest,
    );
    expect(result.transformed).toBe(true);
    expect(result.code).toContain("data-fl-id=");
    expect(manifest.size()).toBeGreaterThan(0);

    // Verify manifest entry maps to file and line
    const match = result.code.match(/data-fl-id="([a-f0-9]+)"/);
    expect(match).not.toBeNull();
    const markerId = match![1]!;
    const loc = manifest.resolve(markerId);
    expect(loc).not.toBeNull();
    expect(loc?.file).toBe("src/components/CheckoutButton.tsx");
    expect(loc?.line).toBeGreaterThan(0);
  });

  it("never instruments files in node_modules or non-JSX files (FL-08)", () => {
    const manifest = new SourceManifest();
    const vendorCode = `<div className="vendor-ui">Test</div>`;
    const res1 = transformJsxSource(
      vendorCode,
      "node_modules/vendor/index.jsx",
      manifest,
    );
    expect(res1.transformed).toBe(false);
    expect(res1.code).not.toContain("data-fl-id=");

    const tsCode = `const x = 42;`;
    const res2 = transformJsxSource(tsCode, "src/utils.ts", manifest);
    expect(res2.transformed).toBe(false);
  });
});

describe("Locator Generation & Ranking (FL-09)", () => {
  it("ranks data-testid first, then role/name, label, attribute, and css", () => {
    const locators = generateLocators({
      tagName: "BUTTON",
      testId: "submit-order",
      role: "button",
      accessibleName: "Submit Order",
      labelText: "Submit",
      name: "btn_submit",
      id: "submit-btn",
    });

    expect(locators[0]?.kind).toBe("testid");
    expect(locators[0]?.value).toBe("[data-testid='submit-order']");

    expect(locators[1]?.kind).toBe("role");
    expect(locators[1]?.value).toBe("button");

    expect(locators[2]?.kind).toBe("label");
    expect(locators[3]?.kind).toBe("attribute");
    expect(locators[4]?.kind).toBe("css");
  });
});

describe("Browser Recorder & Source Inspection (FL-07, FL-09)", () => {
  let server: http.Server;
  let port: number;
  let serverUrl: string;

  beforeEach(async () => {
    server = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`
        <!DOCTYPE html>
        <html>
          <body>
            <button data-fl-id="test-marker-123" data-testid="order-button">Place Order</button>
            <div id="uninstrumented-div">Uninstrumented Element</div>
            <input type="password" name="user_password" data-testid="pwd-input" />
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
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("inspects element and resolves source line, returns unknown when uninstrumented", async () => {
    const manifest = new SourceManifest();
    manifest.register("src/Checkout.tsx", 45, 10, "sha-abc");

    // Re-register with the id used in HTML
    const registered = (manifest as any).entries;
    registered.set("test-marker-123", {
      id: "test-marker-123",
      file: "src/Checkout.tsx",
      line: 45,
      column: 10,
      fileHash: "sha-abc",
    });

    let inspectResult: any = null;
    const recorder = new BrowserRecorder({
      headless: true,
      manifest,
      onInspect: (sourceRef, locator) => {
        inspectResult = { sourceRef, locator };
      },
    });

    await recorder.start(serverUrl);

    // Trigger click on instrumented button
    await (recorder as any).page.click("button[data-testid='order-button']");
    for (let i = 0; i < 30 && !inspectResult; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }

    expect(inspectResult).not.toBeNull();
    expect(inspectResult.sourceRef.kind).toBe("exact");
    expect(inspectResult.sourceRef.path).toBe("src/Checkout.tsx");
    expect(inspectResult.sourceRef.line).toBe(45);

    // Click uninstrumented element -> must report unknown, never fabricated
    inspectResult = null;
    await (recorder as any).page.click("#uninstrumented-div");
    for (let i = 0; i < 30 && !inspectResult; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(inspectResult).not.toBeNull();
    expect(inspectResult.sourceRef.kind).toBe("unknown");

    await recorder.close();
  });

  it("records user actions and masks password inputs as variable references (FL-09)", async () => {
    const recorder = new BrowserRecorder({
      headless: true,
    });

    await recorder.start(serverUrl);
    await recorder.setMode("record");

    // Click button
    await (recorder as any).page.click("button[data-testid='order-button']");
    const steps1 = await recorder.waitForAction(1);
    expect(steps1.length).toBe(1);
    expect(steps1[0]?.type).toBe("click");
    expect(steps1[0]?.locator.kind).toBe("testid");

    // Fill password input
    await (recorder as any).page.fill(
      "input[data-testid='pwd-input']",
      "super-secret-password-123",
    );
    const steps2 = await recorder.waitForAction(2);
    expect(steps2.length).toBe(2);
    expect(steps2[1]?.type).toBe("fill");
    // Verify password is NOT stored as plaintext
    expect(steps2[1]?.value?.variable).toBe("password_secret");
    expect(steps2[1]?.value?.literal).toBeUndefined();

    await recorder.close();
  });
});
