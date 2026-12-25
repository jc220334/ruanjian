import { z } from "zod";

import {
  BudgetRiskStatusSchema,
  HardConstraintStatusSchema,
  HardnessSchema,
  IsoDateTimeWithTzSchema,
  NonEmptyStringSchema,
} from "./common";

export const minimalHardConstraintCategories = [
  "round_trip_schedule",
  "accommodation_environment",
  "transport_mode",
  "attraction_type",
] as const;
export const MinimalHardConstraintCategorySchema = z.enum(
  minimalHardConstraintCategories,
);
export type MinimalHardConstraintCategory = z.infer<
  typeof MinimalHardConstraintCategorySchema
>;

export const hardConstraintVisibilityModes = [
  "summary_to_organizer",
  "status_only",
] as const;
export const HardConstraintVisibilityModeSchema = z.enum(
  hardConstraintVisibilityModes,
);
export type HardConstraintVisibilityMode = z.infer<
  typeof HardConstraintVisibilityModeSchema
>;

export const ScheduleConstraintRuleSchema = z.object({
  earliestOutboundDepartAt: IsoDateTimeWithTzSchema.optional(),
  latestOutboundArriveAt: IsoDateTimeWithTzSchema.optional(),
  earliestReturnDepartAt: IsoDateTimeWithTzSchema.optional(),
  latestReturnArriveAt: IsoDateTimeWithTzSchema.optional(),
  latestHomeArriveAt: IsoDateTimeWithTzSchema.optional(),
  transferAndHomeMinutes: z.number().int().nonnegative().max(360).optional(),
});
export type ScheduleConstraintRule = z.infer<
  typeof ScheduleConstraintRuleSchema
>;

export const TransportModeConstraintRuleSchema = z.object({
  allowedModes: z.array(z.enum(["rail", "flight"])).min(1).optional(),
  disallowedModes: z.array(z.enum(["rail", "flight"])).min(1).optional(),
});
export type TransportModeConstraintRule = z.infer<
  typeof TransportModeConstraintRuleSchema
>;

export const MinimalHardConstraintSchema = z.object({
  id: NonEmptyStringSchema.max(64),
  tripId: NonEmptyStringSchema.max(64),
  memberId: NonEmptyStringSchema.max(64),
  category: MinimalHardConstraintCategorySchema,
  hardness: HardnessSchema,
  summary: NonEmptyStringSchema.max(200),
  privateReason: NonEmptyStringSchema.max(300).optional(),
  visibilityMode: HardConstraintVisibilityModeSchema.default(
    "summary_to_organizer",
  ),
  scheduleRule: ScheduleConstraintRuleSchema.optional(),
  transportModeRule: TransportModeConstraintRuleSchema.optional(),
});
export type MinimalHardConstraint = z.infer<
  typeof MinimalHardConstraintSchema
>;

export const HardConstraintConfirmationRecordSchema = z.object({
  id: NonEmptyStringSchema.max(64),
  tripId: NonEmptyStringSchema.max(64),
  checkId: NonEmptyStringSchema.max(128),
  constraintId: NonEmptyStringSchema.max(64),
  memberId: NonEmptyStringSchema.max(64),
  decision: z.enum(["accept", "decline"]),
  comment: NonEmptyStringSchema.max(300).optional(),
  draftSnapshotHash: NonEmptyStringSchema.max(64),
  confirmedAt: IsoDateTimeWithTzSchema,
  actorType: z.literal("member"),
  waiverAccepted: z.boolean().optional(),
});
export type HardConstraintConfirmationRecord = z.infer<
  typeof HardConstraintConfirmationRecordSchema
>;

export const HardConstraintCheckResultSchema = z.object({
  checkId: NonEmptyStringSchema.max(128),
  constraintId: NonEmptyStringSchema.max(64),
  category: MinimalHardConstraintCategorySchema,
  ownerMemberId: NonEmptyStringSchema.max(64),
  affectedMemberIds: z.array(NonEmptyStringSchema.max(64)).min(1),
  hardness: HardnessSchema,
  status: HardConstraintStatusSchema,
  autoEvaluated: z.boolean(),
  blocksPublish: z.boolean(),
  reason: NonEmptyStringSchema.max(400),
  currentPlanSummary: NonEmptyStringSchema.max(400),
  draftSnapshotHash: NonEmptyStringSchema.max(64),
  requiresMemberSelfConfirmation: z.boolean(),
  confirmationStatus: z.enum([
    "none",
    "confirmed",
    "declined",
    "invalidated_by_draft_change",
  ]),
  aiExplanation: NonEmptyStringSchema.max(400).optional(),
});
export type HardConstraintCheckResult = z.infer<
  typeof HardConstraintCheckResultSchema
>;

export const HardConstraintViewerItemSchema = z.object({
  checkId: NonEmptyStringSchema.max(128),
  constraintId: NonEmptyStringSchema.max(64),
  category: MinimalHardConstraintCategorySchema,
  categoryLabel: NonEmptyStringSchema.max(40),
  ownerMemberId: NonEmptyStringSchema.max(64),
  affectedMemberIds: z.array(NonEmptyStringSchema.max(64)).min(1),
  hardness: HardnessSchema,
  status: HardConstraintStatusSchema,
  requirementDisplay: NonEmptyStringSchema.max(200),
  privateReason: NonEmptyStringSchema.max(300).nullable(),
  isRequirementRedacted: z.boolean(),
  isPrivateReasonRedacted: z.boolean(),
  currentPlanSummary: NonEmptyStringSchema.max(400),
  canConfirmSelf: z.boolean(),
  confirmationStatus: z.enum([
    "none",
    "confirmed",
    "declined",
    "invalidated_by_draft_change",
  ]),
  reason: NonEmptyStringSchema.max(400),
});
export type HardConstraintViewerItem = z.infer<
  typeof HardConstraintViewerItemSchema
>;

export const HardConstraintEvaluationReportSchema = z.object({
  tripId: NonEmptyStringSchema.max(64),
  planId: NonEmptyStringSchema.max(64),
  baseVersion: z.number().int().nonnegative(),
  draftSnapshotHash: NonEmptyStringSchema.max(64),
  overallStatus: HardConstraintStatusSchema,
  publishable: z.boolean(),
  publishLabel: z.enum(["可以发布", "不能发布：存在未解决硬约束"]),
  checks: z.array(HardConstraintCheckResultSchema),
  blockingCheckIds: z.array(NonEmptyStringSchema.max(128)),
  budgetWarnings: z
    .array(
      z.object({
        memberId: NonEmptyStringSchema.max(64),
        budgetStatus: BudgetRiskStatusSchema,
      }),
    )
    .default([]),
});
export type HardConstraintEvaluationReport = z.infer<
  typeof HardConstraintEvaluationReportSchema
>;
