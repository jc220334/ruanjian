import {
  CreateRideOrderDraftInputSchema,
  QuoteRideInputSchema,
  SearchTransportInputSchema,
} from "@/ai";
import { randomUUID } from "node:crypto";

import { getConfirmationTokenService } from "@/lib/confirmations";
import { demoMembers } from "@/lib/mock-data/five-person-trip";
import { MockServiceError } from "@/lib/mock-services/errors";
import {
  getRequestMemberId,
  isDemoTrip,
} from "@/lib/mock-services/store";
import {
  mockRideProvider,
  mockTransportProvider,
  RideProviderError,
} from "@/lib/providers";

function requireMockTrip(tripId: string) {
  if (!isDemoTrip(tripId)) {
    throw new MockServiceError(
      404,
      "TRIP_NOT_FOUND",
      "第一版交通与打车接口仅支持演示旅行",
      "tripId",
    );
  }
}

function requireMockMember(request: Request) {
  const memberId = getRequestMemberId(request);
  const member = demoMembers.find((item) => item.id === memberId);
  if (!member) {
    throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
  }
  return member;
}

function requireMockRideProvider() {
  const mode = process.env.RIDE_PROVIDER_MODE ?? "mock";
  if (mode !== "mock") {
    throw new MockServiceError(
      503,
      "RIDE_PROVIDER_NOT_CONFIGURED",
      `打车Provider模式${mode}尚未完成真实接口配置`,
    );
  }
  return mockRideProvider;
}

export async function searchTransportOptions(params: {
  request: Request;
  tripId: string;
  body: unknown;
}) {
  requireMockTrip(params.tripId);
  requireMockMember(params.request);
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
  const result = await mockTransportProvider.search(input);
  return {
    tripId: params.tripId,
    isDemo: true,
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
  requireMockTrip(params.tripId);
  requireMockMember(params.request);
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
  const provider = requireMockRideProvider();
  const result = await provider.quote(input);
  const passengerIds = Array.from(
    { length: input.passengerCount },
    (_, index) => `passenger-${index + 1}`,
  );
  const optionDetails = result.quotes.map((quote) => {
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
                estimatedPriceCents: 4000,
              },
              {
                label: "车辆2",
                vehicleType: "标准轿车",
                maxPassengers: 4,
                passengerIds: passengerIds.slice(4, 8),
                estimatedPriceCents: 4000,
              },
            ]
          : quote.vehicleType === "部分打车+公共交通"
            ? [
                {
                  label: "打车车辆",
                  vehicleType: "标准轿车",
                  maxPassengers: 4,
                  passengerIds: passengerIds.slice(0, 4),
                  estimatedPriceCents: 3600,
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
                    quote.estimatedPriceCents - 3600,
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
    isDemo: true,
    provider: provider.name,
    sourceKind: result.sourceKind,
    quotes: result.quotes,
    optionDetails,
    excludedOptions: result.excludedOptions,
    bookingLinks: result.quotes.map((quote) => ({
      quoteId: quote.quoteId,
      url:
        quote.provider === "mock-public-transit" ||
        quote.vehicleType === "公共交通组合"
          ? null
          : quote.quoteId
            ? provider.getBookingUrl(quote.quoteId)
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
  requireMockTrip(params.tripId);
  const member = requireMockMember(params.request);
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
  const provider = requireMockRideProvider();
  const passengerIds =
    input.passengerIds ?? demoMembers.map((item) => item.id);
  const uniquePassengerIds = Array.from(new Set(passengerIds));
  const knownMemberIds = new Set(demoMembers.map((item) => item.id));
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
    member.role !== "organizer" &&
    !uniquePassengerIds.includes(member.id)
  ) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "普通成员叫车时必须包含本人",
      "passengerIds",
    );
  }
  let order;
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
  const confirmationToken =
    getConfirmationTokenService().issueConfirmationToken({
      tripId: params.tripId,
      actorMemberId: member.id,
      action: "confirm_ride_order",
      draftId: order.orderId,
      confirmedPriceCents: order.estimatedPriceCents,
    });

  return {
    tripId: params.tripId,
    isDemo: true,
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
  requireMockTrip(params.tripId);
  const member = requireMockMember(params.request);
  const provider = requireMockRideProvider();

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
      expectedActorMemberId: member.id,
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

  const existingOrder = await provider.getOrder(body.draftId);
  if (!existingOrder) {
    throw new MockServiceError(404, "RIDE_ORDER_NOT_FOUND", "找不到打车草稿");
  }
  const quote = await provider.getQuote(existingOrder.quoteId);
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
  const order = await provider.confirmOrder(
    body.draftId,
    body.confirmedPriceCents,
  );
  if (!order) {
    throw new MockServiceError(404, "RIDE_ORDER_NOT_FOUND", "找不到打车草稿");
  }

  return {
    tripId: params.tripId,
    isDemo: true,
    provider: provider.name,
    order,
    confirmationAccepted: true,
    dispatchPerformed: false,
    message: "演示模式已校验用户确认，但未向真实打车平台派车。",
    requestId: `ride-confirm-${randomUUID()}`,
  };
}

export async function getRideOrder(params: {
  request: Request;
  tripId: string;
  orderId: string;
}) {
  requireMockTrip(params.tripId);
  requireMockMember(params.request);
  const provider = requireMockRideProvider();
  const order = await provider.getOrder(params.orderId);
  if (!order) {
    throw new MockServiceError(404, "RIDE_ORDER_NOT_FOUND", "找不到打车订单");
  }
  return {
    tripId: params.tripId,
    isDemo: true,
    provider: provider.name,
    order,
  };
}
