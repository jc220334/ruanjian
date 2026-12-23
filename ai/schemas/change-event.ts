import { z } from "zod";

import {
  CentsSchema,
  DataConfidenceSchema,
  IsoDateTimeWithTzSchema,
  NonEmptyStringSchema,
  PositiveIntSchema,
} from "./common";
import {
  CostItemSchema,
  RideQuoteSchema,
  SharedSegmentSchema,
  TaskItemSchema,
  TravelBranchSchema,
  TripPlanSchema,
} from "./trip-plan";

export const changeEventTypes = [
  "weather_rain",
  "transport_delay",
  "attraction_closed",
  "booking_canceled",
  "member_delay",
  "safety_alert",
] as const;

export const ChangeEventTypeSchema = z.enum(changeEventTypes);
export type ChangeEventType = z.infer<typeof ChangeEventTypeSchema>;

export const urgencyLevels = [
  "hours_away",
  "within_2h",
  "within_15m",
  "safety_critical",
] as const;

export const UrgencyLevelSchema = z.enum(urgencyLevels);
export type UrgencyLevel = z.infer<typeof UrgencyLevelSchema>;

export const rideComparisonOptionTypes = [
  "seven_seat",
  "two_standard_cars",
  "ride_plus_transit",
  "public_transit",
  "adjust_plan",
] as const;

export const RideComparisonOptionTypeSchema = z.enum(rideComparisonOptionTypes);
export type RideComparisonOptionType = z.infer<
  typeof RideComparisonOptionTypeSchema
>;

export const ChangeEventSchema = z.object({
  departingMemberId: NonEmptyStringSchema.optional(),
  id: NonEmptyStringSchema,
  tripId: NonEmptyStringSchema,
  planId: NonEmptyStringSchema,
  planVersion: PositiveIntSchema,
  type: ChangeEventTypeSchema,
  urgency: UrgencyLevelSchema,
  title: NonEmptyStringSchema,
  description: NonEmptyStringSchema,
  occurredAt: IsoDateTimeWithTzSchema,
  impactedSegmentIds: z.array(NonEmptyStringSchema),
  impactedBranchIds: z.array(NonEmptyStringSchema).default([]),
  impactedMemberIds: z.array(NonEmptyStringSchema).min(1),
  requiresSafetyNotice: z.boolean().default(false),
  source: DataConfidenceSchema.default("mock"),
});
export type ChangeEvent = z.infer<typeof ChangeEventSchema>;

export const RideCarAssignmentSchema = z
  .object({
    label: NonEmptyStringSchema,
    vehicleType: NonEmptyStringSchema,
    maxPassengers: PositiveIntSchema,
    passengerIds: z.array(NonEmptyStringSchema).min(1),
    estimatedPriceCents: CentsSchema,
  })
  .superRefine((car, ctx) => {
    if (car.passengerIds.length > car.maxPassengers) {
      ctx.addIssue({
        code: "custom",
        path: ["passengerIds"],
        message: `单车乘客数 (${car.passengerIds.length}) 超过核载上限 (${car.maxPassengers})`,
      });
    }
  });
export type RideCarAssignment = z.infer<typeof RideCarAssignmentSchema>;

export const RideOptionComparisonSchema = z
  .object({
    optionId: NonEmptyStringSchema,
    optionType: RideComparisonOptionTypeSchema,
    title: NonEmptyStringSchema,
    passengerCount: PositiveIntSchema,
    cars: z.array(RideCarAssignmentSchema),
    transitSegmentDescription: NonEmptyStringSchema.optional(),
    totalEstimatedPriceCents: CentsSchema,
    estimatedDurationMinutes: PositiveIntSchema,
    perPersonEstimatedCents: CentsSchema,
    confidence: DataConfidenceSchema,
    quote: RideQuoteSchema.optional(),
    recommended: z.boolean().default(false),
    notes: NonEmptyStringSchema.optional(),
  })
  .superRefine((opt, ctx) => {
    const usesRide =
      opt.optionType === "seven_seat" ||
      opt.optionType === "two_standard_cars" ||
      opt.optionType === "ride_plus_transit";
    if (usesRide && opt.cars.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["cars"],
        message: "包含网约车的对比选项必须提供至少一辆车的分配方案",
      });
    }
    if (opt.optionType === "two_standard_cars" && opt.cars.length < 2) {
      ctx.addIssue({
        code: "custom",
        path: ["cars"],
        message: "两辆普通车方案必须分配两辆车及各自乘客分组",
      });
    }
    const coveredPassengers = new Set(opt.cars.flatMap((c) => c.passengerIds));
    if (
      (opt.optionType === "seven_seat" ||
        opt.optionType === "two_standard_cars") &&
      coveredPassengers.size !== opt.passengerCount
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["cars"],
        message: `专车方案覆盖人数 (${coveredPassengers.size}) 必须等于总乘客数 (${opt.passengerCount})`,
      });
    }
  });
export type RideOptionComparison = z.infer<typeof RideOptionComparisonSchema>;

export const LiveChangeOptionSchema = z.object({
  id: NonEmptyStringSchema,
  title: NonEmptyStringSchema,
  summary: NonEmptyStringSchema,
  impactedSegmentIds: z.array(NonEmptyStringSchema),
  updatedSegments: z.array(SharedSegmentSchema),
  updatedBranches: z.array(TravelBranchSchema).default([]),
  incrementalCostItems: z.array(CostItemSchema),
  incrementalTasks: z.array(TaskItemSchema).default([]),
  rideComparisons: z.array(RideOptionComparisonSchema).default([]),
  notifyMemberIds: z.array(NonEmptyStringSchema).min(1),
  requiresUserConfirmation: z.literal(true).default(true),
  confidence: DataConfidenceSchema,
});
export type LiveChangeOption = z.infer<typeof LiveChangeOptionSchema>;

export const LiveChangeProposalSchema = z.object({
  eventId: NonEmptyStringSchema,
  tripId: NonEmptyStringSchema,
  basePlanVersion: PositiveIntSchema,
  proposedVersion: PositiveIntSchema,
  urgency: UrgencyLevelSchema,
  safetyNotice: NonEmptyStringSchema.optional(),
  options: z.array(LiveChangeOptionSchema).min(1).max(3),
  dataConfidence: DataConfidenceSchema,
});
export type LiveChangeProposal = z.infer<typeof LiveChangeProposalSchema>;

export const LivePlanSchema = z.object({
  tripId: NonEmptyStringSchema,
  activePlan: TripPlanSchema,
  activeEvents: z.array(ChangeEventSchema),
  lastAppliedChangeId: NonEmptyStringSchema.nullable().default(null),
  offlineCacheUpdatedAt: IsoDateTimeWithTzSchema,
});
export type LivePlan = z.infer<typeof LivePlanSchema>;
