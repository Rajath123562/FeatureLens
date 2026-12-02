import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { PassThrough } from "node:stream";
import {
  DatabaseManager,
  MigrationManager,
  ProjectRepository,
  FeatureRepository,
} from "@featurelens/storage";
import { McpServer, TOOLS } from "../../packages/mcp/src/index.js";
import {
  AdapterRegistry,
  FeatureLensAdapterV1,
  reactViteAdapter,
  expressNodeAdapter,
  genericBrowserAdapter,
} from "../../packages/adapter-contract/src/index.js";

describe("Integrations: MCP Server, CI Workflow & Adapters (FL-25, FL-28, FL-31)", () => {
  let tempDir: string;
  let db: DatabaseManager;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-integrations-test-"));
    db = new DatabaseManager({ path: path.join(tempDir, "test.db") });
    new MigrationManager(db).migrate();

    const projRepo = new ProjectRepository(db);
    const project = projRepo.createOrGet(tempDir, "conf-hash");

    const featRepo = new FeatureRepository(db);
    const createdFeature = featRepo.create(
      project.id,
      "Checkout Feature",
      "Checkout flow",
    );
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe("MCP Server Protocol & Tools (FL-25)", () => {
    it("negotiates MCP initialize handshake, discovers tools, and calls tools over stdio", async () => {
      const serverInput = new PassThrough();
      const serverOutput = new PassThrough();

      const server = new McpServer(
        {
          projectDir: tempDir,
          db,
          isTrusted: true,
        },
        serverInput,
        serverOutput,
      );

      server.start();

      const responses: any[] = [];
      serverOutput.on("data", (chunk) => {
        const lines = chunk.toString("utf8").split("\n").filter(Boolean);
        for (const line of lines) {
          responses.push(JSON.parse(line));
        }
      });

      // 1. Initialize request
      serverInput.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2024-11-05" },
        }) + "\n",
      );

      await new Promise((r) => setTimeout(r, 50));

      expect(responses.length).toBe(1);
      expect(responses[0].id).toBe(1);
      expect(responses[0].result.serverInfo.name).toBe("featurelens-mcp");
      expect(responses[0].result.capabilities.tools).toBeDefined();

      // 2. Discover tools
      serverInput.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
        }) + "\n",
      );

      await new Promise((r) => setTimeout(r, 50));

      expect(responses.length).toBe(2);
      expect(responses[1].id).toBe(2);
      const toolNames = responses[1].result.tools.map((t: any) => t.name);
      expect(toolNames).toContain("list_features");
      expect(toolNames).toContain("get_feature");
      expect(toolNames).toContain("get_feature_graph");
      expect(toolNames).toContain("get_change_impact");
      expect(toolNames).toContain("run_check");
      expect(toolNames).toContain("featurelens_graph_query");
      expect(toolNames).toContain("featurelens_preflight");
      expect(toolNames).toContain("featurelens_diagnose");
      expect(toolNames).toContain("featurelens_passport_verify");

      // 3. Call tool: list_features
      serverInput.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "list_features", arguments: {} },
        }) + "\n",
      );

      await new Promise((r) => setTimeout(r, 50));

      expect(responses.length).toBe(3);
      expect(responses[2].id).toBe(3);
      const toolContent = JSON.parse(responses[2].result.content[0].text);
      expect(toolContent.count).toBe(1);
      expect(toolContent.features[0].name).toBe("Checkout Feature");

      // 4. Call tool: run_check (trusted workspace)
      serverInput.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "run_check", arguments: { scope: "selected" } },
        }) + "\n",
      );

      await new Promise((r) => setTimeout(r, 50));

      expect(responses.length).toBe(4);
      expect(responses[3].id).toBe(4);
      expect(responses[3].result.isError).toBeFalsy();

      // 5. Method not found
      serverInput.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 5,
          method: "unknown_method",
        }) + "\n",
      );

      await new Promise((r) => setTimeout(r, 50));

      expect(responses.length).toBe(5);
      expect(responses[4].error.code).toBe(-32601);

      server.stop();
    });

    it("blocks run_check execution via MCP when workspace trust is not approved", async () => {
      const serverInput = new PassThrough();
      const serverOutput = new PassThrough();

      const untrustedServer = new McpServer(
        {
          projectDir: tempDir,
          db,
          isTrusted: false, // NOT TRUSTED
        },
        serverInput,
        serverOutput,
      );

      untrustedServer.start();

      let checkResponse: any = null;
      serverOutput.on("data", (chunk) => {
        checkResponse = JSON.parse(chunk.toString("utf8").trim());
      });

      serverInput.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "tools/call",
          params: { name: "run_check", arguments: { scope: "all" } },
        }) + "\n",
      );

      await new Promise((r) => setTimeout(r, 50));

      expect(checkResponse).not.toBeNull();
      expect(checkResponse.result.isError).toBe(true);
      expect(checkResponse.result.content[0].text).toContain(
        "UNTRUSTED_WORKSPACE",
      );

      untrustedServer.stop();
    });
  });

  describe("Versioned Adapter Contract (FL-31)", () => {
    it("registers built-in adapters and detects project stack from metadata", () => {
      const registry = new AdapterRegistry();
      registry.register(reactViteAdapter);
      registry.register(expressNodeAdapter);
      registry.register(genericBrowserAdapter);

      expect(registry.list().length).toBe(3);

      const detected = registry.detectBest({
        packageJson: {
          dependencies: { react: "^19.0.0", vite: "^6.0.0" },
        },
      });

      expect(detected).not.toBeNull();
      expect(detected?.id).toBe("react-vite");
      expect(detected?.capabilities.frontend).toBe(true);
    });

    it("rejects adapters with incompatible apiVersion (FL-31)", () => {
      const registry = new AdapterRegistry();

      const incompatibleAdapter: any = {
        id: "future-adapter",
        apiVersion: 2, // Incompatible with V1 contract
        capabilities: {},
        detect: () => true,
        setupPlan: () => ({ steps: [], devOnly: true }),
        normalizeObservation: (e: any) => e,
        diagnose: () => ({ healthy: true, details: [] }),
      };

      expect(() => {
        registry.register(incompatibleAdapter);
      }).toThrow(/Incompatible adapter API version/);
    });
  });

  describe("GitHub Actions Workflow Template (FL-28)", () => {
    it("verifies CI workflow template exists and enforces least-privilege security", () => {
      const workflowPath = path.resolve(".github/workflows/featurelens-ci.yml");
      expect(fs.existsSync(workflowPath)).toBe(true);

      const content = fs.readFileSync(workflowPath, "utf8");
      expect(content).toContain("permissions:");
      expect(content).toContain("contents: read");
      expect(content).toContain("featurelens baseline verify");
      expect(content).toContain("featurelens check --all --ci");
      expect(content).not.toContain("pull_request_target"); // Strictly forbidden unsafe trigger
    });
  });
});
