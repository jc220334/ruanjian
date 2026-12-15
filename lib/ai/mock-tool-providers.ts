import {
  CheckAttractionInputSchema,
  GetWeatherInputSchema,
  QuoteRideInputSchema,
  SearchHotelsInputSchema,
  SearchTransportInputSchema,
  type ToolHandlerMap,
} from "@/ai";
import {
  fetchBaiduWeather,
  mockRideProvider,
  mockTransportProvider,
  resolveBaiduWeatherDistrictId,
} from "@/lib/providers";

import type { PlanAgentContext } from "./plan-context";
import { isPlaceOpenOnDate } from "./itinerary-planning";

export function createMockToolHandlers(
  context: PlanAgentContext,
  options: { liveWeather?: boolean } = {},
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
      if (options.liveWeather) {
        try {
          const resolution = await resolveBaiduWeatherDistrictId(
            args.destination,
          );
          const districtId = resolution.districtId;
          if (!districtId) {
            throw new Error("目的地没有可用的百度天气行政区编码");
          }
          const weather = await fetchBaiduWeather({ districtId });
          const selected = weather.forecasts.filter(
            (forecast) =>
              forecast.date >= args.startDate &&
              forecast.date <= args.endDate,
          );
          const forecastText = selected
            .map(
              (forecast) =>
                `${forecast.date} ${forecast.dayText ?? ""} ${forecast.lowC}~${forecast.highC}℃`,
            )
            .join("；");
          const rainRisk = selected.some(
            (forecast) =>
              /雨|雪|雷/.test(
                `${forecast.dayText ?? ""}${forecast.nightText ?? ""}`,
              ) ||
              (forecast.precipitationProbability ?? 0) >= 50,
          );
          return {
            summary:
              `${weather.location.name}${weather.now?.text ? `当前${weather.now.text}${weather.now.temperatureC ?? ""}℃` : ""}` +
              `${forecastText ? `；${forecastText}` : "；暂无所选日期预报"}`,
            rainRisk,
            confidence: "estimated" as const,
            sourceKind: "verified_live_api" as const,
          };
        } catch (error) {
          return {
            summary:
              `${args.destination}真实天气暂不可用，已降级为演示天气：周日可能有小雨` +
              `（${error instanceof Error ? error.message : "供应商异常"}）`,
            rainRisk: true,
            confidence: "mock" as const,
            sourceKind: "mock_adapter" as const,
          };
        }
      }
      return {
        summary: `${args.destination}演示天气：周日可能有小雨`,
        rainRisk: true,
        confidence: "mock" as const,
        sourceKind: "mock_adapter",
      };
    },
    check_attraction: async (rawArgs) => {
      const args = CheckAttractionInputSchema.parse(rawArgs);
      const query = args.attractionId.toLocaleLowerCase("zh-CN");
      const place =
        context.selectedPlaces.find(
          (item) =>
            item.id === args.attractionId || item.name === args.attractionId,
        ) ??
        context.selectedPlaces.find((item) => {
          const name = item.name.toLocaleLowerCase("zh-CN");
          return name.includes(query) || query.includes(name);
        });
      const knownOpen = place
        ? isPlaceOpenOnDate(place.openingHours, args.date)
        : null;
      return {
        open: knownOpen ?? true,
        openingHours: place?.openingHours ?? null,
        ticketPriceCents: place?.ticketPriceCents ?? null,
        openingHoursKnown: knownOpen !== null,
        confidence:
          place?.openingHours && knownOpen !== null
            ? ("estimated" as const)
            : ("mock" as const),
        sourceKind: "mock_adapter" as const,
      };
    },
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
