import {
  GetWeatherInputSchema,
  QuoteRideInputSchema,
  SearchHotelsInputSchema,
  SearchTransportInputSchema,
  type ToolHandlerMap,
} from "@/ai";

import type { PlanAgentContext } from "./plan-context";

const quotedAt = "2026-12-01T10:00:00+08:00";

export function createMockToolHandlers(
  context: PlanAgentContext,
): ToolHandlerMap {
  const passengerCount = context.members.length;

  const transportOffer = {
    provider: "mock-transport",
    offerId: `mock-rail-${context.tripId}`,
    mode: "rail" as const,
    carrier: "模拟铁路",
    serviceNumber: "G0001",
    originName: context.origin,
    destinationName: context.destination,
    departAt: context.startAt,
    arriveAt: "2026-12-05T16:20:00+08:00",
    durationMinutes: 140,
    transfers: 0,
    price: {
      currency: "CNY" as const,
      baseFareCents: 30000,
      taxesAndFeesCents: 0,
      mandatoryTotalCents: 30000,
      partyTotalCents: 30000 * passengerCount,
    },
    baggage: "免费携带20kg行李",
    refundPolicy: "演示规则：发车前可退改",
    availability: "available" as const,
    updatedAt: quotedAt,
    confidence: "mock" as const,
  };

  return {
    search_transport: async (rawArgs) => {
      const args = SearchTransportInputSchema.parse(rawArgs);
      return {
        offers: [
          {
            ...transportOffer,
            originName: args.origin,
            destinationName: args.destination,
            price: {
              ...transportOffer.price,
              partyTotalCents:
                transportOffer.price.mandatoryTotalCents * args.passengers,
            },
          },
        ],
        sourceKind: "mock_adapter",
      };
    },
    quote_transport: async () => ({
      offer: transportOffer,
      sourceKind: "mock_adapter",
    }),
    search_hotels: async (rawArgs) => {
      SearchHotelsInputSchema.parse(rawArgs);
      return {
        hotels: [
          {
            id: `mock-hotel-${context.tripId}`,
            name: "演示民宿",
            nightlyCents: 35000,
            confidence: "mock" as const,
          },
        ],
        sourceKind: "mock_adapter",
      };
    },
    get_weather: async (rawArgs) => {
      const args = GetWeatherInputSchema.parse(rawArgs);
      return {
        summary: `${args.destination}演示天气：周日可能有小雨`,
        rainRisk: true,
        confidence: "mock" as const,
        sourceKind: "mock_adapter",
      };
    },
    check_attraction: async () => ({
      open: true,
      confidence: "mock" as const,
      sourceKind: "mock_adapter",
    }),
    create_booking_draft: async () => ({
      draftId: `draft-${context.tripId}`,
      userConfirmed: false as const,
    }),
    quote_ride: async (rawArgs) => {
      const args = QuoteRideInputSchema.parse(rawArgs);
      const maxPassengers = args.passengerCount > 4 ? 6 : 4;
      const vehicleType = args.passengerCount > 4 ? "七座商务车" : "普通五座车";

      return {
        quotes: [
          {
            quoteId: `ride-${context.tripId}`,
            provider: "mock-ride",
            vehicleType,
            maxPassengers,
            estimatedPriceCents: args.passengerCount > 4 ? 7200 : 3600,
            currency: "CNY" as const,
            estimatedDurationMinutes: 18,
            pickupEtaMinutes: 6,
            availability: "available" as const,
            cancellationPolicy: "演示取消规则",
            confidence: "mock" as const,
          },
        ],
        sourceKind: "mock_adapter",
      };
    },
    create_ride_order_draft: async (rawArgs) => {
      const args = rawArgs as {
        quoteId: string;
        passengerIds?: string[];
      };
      const passengerIds =
        args.passengerIds ?? context.members.map((member) => member.id);
      const maxPassengers = passengerIds.length > 4 ? 6 : 4;

      return {
        order: {
          orderId: `ride-order-${context.tripId}`,
          quoteId: args.quoteId,
          provider: "mock-ride",
          vehicleType: passengerIds.length > 4 ? "七座商务车" : "普通五座车",
          maxPassengers,
          passengerIds,
          estimatedPriceCents: passengerIds.length > 4 ? 7200 : 3600,
          userConfirmedPriceCents: null,
          finalSettledPriceCents: null,
          status: "draft" as const,
          confidence: "mock" as const,
        },
        sourceKind: "mock_adapter",
      };
    },
  };
}
