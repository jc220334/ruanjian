import { logger } from "@/lib/infra/logger";
import { searchTransportWithBaiduEstimate } from "@/lib/providers/transport-provider";
import type {
  OtaDeepLinks,
  OtaTransportQuote,
  OtaTransportSearchResult,
} from "@/lib/providers/ota/types";

export function buildTransportDeepLinks(params: {
  origin: string;
  destination: string;
  departDate: string;
  mode: "rail" | "flight" | "drive";
}): OtaDeepLinks {
  const from = encodeURIComponent(params.origin);
  const to = encodeURIComponent(params.destination);
  const date = encodeURIComponent(params.departDate.slice(0, 10));

  if (params.mode === "rail") {
    return {
      railway12306: `https://kyfw.12306.cn/otn/leftTicket/init?linktypeid=dc&fs=${from}&ts=${to}&date=${date}`,
      ctrip: `https://trains.ctrip.com/webapp/train/list?depart=${from}&arrive=${to}&date=${date}`,
      fliggy: `https://sjipiao.fliggy.com/`,
    };
  }
  if (params.mode === "flight") {
    return {
      ctrip: `https://flights.ctrip.com/online/list/oneway-${from}-${to}?depdate=${date}`,
      fliggy: `https://sjipiao.fliggy.com/flight_search_result.htm?depCity=${from}&arrCity=${to}&depDate=${date}`,
    };
  }
  return {
    amap: `https://uri.amap.com/navigation?from=${from}&to=${to}&mode=car`,
    baidu: `https://map.baidu.com/dir/${from}/${to}/`,
  };
}

export async function searchTransportWithOtaFallback(params: {
  origin: string;
  destination: string;
  departDate: string;
  passengers: number;
  mode?: "all" | "rail" | "flight" | "drive";
  fetchFn?: typeof fetch;
}): Promise<OtaTransportSearchResult> {
  const fetchFn = params.fetchFn ?? globalThis.fetch;
  const provider = process.env.OTA_TRANSPORT_PROVIDER?.trim().toLowerCase();
  const baseUrl = process.env.OTA_TRANSPORT_API_BASE_URL?.trim();
  const apiKey = process.env.OTA_TRANSPORT_API_KEY?.trim();

  if (provider && baseUrl && apiKey) {
    try {
      const res = await fetchFn(`${baseUrl.replace(/\/+$/, "")}/transport/search`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-OTA-Key": apiKey,
        },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(6_000),
      });
      if (!res.ok) throw new Error(`OTA transport HTTP ${res.status}`);
      const data = (await res.json()) as { offers?: OtaTransportQuote[] };
      if (Array.isArray(data.offers) && data.offers.length > 0) {
        return {
          source: "ota_live",
          provider,
          offers: data.offers.map((o) => ({
            ...o,
            provider,
            confidence: "live",
            deepLinks: {
              ...buildTransportDeepLinks({
                origin: params.origin,
                destination: params.destination,
                departDate: params.departDate,
                mode: o.mode,
              }),
              ...o.deepLinks,
            },
          })),
          disclaimer: "实时票价与余票来自商业出行开放平台，请以出票页为准。",
        };
      }
    } catch (err) {
      logger.warn(
        { err, provider },
        "Commercial transport OTA failed, falling back to Baidu estimate + deep links",
      );
    }
  }

  const estimate = await searchTransportWithBaiduEstimate(
    {
      origin: params.origin,
      destination: params.destination,
      departDate: params.departDate,
      passengers: params.passengers,
      mode: params.mode ?? "all",
    },
    { fetchFn },
  );

  const offers: OtaTransportQuote[] = (estimate?.offers ?? []).map((o) => ({
    offerId: o.offerId,
    mode: o.mode,
    carrier: o.carrier,
    serviceNumber: o.serviceNumber,
    originName: o.originName,
    destinationName: o.destinationName,
    departAt: o.departAt,
    arriveAt: o.arriveAt,
    durationMinutes: o.durationMinutes,
    priceCents: o.price.mandatoryTotalCents,
    availability: "unknown",
    provider: o.provider,
    confidence: "estimated",
    deepLinks: buildTransportDeepLinks({
      origin: params.origin,
      destination: params.destination,
      departDate: params.departDate,
      mode: o.mode,
    }),
  }));

  return {
    source: "route_estimate_with_links",
    provider: estimate ? "baidu-distance-estimate" : "deeplink-only",
    offers,
    disclaimer:
      "当前未接入实时 12306/航旅商业接口，展示为基于真实路网距离的参考估价与精准购票外链。",
  };
}
