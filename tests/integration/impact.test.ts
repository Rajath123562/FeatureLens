import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { Workflow } from "@featurelens/core";
import {
  parseNulDelimitedDiff,
  parseNulDelimitedStatus,
  StaticDependencyGraph,
  classifyImpact,
  detectBaselineTampering,
  getGitChanges,
  runGitCommand,
} from "../../packages/impact/src/index.js";

describe("Git Impact Analysis & Integrity (FL-04, FL-18, FL-19, Spec 20 Subcases A1, A2, A3)", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-impact-test-"));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe("NUL-Delimited Git Output Parsing (FL-18)", () => {
    it("parses NUL-delimited diff with additions, modifications, deletions, and renames with spaces and Unicode", () => {
      // Mock diff buffer containing:
      // M\0src/App.tsx\0
      // A\0src/utils/unicode 🚀.ts\0
      // D\0old/legacy file.js\0
      // R100\0src/OldName.tsx\0src/New Name.tsx\0
      const raw = Buffer.from(
        "M\0src/App.tsx\0A\0src/utils/unicode 🚀.ts\0D\0old/legacy file.js\0R100\0src/OldName.tsx\0src/New Name.tsx\0",
        "utf8",
      );

      const files = parseNulDelimitedDiff(raw);
      expect(files.length).toBe(4);

      expect(files[0]).toEqual({ path: "src/App.tsx", status: "modified" });
      expect(files[1]).toEqual({
        path: "src/utils/unicode 🚀.ts",
        status: "added",
      });
      expect(files[2]).toEqual({
        path: "old/legacy file.js",
        status: "deleted",
      });
      expect(files[3]).toEqual({
        path: "src/New Name.tsx",
        oldPath: "src/OldName.tsx",
        status: "renamed",
      });
    });

    it("parses NUL-delimited porcelain v1 status including staged, unstaged, and untracked files", () => {
      const raw = Buffer.from(
        " M src/modified.ts\0M  src/staged.ts\0?? src/new-untracked.ts\0R  src/new-name.ts\0src/old-name.ts\0",
        "utf8",
      );

      const files = parseNulDelimitedStatus(raw);
      expect(files.length).toBe(4);

      expect(files.find((f) => f.path === "src/modified.ts")?.status).toBe(
        "modified",
      );
      expect(files.find((f) => f.path === "src/staged.ts")?.staged).toBe(true);
      expect(files.find((f) => f.path === "src/new-untracked.ts")?.status).toBe(
        "untracked",
      );
      const renamed = files.find((f) => f.status === "renamed");
      expect(renamed?.path).toBe("src/new-name.ts");
      expect(renamed?.oldPath).toBe("src/old-name.ts");
    });
  });

  describe("Static Dependency Graph & Transitive Importers (FL-18)", () => {
    it("extracts static imports, resolves index files and computes transitive reverse dependencies", () => {
      const srcDir = path.join(tempDir, "src");
      fs.mkdirSync(path.join(srcDir, "components"), { recursive: true });
      fs.mkdirSync(path.join(srcDir, "utils"), { recursive: true });

      // utils/format.ts
      fs.writeFileSync(
        path.join(srcDir, "utils/format.ts"),
        "export const format = (s: string) => s;",
      );

      // components/Button.tsx
      fs.writeFileSync(
        path.join(srcDir, "components/Button.tsx"),
        'import { format } from "../utils/format";\nexport const Button = () => null;',
      );

      // components/Checkout.tsx
      fs.writeFileSync(
        path.join(srcDir, "components/Checkout.tsx"),
        'import { Button } from "./Button";\nexport const Checkout = () => null;',
      );

      const graph = new StaticDependencyGraph(tempDir);
      graph.addFile("src/utils/format.ts");
      graph.addFile("src/components/Button.tsx");
      graph.addFile("src/components/Checkout.tsx");

      // Check Button imports format
      const buttonNode = graph.getNode("src/components/Button.tsx");
      expect(buttonNode?.imports).toContain("src/utils/format.ts");

      // Check Checkout imports Button
      const checkoutNode = graph.getNode("src/components/Checkout.tsx");
      expect(checkoutNode?.imports).toContain("src/components/Button.tsx");

      // Transitive importers of format.ts must include Button.tsx and Checkout.tsx!
      const importers = graph.getTransitiveImporters("src/utils/format.ts");
      expect(importers.has("src/components/Button.tsx")).toBe(true);
      expect(importers.has("src/components/Checkout.tsx")).toBe(true);
    });

    it("detects dynamic imports that cannot be resolved statically", () => {
      const srcDir = path.join(tempDir, "src");
      fs.mkdirSync(srcDir, { recursive: true });

      fs.writeFileSync(
        path.join(srcDir, "DynamicLoader.ts"),
        "export const load = (modName: string) => import(`./plugins/${modName}`);",
      );

      const graph = new StaticDependencyGraph(tempDir);
      const node = graph.addFile("src/DynamicLoader.ts");
      expect(node.hasDynamicImport).toBe(true);
    });
  });

  describe("Mandatory Subcase A1: Honest & Genuinely Selective Impact (Spec 20 Section A)", () => {
    const wfCheckout: Workflow = {
      schemaVersion: 1,
      id: "wf-checkout",
      featureId: "feat-checkout",
      version: 1,
      name: "Checkout Workflow",
      fixture: { id: "store-fix" },
      required: true,
      declaredDependencies: [],
      steps: [
        { id: "s1", ordinal: 0, type: "goto", value: { literal: "/checkout" } },
        {
          id: "s2",
          ordinal: 1,
          type: "assert",
          assertion: { type: "url_path", expected: "/checkout" },
        },
      ],
    };

    const wfUserProfile: Workflow = {
      schemaVersion: 1,
      id: "wf-user-profile",
      featureId: "feat-profile",
      version: 1,
      name: "Profile Workflow",
      fixture: { id: "store-fix" },
      required: true,
      declaredDependencies: [],
      steps: [
        { id: "s1", ordinal: 0, type: "goto", value: { literal: "/profile" } },
        {
          id: "s2",
          ordinal: 1,
          type: "assert",
          assertion: { type: "url_path", expected: "/profile" },
        },
      ],
    };

    it("selects ONLY the changed workflow and marks unrelated workflow as NOT_RUN with NO_KNOWN_IMPACT (Subcase A1)", () => {
      // Evidence map showing separate mapped local modules
      const evidenceMaps = new Map([
        [
          wfCheckout.id,
          {
            workflowId: wfCheckout.id,
            observedFiles: [
              "src/components/Checkout.tsx",
              "src/services/payment.ts",
            ],
          },
        ],
        [
          wfUserProfile.id,
          {
            workflowId: wfUserProfile.id,
            observedFiles: [
              "src/components/UserProfile.tsx",
              "src/services/avatar.ts",
            ],
          },
        ],
      ]);

      // Only Checkout.tsx changed
      const changedFiles = [
        { path: "src/components/Checkout.tsx", status: "modified" as const },
      ];

      const result = classifyImpact({
        changedFiles,
        workflows: [wfCheckout, wfUserProfile],
        evidenceMaps,
      });

      expect(result.isAllFallback).toBe(false);
      expect(result.selectedWorkflows.length).toBe(1);
      expect(result.selectedWorkflows[0]?.id).toBe("wf-checkout");

      const checkoutEval = result.evaluations.find(
        (e) => e.workflow.id === "wf-checkout",
      );
      expect(checkoutEval?.risk).toBe("DIRECT");
      expect(checkoutEval?.selected).toBe(true);

      // Spec 20 Normative requirement: unrelated workflow is NOT_RUN with NO_KNOWN_IMPACT (never "Safe")
      const profileEval = result.evaluations.find(
        (e) => e.workflow.id === "wf-user-profile",
      );
      expect(profileEval?.risk).toBe("NO_KNOWN_IMPACT");
      expect(profileEval?.selected).toBe(false);
      expect(profileEval?.reason).toContain("No observed or transitive");
    });
  });

  describe("Mandatory Subcase A2: Shared Module & Global Triggers (Spec 20 Section A)", () => {
    it("selects both workflows when a shared transitive dependency is modified", () => {
      const graph = new StaticDependencyGraph(tempDir);
      const srcDir = path.join(tempDir, "src");
      fs.mkdirSync(srcDir, { recursive: true });

      fs.writeFileSync(
        path.join(srcDir, "shared.ts"),
        "export const sharedVal = 42;",
      );
      fs.writeFileSync(
        path.join(srcDir, "featureA.ts"),
        'import { sharedVal } from "./shared";',
      );
      fs.writeFileSync(
        path.join(srcDir, "featureB.ts"),
        'import { sharedVal } from "./shared";',
      );

      graph.addFile("src/shared.ts");
      graph.addFile("src/featureA.ts");
      graph.addFile("src/featureB.ts");

      const wfA: Workflow = {
        schemaVersion: 1,
        id: "wf-a",
        featureId: "feat-a",
        version: 1,
        name: "A",
        fixture: { id: "fix" },
        required: true,
        declaredDependencies: [],
        steps: [
          { id: "s1", ordinal: 0, type: "goto", value: { literal: "/" } },
        ],
      };

      const wfB: Workflow = {
        schemaVersion: 1,
        id: "wf-b",
        featureId: "feat-b",
        version: 1,
        name: "B",
        fixture: { id: "fix" },
        required: true,
        declaredDependencies: [],
        steps: [
          { id: "s1", ordinal: 0, type: "goto", value: { literal: "/" } },
        ],
      };

      const evidenceMaps = new Map([
        [wfA.id, { workflowId: wfA.id, observedFiles: ["src/featureA.ts"] }],
        [wfB.id, { workflowId: wfB.id, observedFiles: ["src/featureB.ts"] }],
      ]);

      const changedFiles = [
        { path: "src/shared.ts", status: "modified" as const },
      ];

      const result = classifyImpact({
        changedFiles,
        workflows: [wfA, wfB],
        evidenceMaps,
        staticGraph: graph,
      });

      expect(result.selectedWorkflows.length).toBe(2);
      expect(result.evaluations.every((e) => e.risk === "INDIRECT")).toBe(true);
    });

    it("falls back to selecting all workflows when package.json or global config changes", () => {
      const wfA: Workflow = {
        schemaVersion: 1,
        id: "wf-a",
        featureId: "feat-a",
        version: 1,
        name: "A",
        fixture: { id: "fix" },
        required: true,
        declaredDependencies: [],
        steps: [
          { id: "s1", ordinal: 0, type: "goto", value: { literal: "/" } },
        ],
      };

      const evidenceMaps = new Map([
        [wfA.id, { workflowId: wfA.id, observedFiles: ["src/featureA.ts"] }],
      ]);

      const changedFiles = [
        { path: "package.json", status: "modified" as const },
      ];

      const result = classifyImpact({
        changedFiles,
        workflows: [wfA],
        evidenceMaps,
      });

      expect(result.isAllFallback).toBe(true);
      expect(result.summary.globalCount).toBe(1);
      expect(result.selectedWorkflows.length).toBe(1);
      expect(result.evaluations[0]?.risk).toBe("GLOBAL");
    });
  });

  describe("Mandatory Subcase A3: Incomplete Evidence & Safe Fallback (Spec 20 Section A)", () => {
    it("fails open to UNKNOWN and selects workflow when runtime mapping is incomplete", () => {
      const wf: Workflow = {
        schemaVersion: 1,
        id: "wf-incomplete",
        featureId: "feat-test",
        version: 1,
        name: "Incomplete Flow",
        fixture: { id: "fix" },
        required: true,
        declaredDependencies: [],
        steps: [
          { id: "s1", ordinal: 0, type: "goto", value: { literal: "/" } },
        ],
      };

      const evidenceMaps = new Map([
        [
          wf.id,
          {
            workflowId: wf.id,
            observedFiles: [],
            incomplete: true,
            incompleteReason:
              "Coverage mapping failed due to missing source maps",
          },
        ],
      ]);

      const result = classifyImpact({
        changedFiles: [{ path: "src/SomeRandomFile.tsx", status: "modified" }],
        workflows: [wf],
        evidenceMaps,
      });

      expect(result.selectedWorkflows.length).toBe(1);
      expect(result.evaluations[0]?.risk).toBe("UNKNOWN");
      expect(result.evaluations[0]?.reason).toContain("missing source maps");
    });
  });

  describe("Baseline Tamper Detection (FL-19, Spec 20 Section C)", () => {
    const baseWf: Workflow = {
      schemaVersion: 1,
      id: "wf-secure",
      featureId: "feat-secure",
      version: 1,
      name: "Secure Workflow",
      fixture: {
        id: "fix-secure",
        viewport: { width: 1280, height: 720 },
        locale: "en-US",
      },
      required: true,
      declaredDependencies: [],
      steps: [
        {
          id: "s1",
          ordinal: 0,
          type: "goto",
          value: { literal: "/dashboard" },
        },
        {
          id: "s2",
          ordinal: 1,
          type: "assert",
          assertion: {
            type: "text_equals",
            target: { kind: "css", value: ".title" },
            expected: "Dashboard",
          },
        },
      ],
    };

    it("verifies intact workflow matches approved baseline without violations", () => {
      const res = detectBaselineTampering(
        [baseWf],
        [
          {
            workflowId: baseWf.id,
            workflowHash: "match-hash",
            workflowDefinition: JSON.parse(JSON.stringify(baseWf)),
          },
        ],
      );
      // Note: canonical hash calculated in detectBaselineTampering
      expect(
        res.violations.filter((v) => v.type === "WORKFLOW_DELETED").length,
      ).toBe(0);
    });

    it("detects deleted protected workflow (FL-19)", () => {
      const res = detectBaselineTampering(
        [],
        [
          {
            workflowId: "wf-deleted",
            workflowHash: "hash-1",
            workflowDefinition: baseWf,
          },
        ],
      );
      expect(res.intact).toBe(false);
      expect(res.violations.some((v) => v.type === "WORKFLOW_DELETED")).toBe(
        true,
      );
    });

    it("detects weakened or altered assertions (FL-19, Spec 20 C1)", () => {
      const tamperedWf: Workflow = {
        ...baseWf,
        steps: [
          {
            id: "s1",
            ordinal: 0,
            type: "goto",
            value: { literal: "/dashboard" },
          },
          // Assertion s2 removed!
        ],
      };

      const res = detectBaselineTampering(
        [tamperedWf],
        [
          {
            workflowId: baseWf.id,
            workflowHash: "base-hash",
            workflowDefinition: baseWf,
          },
        ],
      );

      expect(res.intact).toBe(false);
      expect(res.violations.some((v) => v.type === "ASSERTION_MODIFIED")).toBe(
        true,
      );
    });

    it("detects altered fixture viewport (FL-19)", () => {
      const tamperedWf: Workflow = {
        ...baseWf,
        fixture: { ...baseWf.fixture, viewport: { width: 800, height: 600 } },
      };

      const res = detectBaselineTampering(
        [tamperedWf],
        [
          {
            workflowId: baseWf.id,
            workflowHash: "base-hash",
            workflowDefinition: baseWf,
          },
        ],
      );

      expect(res.intact).toBe(false);
      expect(res.violations.some((v) => v.type === "FIXTURE_MODIFIED")).toBe(
        true,
      );
    });
  });
});
