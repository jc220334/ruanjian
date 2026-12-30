import {
  CreateRideOrderDraftInputSchema,
  QuoteRideInputSchema,
  SearchTransportInputSchema,
  type RideOrder,
  type RideQuote,
  type ToolProviderSourceKind,
  type TransportOffer,
} from "@/ai";
import { randomUUID } from "node:crypto";

import { getConfirmationTokenService } from "@/lib/confirmations";
import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import {
  createMcpToolBridge,
  readMcpBridgeConfigFromEnv,
} from "@/lib/mcp";
import { demoMembers } from "@/lib/mock-data/five-person-trip";
import { MockServiceError } from "@/lib/mock-services/errors";
import {
  getRequestMemberId,
  isDemoTrip,
} from "@/lib/mock-services/store";
import {
  mockRideProvider,
  mockTransportProvider,
  quoteRideWithBaiduEstimate,
  resolveRideProviderMode,
  RideProviderError,
  searchTransportWithBaiduEstimate,
} from "@/lib/providers";

type TravelMember = {
  id: string;
  role: "organizer" | "member";
};

type TravelContext = {
  isDemo: boolean;
  tripId: string;
  destination?: string;
  actor: TravelMember;
  members: TravelMember[];
};

type TravelOptionsScopeState = {
  quoteTripMap: Map<string, string>;
  orderTripMap: Map<string, string>;
};

const ORDER_CACHE_TTL_MS = 7 * 24 * 60 * 60_000;
const QUOTE_FALLBACK_TTL_MS = 5 * 60_000;

const globalTravelScope = globalThis as typeof globalThis & {
  __weekendTravelOptionsScope?: TravelOptionsScopeState;
};

function getScopeState(): TravelOptionsScopeState {
  if (!globalTravelScope.__weekendTravelOptionsScope) {
    globalTravelScope.__weekendTravelOptionsScope = {
      quoteTripMap: new Map(),
      orderTripMap: new Map(),
    };
  }
  return globalTravelScope.__weekendTravelOptionsScope;
}

function rideQuoteCacheKey(tripId: string, quoteId: string): string {
  return `ride-quote:${tripId}:${quoteId}`;
}

function rideOrderCacheKey(tripId: string, orderId: string): string {
  return `ride-order:${tripId}:${orderId}`;
}

async function resolveTravelContext(
  request: Request,
  tripId: string,
): Promise<TravelContext> {
  if (isDemoTrip(tripId)) {
    const memberId = getRequestMemberId(request);
    const member = demoMembers.find((item) => item.id === memberId);
    if (!member) {
      throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
    }
    return {
      isDemo: true,
      tripId,
      destination: "青岛",
      actor: {
        id: member.id,
        role: member.role === "organizer" ? "organizer" : "member",
      },
      members: demoMembers.map((item) => ({
        id: item.id,
        role: item.role === "organizer" ? "organizer" : "member",
      })),
    };
  }

  if (isDatabaseMode()) {
    const context = await getActiveMemberContext(request, tripId);
    const [dbMembers, dbTrip] = await Promise.all([
      prisma.member.findMany({
        where: { tripId },
        orderBy: { createdAt: "asc" },
        select: { id: true, role: true },
      }),
      prisma.trip.findUnique({
        where: { id: tripId },
        select: { destination: true, destinationPreference: true },
      }),
    ]);
    return {
      isDemo: false,
      tripId,
      destination:
        dbTrip?.destination ?? dbTrip?.destinationPreference ?? undefined,
      actor: {
        id: context.member.id,
        role: context.member.role === "organizer" ? "organizer" : "member",
      },
      members: dbMembers.map((item) => ({
        id: item.id,
        role: item.role === "organizer" ? "organizer" : "member",
      })),
    };
  }

  throw new MockServiceError(
    404,
    "TRIP_NOT_FOUND",
    "第一版交通与打车接口仅支持演示旅行",
    "tripId",
  );
}

async function saveTripQuote(
  ctx: TravelContext,
  quote: RideQuote,
): Promise<void> {
  if (!quote.quoteId) return;
  getScopeState().quoteTripMap.set(quote.quoteId, ctx.tripId);
  if (ctx.isDemo) return;

  const key = rideQuoteCacheKey(ctx.tripId, quote.quoteId);
  const fetchedAt = new Date();
  const parsedExpires = quote.quoteExpiresAt
    ? Date.parse(quote.quoteExpiresAt)
    : Number.NaN;
  const expiresAt = new Date(
    Number.isFinite(parsedExpires)
      ? parsedExpires
      : fetchedAt.getTime() + QUOTE_FALLBACK_TTL_MS,
  );
  await prisma.mapCacheEntry.upsert({
    where: { key },
    create: {
      key,
      kind: "ride_quote",
      valueJson: JSON.stringify(quote),
      fetchedAt,
      expiresAt,
      staleUntil: expiresAt,
    },
    update: {
      kind: "ride_quote",
      valueJson: JSON.stringify(quote),
      fetchedAt,
      expiresAt,
      staleUntil: expiresAt,
    },
  });
}

async function loadTripQuote(
  ctx: TravelContext,
  quoteId: string,
): Promise<RideQuote | null> {
  const mappedTripId = getScopeState().quoteTripMap.get(quoteId);
  if (mappedTripId && mappedTripId !== ctx.tripId) {
    return null;
  }

  if (!ctx.isDemo) {
    const key = rideQuoteCacheKey(ctx.tripId, quoteId);
    const cached = await prisma.mapCacheEntry.findUnique({
      where: { key },
    });
    if (cached) {
      try {
        return JSON.parse(cached.valueJson) as RideQuote;
      } catch {
        await prisma.mapCacheEntry.delete({ where: { key } });
        return null;
      }
    }
    return null;
  }

  if (!mappedTripId) {
    return null;
  }
  return mockRideProvider.getQuote(quoteId);
}

async function saveTripOrder(
  ctx: TravelContext,
  order: RideOrder,
): Promise<void> {
  getScopeState().orderTripMap.set(order.orderId, ctx.tripId);
  if (ctx.isDemo) return;

  const key = rideOrderCacheKey(ctx.tripId, order.orderId);
  const fetchedAt = new Date();
  const expiresAt = new Date(fetchedAt.getTime() + ORDER_CACHE_TTL_MS);
  await prisma.mapCacheEntry.upsert({
    where: { key },
    create: {
      key,
      kind: "ride_order",
      valueJson: JSON.stringify(order),
      fetchedAt,
      expiresAt,
      staleUntil: expiresAt,
    },
    update: {
      kind: "ride_order",
      valueJson: JSON.stringify(order),
      fetchedAt,
      expiresAt,
      staleUntil: expiresAt,
    },
  });
}

async function loadTripOrder(
  ctx: TravelContext,
  orderId: string,
): Promise<RideOrder | null> {
  const mappedTripId = getScopeState().orderTripMap.get(orderId);
  if (mappedTripId && mappedTripId !== ctx.tripId) {
    return null;
  }

  if (!ctx.isDemo) {
    const key = rideOrderCacheKey(ctx.tripId, orderId);
    const cached = await prisma.mapCacheEntry.findUnique({
      where: { key },
    });
    if (cached && cached.expiresAt.getTime() > Date.now()) {
      try {
        return JSON.parse(cached.valueJson) as RideOrder;
      } catch {
        await prisma.mapCacheEntry.delete({ where: { key } });
        return null;
      }
    }
    return null;
  }

  if (!mappedTripId) {
    return null;
  }
  return mockRideProvider.getOrder(orderId);
}

function requireRideProvider() {
  const mode = resolveRideProviderMode();
  if (mode !== "mock" && mode !== "auto" && mode !== "baidu_estimate") {
    throw new MockServiceError(
      503,
      "RIDE_PROVIDER_NOT_CONFIGURED",
      `打车Provider模式${mode}尚未完成真实接口配置`,
    );
  }
  return { mode, provider: mockRideProvider };
}

export async function searchTransportOptions(params: {
  request: Request;
  tripId: string;
  body: unknown;
}) {
  const ctx = await resolveTravelContext(params.request, params.tripId);
  const parsed = SearchTransportInputSchema.safeParse(params.body);
  if (!parsed.success) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "交通查询参数不合法",
      parsed.error.issues[0]?.path.join("."),
    );
  }
  const input = parsed.data;
  const mcpConfig = readMcpBridgeConfigFromEnv();
  if (mcpConfig.enabled) {
    const mcpBridge = createMcpToolBridge({ config: mcpConfig });
    try {
      const mcpResult = await mcpBridge.tryExecuteCapability<{
        offers: TransportOffer[];
        sourceKind: ToolProviderSourceKind;
        mcpServerId?: string;
      }>({
        capability: "search_transport",
        args: input,
      });
      if (mcpResult.handled) {
        return {
          tripId: params.tripId,
          isDemo: ctx.isDemo,
          provider: mcpResult.output.mcpServerId
            ? `mcp:${mcpResult.output.mcpServerId}`
            : "mcp-bridge",
          sourceKind: mcpResult.output.sourceKind,
          offers: mcpResult.output.offers,
        };
      }
    } finally {
      await mcpBridge.close();
    }
  }
  const transportMode = (process.env.TRANSPORT_PROVIDER_MODE ?? "auto")
    .trim()
    .toLowerCase();
  if (
    !ctx.isDemo &&
    transportMode !== "mock" &&
    process.env.MAP_API_KEY?.trim() &&
    process.env.VITEST !== "true"
  ) {
    const estimated = await searchTransportWithBaiduEstimate(input);
    if (estimated) {
      return {
        tripId: params.tripId,
        isDemo: ctx.isDemo,
        provider: "baidu-transport-estimate",
        sourceKind: estimated.sourceKind,
        offers: estimated.offers,
      };
    }
  }
  const result = await mockTransportProvider.search(input);
  return {
    tripId: params.tripId,
    isDemo: ctx.isDemo,
    provider: mockTransportProvider.name,
    sourceKind: result.sourceKind,
    offers: result.offers,
  };
}

export async function quoteRideOptions(params: {
  request: Request;
  tripId: string;
  body: unknown;
}) {
  const ctx = await resolveTravelContext(params.request, params.tripId);
  const parsed = QuoteRideInputSchema.safeParse(params.body);
  if (!parsed.success) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "打车查询参数不合法",
      parsed.error.issues[0]?.path.join("."),
    );
  }
  const input = parsed.data;
  let result: {
    quotes: RideQuote[];
    excludedOptions: Array<{ vehicleType: string; reason: string }>;
    sourceKind: ToolProviderSourceKind;
  } | null = null;
  let providerName = mockRideProvider.name;
  let providerForLinks: typeof mockRideProvider | null = null;

  const mcpConfig = readMcpBridgeConfigFromEnv();
  if (mcpConfig.enabled) {
    const mcpBridge = createMcpToolBridge({ config: mcpConfig });
    try {
      const mcpResult = await mcpBridge.tryExecuteCapability<{
        quotes: RideQuote[];
        excludedOptions: Array<{ vehicleType: string; reason: string }>;
        sourceKind: ToolProviderSourceKind;
        mcpServerId?: string;
      }>({
        capability: "quote_ride",
        args: input,
      });
      if (mcpResult.handled) {
        result = mcpResult.output;
        providerName = mcpResult.output.mcpServerId
          ? `mcp:${mcpResult.output.mcpServerId}`
          : "mcp-bridge";
      }
    } finally {
      await mcpBridge.close();
    }
  }

  if (!result) {
    const { mode, provider } = requireRideProvider();
    providerForLinks = provider;
    const shouldTryBaidu =
      mode === "baidu_estimate" ||
      (mode === "auto" &&
        Boolean(process.env.MAP_API_KEY?.trim()) &&
        process.env.VITEST !== "true");
    if (shouldTryBaidu) {
      const estimated = await quoteRideWithBaiduEstimate(input, {
        city: ctx.destination,
      });
      if (estimated) {
        result = estimated;
        providerName = "baidu-ride-estimate";
      }
    }
    if (!result) {
      providerName = provider.name;
      result = await provider.quote(input);
    }
  }
  await Promise.all(
    result.quotes.map((quote) => saveTripQuote(ctx, quote)),
  );
  const passengerIds =
    !ctx.isDemo && ctx.members.length >= input.passengerCount
      ? ctx.members.slice(0, input.passengerCount).map((member) => member.id)
      : Array.from(
          { length: input.passengerCount },
          (_, index) => `passenger-${index + 1}`,
        );
  const twoCarSibling = result.quotes.find(
    (q) => q.vehicleType === "两辆标准轿车组合",
  );
  const sedanSibling = result.quotes.find(
    (q) => q.vehicleType === "普通五座车",
  );
  const derivedSingleCarCents = sedanSibling
    ? sedanSibling.estimatedPriceCents
    : twoCarSibling
      ? Math.round(twoCarSibling.estimatedPriceCents / 2)
      : 3600;
  const optionDetails = result.quotes.map((quote) => {
    const halfTwoCar = Math.round(quote.estimatedPriceCents / 2);
    const mixedCarCents = Math.min(
      quote.estimatedPriceCents,
      derivedSingleCarCents,
    );
    const assignments =
      quote.vehicleType === "七座商务车"
        ? [
            {
              label: "七座车",
              vehicleType: quote.vehicleType,
              maxPassengers: quote.maxPassengers,
              passengerIds,
              estimatedPriceCents: quote.estimatedPriceCents,
            },
          ]
        : quote.vehicleType === "两辆标准轿车组合"
          ? [
              {
                label: "车辆1",
                vehicleType: "标准轿车",
                maxPassengers: 4,
                passengerIds: passengerIds.slice(0, 4),
                estimatedPriceCents: halfTwoCar,
              },
              {
                label: "车辆2",
                vehicleType: "标准轿车",
                maxPassengers: 4,
                passengerIds: passengerIds.slice(4, 8),
                estimatedPriceCents: quote.estimatedPriceCents - halfTwoCar,
              },
            ]
          : quote.vehicleType === "部分打车+公共交通"
            ? [
                {
                  label: "打车车辆",
                  vehicleType: "标准轿车",
                  maxPassengers: 4,
                  passengerIds: passengerIds.slice(0, 4),
                  estimatedPriceCents: mixedCarCents,
                },
                {
                  label: "公共交通",
                  vehicleType: "公交或地铁",
                  maxPassengers: Math.max(
                    1,
                    input.passengerCount - 4,
                  ),
                  passengerIds: passengerIds.slice(4),
                  estimatedPriceCents: Math.max(
                    0,
                    quote.estimatedPriceCents - mixedCarCents,
                  ),
                },
              ]
          : quote.vehicleType === "普通五座车"
            ? [
                {
                  label: "普通五座车",
                  vehicleType: quote.vehicleType,
                  maxPassengers: quote.maxPassengers,
                  passengerIds,
                  estimatedPriceCents: quote.estimatedPriceCents,
                },
              ]
            : [];

    return {
      quoteId: quote.quoteId,
      vehicleType: quote.vehicleType,
      maxPassengers: quote.maxPassengers,
      totalEstimatedPriceCents: quote.estimatedPriceCents,
      perPersonEstimatedCents: Math.ceil(
        quote.estimatedPriceCents / input.passengerCount,
      ),
      assignments,
    };
  });

  return {
    tripId: params.tripId,
    isDemo: ctx.isDemo,
    provider: providerName,
    sourceKind: result.sourceKind,
    quotes: result.quotes,
    optionDetails,
    excludedOptions: result.excludedOptions,
    bookingLinks: result.quotes.map((quote) => ({
      quoteId: quote.quoteId,
      url:
        !providerForLinks ||
        quote.provider === "mock-public-transit" ||
        quote.provider === "baidu-public-transit" ||
        quote.vehicleType === "公共交通组合"
          ? null
          : quote.quoteId
            ? providerForLinks.getBookingUrl(quote.quoteId)
            : null,
    })),
    alternatives: [
      {
        type: "adjust_plan",
        title: "调整集合地点或集合时间",
        reason:
          "如果当前车型不足或费用过高，可改到交通更方便的地点或错峰集合。",
      },
    ],
  };
}

export async function createRideOrderDraft(params: {
  request: Request;
  tripId: string;
  body: unknown;
}) {
  const ctx = await resolveTravelContext(params.request, params.tripId);
  const parsed = CreateRideOrderDraftInputSchema.safeParse(params.body);
  if (!parsed.success) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "打车草稿参数不合法",
      parsed.error.issues[0]?.path.join("."),
    );
  }
  const input = parsed.data;
  const { provider } = requireRideProvider();
  const passengerIds =
    input.passengerIds ?? ctx.members.map((item) => item.id);
  const uniquePassengerIds = Array.from(new Set(passengerIds));
  const knownMemberIds = new Set(ctx.members.map((item) => item.id));
  if (
    uniquePassengerIds.length !== passengerIds.length ||
    uniquePassengerIds.some((memberId) => !knownMemberIds.has(memberId))
  ) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      "乘车成员必须属于当前旅行且不能重复",
      "passengerIds",
    );
  }
  if (
    ctx.actor.role !== "organizer" &&
    !uniquePassengerIds.includes(ctx.actor.id)
  ) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "普通成员叫车时必须包含本人",
      "passengerIds",
    );
  }
  const tripQuote = await loadTripQuote(ctx, input.quoteId);
  if (!tripQuote) {
    throw new MockServiceError(
      404,
      "RIDE_QUOTE_NOT_FOUND",
      "打车报价不存在或已过期",
      "quoteId",
    );
  }
  if (uniquePassengerIds.length > tripQuote.maxPassengers) {
    throw new MockServiceError(
      400,
      "RIDE_CAPACITY_EXCEEDED",
      `乘客人数${uniquePassengerIds.length}超过车辆容量${tripQuote.maxPassengers}`,
    );
  }

  let order: RideOrder;
  const providerHasQuote = await provider.getQuote(input.quoteId);
  if (providerHasQuote) {
    try {
      order = await provider.createOrderDraft({
        tripId: params.tripId,
        quoteId: input.quoteId,
        passengerIds: uniquePassengerIds,
      });
    } catch (error) {
      if (
        error instanceof RideProviderError &&
        error.code === "QUOTE_NOT_FOUND"
      ) {
        throw new MockServiceError(
          404,
          "RIDE_QUOTE_NOT_FOUND",
          error.message,
          "quoteId",
        );
      }
      if (
        error instanceof RideProviderError &&
        error.code === "CAPACITY_EXCEEDED"
      ) {
        throw new MockServiceError(
          400,
          "RIDE_CAPACITY_EXCEEDED",
          error.message,
        );
      }
      throw new MockServiceError(
        400,
        "RIDE_ORDER_INVALID",
        error instanceof Error ? error.message : "打车订单参数不合法",
      );
    }
  } else {
    order = {
      orderId: `ride-order-${randomUUID()}`,
      quoteId: input.quoteId,
      provider: tripQuote.provider,
      vehicleType: tripQuote.vehicleType,
      maxPassengers: tripQuote.maxPassengers,
      passengerIds: uniquePassengerIds,
      estimatedPriceCents: tripQuote.estimatedPriceCents,
      userConfirmedPriceCents: null,
      finalSettledPriceCents: null,
      status: "draft",
      confidence: tripQuote.confidence,
    };
  }
  await saveTripOrder(ctx, order);

  const confirmationToken =
    getConfirmationTokenService().issueConfirmationToken({
      tripId: params.tripId,
      actorMemberId: ctx.actor.id,
      action: "confirm_ride_order",
      draftId: order.orderId,
      confirmedPriceCents: order.estimatedPriceCents,
    });

  return {
    tripId: params.tripId,
    isDemo: ctx.isDemo,
    provider: provider.name,
    order,
    confirmationToken,
    dispatchPerformed: false,
  };
}

export async function confirmRideOrder(params: {
  request: Request;
  tripId: string;
  body: unknown;
}) {
  const ctx = await resolveTravelContext(params.request, params.tripId);
  const { provider } = requireRideProvider();

  if (
    !params.body ||
    typeof params.body !== "object" ||
    !("draftId" in params.body) ||
    !("userConfirmationToken" in params.body) ||
    !("confirmedPriceCents" in params.body)
  ) {
    throw new MockServiceError(400, "INVALID_REQUEST", "叫车确认参数不完整");
  }

  const body = params.body as {
    draftId: string;
    userConfirmationToken: string;
    confirmedPriceCents: number;
  };
  const verification =
    getConfirmationTokenService().verifyConfirmationToken({
      token: body.userConfirmationToken,
      expectedTripId: params.tripId,
      expectedActorMemberId: ctx.actor.id,
      expectedAction: "confirm_ride_order",
      expectedDraftId: body.draftId,
      expectedPriceCents: body.confirmedPriceCents,
    });

  if (!verification.valid) {
    throw new MockServiceError(
      409,
      verification.code,
      verification.reason,
    );
  }

  const existingOrder = await loadTripOrder(ctx, body.draftId);
  if (!existingOrder) {
    throw new MockServiceError(404, "RIDE_ORDER_NOT_FOUND", "找不到打车草稿");
  }
  const quote = await loadTripQuote(ctx, existingOrder.quoteId);
  if (!quote) {
    throw new MockServiceError(
      409,
      "RIDE_QUOTE_EXPIRED",
      "打车报价已失效，请重新查询",
    );
  }
  if (
    quote.quoteExpiresAt &&
    Date.parse(quote.quoteExpiresAt) <= Date.now()
  ) {
    throw new MockServiceError(
      409,
      "RIDE_QUOTE_EXPIRED",
      "打车报价已过期，请重新确认价格",
    );
  }
  if (
    quote.estimatedPriceCents !== body.confirmedPriceCents ||
    existingOrder.estimatedPriceCents !== body.confirmedPriceCents
  ) {
    throw new MockServiceError(
      409,
      "RIDE_PRICE_CHANGED",
      "打车价格已变化，请重新确认",
      "confirmedPriceCents",
    );
  }
  const providerOrder = await provider.confirmOrder(
    body.draftId,
    body.confirmedPriceCents,
  );
  const order: RideOrder = providerOrder ?? {
    ...existingOrder,
    userConfirmedPriceCents: body.confirmedPriceCents,
    status: "matching",
    confirmedAt: new Date().toISOString(),
  };
  await saveTripOrder(ctx, order);

  return {
    tripId: params.tripId,
    isDemo: ctx.isDemo,
    provider: order.provider,
    order,
    confirmationAccepted: true,
    dispatchPerformed: false,
    message: ctx.isDemo
      ? "演示模式已校验用户确认，但未向真实打车平台派车。"
      : order.provider.startsWith("baidu-")
        ? "已校验用户确认并保存基于百度路网估价的打车记录，当前未向真实打车平台派车，请唤起地图或叫车平台下单。"
        : "已校验用户确认并保存模拟叫车状态，当前未向真实打车平台派车。",
    requestId: `ride-confirm-${randomUUID()}`,
  };
}

export async function getRideOrder(params: {
  request: Request;
  tripId: string;
  orderId: string;
}) {
  const ctx = await resolveTravelContext(params.request, params.tripId);
  requireRideProvider();
  const order = await loadTripOrder(ctx, params.orderId);
  if (!order) {
    throw new MockServiceError(404, "RIDE_ORDER_NOT_FOUND", "找不到打车订单");
  }
  return {
    tripId: params.tripId,
    isDemo: ctx.isDemo,
    provider: order.provider,
    order,
  };
}
