import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { RunReport } from "@featurelens/core";
import {
  escapeHtml,
  renderHtmlReport,
  renderMarkdownReport,
  renderFixPrompt,
  SafeZip,
  exportRunBundle,
  importRunBundle,
} from "../../packages/report/src/index.js";

describe("Reporting, Artifacts & Bundle Exports (FL-05, FL-24)", () => {
  let tempDir: string;

  const sampleReport: RunReport = {
    schemaVersion: 1,
    runId: "run-20261124-001",
    projectId: "shop-project",
    baseRef: "origin/main",
    headFingerprint: "abc123def456",
    scope: "selected",
    integrity: "intact",
    verdict: "FAILED",
    startedAt: "2026-11-24T12:00:00.000Z",
    endedAt: "2026-11-24T12:00:05.000Z",
    environment: {
      os: "win32",
      node: "v24.18.0",
      arch: "x64",
    },
    limitations: [
      "Target app did not provide full OTel backend tracing; server mapping is partial",
    ],
    results: [
      {
        workflowId: "wf-checkout",
        featureId: "feat-checkout",
        version: 1,
        risk: "DIRECT",
        verdict: "FAIL",
        durationMs: 1420,
        reasons: ["Modified component src/components/Checkout.tsx"],
        stepResults: [
          {
            ordinal: 0,
            verdict: "PASS",
            durationMs: 250,
            evidenceRefs: [],
          },
          {
            ordinal: 1,
            verdict: "FAIL",
            expected: "Total: $42.00",
            actual: "Total: $0.00",
            durationMs: 1170,
            evidenceRefs: [],
          },
        ],
      },
      {
        workflowId: "wf-login",
        featureId: "feat-auth",
        version: 2,
        risk: "NO_KNOWN_IMPACT",
        verdict: "NOT_RUN",
        durationMs: 0,
        reasons: ["No observed or transitive source files modified"],
        stepResults: [],
      },
    ],
  };

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-report-test-"));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe("HTML Escaping & XSS Protection (FL-23)", () => {
    it("escapes special HTML characters properly", () => {
      const malicious = "<script>alert(\"pwned\")</script> & 'test'";
      const escaped = escapeHtml(malicious);
      expect(escaped).not.toContain("<script>");
      expect(escaped).toContain("&lt;script&gt;");
      expect(escaped).toContain("&amp;");
      expect(escaped).toContain("&quot;");
      expect(escaped).toContain("&#39;");
    });

    it("renders standalone HTML report with escaped content and zero remote scripts", () => {
      const reportWithHostileText: RunReport = {
        ...sampleReport,
        results: [
          {
            ...sampleReport.results[0]!,
            reasons: ['<img src="x" onerror="alert(1)" /> Hostile reason'],
          },
        ],
      };

      const html = renderHtmlReport(reportWithHostileText);
      expect(html).toContain("<!DOCTYPE html>");
      expect(html).toContain("FeatureLens Verification Report");
      expect(html).not.toContain("<img src=");
      expect(html).toContain("&lt;img src=");
      expect(html).not.toContain("http://"); // no remote CDNs or external scripts
      expect(html).not.toContain("https://");
    });
  });

  describe("Markdown Report Generation", () => {
    it("generates markdown summary with results table and limitations", () => {
      const md = renderMarkdownReport(sampleReport);
      expect(md).toContain("# FeatureLens Verification Report");
      expect(md).toContain("| `wf-checkout` | DIRECT | **FAIL** |");
      expect(md).toContain("| `wf-login` | NO_KNOWN_IMPACT | **NOT_RUN** |");
      expect(md).toContain(
        "Target app did not provide full OTel backend tracing",
      );
    });
  });

  describe("FIX_PROMPT.md Generation for Coding Agents (FL-05)", () => {
    it("generates prompt with expected vs actual, reproduction details, and anti-tamper constraint", () => {
      const prompt = renderFixPrompt(sampleReport, {
        sourceSnippets: {
          "src/components/Checkout.tsx":
            "export const Checkout = () => <div>Total: $0.00</div>;",
        },
      });

      expect(prompt).toContain(
        "# FeatureLens Bug Repair Task: Regression Detected",
      );
      expect(prompt).toContain("wf-checkout");
      expect(prompt).toContain("Total: $42.00");
      expect(prompt).toContain("Total: $0.00");
      expect(prompt).toContain("src/components/Checkout.tsx");

      // STRICT CONSTRAINT (FL-05): Forbid weakening assertions or altering baselines
      expect(prompt).toContain(
        "DO NOT weaken, remove, or modify the protected test assertions",
      );
    });
  });

  describe("Safe ZIP Pack, Export & Import (FL-24)", () => {
    it("exports run bundle with manifest, checksums, and imports back safely", async () => {
      const bundlePath = path.join(tempDir, "run-bundle.zip");
      const extractDir = path.join(tempDir, "extracted");

      await exportRunBundle(sampleReport, bundlePath);
      expect(fs.existsSync(bundlePath)).toBe(true);

      const imported = await importRunBundle(bundlePath, extractDir);
      expect(imported.manifest.runId).toBe("run-20261124-001");
      expect(imported.report.verdict).toBe("FAILED");
      expect(imported.filesExtracted).toContain("report.json");
      expect(imported.filesExtracted).toContain("report.html");
      expect(imported.filesExtracted).toContain("report.md");
      expect(imported.filesExtracted).toContain("FIX_PROMPT.md");
      expect(imported.filesExtracted).toContain("manifest.json");

      expect(fs.existsSync(path.join(extractDir, "report.json"))).toBe(true);
      expect(fs.existsSync(path.join(extractDir, "report.html"))).toBe(true);
    });

    it("rejects zip archive containing path traversal attack (FL-21, FL-24)", () => {
      // Craft a zip with ../traversal.txt
      const hostileEntries = [
        {
          name: "../../../etc/passwd",
          data: Buffer.from("root:x:0:0::/root:/bin/sh"),
        },
      ];
      const packed = SafeZip.pack(hostileEntries);

      expect(() => {
        SafeZip.unpack(packed);
      }).toThrow(/traversal/i);
    });
  });
});
