import { z } from "zod";

export const LocatorKindSchema = z.enum([
  "testid",
  "role",
  "label",
  "attribute",
  "css",
]);
export type LocatorKind = z.infer<typeof LocatorKindSchema>;

export const LocatorSchema = z.object({
  kind: LocatorKindSchema,
  value: z.string().min(1),
  text: z.string().optional(),
  role: z.string().optional(),
});
export type Locator = z.infer<typeof LocatorSchema>;

export const AssertionTypeSchema = z.enum([
  "visible",
  "hidden",
  "text_equals",
  "text_contains",
  "url_path",
  "value_equals",
  "element_count",
  "enabled",
  "checked",
  "response_status",
  "response_field_equals",
]);
export type AssertionType = z.infer<typeof AssertionTypeSchema>;

export const AssertionSchema = z.object({
  type: AssertionTypeSchema,
  target: LocatorSchema.optional(),
  expected: z.unknown(),
  pointer: z.string().optional(),
});
export type Assertion = z.infer<typeof AssertionSchema>;

export const ActionTypeSchema = z.enum([
  "goto",
  "click",
  "fill",
  "select",
  "check",
  "uncheck",
  "assert",
]);
export type ActionType = z.infer<typeof ActionTypeSchema>;

export const StepSchema = z.object({
  id: z.string().min(1),
  ordinal: z.number().int().nonnegative(),
  type: ActionTypeSchema,
  locator: LocatorSchema.optional(),
  value: z
    .object({
      literal: z.string().optional(),
      variable: z.string().optional(),
    })
    .optional(),
  assertion: AssertionSchema.optional(),
  timeoutMs: z.number().int().positive().optional(),
});
export type Step = z.infer<typeof StepSchema>;

export const WorkflowFixtureSchema = z.object({
  id: z.string().min(1),
  viewport: z
    .object({
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    })
    .optional(),
  locale: z.string().optional(),
});
export type WorkflowFixture = z.infer<typeof WorkflowFixtureSchema>;

export const WorkflowSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  featureId: z.string().min(1),
  version: z.number().int().positive(),
  name: z.string().min(1),
  steps: z.array(StepSchema),
  fixture: WorkflowFixtureSchema,
  required: z.boolean(),
  declaredDependencies: z.array(z.string()),
});
export type Workflow = z.infer<typeof WorkflowSchema>;
