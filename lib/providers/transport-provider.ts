import type {
  SearchTransportInput,
  ToolProviderSourceKind,
  TransportOffer,
} from "@/ai";
import { haversineKm } from "@/lib/geo-utils";

import {
  geocodeBaiduAddress,
  searchBaiduRoutes,
} from "./baidu-map-provider";

export type TransportProviderSourceKind = ToolProviderSourceKind;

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

type GeoPoint = { longitude: number; latitude: number };

const TRANSPORT_GEO_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const globalTransport = globalThis as typeof globalThis & {
  __mockTransportProviderState?: MockTransportState;
  __baiduTransportGeoCache?: Map<string, GeoPoint & { expiresAtMs: number }>;
};

function getState(): MockTransportState {
  if (!globalTransport.__mockTransportProviderState) {
    globalTransport.__mockTransportProviderState = {
      offers: new Map(),
    };
  }
  return globalTransport.__mockTransportProviderState;
}

function getTransportGeoCache() {
  if (!globalTransport.__baiduTransportGeoCache) {
    globalTransport.__baiduTransportGeoCache = new Map();
  }
  return globalTransport.__baiduTransportGeoCache;
}

async function resolveCityCoords(
  name: string,
  options: { apiKey?: string; fetchFn?: typeof fetch },
): Promise<GeoPoint | null> {
  const key = name.trim().toLocaleLowerCase("zh-CN");
  if (!key) return null;
  const cache = getTransportGeoCache();
  const hit = cache.get(key);
  if (hit && hit.expiresAtMs > Date.now()) {
    return { longitude: hit.longitude, latitude: hit.latitude };
  }
  try {
    const res = await geocodeBaiduAddress(
      { address: name, city: name },
      { apiKey: options.apiKey, fetchFn: options.fetchFn },
    );
    cache.set(key, {
      longitude: res.longitude,
      latitude: res.latitude,
      expiresAtMs: Date.now() + TRANSPORT_GEO_CACHE_TTL_MS,
    });
    return { longitude: res.longitude, latitude: res.latitude };
  } catch {
    return null;
  }
}

function toIsoWithOffset(ms = Date.now()): string {
  return new Date(ms).toISOString().replace("Z", "+00:00");
}

function addMinutesIso(startIso: string, minutes: number): string {
  const startMs = Date.parse(startIso);
  const endMs = startMs + minutes * 60_000;
  return new Date(endMs + 8 * 3600_000)
    .toISOString()
    .replace("Z", "+08:00");
}

export async function searchTransportWithBaiduEstimate(
  input: SearchTransportInput,
  options: { apiKey?: string; fetchFn?: typeof fetch } = {},
): Promise<TransportProviderResult | null> {
  const apiKey = (options.apiKey ?? process.env.MAP_API_KEY ?? "").trim();
  if (!apiKey) return null;

  const [originCoords, destCoords] = await Promise.all([
    resolveCityCoords(input.origin, { apiKey, fetchFn: options.fetchFn }),
    resolveCityCoords(input.destination, { apiKey, fetchFn: options.fetchFn }),
  ]);
  if (!originCoords || !destCoords) return null;

  const airKm = haversineKm(
    [originCoords.longitude, originCoords.latitude],
    [destCoords.longitude, destCoords.latitude],
  );
  if (!Number.isFinite(airKm) || airKm < 5) {
    return null;
  }

  let driveKm = airKm * 1.25;
  let driveDurationMin = Math.max(25, Math.round((driveKm / 78) * 60));
  let tollCents = Math.round(driveKm * 45);

  try {
    const driving = await searchBaiduRoutes(
      {
        mode: "driving",
        origin: { name: input.origin, ...originCoords },
        destination: { name: input.destination, ...destCoords },
      },
      { apiKey, fetchFn: options.fetchFn },
    );
    const route = driving.routes[0];
    if (route && route.distanceMeters > 0) {
      driveKm = route.distanceMeters / 1000;
      driveDurationMin = Math.max(20, route.durationMinutes);
      if (route.tollCents >= 0) {
        tollCents = route.tollCents;
      }
    }
  } catch {
    // Keep distance-based driving fallback
  }

  const railKm = Math.max(airKm * 1.12, Math.min(driveKm, airKm * 1.22));
  const date = input.departDate;
  const updatedAt = toIsoWithOffset();
  const offers: TransportOffer[] = [];

  if (input.mode === "all" || input.mode === "rail") {
    const durationMinutes = Math.max(35, Math.round((railKm / 230) * 60) + 25);
    const departAt = withTime(date, "08:00:00");
    const fareCents = Math.max(3000, Math.round(railKm * 46));
    offers.push({
      provider: "rail-distance-reference",
      offerId: `est-rail-${date}-${input.origin}-${input.destination}`,
      mode: "rail",
      carrier: "高铁参考（请以12306为准）",
      serviceNumber: `约 ${Math.round(railKm)} km`,
      originName: input.origin,
      destinationName: input.destination,
      departAt,
      arriveAt: addMinutesIso(departAt, durationMinutes),
      durationMinutes,
      transfers: 0,
      price: {
        currency: "CNY",
        baseFareCents: fareCents,
        taxesAndFeesCents: 0,
        mandatoryTotalCents: fareCents,
        partyTotalCents: fareCents * input.passengers,
      },
      baggage: "参考铁路行李规定（一般每人20kg）",
      refundPolicy: "基于两城真实距离估算，非实时车次余票，请前往 12306 核实",
      availability: "unknown",
      bookingUrl: "https://kyfw.12306.cn/otn/leftTicket/init",
      updatedAt,
      confidence: "estimated",
    });
  }

  if (input.mode === "all" || input.mode === "flight") {
    const durationMinutes = Math.max(60, Math.round((airKm / 780) * 60) + 45);
    const departAt = withTime(date, "09:20:00");
    const baseFareCents = Math.max(26000, Math.round(airKm * 75));
    const taxesAndFeesCents = 5000;
    const mandatoryTotalCents = baseFareCents + taxesAndFeesCents;
    offers.push({
      provider: "flight-distance-reference",
      offerId: `est-flight-${date}-${input.origin}-${input.destination}`,
      mode: "flight",
      carrier: "民航参考（请以航司为准）",
      serviceNumber: `直飞约 ${Math.round(airKm)} km`,
      originName: input.origin,
      destinationName: input.destination,
      departAt,
      arriveAt: addMinutesIso(departAt, durationMinutes),
      durationMinutes,
      transfers: 0,
      price: {
        currency: "CNY",
        baseFareCents,
        taxesAndFeesCents,
        mandatoryTotalCents,
        partyTotalCents: mandatoryTotalCents * input.passengers,
      },
      baggage: "以各航司实际票规为准",
      refundPolicy: "基于两城航距估算，非实时机票库存，请前往航司官网核实",
      availability: "unknown",
      bookingUrl: "https://www.airchina.com.cn/",
      updatedAt,
      confidence: "estimated",
    });
  }

  if (input.mode === "all" || input.mode === "drive") {
    const departAt = withTime(date, "08:00:00");
    const fuelCents = Math.max(1500, Math.round(driveKm * 65));
    const mandatoryTotalCents = fuelCents + tollCents;
    const carCount = Math.max(1, Math.ceil(input.passengers / 4));
    offers.push({
      provider: "baidu-driving-route",
      offerId: `est-drive-${date}-${input.origin}-${input.destination}`,
      mode: "drive",
      carrier: "百度驾车路网估算",
      serviceNumber: `驾车约 ${Math.round(driveKm)} km`,
      originName: input.origin,
      destinationName: input.destination,
      departAt,
      arriveAt: addMinutesIso(departAt, driveDurationMin),
      durationMinutes: driveDurationMin,
      transfers: 0,
      price: {
        currency: "CNY",
        baseFareCents: fuelCents,
        taxesAndFeesCents: tollCents,
        mandatoryTotalCents,
        partyTotalCents: mandatoryTotalCents * carCount,
      },
      baggage: "取决于自驾车辆容量",
      refundPolicy: "基于百度真实驾车里程与高速过路费估算，不涉及线上订单",
      availability: "unknown",
      bookingUrl: `https://map.baidu.com/dir/${encodeURIComponent(input.origin)}/${encodeURIComponent(input.destination)}/`,
      updatedAt,
      confidence: "estimated",
    });
  }

  const state = getState();
  for (const offer of offers) state.offers.set(offer.offerId, offer);

  return {
    offers,
    sourceKind: "heuristic_estimate",
  };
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
