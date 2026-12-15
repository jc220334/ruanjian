import { z } from "zod";

import {
  BudgetRiskStatusSchema,
  CentsSchema,
  HardnessSchema,
  IsoDateTimeWithTzSchema,
  MemberRoleSchema,
  NonEmptyStringSchema,
  PositiveIntSchema,
  TransportModeSchema,
  TripStatusSchema,
} from "./common";

export const MemberSchema = z.object({
  id: NonEmptyStringSchema,
  name: NonEmptyStringSchema,
  role: MemberRoleSchema,
  maxBudgetCents: CentsSchema.nullable(),
});
export type Member = z.infer<typeof MemberSchema>;

/**
 * Redacted public member summary for shared workspace responses (no maxBudgetCents).
 */
export const PublicMemberSchema = z
  .object({
    id: NonEmptyStringSchema,
    name: NonEmptyStringSchema,
    role: MemberRoleSchema,
    budgetStatus: BudgetRiskStatusSchema,
    ageBand: z
      .enum(["under_12", "age_12_15", "age_16_plus", "unknown"])
      .optional(),
  })
  .strict();
export type PublicMember = z.infer<typeof PublicMemberSchema>;

export const InitialConstraintInputSchema = z.object({
  memberName: NonEmptyStringSchema,
  content: NonEmptyStringSchema,
  hardness: HardnessSchema,
});

export const CreateTripInputSchema = z
  .object({
    title: NonEmptyStringSchema,
    origin: NonEmptyStringSchema,
    destinationPreference: NonEmptyStringSchema.optional(),
    expectedMemberCount: PositiveIntSchema,
    startAt: IsoDateTimeWithTzSchema,
    endAt: IsoDateTimeWithTzSchema,
    organizer: z.object({
      name: NonEmptyStringSchema,
      maxBudgetCents: CentsSchema.nullable(),
      age: z.number().int().min(6).max(100).optional(),
    }),
    sharedPreferences: z.array(NonEmptyStringSchema).default([]),
    initialConstraints: z.array(InitialConstraintInputSchema).default([]),
    mustTravelTogether: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (Date.parse(value.endAt) <= Date.parse(value.startAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["endAt"],
        message: "最晚返回时间必须晚于出发时间",
      });
    }
  });
export type CreateTripInput = z.infer<typeof CreateTripInputSchema>;

export const TripBriefSchema = z
  .object({
    id: NonEmptyStringSchema,
    title: NonEmptyStringSchema,
    origin: NonEmptyStringSchema,
    destinationPreference: NonEmptyStringSchema.nullable().default(null),
    startAt: IsoDateTimeWithTzSchema,
    endAt: IsoDateTimeWithTzSchema,
    dateFlexibility: z
      .enum(["fixed", "plus_minus_one_day", "weekend_flexible", "unknown"])
      .default("fixed"),
    expectedMemberCount: PositiveIntSchema,
    companionNotes: z.array(NonEmptyStringSchema).default([]),
    perPersonBudgetMinCents: CentsSchema.nullable().default(null),
    perPersonBudgetMaxCents: CentsSchema.nullable().default(null),
    teamBudgetMaxCents: CentsSchema.nullable().default(null),
    budgetIncludedItems: z
      .array(z.enum(["transport", "hotel", "dining", "tickets", "local_ride"]))
      .default(["transport", "hotel", "dining", "tickets"]),
    preferredThemes: z.array(NonEmptyStringSchema).default([]),
    hardConstraintsSummary: z.array(NonEmptyStringSchema).default([]),
    acceptedTransportModes: z
      .array(TransportModeSchema)
      .min(1)
      .default(["rail", "drive"]),
    coTravelMode: z
      .enum(["always_together", "allow_partial_branch", "allow_split_return"])
      .default("allow_split_return"),
    rawMaterialIds: z.array(NonEmptyStringSchema).default([]),
  })
  .superRefine((value, ctx) => {
    if (Date.parse(value.endAt) <= Date.parse(value.startAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["endAt"],
        message: "endAt 必须晚于 startAt",
      });
    }
    if (
      value.perPersonBudgetMinCents !== null &&
      value.perPersonBudgetMaxCents !== null &&
      value.perPersonBudgetMinCents > value.perPersonBudgetMaxCents
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["perPersonBudgetMaxCents"],
        message: "perPersonBudgetMaxCents 不能小于 perPersonBudgetMinCents",
      });
    }
  });
export type TripBrief = z.infer<typeof TripBriefSchema>;

export const ConstraintCardSchema = z.object({
  tripId: NonEmptyStringSchema,
  summaryText: NonEmptyStringSchema,
  hardConstraints: z.array(
    z.object({
      signalId: NonEmptyStringSchema,
      memberId: NonEmptyStringSchema.nullable(),
      content: NonEmptyStringSchema,
    }),
  ),
  softPreferences: z.array(
    z.object({
      signalId: NonEmptyStringSchema,
      memberId: NonEmptyStringSchema.nullable(),
      content: NonEmptyStringSchema,
    }),
  ),
  unknownItems: z.array(
    z.object({
      id: NonEmptyStringSchema,
      question: NonEmptyStringSchema,
      affectedMemberIds: z.array(NonEmptyStringSchema),
    }),
  ),
  confirmedByOrganizer: z.boolean().default(false),
  confirmedAt: IsoDateTimeWithTzSchema.nullable().default(null),
});
export type ConstraintCard = z.infer<typeof ConstraintCardSchema>;

export const WorkspaceTripInfoSchema = z.object({
  id: NonEmptyStringSchema,
  title: NonEmptyStringSchema,
  origin: NonEmptyStringSchema,
  destinationPreference: NonEmptyStringSchema.nullable(),
  expectedMemberCount: PositiveIntSchema,
  startAt: IsoDateTimeWithTzSchema,
  endAt: IsoDateTimeWithTzSchema,
  status: TripStatusSchema,
  isDemo: z.boolean(),
});
export type WorkspaceTripInfo = z.infer<typeof WorkspaceTripInfoSchema>;

/**
 * First-version share invite contract:
 * generated only by organizer, reusable, and no expiration time.
 */
export const ShareInviteLinkSchema = z.object({
  tripId: NonEmptyStringSchema,
  shareToken: NonEmptyStringSchema,
  invitePath: NonEmptyStringSchema,
  createdByMemberId: NonEmptyStringSchema,
  reusable: z.literal(true),
  expiresAt: z.null(),
});
export type ShareInviteLink = z.infer<typeof ShareInviteLinkSchema>;

export const ExpirableShareInviteLinkSchema = z.object({
  tripId: NonEmptyStringSchema,
  shareToken: NonEmptyStringSchema,
  invitePath: NonEmptyStringSchema,
  createdByMemberId: NonEmptyStringSchema,
  reusable: z.literal(true),
  createdAt: IsoDateTimeWithTzSchema,
  expiresAt: IsoDateTimeWithTzSchema,
  revokedAt: IsoDateTimeWithTzSchema.nullable().default(null),
  status: z.enum(["active", "expired", "revoked"]),
});
export type ExpirableShareInviteLink = z.infer<
  typeof ExpirableShareInviteLinkSchema
>;
