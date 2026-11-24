import { z } from "zod";

const SubprocessCommandSchema = z.object({
  file: z.string().min(1),
  args: z.array(z.string()),
  cwd: z.string().optional()
});

export const FeatureLensConfigSchema = z.object({
  schemaVersion: z.literal(1),
  app: z.object({
    baseUrl: z.string().url(),
    mode: z.enum(["attach", "managed"]),
    start: SubprocessCommandSchema.optional(),
    healthPath: z.string().default("/"),
    allowedOrigins: z.array(z.string().url())
  }),
  instrumentation: z.object({
    frontend: z.enum(["vite", "generic"]).default("vite"),
    backend: z.enum(["express", "generic", "none"]).default("express"),
    captureBodies: z.boolean().default(false)
  }),
  replay: z.object({
    stepTimeoutMs: z.number().int().positive().default(10000),
    runTimeoutMs: z.number().int().positive().default(120000),
    concurrency: z.number().int().positive().default(1),
    fixtureReset: SubprocessCommandSchema.nullable().default(null)
  }),
  privacy: z.object({
    retentionDays: z.number().int().positive().default(7),
    maxEvidenceMiB: z.number().int().positive().default(250),
    screenshots: z.enum(["off", "on", "failures_only"]).default("off"),
    maskSelectors: z.array(z.string()).default([])
  })
});

export type FeatureLensConfig = z.infer<typeof FeatureLensConfigSchema>;
