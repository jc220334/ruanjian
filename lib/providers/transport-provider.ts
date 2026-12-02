import type {
  SearchTransportInput,
  TransportOffer,
} from "@/ai";

export type TransportProviderSourceKind =
  | "verified_live_api"
  | "mock_adapter";

export type TransportProviderResult = {
  offers: TransportOffer[];
  sourceKind: TransportProviderSourceKind;
};

export interface TransportProvider {
  readonly name: string;
  search(input: SearchTransportInput): Promise<TransportProviderResult>;
  quote(offerId: string): Promise<TransportOffer | null>;
}

type MockTransportState = {
  offers: Map<string, TransportOffer>;
};

const globalTransport = globalThis as typeof globalThis & {
  __mockTransportProviderState?: MockTransportState;
};

function getState(): MockTransportState {
  if (!globalTransport.__mockTransportProviderState) {
    globalTransport.__mockTransportProviderState = {
      offers: new Map(),
    };
  }
  return globalTransport.__mockTransportProviderState;
}

function withTime(date: string, time: string): string {
  return `${date.slice(0, 10)}T${time}+08:00`;
}

export const mockTransportProvider: TransportProvider = {
  name: "mock-transport",
  async search(input) {
    const date = input.departDate;
    const offers: TransportOffer[] = [];

    if (input.mode === "all" || input.mode === "rail") {
      offers.push({
        provider: "mock-rail",
        offerId: `mock-rail-${date}-${input.origin}-${input.destination}`,
        mode: "rail",
        carrier: "模拟铁路",
        serviceNumber: "G0001",
        originName: input.origin,
        destinationName: input.destination,
        departAt: withTime(date, "08:00:00"),
        arriveAt: withTime(date, "10:20:00"),
        durationMinutes: 140,
        transfers: 0,
        price: {
          currency: "CNY",
          baseFareCents: 30000,
          taxesAndFeesCents: 0,
          mandatoryTotalCents: 30000,
          partyTotalCents: 30000 * input.passengers,
        },
        baggage: "每人20kg",
        refundPolicy: "Mock：发车前可退改",
        availability: "available",
        updatedAt: "2026-12-01T10:00:00+08:00",
        confidence: "mock",
      });
    }

    if (input.mode === "all" || input.mode === "flight") {
      offers.push({
        provider: "mock-flight",
        offerId: `mock-flight-${date}-${input.origin}-${input.destination}`,
        mode: "flight",
        carrier: "模拟航空",
        serviceNumber: "MU0001",
        originName: input.origin,
        destinationName: input.destination,
        departAt: withTime(date, "09:20:00"),
        arriveAt: withTime(date, "10:35:00"),
        durationMinutes: 75,
        transfers: 0,
        price: {
          currency: "CNY",
          baseFareCents: 28000,
          taxesAndFeesCents: 5000,
          mandatoryTotalCents: 33000,
          optionalBaggageCents: 10000,
          partyTotalCents: 33000 * input.passengers,
        },
        baggage: "仅含7kg手提",
        refundPolicy: "Mock：特价票不可退",
        availability: "few",
        updatedAt: "2026-12-01T10:00:00+08:00",
        confidence: "mock",
      });
    }

    if (input.mode === "all" || input.mode === "drive") {
      offers.push({
        provider: "mock-drive",
        offerId: `mock-drive-${date}-${input.origin}-${input.destination}`,
        mode: "drive",
        carrier: "自驾估算",
        serviceNumber: "自驾",
        originName: input.origin,
        destinationName: input.destination,
        departAt: withTime(date, "08:00:00"),
        arriveAt: withTime(date, "10:30:00"),
        durationMinutes: 150,
        transfers: 0,
        price: {
          currency: "CNY",
          baseFareCents: 22000,
          taxesAndFeesCents: 0,
          mandatoryTotalCents: 22000,
          partyTotalCents: 22000,
        },
        baggage: "车辆容量决定",
        refundPolicy: "演示估算，不涉及订单",
        availability: "unknown",
        updatedAt: "2026-12-01T10:00:00+08:00",
        confidence: "estimated",
      });
    }

    const state = getState();
    for (const offer of offers) state.offers.set(offer.offerId, offer);

    return {
      offers,
      sourceKind: "mock_adapter",
    };
  },

  async quote(offerId) {
    return getState().offers.get(offerId) ?? null;
  },
};
