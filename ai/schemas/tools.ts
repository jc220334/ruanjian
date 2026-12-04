import { z } from "zod";

import {
  CentsSchema,
  DataConfidenceSchema,
  IsoDateTimeWithTzSchema,
  NonEmptyStringSchema,
  PositiveIntSchema,
} from "./common";

/**
 * Tools registered for autonomous AI read-only queries and draft generation
 * per README Sec 10.2.
 */
export const aiCallableToolNames = [
  "search_transport",
  "quote_transport",
  "search_hotels",
  "get_weather",
  "check_attraction",
  "create_booking_draft",
  "quote_ride",
  "create_ride_order_draft",
] as const;

export type AiCallableToolName = (typeof aiCallableToolNames)[number];

/**
 * Side-effect actions prohibited from AI function calling.
 * These actions may only be triggered by explicit frontend user confirmation.
 */
export const humanConfirmationOnlyActionNames = [
  "confirm_ride_order",
  "cancel_ride_order",
  "confirm_booking_payment",
  "cancel_booking",
  "refund_order",
  "share_sensitive_profile",
  "broadcast_member_notification",
] as const;

export type HumanConfirmationOnlyActionName =
  (typeof humanConfirmationOnlyActionNames)[number];

export const SearchTransportInputSchema = z.object({
  origin: NonEmptyStringSchema,
  destination: NonEmptyStringSchema,
  departDate: NonEmptyStringSchema,
  returnDate: NonEmptyStringSchema.optional(),
  passengers: PositiveIntSchema,
  mode: z.enum(["rail", "flight", "drive", "all"]).default("all"),
});
export type SearchTransportInput = z.infer<typeof SearchTransportInputSchema>;

export const QuoteTransportInputSchema = z.object({
  offerId: NonEmptyStringSchema,
});
export type QuoteTransportInput = z.infer<typeof QuoteTransportInputSchema>;

export const SearchHotelsInputSchema = z.object({
  destination: NonEmptyStringSchema,
  checkIn: NonEmptyStringSchema,
  checkOut: NonEmptyStringSchema,
  guests: PositiveIntSchema,
  maxPriceCents: CentsSchema.optional(),
});
export type SearchHotelsInput = z.infer<typeof SearchHotelsInputSchema>;

export const GetWeatherInputSchema = z.object({
  destination: NonEmptyStringSchema,
  startDate: NonEmptyStringSchema,
  endDate: NonEmptyStringSchema,
});
export type GetWeatherInput = z.infer<typeof GetWeatherInputSchema>;

export const CheckAttractionInputSchema = z.object({
  attractionId: NonEmptyStringSchema,
  date: NonEmptyStringSchema,
  visitors: PositiveIntSchema,
});
export type CheckAttractionInput = z.infer<typeof CheckAttractionInputSchema>;

export const CreateBookingDraftInputSchema = z.object({
  offerId: NonEmptyStringSchema,
  passengers: z.array(NonEmptyStringSchema).min(1),
  userConfirmed: z.literal(false),
});
export type CreateBookingDraftInput = z.infer<
  typeof CreateBookingDraftInputSchema
>;

export const QuoteRideInputSchema = z.object({
  origin: NonEmptyStringSchema,
  destination: NonEmptyStringSchema,
  passengerCount: PositiveIntSchema,
  departAt: IsoDateTimeWithTzSchema.optional(),
});
export type QuoteRideInput = z.infer<typeof QuoteRideInputSchema>;

export const CreateRideOrderDraftInputSchema = z
  .object({
    quoteId: NonEmptyStringSchema,
    passengerIds: z.array(NonEmptyStringSchema).min(1),
    userConfirmed: z.literal(false).default(false),
  })
  .superRefine((value, ctx) => {
    if (new Set(value.passengerIds).size !== value.passengerIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["passengerIds"],
        message: "乘车成员 passengerIds 不允许重复",
      });
    }
  });
export type CreateRideOrderDraftInput = z.infer<
  typeof CreateRideOrderDraftInputSchema
>;

export const ConfirmRideOrderInputSchema = z.object({
  draftId: NonEmptyStringSchema,
  userConfirmationToken: NonEmptyStringSchema,
  confirmedPriceCents: CentsSchema,
});
export type ConfirmRideOrderInput = z.infer<typeof ConfirmRideOrderInputSchema>;

export const CancelRideOrderInputSchema = z.object({
  orderId: NonEmptyStringSchema,
  reason: NonEmptyStringSchema,
  userConfirmationToken: NonEmptyStringSchema,
});
export type CancelRideOrderInput = z.infer<typeof CancelRideOrderInputSchema>;

export const ToolQuoteAttributionSchema = z.object({
  confidence: DataConfidenceSchema,
  quotedAt: IsoDateTimeWithTzSchema,
  provider: NonEmptyStringSchema,
  quoteExpiresAt: IsoDateTimeWithTzSchema.optional(),
});
export type ToolQuoteAttribution = z.infer<typeof ToolQuoteAttributionSchema>;

export function validateToolQuoteAttribution(
  input: unknown,
): ToolQuoteAttribution {
  return ToolQuoteAttributionSchema.parse(input);
}

export const AI_TOOL_INPUT_SCHEMAS = {
  search_transport: SearchTransportInputSchema,
  quote_transport: QuoteTransportInputSchema,
  search_hotels: SearchHotelsInputSchema,
  get_weather: GetWeatherInputSchema,
  check_attraction: CheckAttractionInputSchema,
  create_booking_draft: CreateBookingDraftInputSchema,
  quote_ride: QuoteRideInputSchema,
  create_ride_order_draft: CreateRideOrderDraftInputSchema,
} as const;
