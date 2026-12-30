import { createHmac } from "node:crypto";

import { logger } from "@/lib/infra/logger";
import { searchRealHotels } from "@/lib/providers/hotel-provider";
import type { OtaDeepLinks, OtaHotelOffer, OtaHotelSearchResult } from "@/lib/providers/ota/types";

export function buildHotelDeepLinks(params: {
  destination: string;
  hotelName?: string;
  checkIn?: string;
  checkOut?: string;
}): OtaDeepLinks {
  const keyword = params.hotelName
    ? `${params.destination} ${params.hotelName}`
    : params.destination;
  const encodedCity = encodeURIComponent(params.destination);
  const encodedKw = encodeURIComponent(keyword);
  const datePart =
    params.checkIn && params.checkOut
      ? `&checkIn=${encodeURIComponent(params.checkIn)}&checkOut=${encodeURIComponent(params.checkOut)}`
      : "";

  return {
    ctrip: `https://hotels.ctrip.com/hotels/list?city=${encodedCity}&keyword=${encodedKw}${datePart}`,
    fliggy: `https://hotel.fliggy.com/hotel_list3.htm?city=${encodedCity}&keywords=${encodedKw}`,
    meituan: `https://hotel.meituan.com/search/?kw=${encodedKw}`,
    amap: `https://www.amap.com/search?query=${encodedKw}`,
  };
}

function signOtaRequest(secret: string, timestamp: string, payload: string): string {
  return createHmac("sha256", secret)
    .update(`${timestamp}\n${payload}`)
    .digest("hex");
}

async function fetchCommercialHotelOta(params: {
  destination: string;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
  maxPriceCents?: number;
  fetchFn: typeof fetch;
}): Promise<OtaHotelSearchResult | null> {
  const provider = process.env.OTA_HOTEL_PROVIDER?.trim().toLowerCase();
  const baseUrl = process.env.OTA_HOTEL_API_BASE_URL?.trim();
  const apiKey = process.env.OTA_HOTEL_API_KEY?.trim();
  const apiSecret = process.env.OTA_HOTEL_API_SECRET?.trim() ?? "";

  if (!provider || !baseUrl || !apiKey) return null;

  const timestamp = String(Math.floor(Date.now() / 1000));
  const requestBody = JSON.stringify({
    destination: params.destination,
    checkIn: params.checkIn,
    checkOut: params.checkOut,
    guests: params.guests ?? 2,
    ...(params.maxPriceCents ? { maxPriceCents: params.maxPriceCents } : {}),
  });

  try {
    const res = await params.fetchFn(`${baseUrl.replace(/\/+$/, "")}/hotels/search`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-OTA-Key": apiKey,
        "X-OTA-Timestamp": timestamp,
        ...(apiSecret
          ? { "X-OTA-Signature": signOtaRequest(apiSecret, timestamp, requestBody) }
          : {}),
      },
      body: requestBody,
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) {
      throw new Error(`OTA hotel HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      hotels?: Array<{
        id: string;
        name: string;
        address?: string;
        rating?: string;
        nightlyCents: number;
        availableRooms?: number;
        cancelPolicy?: string;
        bookingUrl?: string;
      }>;
    };
    if (!Array.isArray(payload.hotels) || payload.hotels.length === 0) {
      return null;
    }

    const hotels: OtaHotelOffer[] = payload.hotels.map((h) => ({
      id: h.id,
      name: h.name,
      address: h.address ?? null,
      rating: h.rating ?? null,
      nightlyCents: h.nightlyCents,
      priceEstimated: false,
      availableRooms: typeof h.availableRooms === "number" ? h.availableRooms : null,
      cancelPolicy: h.cancelPolicy ?? "以预订平台实时政策为准",
      provider,
      confidence: "live",
      deepLinks: {
        ...buildHotelDeepLinks({
          destination: params.destination,
          hotelName: h.name,
          checkIn: params.checkIn,
          checkOut: params.checkOut,
        }),
        ...(h.bookingUrl ? { ctrip: h.bookingUrl } : {}),
      },
    }));

    return {
      source: "ota_live",
      provider,
      hotels,
      disclaimer: "实时房态与报价来自商业 OTA 开放平台，最终成交价以下单页为准。",
    };
  } catch (err) {
    logger.warn(
      { err, provider, destination: params.destination },
      "Commercial hotel OTA failed, falling back to POI estimate + deep links",
    );
    return null;
  }
}

export async function searchHotelsWithOtaFallback(params: {
  destination: string;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
  maxPriceCents?: number;
  fetchFn?: typeof fetch;
}): Promise<OtaHotelSearchResult> {
  const fetchFn = params.fetchFn ?? globalThis.fetch;

  const live = await fetchCommercialHotelOta({ ...params, fetchFn });
  if (live) return live;

  const fallback = await searchRealHotels({
    destination: params.destination,
    maxPriceCents: params.maxPriceCents,
    fetchFn,
  });

  const hotels: OtaHotelOffer[] = (fallback?.hotels ?? []).map((h) => ({
    id: h.id,
    name: h.name,
    address: h.address,
    rating: h.rating,
    nightlyCents: h.nightlyCents,
    priceEstimated: h.priceEstimated,
    availableRooms: null,
    cancelPolicy: "估价参考，请前往携程/飞猪/美团核实实时房态与退改规则",
    provider: h.provider,
    confidence: "estimated",
    deepLinks: buildHotelDeepLinks({
      destination: params.destination,
      hotelName: h.name,
      checkIn: params.checkIn,
      checkOut: params.checkOut,
    }),
  }));

  return {
    source: "poi_estimate_with_links",
    provider: fallback?.hotels[0]?.provider ?? "deeplink-only",
    hotels,
    disclaimer:
      "当前未接入实时商业 OTA 酒店接口，展示为地图 POI 均价估价与精准预订外链，请以平台实时价格与房态为准。",
  };
}
