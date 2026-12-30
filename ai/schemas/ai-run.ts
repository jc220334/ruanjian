import { z } from "zod";

import {
  AiStageSchema,
  DataConfidenceSchema,
  IsoDateTimeWithTzSchema,
  NonEmptyStringSchema,
} from "./common";

export const AiRunSchema = z.object({
  id: NonEmptyStringSchema,
  tripId: NonEmptyStringSchema,
  stage: AiStageSchema,
  promptVersion: NonEmptyStringSchema,
  model: NonEmptyStringSchema,
  piiRedacted: z.boolean(),
  piiRedactionCount: z.number().int().nonnegative().optional(),
  piiRedactionTypes: z
    .array(
      z.enum([
        "phone",
        "id_card",
        "bank_card",
        "email",
        "order_number",
        "passenger_name",
      ]),
    )
    .optional(),
  rawMediaRetained: z.boolean().optional(),
  toolCallsAttempted: z.array(NonEmptyStringSchema).default([]),
  blockedToolCalls: z.array(NonEmptyStringSchema).default([]),
  validation: z.enum(["passed", "failed"]),
  validationErrors: z.array(NonEmptyStringSchema).default([]),
  userCorrection: NonEmptyStringSchema.nullable().default(null),
  outputConfidence: DataConfidenceSchema.default("mock"),
  createdAt: IsoDateTimeWithTzSchema,
});
export type AiRun = z.infer<typeof AiRunSchema>;
