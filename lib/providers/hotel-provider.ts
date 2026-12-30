import { searchBaiduPlaces } from "./baidu-map-provider";

export type RealHotelOption = {
  id: string;
  name: string;
  address: string | null;
  rating: string | null;
  nightlyCents: number;
  priceEstimated: boolean;
  confidence: "estimated";
  provider: "amap" | "baidu";
};

export type HotelSearchResult = {
  hotels: RealHotelOption[];
  sourceKind: "heuristic_estimate";
};

type AmapHotelPoi = {
  id?: string;
  name?: string;
  address?: string | string[];
  business?: {
    cost?: string | number | string[];
    rating?: string | number | string[];
  };
};

type AmapHotelResponse = {
  status?: string;
  pois?: AmapHotelPoi[];
};

const DEFAULT_ESTIMATED_NIGHTLY_CENTS = 38000;

function parseCostToCents(raw: unknown): number | null {
  const text = Array.isArray(raw) ? String(raw[0] ?? "") : String(raw ?? "");
  const cleaned = text.trim();
  if (!cleaned) return null;
  const match = cleaned.replaceAll(",", "").match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  const yuan = Number(match[0]);
  if (!Number.isFinite(yuan)) return null;
  const cents = Math.round(yuan * 100);
  return cents >= 5000 ? cents : null;
}

function normalizeText(raw: unknown): string | null {
  const text = Array.isArray(raw) ? String(raw[0] ?? "") : String(raw ?? "");
  const cleaned = text.trim();
  return cleaned || null;
}

function fallbackNightlyCents(maxPriceCents?: number): number {
  if (typeof maxPriceCents === "number" && Number.isFinite(maxPriceCents) && maxPriceCents >= 5000) {
    return Math.min(Math.round(maxPriceCents), DEFAULT_ESTIMATED_NIGHTLY_CENTS);
  }
  return DEFAULT_ESTIMATED_NIGHTLY_CENTS;
}

async function searchHotelsViaAmap(params: {
  destination: string;
  maxPriceCents?: number;
  apiKey: string;
  fetchFn: typeof fetch;
}): Promise<HotelSearchResult | null> {
  const query = new URLSearchParams({
    keywords: "酒店",
    region: params.destination,
    city_limit: "true",
    types: "100000",
    page_size: "5",
    show_fields: "business",
    key: params.apiKey,
  });
  let data: AmapHotelResponse;
  try {
    const response = await params.fetchFn(
      `https://restapi.amap.com/v5/place/text?${query.toString()}`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!response.ok) return null;
    data = (await response.json()) as AmapHotelResponse;
  } catch {
    return null;
  }

  if (data.status !== "1" || !Array.isArray(data.pois) || data.pois.length === 0) {
    return null;
  }

  const hotels: RealHotelOption[] = [];
  for (const poi of data.pois) {
    const name = poi.name?.trim();
    if (!name) continue;
    const costCents = parseCostToCents(poi.business?.cost);
    hotels.push({
      id: poi.id?.trim() || `amap-hotel-${hotels.length + 1}`,
      name,
      address: normalizeText(poi.address),
      rating: normalizeText(poi.business?.rating),
      nightlyCents: costCents ?? fallbackNightlyCents(params.maxPriceCents),
      priceEstimated: costCents === null,
      confidence: "estimated",
      provider: "amap",
    });
  }

  return hotels.length > 0
    ? { hotels, sourceKind: "heuristic_estimate" }
    : null;
}

async function searchHotelsViaBaidu(params: {
  destination: string;
  maxPriceCents?: number;
  apiKey: string;
  fetchFn: typeof fetch;
}): Promise<HotelSearchResult | null> {
  try {
    const result = await searchBaiduPlaces(
      {
        query: "酒店",
        region: params.destination,
        page: 0,
        pageSize: 5,
      },
      {
        apiKey: params.apiKey,
        fetchFn: params.fetchFn,
      },
    );
    const hotels: RealHotelOption[] = result.places.map((place) => {
      const hasPrice =
        typeof place.ticketPriceCents === "number" &&
        place.ticketPriceCents >= 5000;
      return {
        id: place.id,
        name: place.name,
        address: place.address,
        rating: null,
        nightlyCents: hasPrice
          ? place.ticketPriceCents!
          : fallbackNightlyCents(params.maxPriceCents),
        priceEstimated: !hasPrice,
        confidence: "estimated",
        provider: "baidu",
      };
    });
    return hotels.length > 0
      ? { hotels, sourceKind: "heuristic_estimate" }
      : null;
  } catch {
    return null;
  }
}

export async function searchRealHotels(params: {
  destination: string;
  maxPriceCents?: number;
  amapApiKey?: string;
  baiduApiKey?: string;
  fetchFn?: typeof fetch;
}): Promise<HotelSearchResult | null> {
  const destination = params.destination.trim();
  if (!destination) return null;

  const fetchFn = params.fetchFn ?? fetch;
  const amapKey = (
    params.amapApiKey !== undefined
      ? params.amapApiKey
      : (process.env.AMAP_API_KEY ?? "")
  ).trim();

  if (amapKey) {
    const amapResult = await searchHotelsViaAmap({
      destination,
      maxPriceCents: params.maxPriceCents,
      apiKey: amapKey,
      fetchFn,
    });
    if (amapResult) return amapResult;
  }

  const baiduKey = (
    params.baiduApiKey !== undefined
      ? params.baiduApiKey
      : (process.env.MAP_API_KEY ?? "")
  ).trim();

  if (baiduKey) {
    return searchHotelsViaBaidu({
      destination,
      maxPriceCents: params.maxPriceCents,
      apiKey: baiduKey,
      fetchFn,
    });
  }

  return null;
}
