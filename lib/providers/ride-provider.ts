import { randomUUID } from "node:crypto";

import type {
  QuoteRideInput,
  RideOrder,
  RideQuote,
  ToolProviderSourceKind,
} from "@/ai";

import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import {
  geocodeBaiduAddress,
  searchBaiduPlaces,
  searchBaiduRoutes,
} from "./baidu-map-provider";
import {
  loadPersistedRideOrder,
  loadPersistedRideQuote,
  persistRideOrder,
  persistRideQuote,
} from "./ride-persistence";

export type RideProviderMode = "auto" | "baidu_estimate" | "mock";

export function resolveRideProviderMode(
  raw = process.env.RIDE_PROVIDER_MODE,
): RideProviderMode | string {
  const normalized = (raw ?? "auto").trim().toLowerCase();
  if (!normalized || normalized === "auto") return "auto";
  if (normalized === "baidu_estimate" || normalized === "baidu") {
    return "baidu_estimate";
  }
  if (normalized === "mock") return "mock";
  return normalized;
}

export type RideProviderResult = {
  quotes: RideQuote[];
  excludedOptions: Array<{
    vehicleType: string;
    reason: string;
  }>;
  sourceKind: ToolProviderSourceKind;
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
  getQuote(quoteId: string): Promise<RideQuote | null>;
  confirmOrder(
    orderId: string,
    confirmedPriceCents: number,
  ): Promise<RideOrder | null>;
  getOrder(orderId: string): Promise<RideOrder | null>;
  getBookingUrl(quoteId: string): string | null;
}

export class RideProviderError extends Error {
  constructor(
    public readonly code: "QUOTE_NOT_FOUND" | "CAPACITY_EXCEEDED",
    message: string,
  ) {
    super(message);
    this.name = "RideProviderError";
  }
}

type MockRideState = {
  quotes: Map<string, RideQuote>;
  orders: Map<string, RideOrder>;
  bookingUrls: Map<string, string>;
};

type GeoCacheEntry = {
  lng: number;
  lat: number;
  expiresAtMs: number;
};

const RIDE_GEO_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const globalRide = globalThis as typeof globalThis & {
  __mockRideProviderState?: MockRideState;
  __baiduRideGeoCache?: Map<string, GeoCacheEntry>;
};

function getState(): MockRideState {
  if (!globalRide.__mockRideProviderState) {
    globalRide.__mockRideProviderState = {
      quotes: new Map(),
      orders: new Map(),
      bookingUrls: new Map(),
    };
  } else if (!globalRide.__mockRideProviderState.bookingUrls) {
    globalRide.__mockRideProviderState.bookingUrls = new Map();
  }
  return globalRide.__mockRideProviderState;
}

function getGeoCache(): Map<string, GeoCacheEntry> {
  if (!globalRide.__baiduRideGeoCache) {
    globalRide.__baiduRideGeoCache = new Map();
  }
  return globalRide.__baiduRideGeoCache;
}

function toIsoWithOffset(ms = Date.now()): string {
  return new Date(ms).toISOString().replace("Z", "+00:00");
}

function isGenericRideEndpoint(raw: string, city?: string): boolean {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) return true;
  const generics = new Set([
    "酒店",
    "景点",
    "出发地",
    "目的地",
    "市区",
    "车站",
    "机场",
    "餐厅",
    "饭店",
    "民宿",
  ]);
  if (generics.has(cleaned)) return true;
  if (city) {
    const cleanCity = city.trim().replace(/市$/, "");
    for (const g of generics) {
      if (cleaned === `${cleanCity}${g}` || cleaned === `${cleanCity}市${g}`) {
        return true;
      }
    }
  }
  return false;
}

function isNighttimeBeijing(departAt?: string): boolean {
  if (!departAt) return false;
  const ms = Date.parse(departAt);
  if (!Number.isFinite(ms)) return false;
  const beijingHour = (new Date(ms).getUTCHours() + 8) % 24;
  return beijingHour >= 22 || beijingHour < 5;
}

async function resolveRideEndpointCoords(
  query: string,
  options: { city?: string; apiKey?: string; fetchFn?: typeof fetch },
): Promise<{ longitude: number; latitude: number } | null> {
  const city = options.city?.trim() || "";
  const cacheKey = `${city}|${query.trim().toLocaleLowerCase("zh-CN")}`;
  const cache = getGeoCache();
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAtMs > Date.now()) {
    return { longitude: hit.lng, latitude: hit.lat };
  }

  try {
    const places = await searchBaiduPlaces(
      {
        query,
        region: city || "全国",
        page: 0,
        pageSize: 1,
      },
      { apiKey: options.apiKey, fetchFn: options.fetchFn },
    );
    const first = places.places[0];
    if (first) {
      cache.set(cacheKey, {
        lng: first.longitude,
        lat: first.latitude,
        expiresAtMs: Date.now() + RIDE_GEO_CACHE_TTL_MS,
      });
      return { longitude: first.longitude, latitude: first.latitude };
    }
  } catch {
    // Fall through to geocode
  }

  try {
    const geo = await geocodeBaiduAddress(
      {
        address: query,
        ...(city ? { city } : {}),
      },
      { apiKey: options.apiKey, fetchFn: options.fetchFn },
    );
    cache.set(cacheKey, {
      lng: geo.longitude,
      lat: geo.latitude,
      expiresAtMs: Date.now() + RIDE_GEO_CACHE_TTL_MS,
    });
    return { longitude: geo.longitude, latitude: geo.latitude };
  } catch {
    return null;
  }
}

export async function quoteRideWithBaiduEstimate(
  input: QuoteRideInput,
  options: { city?: string; apiKey?: string; fetchFn?: typeof fetch } = {},
): Promise<RideProviderResult | null> {
  const city = options.city?.trim() || undefined;
  const apiKey = (options.apiKey ?? process.env.MAP_API_KEY ?? "").trim();
  if (!apiKey) return null;
  if (
    isGenericRideEndpoint(input.origin, city) ||
    isGenericRideEndpoint(input.destination, city)
  ) {
    return null;
  }

  const [originCoords, destCoords] = await Promise.all([
    resolveRideEndpointCoords(input.origin, {
      city,
      apiKey,
      fetchFn: options.fetchFn,
    }),
    resolveRideEndpointCoords(input.destination, {
      city,
      apiKey,
      fetchFn: options.fetchFn,
    }),
  ]);
  if (!originCoords || !destCoords) return null;

  let distanceMeters = 0;
  let drivingMin = 0;
  let transitMin = 0;
  let transitFarePerPersonCents = 0;
  let taxiPriceCents = 0;

  const isNight = isNighttimeBeijing(input.departAt);

  if (city) {
    try {
      const transitRes = await searchBaiduRoutes(
        {
          mode: "transit",
          origin: { name: input.origin, ...originCoords },
          destination: { name: input.destination, ...destCoords },
          city,
        },
        { apiKey, fetchFn: options.fetchFn },
      );
      const firstRoute = transitRes.routes[0];
      if (firstRoute) {
        transitMin = firstRoute.durationMinutes;
        if (firstRoute.fareCents > 0) {
          transitFarePerPersonCents = firstRoute.fareCents;
        }
        distanceMeters = Math.max(distanceMeters, firstRoute.distanceMeters);
      }
      const taxi = transitRes.taxiEstimate;
      if (taxi && taxi.totalPriceCents > 0) {
        taxiPriceCents =
          isNight && taxi.maxPriceCents > taxi.minPriceCents
            ? taxi.maxPriceCents
            : taxi.totalPriceCents;
        if (taxi.distanceMeters > 0) {
          distanceMeters = taxi.distanceMeters;
        }
        drivingMin = Math.max(drivingMin, taxi.durationMinutes);
      }
    } catch {
      // Fall through to driving route
    }
  }

  if (taxiPriceCents <= 0 || drivingMin <= 0) {
    try {
      const drivingRes = await searchBaiduRoutes(
        {
          mode: "driving",
          origin: { name: input.origin, ...originCoords },
          destination: { name: input.destination, ...destCoords },
        },
        { apiKey, fetchFn: options.fetchFn },
      );
      const firstDrive = drivingRes.routes[0];
      if (firstDrive) {
        distanceMeters = Math.max(distanceMeters, firstDrive.distanceMeters);
        drivingMin = Math.max(drivingMin, firstDrive.durationMinutes);
      }
    } catch {
      // Use whatever we collected from transit
    }
  }

  if (distanceMeters <= 0 && drivingMin <= 0 && transitMin <= 0) {
    return null;
  }

  const distanceKm = Math.max(0.3, distanceMeters / 1000);
  const safeDrivingMin = Math.max(5, drivingMin || Math.round(distanceKm * 2.8 + 4));
  const safeTransitMin = Math.max(
    safeDrivingMin + 6,
    transitMin || Math.round(distanceKm * 4.5 + 10),
  );
  const baseCarCents = Math.max(
    1000,
    taxiPriceCents > 0
      ? taxiPriceCents
      : Math.max(1200, Math.round(1100 + Math.max(0, distanceKm - 3) * 240)),
  );
  const safeTransitFareCents =
    transitFarePerPersonCents > 0
      ? transitFarePerPersonCents
      : Math.max(200, Math.min(800, Math.round(distanceKm * 50)));
  const sevenSeatCents = Math.max(
    baseCarCents + 1500,
    Math.round(baseCarCents * 1.65),
  );

  const kmLabel = distanceKm.toFixed(1);
  const tariffNote = `全程约 ${kmLabel} km · 参考百度路况与出租车计价，请以叫车平台实时报价为准`;
  const quotedAt = toIsoWithOffset();
  const quoteExpiresAt = toIsoWithOffset(Date.now() + 5 * 60_000);
  const bookingUrl = `https://map.baidu.com/dir/${encodeURIComponent(input.origin)}/${encodeURIComponent(input.destination)}/${city ? `?c=${encodeURIComponent(city)}` : ""}`;

  const quotes: RideQuote[] = [];
  const excludedOptions: RideProviderResult["excludedOptions"] = [];

  if (input.passengerCount <= 4) {
    quotes.push({
      quoteId: `ride-bd-${randomUUID()}`,
      provider: "baidu-ride-estimate",
      vehicleType: "普通五座车",
      maxPassengers: 4,
      estimatedPriceCents: baseCarCents,
      currency: "CNY",
      estimatedDurationMinutes: safeDrivingMin,
      pickupEtaMinutes: 5,
      availability: "unknown",
      cancellationPolicy: tariffNote,
      confidence: "estimated",
      quotedAt,
      quoteExpiresAt,
      quoteSource: "estimated",
    });
  } else {
    excludedOptions.push({
      vehicleType: "普通五座车",
      reason: `核载最多4名乘客，不能安排${input.passengerCount}名乘客`,
    });
  }

  if (input.passengerCount <= 6) {
    quotes.push({
      quoteId: `ride-bd-${randomUUID()}`,
      provider: "baidu-ride-estimate",
      vehicleType: "七座商务车",
      maxPassengers: 6,
      estimatedPriceCents: sevenSeatCents,
      currency: "CNY",
      estimatedDurationMinutes: safeDrivingMin + 2,
      pickupEtaMinutes: 7,
      availability: "unknown",
      cancellationPolicy: tariffNote,
      confidence: "estimated",
      quotedAt,
      quoteExpiresAt,
      quoteSource: "estimated",
    });
  } else {
    excludedOptions.push({
      vehicleType: "七座商务车",
      reason: `核载最多6名乘客，不能安排${input.passengerCount}名乘客`,
    });
  }

  if (input.passengerCount > 4 && input.passengerCount <= 8) {
    quotes.push({
      quoteId: `ride-bd-${randomUUID()}`,
      provider: "baidu-ride-estimate",
      vehicleType: "两辆标准轿车组合",
      maxPassengers: 8,
      estimatedPriceCents: baseCarCents * 2,
      currency: "CNY",
      estimatedDurationMinutes: safeDrivingMin + 2,
      pickupEtaMinutes: 6,
      availability: "unknown",
      cancellationPolicy: tariffNote,
      confidence: "estimated",
      quotedAt,
      quoteExpiresAt,
      quoteSource: "estimated",
    });
  } else if (input.passengerCount > 8) {
    excludedOptions.push({
      vehicleType: "两辆标准轿车组合",
      reason: `两辆车最多8名乘客，不能安排${input.passengerCount}名乘客`,
    });
  }

  quotes.push({
    quoteId: `ride-bd-public-${randomUUID()}`,
    provider: "baidu-public-transit",
    vehicleType: "公共交通组合",
    maxPassengers: Math.max(20, input.passengerCount),
    estimatedPriceCents: safeTransitFareCents * input.passengerCount,
    currency: "CNY",
    estimatedDurationMinutes: safeTransitMin,
    pickupEtaMinutes: 8,
    availability: "unknown",
    cancellationPolicy: `全程约 ${kmLabel} km · 参考百度公交/地铁换乘估算，无需预约`,
    confidence: "estimated",
    quotedAt,
    quoteExpiresAt,
    quoteSource: "estimated",
  });

  if (input.passengerCount > 4) {
    quotes.push({
      quoteId: `ride-bd-mixed-${randomUUID()}`,
      provider: "baidu-mixed",
      vehicleType: "部分打车+公共交通",
      maxPassengers: Math.max(8, input.passengerCount),
      estimatedPriceCents:
        baseCarCents + safeTransitFareCents * (input.passengerCount - 4),
      currency: "CNY",
      estimatedDurationMinutes: Math.max(
        safeDrivingMin + 4,
        Math.round((safeDrivingMin + safeTransitMin) / 2),
      ),
      pickupEtaMinutes: 6,
      availability: "unknown",
      cancellationPolicy: tariffNote,
      confidence: "estimated",
      quotedAt,
      quoteExpiresAt,
      quoteSource: "estimated",
    });
  }

  const state = getState();
  for (const quote of quotes) {
    if (quote.quoteId) {
      state.quotes.set(quote.quoteId, quote);
      const url = quote.provider !== "baidu-public-transit" ? bookingUrl : undefined;
      if (url) {
        state.bookingUrls.set(quote.quoteId, url);
      }
      await persistRideQuote(quote, { bookingUrl: url });
    }
  }

  return {
    quotes,
    excludedOptions,
    sourceKind: "heuristic_estimate",
  };
}

export const mockRideProvider: RideProvider = {
  name: "mock-ride",
  async quote(input) {
    const quotes: RideQuote[] = [];
    const excludedOptions: RideProviderResult["excludedOptions"] = [];
    const quotedAt = new Date().toISOString().replace("Z", "+00:00");
    const quoteExpiresAt = new Date(Date.now() + 5 * 60_000)
      .toISOString()
      .replace("Z", "+00:00");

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
        quotedAt,
        quoteExpiresAt,
        quoteSource: "mock",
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
        quotedAt,
        quoteExpiresAt,
        quoteSource: "mock",
      });
    } else {
      excludedOptions.push({
        vehicleType: "七座商务车",
        reason: `核载最多6名乘客，不能安排${input.passengerCount}名乘客`,
      });
    }

    if (input.passengerCount > 4 && input.passengerCount <= 8) {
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
        quotedAt,
        quoteExpiresAt,
        quoteSource: "mock",
      });
    } else if (input.passengerCount > 8) {
      excludedOptions.push({
        vehicleType: "两辆标准轿车组合",
        reason: `两辆车最多8名乘客，不能安排${input.passengerCount}名乘客`,
      });
    }

    quotes.push({
      quoteId: `ride-public-${randomUUID()}`,
      provider: "mock-public-transit",
      vehicleType: "公共交通组合",
      maxPassengers: Math.max(20, input.passengerCount),
      estimatedPriceCents: Math.max(1500, input.passengerCount * 300),
      currency: "CNY",
      estimatedDurationMinutes: 35,
      pickupEtaMinutes: 8,
      availability: "available",
      cancellationPolicy: "无需预约",
      confidence: "estimated",
      quotedAt,
      quoteExpiresAt,
      quoteSource: "estimated",
    });

    if (input.passengerCount > 4) {
      quotes.push({
        quoteId: `ride-mixed-${randomUUID()}`,
        provider: "mock-mixed",
        vehicleType: "部分打车+公共交通",
        maxPassengers: Math.max(8, input.passengerCount),
        estimatedPriceCents: 3600 + (input.passengerCount - 4) * 300,
        currency: "CNY",
        estimatedDurationMinutes: 24,
        pickupEtaMinutes: 6,
        availability: "available",
        cancellationPolicy: "打车部分派车前可取消",
        confidence: "mock",
        quotedAt,
        quoteExpiresAt,
        quoteSource: "mock",
      });
    }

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
    let quote = getState().quotes.get(request.quoteId) ?? null;
    if (!quote) {
      const persisted = await loadPersistedRideQuote(request.quoteId);
      quote = persisted?.quote ?? null;
    }
    if (!quote) {
      throw new RideProviderError(
        "QUOTE_NOT_FOUND",
        "打车报价不存在或已过期",
      );
    }
    if (request.passengerIds.length > quote.maxPassengers) {
      throw new RideProviderError(
        "CAPACITY_EXCEEDED",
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
    await persistRideOrder(order, request.tripId);
    return order;
  },
  async getQuote(quoteId) {
    const local = getState().quotes.get(quoteId);
    if (local) return local;
    const persisted = await loadPersistedRideQuote(quoteId);
    return persisted?.quote ?? null;
  },
  async confirmOrder(orderId, confirmedPriceCents) {
    const order =
      getState().orders.get(orderId) ?? (await loadPersistedRideOrder(orderId));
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
    if (isDatabaseMode()) {
      await prisma.rideOrderRecord.updateMany({
        where: { id: orderId },
        data: {
          status: confirmed.status,
          payloadJson: JSON.stringify(confirmed),
        },
      });
    }
    return confirmed;
  },
  async getOrder(orderId) {
    return (
      getState().orders.get(orderId) ?? (await loadPersistedRideOrder(orderId))
    );
  },
  getBookingUrl(quoteId) {
    return (
      getState().bookingUrls.get(quoteId) ??
      `https://example.invalid/mock-ride?quoteId=${encodeURIComponent(quoteId)}`
    );
  },
};
