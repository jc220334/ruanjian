import { z } from "zod";

import {
  AvailabilityLevelSchema,
  BranchKindSchema,
  BudgetRiskStatusSchema,
  CentsSchema,
  CostScopeSchema,
  DataConfidenceSchema,
  HardConstraintStatusSchema,
  IsoDateTimeWithTzSchema,
  NonEmptyStringSchema,
  PlanTypeSchema,
  PositiveIntSchema,
  RideOrderStatusSchema,
  RiskSeveritySchema,
  SegmentStatusSchema,
  TaskStatusSchema,
  TransportModeSchema,
  TripStatusSchema,
} from "./common";
import { DataProvenanceSchema } from "./provenance";

export const DestinationCandidateSchema = z.object({
  name: NonEmptyStringSchema,
  region: NonEmptyStringSchema,
  themes: z.array(NonEmptyStringSchema).min(1),
  suitableMonths: z.array(z.number().int().min(1).max(12)).min(1),
  recommendedDuration: NonEmptyStringSchema,
  targetTravelers: z.array(NonEmptyStringSchema),
  highlights: z.array(NonEmptyStringSchema),
  risks: z.array(NonEmptyStringSchema),
  sources: z
    .array(
      z.object({
        title: NonEmptyStringSchema,
        url: z.string().url().optional(),
        checkedAt: IsoDateTimeWithTzSchema,
      }),
    )
    .min(1),
});
export type DestinationCandidate = z.infer<typeof DestinationCandidateSchema>;

export const TransportOfferSchema = z
  .object({
    provider: NonEmptyStringSchema,
    offerId: NonEmptyStringSchema,
    mode: z.enum(["rail", "flight", "drive"]),
    carrier: NonEmptyStringSchema,
    serviceNumber: NonEmptyStringSchema,
    originName: NonEmptyStringSchema,
    destinationName: NonEmptyStringSchema,
    departAt: IsoDateTimeWithTzSchema,
    arriveAt: IsoDateTimeWithTzSchema,
    durationMinutes: PositiveIntSchema,
    transfers: z.number().int().nonnegative(),
    price: z.object({
      currency: z.literal("CNY"),
      baseFareCents: CentsSchema,
      taxesAndFeesCents: CentsSchema,
      mandatoryTotalCents: CentsSchema,
      optionalBaggageCents: CentsSchema.optional(),
      partyTotalCents: CentsSchema,
    }),
    baggage: NonEmptyStringSchema,
    refundPolicy: NonEmptyStringSchema,
    availability: z.enum(["available", "few", "sold_out", "unknown"]),
    bookingUrl: z.string().url().optional(),
    quoteExpiresAt: IsoDateTimeWithTzSchema.optional(),
    updatedAt: IsoDateTimeWithTzSchema,
    confidence: DataConfidenceSchema,
  })
  .superRefine((offer, ctx) => {
    if (Date.parse(offer.arriveAt) <= Date.parse(offer.departAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["arriveAt"],
        message: "arriveAt 必须晚于 departAt",
      });
    }
  });
export type TransportOffer = z.infer<typeof TransportOfferSchema>;

export const TransportSelectionSchema = z
  .object({
    selectionId: NonEmptyStringSchema,
    participantIds: z.array(NonEmptyStringSchema).min(1),
    mode: z.enum(["rail", "flight", "drive", "ride_hailing"]),
    offerId: NonEmptyStringSchema,
    seatClass: NonEmptyStringSchema.optional(),
    routeDescription: NonEmptyStringSchema,
    unitPriceCents: CentsSchema,
    quantity: PositiveIntSchema,
    totalPriceCents: CentsSchema,
    payerId: NonEmptyStringSchema.optional(),
    splitRule: z.enum(["self", "participants", "group_agreed"]),
    quoteSource: DataConfidenceSchema,
    quotedAt: IsoDateTimeWithTzSchema.optional(),
  })
  .superRefine((selection, ctx) => {
    if (selection.totalPriceCents !== selection.unitPriceCents * selection.quantity) {
      ctx.addIssue({
        code: "custom",
        path: ["totalPriceCents"],
        message: "totalPriceCents 必须等于 unitPriceCents * quantity",
      });
    }
  });
export type TransportSelection = z.infer<typeof TransportSelectionSchema>;

export const RideQuoteSchema = z
  .object({
    quoteId: NonEmptyStringSchema.optional(),
    provider: NonEmptyStringSchema,
    vehicleType: NonEmptyStringSchema,
    maxPassengers: PositiveIntSchema,
    estimatedPriceCents: CentsSchema,
    currency: z.literal("CNY"),
    estimatedDurationMinutes: PositiveIntSchema,
    pickupEtaMinutes: z.number().int().nonnegative().optional(),
    availability: AvailabilityLevelSchema,
    quotedAt: IsoDateTimeWithTzSchema,
    quoteExpiresAt: IsoDateTimeWithTzSchema.optional(),
    quoteSource: DataConfidenceSchema,
    cancellationPolicy: NonEmptyStringSchema.optional(),
    confidence: DataConfidenceSchema.default("mock"),
  })
  .superRefine((quote, ctx) => {
    if (
      quote.quoteExpiresAt &&
      Date.parse(quote.quoteExpiresAt) <= Date.parse(quote.quotedAt)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["quoteExpiresAt"],
        message: "quoteExpiresAt 必须晚于 quotedAt",
      });
    }
    if (quote.quoteSource !== quote.confidence) {
      ctx.addIssue({
        code: "custom",
        path: ["quoteSource"],
        message: `quoteSource (${quote.quoteSource}) 必须与 confidence (${quote.confidence}) 一致`,
      });
    }
  });
export type RideQuote = z.infer<typeof RideQuoteSchema>;

const POST_CONFIRMATION_RIDE_STATUSES = new Set([
  "confirmed",
  "dispatching",
  "matching",
  "driver_assigned",
  "driver_arriving",
  "passenger_onboard",
  "completed",
]);

export const RideOrderSchema = z
  .object({
    orderId: NonEmptyStringSchema,
    quoteId: NonEmptyStringSchema,
    provider: NonEmptyStringSchema,
    vehicleType: NonEmptyStringSchema,
    maxPassengers: PositiveIntSchema,
    passengerIds: z.array(NonEmptyStringSchema).min(1),
    estimatedPriceCents: CentsSchema,
    userConfirmedPriceCents: CentsSchema.nullable().default(null),
    finalSettledPriceCents: CentsSchema.nullable().default(null),
    status: RideOrderStatusSchema,
    userConfirmationToken: NonEmptyStringSchema.optional(),
    confirmedAt: IsoDateTimeWithTzSchema.optional(),
    quoteExpiresAt: IsoDateTimeWithTzSchema.optional(),
    repriceFailureReason: NonEmptyStringSchema.optional(),
    confidence: DataConfidenceSchema,
  })
  .superRefine((order, ctx) => {
    if (new Set(order.passengerIds).size !== order.passengerIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["passengerIds"],
        message: "乘车成员 passengerIds 不允许重复",
      });
    }
    if (order.passengerIds.length > order.maxPassengers) {
      ctx.addIssue({
        code: "custom",
        path: ["passengerIds"],
        message: `乘客人数 (${order.passengerIds.length}) 不允许超过车辆核载 (${order.maxPassengers})`,
      });
    }
    if (POST_CONFIRMATION_RIDE_STATUSES.has(order.status)) {
      if (!order.userConfirmationToken) {
        ctx.addIssue({
          code: "custom",
          path: ["userConfirmationToken"],
          message: "已确认或派单中的网约车订单必须携带 userConfirmationToken",
        });
      }
      if (order.userConfirmedPriceCents === null) {
        ctx.addIssue({
          code: "custom",
          path: ["userConfirmedPriceCents"],
          message: "已确认或派单中的网约车订单必须记录 userConfirmedPriceCents",
        });
      }
      if (!order.confirmedAt) {
        ctx.addIssue({
          code: "custom",
          path: ["confirmedAt"],
          message: "已确认或派单中的网约车订单必须记录 confirmedAt",
        });
      }
    }
    if (order.status === "completed" && order.finalSettledPriceCents === null) {
      ctx.addIssue({
        code: "custom",
        path: ["finalSettledPriceCents"],
        message: "已完成订单必须记录最终结算价 finalSettledPriceCents",
      });
    }
  });
export type RideOrder = z.infer<typeof RideOrderSchema>;

export const SharedSegmentSchema = z
  .object({
    id: NonEmptyStringSchema,
    startAt: IsoDateTimeWithTzSchema,
    endAt: IsoDateTimeWithTzSchema,
    title: NonEmptyStringSchema,
    location: NonEmptyStringSchema,
    participantIds: z.array(NonEmptyStringSchema).min(1),
    status: SegmentStatusSchema,
    // 地图选点使用百度 BD09 坐标；用餐等就近节点复用前一个地点的坐标作为地图锚点。
    coordinates: z
      .tuple([
        z.number().min(-180).max(180),
        z.number().min(-90).max(90),
      ])
      .optional(),
    coordSystem: z.enum(["gcj02", "bd09"]).optional(),
  })
  .superRefine((seg, ctx) => {
    if (Date.parse(seg.endAt) <= Date.parse(seg.startAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["endAt"],
        message: "行程段 endAt 必须晚于 startAt",
      });
    }
  });
export type SharedSegment = z.infer<typeof SharedSegmentSchema>;

export const TravelBranchSchema = z
  .object({
    id: NonEmptyStringSchema,
    kind: BranchKindSchema,
    title: NonEmptyStringSchema,
    participantIds: z.array(NonEmptyStringSchema).min(1),
    startAt: IsoDateTimeWithTzSchema,
    endAt: IsoDateTimeWithTzSchema,
    detail: NonEmptyStringSchema,
    status: SegmentStatusSchema,
  })
  .superRefine((branch, ctx) => {
    if (Date.parse(branch.endAt) <= Date.parse(branch.startAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["endAt"],
        message: "分支 endAt 必须晚于 startAt",
      });
    }
  });
export type TravelBranch = z.infer<typeof TravelBranchSchema>;

export const CostItemSchema = z.object({
  id: NonEmptyStringSchema,
  title: NonEmptyStringSchema,
  category: z.string().trim().max(80).optional(),
  amountCents: CentsSchema,
  scope: CostScopeSchema,
  participantIds: z.array(NonEmptyStringSchema).min(1),
  payerId: NonEmptyStringSchema.optional(),
  source: DataConfidenceSchema,
  quotedAt: IsoDateTimeWithTzSchema.optional(),
  provenance: DataProvenanceSchema.optional(),
  bookingUrl: z.string().url().optional(),
  ledgerAdjustmentKind: z
    .enum(["original", "incremental", "refund_pending", "offset"])
    .optional(),
});
export type CostItem = z.infer<typeof CostItemSchema>;

export const MemberTotalSchema = z.object({
  memberId: NonEmptyStringSchema,
  costCents: CentsSchema,
});
export type MemberTotal = z.infer<typeof MemberTotalSchema>;

export const CostTotalsSchema = z
  .object({
    teamTotalCents: CentsSchema,
    memberTotals: z.array(MemberTotalSchema).min(1),
  })
  .superRefine((totals, ctx) => {
    const memberSum = totals.memberTotals.reduce(
      (sum, item) => sum + item.costCents,
      0,
    );
    if (memberSum !== totals.teamTotalCents) {
      ctx.addIssue({
        code: "custom",
        path: ["teamTotalCents"],
        message: `团队总费用 (${totals.teamTotalCents}) 必须等于个人费用之和 (${memberSum})`,
      });
    }
    const seenIds = new Set<string>();
    for (const item of totals.memberTotals) {
      if (seenIds.has(item.memberId)) {
        ctx.addIssue({
          code: "custom",
          path: ["memberTotals"],
          message: `memberTotals 存在重复成员 ID: ${item.memberId}`,
        });
      }
      seenIds.add(item.memberId);
    }
  });
export type CostTotals = z.infer<typeof CostTotalsSchema>;

export const ParticipantBudgetSchema = z.object({
  memberId: NonEmptyStringSchema,
  maxBudgetCents: CentsSchema.nullable(),
  sharedCents: CentsSchema,
  branchCents: CentsSchema,
  personalCents: CentsSchema,
  totalCents: CentsSchema,
  withinBudget: z.boolean(),
  budgetRiskStatus: BudgetRiskStatusSchema,
});
export type ParticipantBudget = z.infer<typeof ParticipantBudgetSchema>;

/**
 * Budget view item visible to a viewer (including organizer).
 * Concrete amounts are strictly redacted when viewerMemberId !== memberId,
 * leaving only the 3-level risk status (`within` | `at_risk` | `over`).
 */
export const MemberBudgetVisibilityItemSchema = z.object({
  memberId: NonEmptyStringSchema,
  maxBudgetCents: CentsSchema.nullable(),
  sharedCents: CentsSchema.nullable(),
  branchCents: CentsSchema.nullable(),
  personalCents: CentsSchema.nullable(),
  totalCents: CentsSchema.nullable(),
  withinBudget: z.boolean(),
  budgetRiskStatus: BudgetRiskStatusSchema,
  isRedactedForViewer: z.boolean(),
});
export type MemberBudgetVisibilityItem = z.infer<
  typeof MemberBudgetVisibilityItemSchema
>;

export const RiskItemSchema = z.object({
  id: NonEmptyStringSchema,
  severity: RiskSeveritySchema,
  title: NonEmptyStringSchema,
  description: NonEmptyStringSchema,
});
export type RiskItem = z.infer<typeof RiskItemSchema>;

export const TaskItemSchema = z.object({
  id: NonEmptyStringSchema,
  title: NonEmptyStringSchema,
  ownerMemberId: NonEmptyStringSchema,
  dueAt: IsoDateTimeWithTzSchema,
  status: TaskStatusSchema,
});
export type TaskItem = z.infer<typeof TaskItemSchema>;

export const TaskSchema = TaskItemSchema;
export type Task = TaskItem;

export const DraftPlanScoreSchema = z.object({
  hardViolationPenalty: z.number().nonnegative(),
  budgetFitScore: z.number().min(0).max(100),
  preferenceFitScore: z.number().min(0).max(100),
  minorityPenalty: z.number().nonnegative(),
  riskPenalty: z.number().nonnegative(),
  totalScore: z.number().min(0).max(100),
});
export type DraftPlanScore = z.infer<typeof DraftPlanScoreSchema>;

export const MemberPlanImpactSchema = z.object({
  memberId: NonEmptyStringSchema,
  budgetRiskStatus: BudgetRiskStatusSchema,
  satisfiedPreferenceCount: z.number().int().nonnegative(),
  unmetHardConstraintCount: z.number().int().nonnegative(),
  requiresBranch: z.boolean(),
});
export type MemberPlanImpact = z.infer<typeof MemberPlanImpactSchema>;

export const MemberCostEstimateSchema = z.object({
  memberId: NonEmptyStringSchema,
  estimatedCostCents: CentsSchema,
  budgetStatus: BudgetRiskStatusSchema,
});
export type MemberCostEstimate = z.infer<typeof MemberCostEstimateSchema>;

/**
 * Candidate plan summary matching API_CONTRACT.md Sec 9.3 stable fields
 * with optional deterministic scoring extensions.
 */
export const DraftPlanSchema = z
  .object({
    id: NonEmptyStringSchema,
    type: PlanTypeSchema,
    title: NonEmptyStringSchema,
    destination: NonEmptyStringSchema,
    summary: NonEmptyStringSchema,
    estimatedTotalCostCents: CentsSchema,
    estimatedLocalTransportCostCents: CentsSchema.optional(),
    estimatedPerPersonRangeCents: z.object({
      min: CentsSchema,
      max: CentsSchema,
    }),
    memberCosts: z.array(MemberCostEstimateSchema).optional(),
    durationText: NonEmptyStringSchema,
    hardConstraintStatus: HardConstraintStatusSchema,
    blockingConflictIds: z.array(NonEmptyStringSchema).optional(),
    dataConfidence: DataConfidenceSchema,
    highlights: z.array(NonEmptyStringSchema),
    tradeoffs: z.array(NonEmptyStringSchema),
    risks: z.array(NonEmptyStringSchema),
    unknowns: z.array(NonEmptyStringSchema),
    acceptedModes: z.array(TransportModeSchema).optional(),
    visitOrder: z.array(NonEmptyStringSchema).max(12).optional(),
    score: DraftPlanScoreSchema.optional(),
    memberImpacts: z.array(MemberPlanImpactSchema).optional(),
    recommendationRank: PositiveIntSchema.optional(),
  })
  .superRefine((plan, ctx) => {
    if (
      plan.estimatedPerPersonRangeCents.min >
      plan.estimatedPerPersonRangeCents.max
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["estimatedPerPersonRangeCents"],
        message: "estimatedPerPersonRangeCents.min 不能大于 max",
      });
    }
  });
export type DraftPlan = z.infer<typeof DraftPlanSchema>;

export const PlansResponseDataSchema = z.object({
  tripId: NonEmptyStringSchema,
  isDemo: z.boolean().optional(),
  plans: z.array(DraftPlanSchema).length(3),
  nextPageAfterSelection: NonEmptyStringSchema,
});
export type PlansResponseData = z.infer<typeof PlansResponseDataSchema>;

export const SelectPlanInputSchema = z.object({
  selectedByMemberId: NonEmptyStringSchema,
  userConfirmed: z.boolean(),
});
export type SelectPlanInput = z.infer<typeof SelectPlanInputSchema>;

/**
 * Full executable TripPlan / FinalTripPlan aligned with API_CONTRACT.md Sec 11.2
 * and ROLE_A_CONFIRMATION.md Sec 7.
 */
export const TripPlanSchema = z
  .object({
    tripId: NonEmptyStringSchema,
    planId: NonEmptyStringSchema,
    title: NonEmptyStringSchema,
    status: TripStatusSchema,
    version: PositiveIntSchema,
    isDemo: z.boolean().default(true),
    dataConfidence: DataConfidenceSchema.default("mock"),
    sharedSegments: z.array(SharedSegmentSchema).min(1),
    branches: z.array(TravelBranchSchema),
    costItems: z.array(CostItemSchema),
    totals: CostTotalsSchema,
    risks: z.array(RiskItemSchema),
    tasks: z.array(TaskItemSchema),
  })
  .superRefine((plan, ctx) => {
    const itemsSum = plan.costItems.reduce(
      (sum, item) => sum + item.amountCents,
      0,
    );
    if (itemsSum !== plan.totals.teamTotalCents) {
      ctx.addIssue({
        code: "custom",
        path: ["totals", "teamTotalCents"],
        message: `费用明细总额 (${itemsSum}) 必须等于 teamTotalCents (${plan.totals.teamTotalCents})`,
      });
    }
  });
export type TripPlan = z.infer<typeof TripPlanSchema>;

export const PlanVersionRecordSchema = z
  .object({
    version: PositiveIntSchema,
    isCurrent: z.boolean(),
    readOnly: z.boolean(),
    publishedByMemberId: NonEmptyStringSchema,
    publishedAt: IsoDateTimeWithTzSchema,
    changeSummary: NonEmptyStringSchema,
    plan: TripPlanSchema,
  })
  .superRefine((record, ctx) => {
    if (record.plan.version !== record.version) {
      ctx.addIssue({
        code: "custom",
        path: ["plan", "version"],
        message: `版本记录号 (${record.version}) 与 plan.version (${record.plan.version}) 不一致`,
      });
    }
    if (!record.isCurrent && !record.readOnly) {
      ctx.addIssue({
        code: "custom",
        path: ["readOnly"],
        message: "已被新版本替代的历史方案必须保留为只读（readOnly=true）",
      });
    }
  });
export type PlanVersionRecord = z.infer<typeof PlanVersionRecordSchema>;

export const PlanVersionStoreSchema = z.object({
  tripId: NonEmptyStringSchema,
  tripStatus: TripStatusSchema,
  currentVersion: PositiveIntSchema,
  isTripLocked: z.boolean(),
  versions: z.array(PlanVersionRecordSchema).min(1),
});
export type PlanVersionStore = z.infer<typeof PlanVersionStoreSchema>;
