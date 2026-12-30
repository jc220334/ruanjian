import { logger } from "@/lib/infra/logger";
import { quoteRideWithBaiduEstimate } from "@/lib/providers/ride-provider";
import type {
  OtaDeepLinks,
  OtaRideQuoteItem,
  OtaRideSearchResult,
} from "@/lib/providers/ota/types";

export function buildRideDeepLinks(params: {
  origin: string;
  destination: string;
  city?: string;
}): OtaDeepLinks {
  const from = encodeURIComponent(params.origin);
  const to = encodeURIComponent(params.destination);
  const cityParam = params.city ? `?c=${encodeURIComponent(params.city)}` : "";
  return {
    amap: `https://uri.amap.com/navigation?from=${from}&to=${to}&mode=car`,
    baidu: `https://map.baidu.com/dir/${from}/${to}/${cityParam}`,
  };
}

export async function quoteRideWithOtaFallback(params: {
  origin: string;
  destination: string;
  passengerCount: number;
  city?: string;
  departAt?: string;
  fetchFn?: typeof fetch;
}): Promise<OtaRideSearchResult> {
  const fetchFn = params.fetchFn ?? globalThis.fetch;
  const provider = process.env.OTA_RIDE_PROVIDER?.trim().toLowerCase();
  const baseUrl = process.env.OTA_RIDE_API_BASE_URL?.trim();
  const apiKey = process.env.OTA_RIDE_API_KEY?.trim();

  if (provider && baseUrl && apiKey) {
    try {
      const res = await fetchFn(`${baseUrl.replace(/\/+$/, "")}/ride/quote`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-OTA-Key": apiKey,
        },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) throw new Error(`OTA ride HTTP ${res.status}`);
      const data = (await res.json()) as { quotes?: OtaRideQuoteItem[] };
      if (Array.isArray(data.quotes) && data.quotes.length > 0) {
        return {
          source: "ota_live",
          provider,
          quotes: data.quotes.map((q) => ({
            ...q,
            provider,
            confidence: "live",
            deepLinks: {
              ...buildRideDeepLinks(params),
              ...q.deepLinks,
            },
          })),
          disclaimer: "实时预估价来自聚合出行平台，最终车费以实际行程计费为准。",
        };
      }
    } catch (err) {
      logger.warn(
        { err, provider },
        "Commercial ride OTA failed, falling back to Baidu estimate + deep links",
      );
    }
  }

  const estimate = await quoteRideWithBaiduEstimate(
    {
      origin: params.origin,
      destination: params.destination,
      passengerCount: params.passengerCount,
      departAt: params.departAt,
    },
    { city: params.city, fetchFn },
  );

  const links = buildRideDeepLinks(params);
  const quotes: OtaRideQuoteItem[] = (estimate?.quotes ?? []).map((q) => ({
    quoteId: q.quoteId ?? `ride-${Math.random().toString(36).slice(2)}`,
    vehicleType: q.vehicleType,
    maxPassengers: q.maxPassengers,
    estimatedPriceCents: q.estimatedPriceCents,
    estimatedDurationMinutes: q.estimatedDurationMinutes,
    provider: q.provider,
    confidence: "estimated",
    deepLinks: links,
  }));

  return {
    source: "baidu_estimate_with_links",
    provider: estimate ? "baidu-ride-estimate" : "deeplink-only",
    quotes,
    disclaimer:
      "当前未接入商业聚合打车接口，展示为百度路况出租车参考估价与高德/百度唤起叫车链接。",
  };
}
