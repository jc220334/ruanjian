import { z } from "zod";

import {
  ConfidenceScoreSchema,
  ConflictResolutionStatusSchema,
  ConflictSeveritySchema,
  HardnessSchema,
  IsoDateTimeWithTzSchema,
  NonEmptyStringSchema,
  PolaritySchema,
  SignalKindSchema,
  SignalStatusSchema,
  SourceTypeSchema,
} from "./common";
import { MemberSchema, WorkspaceTripInfoSchema } from "./trip-brief";

export const ImageRegionSchema = z.object({
  x: z.number().nonnegative(),
  y: z.number().nonnegative(),
  width: z.number().positive(),
  height: z.number().positive(),
});
export type ImageRegion = z.infer<typeof ImageRegionSchema>;

export const SignalEvidenceSchema = z.object({
  sourceId: NonEmptyStringSchema,
  messageId: NonEmptyStringSchema.optional(),
  quote: NonEmptyStringSchema,
  sentAt: IsoDateTimeWithTzSchema.optional(),
  imageRegion: ImageRegionSchema.optional(),
});
export type SignalEvidence = z.infer<typeof SignalEvidenceSchema>;

export const SignalSourceSchema = z.object({
  type: SourceTypeSchema,
  label: NonEmptyStringSchema,
  quote: NonEmptyStringSchema,
  sourceId: NonEmptyStringSchema.optional(),
  imageRegion: ImageRegionSchema.optional(),
});
export type SignalSource = z.infer<typeof SignalSourceSchema>;

/**
 * Rich AI extraction output item per README Sec 7.3.
 */
export const ExtractedGroupSignalSchema = z
  .object({
    id: NonEmptyStringSchema.optional(),
    type: SignalKindSchema,
    memberId: NonEmptyStringSchema.nullable(),
    memberName: NonEmptyStringSchema.nullable().default(null),
    content: NonEmptyStringSchema,
    polarity: PolaritySchema,
    hardness: HardnessSchema,
    status: SignalStatusSchema.default("pending"),
    confidence: ConfidenceScoreSchema,
    sourceType: SourceTypeSchema,
    evidence: z.array(SignalEvidenceSchema).min(1),
  })
  .superRefine((signal, ctx) => {
    if (
      (signal.sourceType === "screenshot" || signal.sourceType === "ocr") &&
      !signal.evidence.some((e) => e.imageRegion !== undefined)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["evidence"],
        message: "截图或 OCR 来源信号必须在至少一条 evidence 中提供 imageRegion",
      });
    }
  });
export type ExtractedGroupSignal = z.infer<typeof ExtractedGroupSignalSchema>;

/**
 * Persisted workspace signal aligned with API_CONTRACT.md Sec 7.2 & 8.4.
 */
export const WorkspaceSignalSchema = z.object({
  id: NonEmptyStringSchema,
  memberId: NonEmptyStringSchema.nullable(),
  kind: SignalKindSchema,
  hardness: HardnessSchema,
  status: SignalStatusSchema,
  content: NonEmptyStringSchema,
  source: SignalSourceSchema,
  updatedAt: IsoDateTimeWithTzSchema.optional(),
});
export type WorkspaceSignal = z.infer<typeof WorkspaceSignalSchema>;

export const ConflictItemSchema = z.object({
  id: NonEmptyStringSchema,
  severity: ConflictSeveritySchema,
  title: NonEmptyStringSchema,
  description: NonEmptyStringSchema,
  memberIds: z.array(NonEmptyStringSchema).min(1),
  signalIds: z.array(NonEmptyStringSchema).optional(),
  resolutionStatus: ConflictResolutionStatusSchema,
  confirmedByMemberIds: z.array(NonEmptyStringSchema).default([]),
});
export type ConflictItem = z.infer<typeof ConflictItemSchema>;

export const UnknownItemSchema = z.object({
  id: NonEmptyStringSchema,
  question: NonEmptyStringSchema,
  affectedMemberIds: z.array(NonEmptyStringSchema),
});
export type UnknownItem = z.infer<typeof UnknownItemSchema>;

export const ConsensusBoardSchema = z.object({
  agreed: z.array(NonEmptyStringSchema),
  conflicts: z.array(ConflictItemSchema),
  unknowns: z.array(UnknownItemSchema),
});
export type ConsensusBoard = z.infer<typeof ConsensusBoardSchema>;

export const SignalExtractionOutputSchema = z.object({
  signals: z.array(ExtractedGroupSignalSchema),
  unknowns: z.array(UnknownItemSchema),
  conflicts: z.array(ConflictItemSchema),
  securityFlags: z.array(NonEmptyStringSchema).default([]),
});
export type SignalExtractionOutput = z.infer<
  typeof SignalExtractionOutputSchema
>;

export const SignalPatchInputSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("confirm"),
  }),
  z.object({
    action: z.literal("edit"),
    content: NonEmptyStringSchema,
    hardness: HardnessSchema,
  }),
  z.object({
    action: z.literal("reject"),
    reason: NonEmptyStringSchema,
  }),
]);
export type SignalPatchInput = z.infer<typeof SignalPatchInputSchema>;

export const WorkspaceResponseDataSchema = z.object({
  trip: WorkspaceTripInfoSchema,
  members: z.array(MemberSchema).min(1),
  signals: z.array(WorkspaceSignalSchema),
  consensus: ConsensusBoardSchema,
  nextPage: NonEmptyStringSchema,
});
export type WorkspaceResponseData = z.infer<typeof WorkspaceResponseDataSchema>;
