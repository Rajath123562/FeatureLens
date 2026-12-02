import { z } from "zod";
import { SourceRefSchema, ProvenanceEnum, CompletenessEnum } from "./common.js";

export const GraphNodeKindSchema = z.enum([
  // V1 types
  "DOM_ELEMENT",
  "SOURCE_FILE",
  "ROUTE",
  "DB_OPERATION",
  "STATIC_MODULE",
  // V2-V5 types
  "FEATURE",
  "WORKFLOW_VERSION",
  "STEP",
  "UI_CONTROL",
  "SOURCE_RANGE",
  "SYMBOL",
  "HTTP_OPERATION",
  "SERVICE",
  "SPAN_TEMPLATE",
  "DB_ENTITY",
  "ASSERTION",
  "CONTRACT",
  "COMMIT",
  "ARTIFACT",
]);
export type GraphNodeKind = z.infer<typeof GraphNodeKindSchema>;

export const GraphNodeSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1).optional(),
  projectId: z.string().min(1).optional(),
  kind: GraphNodeKindSchema,
  label: z.string().min(1),
  sourceRef: SourceRefSchema.optional(),
  evidenceKind: ProvenanceEnum,
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const GraphEdgeKindSchema = z.enum([
  // V1 types
  "DOM_SOURCE",
  "EXECUTED_DURING",
  "REQUESTED",
  "TRACE_PARENT",
  "HANDLER_ANNOTATION",
  "DB_OPERATION",
  "STATIC_IMPORT",
  "POTENTIAL_DEPENDENCY",
  // V2-V5 types
  "CONTAINS",
  "RECORDS",
  "RESOLVES_TO",
  "EXECUTED",
  "IMPORTS",
  "CALL_OBSERVED",
  "HTTP_OBSERVED",
  "DB_OBSERVED",
  "ASSERTS",
  "DEPENDS_STATIC",
  "MAY_AFFECT",
  "VERIFIED_BY",
]);
export type GraphEdgeKind = z.infer<typeof GraphEdgeKindSchema>;

export const GraphEdgeSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1).optional(),
  snapshotId: z.string().min(1).optional(),
  fromId: z.string().min(1),
  toId: z.string().min(1),
  kind: GraphEdgeKindSchema,
  evidenceKind: ProvenanceEnum,
  evidenceRef: z.string().optional(),
});
export type GraphEdge = z.infer<typeof GraphEdgeSchema>;

export const ObservationSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  sessionId: z.string().min(1),
  stepId: z.string().optional(),
  kind: z.string().min(1),
  at: z.string().datetime(),
  payload: z.unknown(),
  provenance: ProvenanceEnum,
  completeness: CompletenessEnum,
});
export type Observation = z.infer<typeof ObservationSchema>;
