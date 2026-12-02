import {
  GetWeatherInputSchema,
  QuoteRideInputSchema,
  SearchHotelsInputSchema,
  SearchTransportInputSchema,
  type ToolHandlerMap,
} from "@/ai";
import {
  mockRideProvider,
  mockTransportProvider,
} from "@/lib/providers";

import type { PlanAgentContext } from "./plan-context";

export function createMockToolHandlers(
  context: PlanAgentContext,
): ToolHandlerMap {
  return {
    search_transport: async (rawArgs) => {
      const args = SearchTransportInputSchema.parse(rawArgs);
      return mockTransportProvider.search(args);
    },
    quote_transport: async (rawArgs) => {
      const args = rawArgs as { offerId: string };
      const offer = await mockTransportProvider.quote(args.offerId);
      if (!offer) {
        throw new Error("交通报价不存在或已过期");
      }
      return {
        offer,
        sourceKind: "mock_adapter" as const,
      };
    },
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
      return mockRideProvider.quote(args);
    },
    create_ride_order_draft: async (rawArgs) => {
      const args = rawArgs as {
        quoteId: string;
        passengerIds?: string[];
      };
      const passengerIds =
        args.passengerIds ?? context.members.map((member) => member.id);
      const order = await mockRideProvider.createOrderDraft({
        tripId: context.tripId,
        quoteId: args.quoteId,
        passengerIds,
      });
      return {
        order,
        sourceKind: "mock_adapter",
      };
    },
  };
}
