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

  return {
    tripId: params.tripId,
    isDemo: true,
    provider: provider.name,
    sourceKind: result.sourceKind,
    quotes: result.quotes,
    excludedOptions: result.excludedOptions,
    bookingLinks: result.quotes.map((quote) => ({
      quoteId: quote.quoteId,
      url: quote.quoteId ? provider.getBookingUrl(quote.quoteId) : null,
    })),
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
  const order = await provider.createOrderDraft({
    tripId: params.tripId,
    quoteId: input.quoteId,
    passengerIds,
  });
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

  const order = await provider.getOrder(body.draftId);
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
