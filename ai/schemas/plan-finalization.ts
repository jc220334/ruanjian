import { z } from "zod";

import {
  ApiErrorCodeSchema,
  CentsSchema,
  CostScopeSchema,
  IsoDateTimeWithTzSchema,
  NonEmptyStringSchema,
  PositiveIntSchema,
  TripStatusSchema,
} from "./common";
import { ConflictItemSchema } from "./group-signal";
import { DataProvenanceSchema } from "./provenance";
import { MemberSchema } from "./trip-brief";
import {
  CostItemSchema,
  DraftPlanSchema,
  RiskItemSchema,
  SharedSegmentSchema,
  TaskItemSchema,
  TravelBranchSchema,
  TripPlanSchema,
} from "./trip-plan";

export const FinalPlanQuoteReferenceSchema = z.object({
  quoteId: NonEmptyStringSchema,
  title: NonEmptyStringSchema,
  amountCents: CentsSchema,
  scope: CostScopeSchema,
  participantIds: z.array(NonEmptyStringSchema).min(1),
  payerId: NonEmptyStringSchema.optional(),
  provenance: DataProvenanceSchema,
});
export type FinalPlanQuoteReference = z.infer<
  typeof FinalPlanQuoteReferenceSchema
>;

export const FinalPlanPublishConfirmationSummarySchema = z.object({
  tripId: NonEmptyStringSchema,
  planId: NonEmptyStringSchema,
  planTitle: NonEmptyStringSchema,
  destination: NonEmptyStringSchema,
  startAt: IsoDateTimeWithTzSchema,
  endAt: IsoDateTimeWithTzSchema,
  nextVersion: PositiveIntSchema,
  teamTotalCents: CentsSchema,
  viewerMemberCostCents: CentsSchema.nullable(),
  overBudgetMemberIds: z.array(NonEmptyStringSchema),
  unresolvedBlockingConflictIds: z.array(NonEmptyStringSchema),
  unresolvedWarningConflictIds: z.array(NonEmptyStringSchema),
  confirmedBranchesSummary: z.array(NonEmptyStringSchema),
  itemsRequiringOfficialRecheck: z.array(
    z.object({
      costItemId: NonEmptyStringSchema,
      title: NonEmptyStringSchema,
      sourceKind: NonEmptyStringSchema,
      recheckReason: NonEmptyStringSchema,
      deepLinkUrl: z.string().url().optional(),
    }),
  ),
  publishable: z.boolean(),
  blockingReasons: z.array(NonEmptyStringSchema),
  ledgerSyncOnPublish: z.literal(true),
  noAutoChargeNotice: NonEmptyStringSchema,
});
export type FinalPlanPublishConfirmationSummary = z.infer<
  typeof FinalPlanPublishConfirmationSummarySchema
>;

export const FinalizePlanInputSchema = z.object({
  tripId: NonEmptyStringSchema,
  candidatePlan: DraftPlanSchema,
  members: z.array(MemberSchema).min(1),
  startAt: IsoDateTimeWithTzSchema,
  endAt: IsoDateTimeWithTzSchema,
  conflicts: z.array(ConflictItemSchema).default([]),
  sharedSegments: z.array(SharedSegmentSchema).optional(),
  branches: z.array(TravelBranchSchema).optional(),
  quoteReferences: z.array(FinalPlanQuoteReferenceSchema).optional(),
  additionalCostItems: z.array(CostItemSchema).optional(),
  risks: z.array(RiskItemSchema).optional(),
  tasks: z.array(TaskItemSchema).optional(),
  teamBudgetMaxCents: CentsSchema.nullable().optional(),
  viewerMemberId: NonEmptyStringSchema.optional(),
  currentVersion: z.number().int().nonnegative().default(0),
  tripStatus: TripStatusSchema.default("planning"),
  nowIso: IsoDateTimeWithTzSchema.optional(),
  isDemo: z.boolean().default(false),
});
export type FinalizePlanInput = z.infer<typeof FinalizePlanInputSchema>;

export const FinalizePlanResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    finalPlan: TripPlanSchema,
    publishable: z.boolean(),
    blockingConflictIds: z.array(NonEmptyStringSchema),
    confirmationSummary: FinalPlanPublishConfirmationSummarySchema,
    autoPublished: z.literal(false),
  }),
  z.object({
    ok: z.literal(false),
    code: ApiErrorCodeSchema,
    message: NonEmptyStringSchema,
    errors: z.array(NonEmptyStringSchema),
    expiredQuoteIds: z.array(NonEmptyStringSchema).default([]),
    retryable: z.boolean(),
  }),
]);
export type FinalizePlanResult = z.infer<typeof FinalizePlanResultSchema>;
