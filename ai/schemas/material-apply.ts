import { z } from "zod";

import {
  ApiErrorCodeSchema,
  CentsSchema,
  ConfidenceScoreSchema,
  HardnessSchema,
  IsoDateTimeWithTzSchema,
  NonEmptyStringSchema,
  PolaritySchema,
  SignalKindSchema,
} from "./common";
import {
  ConsensusBoardSchema,
  SignalEvidenceSchema,
  SignalSourceSchema,
  WorkspaceSignalSchema,
} from "./group-signal";
import { DataProvenanceSchema } from "./provenance";

export const materialApplyActions = [
  "confirm",
  "edit",
  "reject",
  "skip",
  "stage_pending",
] as const;
export const MaterialApplyActionSchema = z.enum(materialApplyActions);
export type MaterialApplyAction = z.infer<typeof MaterialApplyActionSchema>;

export const MaterialApplyItemDecisionSchema = z
  .object({
    candidateId: NonEmptyStringSchema,
    action: MaterialApplyActionSchema,
    targetMemberId: NonEmptyStringSchema.nullable(),
    kind: SignalKindSchema,
    polarity: PolaritySchema,
    hardness: HardnessSchema,
    content: NonEmptyStringSchema,
    budgetMaxCents: CentsSchema.nullable().optional(),
    source: SignalSourceSchema,
    evidence: z.array(SignalEvidenceSchema).min(1),
    confidence: ConfidenceScoreSchema.optional(),
    rejectReason: NonEmptyStringSchema.optional(),
    provenance: DataProvenanceSchema.optional(),
    securityFlags: z.array(NonEmptyStringSchema).default([]),
  })
  .superRefine((item, ctx) => {
    if (
      item.action !== "reject" &&
      item.action !== "skip" &&
      item.kind === "hard_constraint" &&
      item.hardness === "soft"
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["hardness"],
        message: "hard_constraint 类型信号的硬度不能设为 soft",
      });
    }
    if (
      (item.source.type === "screenshot" || item.source.type === "ocr") &&
      item.provenance &&
      (item.provenance.confidence === "live" ||
        item.provenance.isRealTimeInventory)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["provenance"],
        message: "截图或 OCR 提取结果不得标注为实时报价或实时库存",
      });
    }
  });
export type MaterialApplyItemDecision = z.infer<
  typeof MaterialApplyItemDecisionSchema
>;

export const MaterialApplyInputSchema = z.object({
  idempotencyKey: NonEmptyStringSchema,
  expectedWorkspaceUpdatedAt: IsoDateTimeWithTzSchema.optional(),
  decisions: z.array(MaterialApplyItemDecisionSchema).min(1),
  retainRawMedia: z.literal(false).default(false),
});
export type MaterialApplyInput = z.infer<typeof MaterialApplyInputSchema>;

export const MaterialApplyResultSchema = z.object({
  tripId: NonEmptyStringSchema,
  idempotencyKey: NonEmptyStringSchema,
  idempotentReplay: z.boolean(),
  appliedSignalIds: z.array(NonEmptyStringSchema),
  mergedSignalIds: z.array(NonEmptyStringSchema),
  rejectedSignalIds: z.array(NonEmptyStringSchema),
  skippedCandidateIds: z.array(NonEmptyStringSchema),
  updatedSignals: z.array(WorkspaceSignalSchema),
  consensus: ConsensusBoardSchema,
  updatedMemberBudgets: z.array(
    z.object({
      memberId: NonEmptyStringSchema,
      maxBudgetCents: CentsSchema.nullable(),
    }),
  ),
  lastUpdatedAt: IsoDateTimeWithTzSchema,
});
export type MaterialApplyResult = z.infer<typeof MaterialApplyResultSchema>;

export const MaterialExtractionFailureRecoverySchema = z.object({
  ok: z.literal(false),
  errorCode: ApiErrorCodeSchema,
  message: NonEmptyStringSchema,
  retryable: z.boolean(),
  preserveDraftInput: z.literal(true),
  preservedTextMaterials: z.array(
    z.object({
      sourceId: NonEmptyStringSchema,
      sourceType: z.enum(["chat", "member_input", "form"]),
      rawText: NonEmptyStringSchema,
    }),
  ),
  preservedImages: z.array(
    z.object({
      sourceId: NonEmptyStringSchema,
      caption: NonEmptyStringSchema.optional(),
      persistedOnServer: z.literal(false),
    }),
  ),
});
export type MaterialExtractionFailureRecovery = z.infer<
  typeof MaterialExtractionFailureRecoverySchema
>;
