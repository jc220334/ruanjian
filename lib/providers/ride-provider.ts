import { randomUUID } from "node:crypto";

import type {
  QuoteRideInput,
  RideOrder,
  RideQuote,
} from "@/ai";

export type RideProviderResult = {
  quotes: RideQuote[];
  excludedOptions: Array<{
    vehicleType: string;
    reason: string;
  }>;
  sourceKind: "verified_live_api" | "mock_adapter";
};

export type RideOrderDraftRequest = {
  tripId: string;
  quoteId: string;
  passengerIds: string[];
};

export interface RideProvider {
  readonly name: string;
  quote(input: QuoteRideInput): Promise<RideProviderResult>;
  createOrderDraft(request: RideOrderDraftRequest): Promise<RideOrder>;
  confirmOrder(
    orderId: string,
    confirmedPriceCents: number,
  ): Promise<RideOrder | null>;
  getOrder(orderId: string): Promise<RideOrder | null>;
  getBookingUrl(quoteId: string): string | null;
}

type MockRideState = {
  quotes: Map<string, RideQuote>;
  orders: Map<string, RideOrder>;
};

const globalRide = globalThis as typeof globalThis & {
  __mockRideProviderState?: MockRideState;
};

function getState(): MockRideState {
  if (!globalRide.__mockRideProviderState) {
    globalRide.__mockRideProviderState = {
      quotes: new Map(),
      orders: new Map(),
    };
  }
  return globalRide.__mockRideProviderState;
}

export const mockRideProvider: RideProvider = {
  name: "mock-ride",
  async quote(input) {
    const quotes: RideQuote[] = [];
    const excludedOptions: RideProviderResult["excludedOptions"] = [];

    if (input.passengerCount <= 4) {
      quotes.push({
        quoteId: `ride-${randomUUID()}`,
        provider: "mock-ride",
        vehicleType: "普通五座车",
        maxPassengers: 4,
        estimatedPriceCents: 3600,
        currency: "CNY",
        estimatedDurationMinutes: 15,
        pickupEtaMinutes: 5,
        availability: "available",
        cancellationPolicy: "Mock：派车前可免费取消",
        confidence: "mock",
      });
    } else {
      excludedOptions.push({
        vehicleType: "普通五座车",
        reason: `核载最多4名乘客，不能安排${input.passengerCount}名乘客`,
      });
    }

    if (input.passengerCount <= 6) {
      quotes.push({
        quoteId: `ride-${randomUUID()}`,
        provider: "mock-ride",
        vehicleType: "七座商务车",
        maxPassengers: 6,
        estimatedPriceCents: input.passengerCount > 4 ? 7200 : 6800,
        currency: "CNY",
        estimatedDurationMinutes: input.passengerCount > 4 ? 18 : 17,
        pickupEtaMinutes: 6,
        availability: "available",
        cancellationPolicy: "Mock：派车前可免费取消",
        confidence: "mock",
      });
    } else {
      excludedOptions.push({
        vehicleType: "七座商务车",
        reason: `核载最多6名乘客，不能安排${input.passengerCount}名乘客`,
      });
    }

    if (input.passengerCount <= 8) {
      quotes.push({
        quoteId: `ride-${randomUUID()}`,
        provider: "mock-ride",
        vehicleType: "两辆标准轿车组合",
        maxPassengers: 8,
        estimatedPriceCents: 8000,
        currency: "CNY",
        estimatedDurationMinutes: 16,
        pickupEtaMinutes: 5,
        availability: "available",
        cancellationPolicy: "Mock：每辆车分别取消",
        confidence: "mock",
      });
    } else {
      excludedOptions.push({
        vehicleType: "两辆标准轿车组合",
        reason: `两辆车最多8名乘客，不能安排${input.passengerCount}名乘客`,
      });
    }

    quotes.push({
      quoteId: `ride-public-${randomUUID()}`,
      provider: "mock-public-transit",
      vehicleType: "公共交通组合",
      maxPassengers: 20,
      estimatedPriceCents: Math.max(1500, input.passengerCount * 300),
      currency: "CNY",
      estimatedDurationMinutes: 35,
      pickupEtaMinutes: 8,
      availability: "available",
      cancellationPolicy: "无需预约",
      confidence: "estimated",
    });

    for (const quote of quotes) {
      if (quote.quoteId) getState().quotes.set(quote.quoteId, quote);
    }

    return {
      quotes,
      excludedOptions,
      sourceKind: "mock_adapter",
    };
  },
  async createOrderDraft(request) {
    const quote = getState().quotes.get(request.quoteId);
    if (!quote) {
      throw new Error("打车报价不存在或已过期");
    }
    if (request.passengerIds.length > quote.maxPassengers) {
      throw new Error(
        `乘客人数${request.passengerIds.length}超过车辆容量${quote.maxPassengers}`,
      );
    }

    const order: RideOrder = {
      orderId: `ride-order-${randomUUID()}`,
      quoteId: request.quoteId,
      provider: quote.provider,
      vehicleType: quote.vehicleType,
      maxPassengers: quote.maxPassengers,
      passengerIds: Array.from(new Set(request.passengerIds)),
      estimatedPriceCents: quote.estimatedPriceCents,
      userConfirmedPriceCents: null,
      finalSettledPriceCents: null,
      status: "draft",
      confidence: quote.confidence,
    };
    getState().orders.set(order.orderId, order);
    return order;
  },
  async confirmOrder(orderId, confirmedPriceCents) {
    const order = getState().orders.get(orderId);
    if (!order) {
      return null;
    }
    const confirmed: RideOrder = {
      ...order,
      userConfirmedPriceCents: confirmedPriceCents,
      status: "matching",
      confirmedAt: new Date().toISOString(),
    };
    getState().orders.set(orderId, confirmed);
    return confirmed;
  },
  async getOrder(orderId) {
    return getState().orders.get(orderId) ?? null;
  },
  getBookingUrl(quoteId) {
    return `https://example.invalid/mock-ride?quoteId=${encodeURIComponent(quoteId)}`;
  },
};
