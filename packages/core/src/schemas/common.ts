import { z } from "zod";

export const SourceRefSchema = z.object({
  path: z.string().min(1),
  line: z.number().int().positive().optional(),
  column: z.number().int().positive().optional(),
  hash: z.string().optional(),
  kind: z.enum(["exact", "ancestor", "file", "unknown"]),
});
export type SourceRef = z.infer<typeof SourceRefSchema>;

export const EvidenceRefSchema = z.object({
  artifactId: z.string().min(1),
  kind: z.string().min(1),
  redacted: z.boolean(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
});
export type EvidenceRef = z.infer<typeof EvidenceRefSchema>;

export const ProvenanceEnum = z.enum([
  "OBSERVED",
  "ANNOTATED",
  "INFERRED",
  "UNKNOWN",
  "STATIC",
  "DECLARED",
]);
export type Provenance = z.infer<typeof ProvenanceEnum>;

export const CompletenessEnum = z.enum(["COMPLETE", "PARTIAL", "OVERFLOW"]);
export type Completeness = z.infer<typeof CompletenessEnum>;
