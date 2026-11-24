import { z } from "zod";
import { SourceRefSchema, ProvenanceEnum, CompletenessEnum } from "./common.js";

export const GraphNodeKindSchema = z.enum([
  "DOM_ELEMENT",
  "SOURCE_FILE",
  "ROUTE",
  "DB_OPERATION",
  "STATIC_MODULE"
]);
export type GraphNodeKind = z.infer<typeof GraphNodeKindSchema>;

export const GraphNodeSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  kind: GraphNodeKindSchema,
  label: z.string().min(1),
  sourceRef: SourceRefSchema.optional(),
  evidenceKind: ProvenanceEnum,
  metadata: z.record(z.string(), z.unknown()).optional()
});
export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const GraphEdgeKindSchema = z.enum([
  "DOM_SOURCE",
  "EXECUTED_DURING",
  "REQUESTED",
  "TRACE_PARENT",
  "HANDLER_ANNOTATION",
  "DB_OPERATION",
  "STATIC_IMPORT",
  "POTENTIAL_DEPENDENCY"
]);
export type GraphEdgeKind = z.infer<typeof GraphEdgeKindSchema>;

export const GraphEdgeSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  fromId: z.string().min(1),
  toId: z.string().min(1),
  kind: GraphEdgeKindSchema,
  evidenceKind: ProvenanceEnum,
  evidenceRef: z.string().optional()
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
  completeness: CompletenessEnum
});
export type Observation = z.infer<typeof ObservationSchema>;
