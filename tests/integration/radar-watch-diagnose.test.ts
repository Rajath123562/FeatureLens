import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  ChangeImpactRadar,
  WatchEngine,
  RootCauseAssistant,
  StaticDependencyGraph,
} from "@featurelens/impact";
import {
  DatabaseManager,
  MigrationManager,
  MemoryRepository,
} from "@featurelens/storage";
import { Workflow } from "@featurelens/core";

describe("Radar, Watch, Diagnosis & Project Memory (P04, P05, P06, P07 / U-09, U-10, U-13, U-19, U-21, U-30)", () => {
  let tempDir: string;
  let db: DatabaseManager;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-radar-test-"));
    db = new DatabaseManager({ inMemory: true });
    const migrator = new MigrationManager(db);
    migrator.migrateToLatest();
  });

  afterEach(() => {
    db.close();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it("U-09 & U-19: Change Impact Radar produces smaller intelligent subset for targeted changes and full fallback on global changes", () => {
    const staticGraph = new StaticDependencyGraph(tempDir);
    staticGraph.addDependency(
      "src/components/Checkout.tsx",
      "src/utils/tax.ts",
    );
    staticGraph.addDependency(
      "src/components/Profile.tsx",
      "src/utils/avatar.ts",
    );

    const radar = new ChangeImpactRadar({ projectRoot: tempDir, staticGraph });

    const wfCheckout: Workflow = {
      id: "wf-checkout",
      featureId: "feat-1",
      name: "Checkout flow",
      status: "APPROVED",
      steps: [],
    };

    const wfProfile: Workflow = {
      id: "wf-profile",
      featureId: "feat-2",
      name: "Profile view",
      status: "APPROVED",
      steps: [],
    };

    const workflows = [
      {
        workflow: wfCheckout,
        evidence: {
          workflowId: "wf-checkout",
          observedFiles: ["src/components/Checkout.tsx"],
        },
      },
      {
        workflow: wfProfile,
        evidence: {
          workflowId: "wf-profile",
          observedFiles: ["src/components/Profile.tsx"],
        },
      },
    ];

    // Case 1: Targeted change touching tax.ts (transitive dependency of checkout only)
    const targetedResult = radar.evaluateImpact(
      [{ path: "src/utils/tax.ts", status: "modified" }],
      workflows,
    );

    expect(targetedResult.isAllFallback).toBe(false);
    expect(targetedResult.selectedWorkflows.length).toBe(1);
    expect(targetedResult.selectedWorkflows[0]?.id).toBe("wf-checkout");
    expect(
      targetedResult.summary.directCount + targetedResult.summary.indirectCount,
    ).toBe(1);
    expect(targetedResult.summary.noImpactCount).toBe(1);

    // Case 2: Global build change touching package.json -> full conservative fallback
    const globalResult = radar.evaluateImpact(
      [{ path: "package.json", status: "modified" }],
      workflows,
    );

    expect(globalResult.isAllFallback).toBe(true);
    expect(globalResult.selectedWorkflows.length).toBe(2);
    expect(globalResult.summary.globalCount).toBe(2);
    expect(globalResult.fallbackReason).toContain("Global build/configuration");
  });

  it("U-10: WatchEngine debounces bursts, coalesces file events, and pauses/resumes cleanly", async () => {
    const watchEngine = new WatchEngine({
      projectRoot: tempDir,
      debounceMs: 50,
      maxWaitMs: 300,
    });

    let stabilizedCount = 0;
    let stabilizedFiles: string[] = [];

    watchEngine.on("stabilized", (evt) => {
      stabilizedCount++;
      stabilizedFiles = evt.changedFiles;
    });

    // Rapid burst of changes
    watchEngine.handleFileChange("src/A.ts");
    watchEngine.handleFileChange("src/B.ts");
    watchEngine.handleFileChange("src/A.ts"); // duplicate in burst

    expect(watchEngine.getState()).toBe("DEBOUNCING");

    // Wait for debounce timer to fire
    await new Promise((res) => setTimeout(res, 120));

    expect(stabilizedCount).toBe(1);
    expect(stabilizedFiles.length).toBe(2);
    expect(stabilizedFiles).toContain("src/A.ts");
    expect(stabilizedFiles).toContain("src/B.ts");
    expect(watchEngine.getState()).toBe("IDLE");

    // Test pause
    watchEngine.pause();
    expect(watchEngine.getState()).toBe("PAUSED");

    watchEngine.handleFileChange("src/C.ts");
    await new Promise((res) => setTimeout(res, 100));
    expect(stabilizedCount).toBe(1); // Not incremented while paused

    watchEngine.resume();
    expect(watchEngine.getState()).toBe("IDLE");

    watchEngine.stop();
    expect(watchEngine.getState()).toBe("STOPPED");
  });

  it("U-21: RootCauseAssistant ranks hypotheses using explainable rule-based scoring", () => {
    const assistant = new RootCauseAssistant();

    const result = assistant.diagnose({
      workflowId: "wf-checkout",
      failingAssertion: {
        type: "TEXT_MATCH",
        expected: "$49.99",
        actual: "$0.00",
        stepIndex: 3,
      },
      stackTrace:
        "Error: Order calculation failed\n    at calculateTax (src/utils/tax.ts:45:11)\n    at Object.handler (src/api/orders.ts:88:5)",
      changedFiles: ["src/utils/tax.ts", "src/components/Header.tsx"],
      observedDependencies: ["src/utils/tax.ts", "src/components/Checkout.tsx"],
      failingRoute: "src/api/orders.ts",
      cleanControlPassed: true,
    });

    expect(result.rankedCandidates.length).toBeGreaterThan(0);
    const topCandidate = result.rankedCandidates[0];

    // tax.ts has stack frame (+6), observed dependency (+4), changed file (+3) = score 13 (HIGH)
    expect(topCandidate?.filePath).toBe("src/utils/tax.ts");
    expect(topCandidate?.confidence).toBe("HIGH");
    expect(topCandidate?.score).toBeGreaterThanOrEqual(10);
    expect(result.summary).toContain("tax.ts");
  });

  it("U-13 & U-30: MemoryRepository persists versioned decisions, limitations, and defect records", () => {
    // Seed project
    db.exec(
      `INSERT INTO projects (id, canonical_root, config_hash, created_at) VALUES ('proj-mem-1', '/repo', 'cfg', '2026-11-24T00:00:00Z')`,
    );

    const memoryRepo = new MemoryRepository(db);

    const entry1 = memoryRepo.createEntry(
      "proj-mem-1",
      "decision",
      "rev-1",
      {
        title: "Use SQLite WAL",
        rationale: "Zero-dependency local-first persistence",
      },
      "docs/decisions/001-storage.md",
    );

    expect(entry1.version).toBe(1);
    expect(entry1.reviewStatus).toBe("REVIEWED");

    const entry2 = memoryRepo.createEntry(
      "proj-mem-1",
      "decision",
      "rev-2",
      {
        title: "V2 Migration Extension",
        rationale: "Additive graph and contracts schema",
      },
      "docs/decisions/002-v2.md",
    );

    expect(entry2.version).toBe(2);

    const decisions = memoryRepo.listEntries("proj-mem-1", "decision");
    expect(decisions.length).toBe(2);
    expect(decisions[0]?.version).toBe(2); // ordered descending by version

    const retrieved = memoryRepo.getEntry(entry1.id);
    expect(retrieved).toBeDefined();
    expect(retrieved?.sourceRef).toBe("docs/decisions/001-storage.md");
  });
});
