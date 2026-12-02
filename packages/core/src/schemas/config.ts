import { z } from "zod";

const HttpOriginUrlSchema = z
  .string()
  .url()
  .refine(
    (val) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "URL must use http: or https: protocol" },
  );

const SubprocessCommandSchema = z.object({
  file: z.string().min(1),
  args: z.array(z.string()),
  cwd: z.string().optional(),
});

export const FeatureLensConfigSchema = z.object({
  schemaVersion: z.literal(1),
  app: z.object({
    baseUrl: HttpOriginUrlSchema,
    mode: z.enum(["attach", "managed"]),
    start: SubprocessCommandSchema.optional(),
    healthPath: z.string().default("/"),
    allowedOrigins: z.array(HttpOriginUrlSchema),
  }),
  instrumentation: z.object({
    frontend: z.enum(["vite", "generic"]).default("vite"),
    backend: z.enum(["express", "generic", "none"]).default("express"),
    captureBodies: z.boolean().default(false),
  }),
  replay: z.object({
    stepTimeoutMs: z.number().int().positive().default(10000),
    runTimeoutMs: z.number().int().positive().default(120000),
    concurrency: z.number().int().positive().default(1),
    fixtureReset: SubprocessCommandSchema.nullable().default(null),
  }),
  privacy: z.object({
    retentionDays: z.number().int().positive().default(7),
    maxEvidenceMiB: z.number().int().positive().default(250),
    screenshots: z.enum(["off", "on", "failures_only"]).default("off"),
    maskSelectors: z.array(z.string()).default([]),
  }),
});

export type FeatureLensConfig = z.infer<typeof FeatureLensConfigSchema>;
