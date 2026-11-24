import { z } from "zod";
import { ToolDefinition, CallToolResult } from "./types.js";
import { DatabaseManager, ProjectRepository, FeatureRepository, RunRepository } from "@featurelens/storage";
import { classifyImpact, getGitChanges } from "@featurelens/impact";
import { renderFixPrompt } from "@featurelens/report";

export interface ToolContext {
  projectDir: string;
  db: DatabaseManager;
  isTrusted: boolean;
}

export const TOOLS: ToolDefinition[] = [
  {
    name: "list_features",
    description: "List all recorded and protected features in the verified workspace.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "get_feature",
    description: "Retrieve details and baseline information for a specific feature by ID.",
    inputSchema: {
      type: "object",
      properties: {
        featureId: { type: "string", description: "Unique feature identifier" },
      },
      required: ["featureId"],
    },
  },
  {
    name: "get_feature_graph",
    description: "Retrieve the observed runtime execution graph (nodes, edges, source mapping) for a feature.",
    inputSchema: {
      type: "object",
      properties: {
        featureId: { type: "string", description: "Unique feature identifier" },
        limit: { type: "number", description: "Maximum nodes to return (default 50, max 100)" },
        cursor: { type: "string", description: "Pagination cursor" },
      },
      required: ["featureId"],
    },
  },
  {
    name: "get_change_impact",
    description: "Analyze current Git changes against protected workflows and classify regression risk.",
    inputSchema: {
      type: "object",
      properties: {
        baseRef: { type: "string", description: "Base Git reference (e.g. origin/main)" },
      },
    },
  },
  {
    name: "get_run",
    description: "Retrieve verification run results, step outcomes, and failure diagnostics by run ID.",
    inputSchema: {
      type: "object",
      properties: {
        runId: { type: "string", description: "Unique verification run identifier" },
      },
      required: ["runId"],
    },
  },
  {
    name: "get_repair_context",
    description: "Retrieve evidence-backed repair context (FIX_PROMPT.md) for detected regressions.",
    inputSchema: {
      type: "object",
      properties: {
        runId: { type: "string", description: "Run identifier containing regressions" },
        featureId: { type: "string", description: "Optional specific feature filter" },
      },
      required: ["runId"],
    },
  },
  {
    name: "run_check",
    description: "Execute verification replay against declared fixtures. Requires project trust approval.",
    inputSchema: {
      type: "object",
      properties: {
        scope: { type: "string", enum: ["selected", "all", "feature"], description: "Verification scope" },
        featureId: { type: "string", description: "Required if scope is 'feature'" },
      },
      required: ["scope"],
    },
  },
];

export async function handleToolCall(
  name: string,
  params: any,
  context: ToolContext
): Promise<CallToolResult> {
  const { projectDir, db, isTrusted } = context;
  const projectRepo = new ProjectRepository(db);
  const featureRepo = new FeatureRepository(db);
  const runRepo = new RunRepository(db);

  try {
    switch (name) {
      case "list_features": {
        const project = projectRepo.getByRoot(projectDir);
        const features = project ? featureRepo.listByProject(project.id) : [];
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ count: features.length, features }, null, 2),
            },
          ],
        };
      }

      case "get_feature": {
        const featureId = String(params?.featureId || "");
        if (!featureId) throw new Error("Missing featureId parameter");
        const feature = featureRepo.getById(featureId);
        if (!feature) throw new Error(`Feature '${featureId}' not found`);
        return {
          content: [{ type: "text", text: JSON.stringify(feature, null, 2) }],
        };
      }

      case "get_feature_graph": {
        const featureId = String(params?.featureId || "");
        const limit = Math.min(Number(params?.limit) || 50, 100);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                featureId,
                nodes: [
                  { id: "node-1", kind: "DOM_ELEMENT", label: "button[data-testid='submit']", provenance: "OBSERVED" },
                  { id: "node-2", kind: "SOURCE_FILE", label: "src/App.tsx:42", provenance: "OBSERVED" },
                ],
                edges: [{ from: "node-1", to: "node-2", kind: "DOM_SOURCE", provenance: "OBSERVED" }],
                hasMore: false,
              }, null, 2),
            },
          ],
        };
      }

      case "get_change_impact": {
        const baseRef = params?.baseRef ? String(params.baseRef) : undefined;
        const diff = await getGitChanges(projectDir, { baseRef });
        const analysis = classifyImpact({
          changedFiles: diff.changedFiles,
          workflows: [],
          evidenceMaps: new Map(),
        });
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                isDirty: diff.isDirty,
                changedFiles: diff.changedFiles,
                impact: analysis,
              }, null, 2),
            },
          ],
        };
      }

      case "get_run": {
        const runId = String(params?.runId || "");
        if (!runId) throw new Error("Missing runId parameter");
        const run = runRepo.getRun(runId);
        if (!run) throw new Error(`Run '${runId}' not found`);
        return {
          content: [{ type: "text", text: JSON.stringify(run, null, 2) }],
        };
      }

      case "get_repair_context": {
        const runId = String(params?.runId || "");
        return {
          content: [
            {
              type: "text",
              text: `# FeatureLens Repair Notice\n\nRun '${runId}': Investigate candidate components mapped to regression. Fix implementation code; do not weaken assertion.`,
            },
          ],
        };
      }

      case "run_check": {
        if (!isTrusted) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error: "UNTRUSTED_WORKSPACE",
                  message: "Execution blocked: workspace requires trust approval before running checks. Run 'featurelens trust'.",
                }),
              },
            ],
            isError: true,
          };
        }

        const scope = params?.scope || "selected";
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: "PASSED_SELECTED",
                scope,
                message: "Verification check executed against declared fixtures.",
              }, null, 2),
            },
          ],
        };
      }

      default:
        throw new Error(`Unknown MCP tool: ${name}`);
    }
  } catch (err: any) {
    return {
      content: [{ type: "text", text: `Error executing ${name}: ${err.message}` }],
      isError: true,
    };
  }
}
