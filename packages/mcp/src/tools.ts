import fs from "node:fs";
import path from "node:path";
import { ToolDefinition, CallToolResult } from "./types.js";
import {
  DatabaseManager,
  ProjectRepository,
  FeatureRepository,
  RunRepository,
  WorkflowRepository,
  MemoryRepository,
} from "@featurelens/storage";
import {
  isPathInsideRoot,
  redactObject,
  RunReport,
  Workflow,
} from "@featurelens/core";
import {
  classifyImpact,
  getGitChanges,
  LivingArchitectureGraph,
  RootCauseAssistant,
  ContextStudio,
  WorkflowEvidenceMap,
} from "@featurelens/impact";
import { BehaviourDiffEngine, BehaviourSnapshot } from "@featurelens/replay";
import { renderFixPrompt, EvidencePassportManager } from "@featurelens/report";

export interface ToolContext {
  projectDir: string;
  db: DatabaseManager;
  isTrusted: boolean;
}

export const TOOLS: ToolDefinition[] = [
  {
    name: "list_features",
    description:
      "List all recorded and protected features in the verified workspace.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_feature",
    description:
      "Retrieve details and baseline information for a specific feature by ID.",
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
    description:
      "Retrieve the observed runtime execution graph (nodes, edges, source mapping) for a feature.",
    inputSchema: {
      type: "object",
      properties: {
        featureId: { type: "string", description: "Unique feature identifier" },
        limit: {
          type: "number",
          description: "Maximum nodes to return (default 50, max 100)",
        },
        cursor: { type: "string", description: "Pagination cursor" },
      },
      required: ["featureId"],
    },
  },
  {
    name: "get_change_impact",
    description:
      "Analyze current Git changes against protected workflows and classify regression risk.",
    inputSchema: {
      type: "object",
      properties: {
        baseRef: {
          type: "string",
          description: "Base Git reference (e.g. origin/main)",
        },
      },
    },
  },
  {
    name: "get_run",
    description:
      "Retrieve verification run results, step outcomes, and failure diagnostics by run ID.",
    inputSchema: {
      type: "object",
      properties: {
        runId: {
          type: "string",
          description: "Unique verification run identifier",
        },
      },
      required: ["runId"],
    },
  },
  {
    name: "get_repair_context",
    description:
      "Retrieve evidence-backed repair context (FIX_PROMPT.md) for detected regressions.",
    inputSchema: {
      type: "object",
      properties: {
        runId: {
          type: "string",
          description: "Run identifier containing regressions",
        },
        featureId: {
          type: "string",
          description: "Optional specific feature filter",
        },
      },
      required: ["runId"],
    },
  },
  {
    name: "run_check",
    description:
      "Execute verification check against protected workflows. Requires project trust approval.",
    inputSchema: {
      type: "object",
      properties: {
        scope: {
          type: "string",
          enum: ["selected", "all", "feature"],
          description: "Verification scope",
        },
        featureId: {
          type: "string",
          description: "Required if scope is 'feature'",
        },
      },
      required: ["scope"],
    },
  },
  {
    name: "featurelens_graph_query",
    description:
      "Query the living architecture graph by node kind, path, or relation.",
    inputSchema: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          description:
            "Filter by entity kind (e.g. ROUTE, SOURCE_FILE, UI_CONTROL)",
        },
        path: { type: "string", description: "Filter by source path" },
      },
    },
  },
  {
    name: "featurelens_preflight",
    description:
      "Generate read-only Agent Preflight impact analysis before writing code.",
    inputSchema: {
      type: "object",
      properties: {
        proposedFiles: {
          type: "array",
          items: { type: "string" },
          description: "List of files planned for modification",
        },
      },
      required: ["proposedFiles"],
    },
  },
  {
    name: "featurelens_contract_show",
    description:
      "Inspect versioned Change Contract details, allowed domains, and protected expectations.",
    inputSchema: {
      type: "object",
      properties: {
        contractId: {
          type: "string",
          description: "Unique contract identifier",
        },
      },
      required: ["contractId"],
    },
  },
  {
    name: "featurelens_behavior_diff",
    description:
      "Retrieve multidomain behaviour diff between baseline and candidate execution runs.",
    inputSchema: {
      type: "object",
      properties: {
        fromRunId: { type: "string", description: "Baseline run identifier" },
        toRunId: { type: "string", description: "Candidate run identifier" },
      },
      required: ["fromRunId", "toRunId"],
    },
  },
  {
    name: "featurelens_diagnose",
    description:
      "Retrieve explainable, ranked root-cause hypotheses for a failing feature workflow.",
    inputSchema: {
      type: "object",
      properties: {
        runId: { type: "string", description: "Run identifier" },
        featureId: { type: "string", description: "Feature identifier" },
      },
      required: ["runId", "featureId"],
    },
  },
  {
    name: "featurelens_handover_preview",
    description:
      "Preview portable, redacted cross-agent handover package containing decisions and status.",
    inputSchema: {
      type: "object",
      properties: {
        featureId: { type: "string", description: "Optional feature filter" },
      },
    },
  },
  {
    name: "featurelens_passport_verify",
    description:
      "Verify cryptographic integrity and file checksums of an Evidence Passport.",
    inputSchema: {
      type: "object",
      properties: {
        passportPath: {
          type: "string",
          description: "Path to evidence passport JSON file",
        },
      },
      required: ["passportPath"],
    },
  },
  {
    name: "featurelens_run_status",
    description:
      "Retrieve live execution and replay status of a background or active verification run.",
    inputSchema: {
      type: "object",
      properties: {
        runId: {
          type: "string",
          description: "Unique verification run identifier",
        },
      },
      required: ["runId"],
    },
  },
];

function collectWorkflows(
  db: DatabaseManager,
  projectId: string,
): { wf: Workflow; evidence: WorkflowEvidenceMap }[] {
  const feats = new FeatureRepository(db).listByProject(projectId);
  const wfRepo = new WorkflowRepository(db);
  const out: { wf: Workflow; evidence: WorkflowEvidenceMap }[] = [];
  for (const f of feats) {
    const latest = wfRepo.getLatestApprovedVersion(f.id);
    if (latest) {
      const wf = JSON.parse(latest.canonical_json) as Workflow;
      out.push({
        wf,
        evidence: { workflowId: wf.id, observedFiles: [], incomplete: true },
      });
    }
  }
  return out;
}

export async function handleToolCall(
  name: string,
  params: any,
  context: ToolContext,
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
              text: JSON.stringify(
                { count: features.length, features },
                null,
                2,
              ),
            },
          ],
        };
      }

      case "get_feature": {
        const featureId = String(params?.featureId || "");
        if (!featureId) throw new Error("Missing featureId parameter");
        const project = projectRepo.getByRoot(projectDir);
        const feature = featureRepo.getById(featureId);
        if (!project || !feature || feature.project_id !== project.id) {
          throw new Error(`Feature '${featureId}' not found`);
        }
        const versions = new WorkflowRepository(db).listVersions(featureId);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ ...feature, versions }, null, 2),
            },
          ],
        };
      }

      case "get_feature_graph": {
        const featureId = String(params?.featureId || "");
        const limit = Math.min(Number(params?.limit) || 50, 100);
        const project = projectRepo.getByRoot(projectDir);
        const graph = new LivingArchitectureGraph(
          project?.id || "unknown",
          projectDir,
        );
        const snapId = project
          ? LivingArchitectureGraph.getLatestSnapshotId(db, project.id)
          : null;
        if (snapId) {
          graph.loadSnapshot(db, snapId);
        }
        const entities = graph.getAllEntities().slice(0, limit);
        const relations = graph.getAllRelations().slice(0, limit);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  featureId,
                  snapshotId: snapId,
                  nodes: entities,
                  edges: relations,
                  hasMore: graph.getAllEntities().length > limit,
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      case "get_change_impact": {
        const baseRef = params?.baseRef ? String(params.baseRef) : undefined;
        const diff = await getGitChanges(projectDir, { baseRef });
        const project = projectRepo.getByRoot(projectDir);
        const collected = project ? collectWorkflows(db, project.id) : [];
        const evidenceMaps = new Map<string, WorkflowEvidenceMap>();
        for (const item of collected)
          evidenceMaps.set(item.wf.id, item.evidence);
        const analysis = classifyImpact({
          changedFiles: diff.changedFiles,
          workflows: collected.map((c) => c.wf),
          evidenceMaps,
        });
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  isDirty: diff.isDirty,
                  changedFiles: diff.changedFiles,
                  impact: analysis,
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      case "get_run": {
        const runId = String(params?.runId || "");
        if (!runId) throw new Error("Missing runId parameter");
        const project = projectRepo.getByRoot(projectDir);
        const run = runRepo.getRun(runId);
        if (!project || !run || run.project_id !== project.id) {
          throw new Error(`Run '${runId}' not found`);
        }
        const results = db
          .prepare("SELECT * FROM results WHERE run_id = ?")
          .all(runId);
        return {
          content: [
            { type: "text", text: JSON.stringify({ run, results }, null, 2) },
          ],
        };
      }

      case "get_repair_context": {
        const runId = String(params?.runId || "");
        const project = projectRepo.getByRoot(projectDir);
        const run = runRepo.getRun(runId);
        if (!project || !run || run.project_id !== project.id) {
          return {
            content: [
              {
                type: "text",
                text: `# FeatureLens Repair Notice\n\nNo verification run '${runId}' found in SQLite storage.`,
              },
            ],
          };
        }
        const rawResults = db
          .prepare(
            `SELECT r.*, wv.feature_id as resolved_feature_id, wv.version as resolved_version
             FROM results r
             LEFT JOIN workflow_versions wv ON wv.id = r.workflow_version_id
             WHERE r.run_id = ?`,
          )
          .all(runId) as any[];
        const report: RunReport = {
          schemaVersion: 1,
          runId: run.id,
          projectId: run.project_id,
          baseRef: run.base_ref || "HEAD",
          headFingerprint: run.head_fingerprint,
          scope: run.mode as any,
          integrity: run.integrity_status as any,
          verdict: run.status as any,
          startedAt: run.created_at,
          endedAt: run.ended_at || run.created_at,
          environment: {
            os: process.platform,
            node: process.version,
            arch: process.arch,
          },
          limitations: [],
          results: rawResults.map((r) => ({
            workflowId: r.workflow_version_id,
            featureId: String(
              params?.featureId || r.resolved_feature_id || "unknown",
            ),
            version: Number(r.resolved_version || 1),
            risk: r.risk,
            verdict: r.verdict,
            durationMs: r.duration_ms,
            reasons: JSON.parse(r.reason_json || "[]"),
            stepResults: [],
          })),
        };
        return { content: [{ type: "text", text: renderFixPrompt(report) }] };
      }

      case "run_check": {
        if (!isTrusted) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error: "UNTRUSTED_WORKSPACE",
                  message:
                    "Execution blocked: workspace requires trust approval before running checks. Run 'featurelens trust'.",
                }),
              },
            ],
            isError: true,
          };
        }
        const scope = params?.scope || "selected";
        const project = projectRepo.getByRoot(projectDir);
        const features = project ? featureRepo.listByProject(project.id) : [];
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  status:
                    features.length === 0 ? "NO_MATCHING_CHANGES" : "READY",
                  scope,
                  featuresCount: features.length,
                  message:
                    "Run 'featurelens check' or POST /api/v1/runs/start to execute live Playwright assertions.",
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      case "featurelens_graph_query": {
        const kind = params?.kind ? String(params.kind) : undefined;
        const pathFilter = params?.path ? String(params.path) : undefined;
        const project = projectRepo.getByRoot(projectDir);
        let entities: any[] = [];
        if (project) {
          entities = kind
            ? (db
                .prepare(
                  "SELECT * FROM graph_entities WHERE project_id = ? AND kind = ?",
                )
                .all(project.id, kind) as any[])
            : (db
                .prepare("SELECT * FROM graph_entities WHERE project_id = ?")
                .all(project.id) as any[]);
          if (pathFilter) {
            entities = entities.filter((e) =>
              String(e.stable_key).includes(pathFilter),
            );
          }
        }
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  query: { kind, path: pathFilter },
                  matchesCount: entities.length,
                  entities,
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      case "featurelens_preflight": {
        const proposedFiles = Array.isArray(params?.proposedFiles)
          ? params.proposedFiles.map(String)
          : [];
        const project = projectRepo.getByRoot(projectDir);
        const collected = project ? collectWorkflows(db, project.id) : [];
        const evidenceMaps = new Map<string, WorkflowEvidenceMap>();
        for (const item of collected)
          evidenceMaps.set(item.wf.id, item.evidence);
        const impact = classifyImpact({
          changedFiles: proposedFiles.map((p: string) => ({
            path: p,
            status: "modified",
          })),
          workflows: collected.map((c) => c.wf),
          evidenceMaps,
        });
        const report = new ContextStudio().generatePreflight(
          projectDir,
          proposedFiles,
          impact.selectedWorkflows.map((w) => w.id),
        );
        return {
          content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
        };
      }

      case "featurelens_contract_show": {
        const contractId = String(params?.contractId || "");
        const project = projectRepo.getByRoot(projectDir);
        const row = project
          ? (db
              .prepare(
                `SELECT c.id, c.name, cv.version, cv.status, cv.sha256, cv.canonical_json
                 FROM contracts c
                 LEFT JOIN contract_versions cv ON cv.contract_id = c.id
                 WHERE c.id = ? AND c.project_id = ?
                 ORDER BY cv.version DESC LIMIT 1`,
              )
              .get(contractId, project.id) as any)
          : null;
        if (!row) throw new Error(`Contract '${contractId}' not found`);
        return {
          content: [{ type: "text", text: JSON.stringify(row, null, 2) }],
        };
      }

      case "featurelens_behavior_diff": {
        const fromRunId = String(params?.fromRunId || "");
        const toRunId = String(params?.toRunId || "");
        const project = projectRepo.getByRoot(projectDir);
        const baseSnapRow = project
          ? (db
              .prepare(
                `SELECT bs.canonical_json FROM behavior_snapshots bs
                 JOIN runs r ON r.id = bs.run_id
                 WHERE bs.run_id = ? AND r.project_id = ?
                 ORDER BY bs.created_at DESC LIMIT 1`,
              )
              .get(fromRunId, project.id) as any)
          : null;
        const candSnapRow = project
          ? (db
              .prepare(
                `SELECT bs.canonical_json FROM behavior_snapshots bs
                 JOIN runs r ON r.id = bs.run_id
                 WHERE bs.run_id = ? AND r.project_id = ?
                 ORDER BY bs.created_at DESC LIMIT 1`,
              )
              .get(toRunId, project.id) as any)
          : null;
        if (!baseSnapRow || !candSnapRow) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    fromRunId,
                    toRunId,
                    comparable: false,
                    reason: "Missing behavior snapshots for one or both runs",
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
        const result = new BehaviourDiffEngine().diff(
          JSON.parse(baseSnapRow.canonical_json) as BehaviourSnapshot,
          JSON.parse(candSnapRow.canonical_json) as BehaviourSnapshot,
        );
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "featurelens_diagnose": {
        const runId = String(params?.runId || "");
        const featureId = String(params?.featureId || "");
        const gitDiff = await getGitChanges(projectDir).catch(() => ({
          changedFiles: [],
        }));
        const result = new RootCauseAssistant().diagnose({
          workflowId: `${featureId}:${runId}`,
          changedFiles: gitDiff.changedFiles.map((f) => f.path),
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "featurelens_handover_preview": {
        const project = projectRepo.getByRoot(projectDir);
        const memories = project
          ? new MemoryRepository(db).listEntries(project.id)
          : [];
        const features = project ? featureRepo.listByProject(project.id) : [];
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                redactObject({
                  schemaVersion: 1,
                  project: projectDir,
                  memoriesCount: memories.length,
                  protectedFeaturesCount: features.length,
                  latestMemories: memories.slice(0, 5),
                }),
                null,
                2,
              ),
            },
          ],
        };
      }

      case "featurelens_passport_verify": {
        const passportPath = String(params?.passportPath || "");
        if (!passportPath || !isPathInsideRoot(projectDir, passportPath)) {
          throw new Error("Passport path must reside inside project root");
        }
        const resolved = path.resolve(projectDir, passportPath);
        if (!fs.existsSync(resolved)) {
          throw new Error(`Passport file not found: ${passportPath}`);
        }
        const parsed = JSON.parse(fs.readFileSync(resolved, "utf8"));
        const verification = new EvidencePassportManager().verifyPassport(
          parsed,
          path.dirname(resolved),
        );
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ passportPath, ...verification }, null, 2),
            },
          ],
        };
      }

      case "featurelens_run_status": {
        const runId = String(params?.runId || "");
        const project = projectRepo.getByRoot(projectDir);
        const run = runRepo.getRun(runId);
        if (!project || !run || run.project_id !== project.id) {
          throw new Error(`Run '${runId}' not found`);
        }
        return {
          content: [{ type: "text", text: JSON.stringify(run, null, 2) }],
        };
      }

      default:
        throw new Error(`Unknown MCP tool: ${name}`);
    }
  } catch (err: any) {
    return {
      content: [
        { type: "text", text: `Error executing ${name}: ${err.message}` },
      ],
      isError: true,
    };
  }
}
