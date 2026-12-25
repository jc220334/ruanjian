import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { haversineKm, toBd09Coords } from "@/lib/geo-utils";
import type {
  BaiduRouteMode,
  ResolvedDayRouteLeg,
} from "@/lib/maps/day-route-types";
import {
  authorizeMapAccess,
  cacheMapRoute,
  consumeMapQuota,
  consumePublicMapQuota,
  getCachedMapRoutePersistent,
  MapAccessError,
  routeCacheKey,
} from "@/lib/maps/map-access";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";
import { MockServiceError } from "@/lib/mock-services/errors";
import { MapProviderError, searchBaiduRoutes } from "@/lib/providers";
import type { TransitMode } from "@/types/editorial-trip";

const EndpointSchema = z.object({
  name: z.string().trim().max(120).optional(),
  lng: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
  coordSystem: z.enum(["gcj02", "bd09"]).optional(),
});

const DayRouteLegSchema = z.object({
  id: z.string().trim().min(1).max(120),
  mode: z.enum(["auto", "driving", "walking", "riding", "transit"]).optional(),
  from: EndpointSchema,
  to: EndpointSchema,
});

const DayRoutesRequestSchema = z.object({
  tripId: z.string().trim().min(1).max(120).optional(),
  city: z.string().trim().max(40).optional(),
  legs: z.array(DayRouteLegSchema).min(1).max(12),
});

function toTransitMode(mode: BaiduRouteMode): TransitMode {
  if (mode === "walking") return "walk";
  if (mode === "transit") return "metro";
  if (mode === "riding") return "ride";
  return "drive";
}

function chooseAutoBaiduMode(
  fromBd: [number, number],
  toBd: [number, number],
  city?: string,
): BaiduRouteMode {
  const km = haversineKm(fromBd, toBd);
  if (km <= 1.2) return "walking";
  if (km <= 5.0 && city) return "transit";
  return "driving";
}

function downsampleTuplePolyline(
  points: Array<{ latitude: number; longitude: number }>,
  maxPoints = 160,
): [number, number][] {
  if (points.length === 0) return [];
  if (points.length <= maxPoints) {
    return points.map((p) => [p.longitude, p.latitude]);
  }
  const step = Math.ceil(points.length / maxPoints);
  const sampled: [number, number][] = [];
  for (let i = 0; i < points.length; i += step) {
    sampled.push([points[i].longitude, points[i].latitude]);
  }
  const last = points[points.length - 1];
  const tail = sampled[sampled.length - 1];
  if (!tail || tail[0] !== last.longitude || tail[1] !== last.latitude) {
    sampled.push([last.longitude, last.latitude]);
  }
  return sampled;
}

function clientScopeFromRequest(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const firstIp = forwarded?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  return firstIp || realIp || "editorial-guest";
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  return results;
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = DayRoutesRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "参数校验失败",
    );
  }

  const { tripId, city, legs } = parsed.data;
  const cleanCity = city?.trim() || undefined;
  const publicScope = clientScopeFromRequest(request);

  let memberAuth: { tripId: string; memberId: string } | null = null;
  if (tripId && !(isDatabaseMode() && tripId === DEMO_TRIP_ID)) {
    try {
      const access = await authorizeMapAccess({ request, tripId });
      memberAuth = { tripId, memberId: access.memberId };
    } catch (error) {
      if (
        error instanceof MapAccessError &&
        error.code === "TRIP_NOT_FOUND"
      ) {
        memberAuth = null;
      } else if (error instanceof MapAccessError) {
        return apiError(error.status, error.code, error.message);
      } else if (error instanceof MockServiceError) {
        return apiError(error.status, error.code, error.message, error.field);
      } else {
        throw error;
      }
    }
  }

  const consumeQuota = async () => {
    if (memberAuth) {
      await consumeMapQuota(memberAuth);
    } else {
      await consumePublicMapQuota({ scopeKey: publicScope });
    }
  };

  const resolvedLegs = await mapWithConcurrency(legs, 2, async (leg) => {
    const fromBd = toBd09Coords(
      [leg.from.lng, leg.from.lat],
      leg.from.coordSystem,
    );
    const toBd = toBd09Coords([leg.to.lng, leg.to.lat], leg.to.coordSystem);
    const requestedMode: BaiduRouteMode =
      !leg.mode || leg.mode === "auto"
        ? chooseAutoBaiduMode(fromBd, toBd, cleanCity)
        : leg.mode === "transit" && !cleanCity
          ? "driving"
          : leg.mode;

    const fallbackResult = (): ResolvedDayRouteLeg => {
      const km = haversineKm(fromBd, toBd);
      const speedKmh =
        requestedMode === "walking"
          ? 4.2
          : requestedMode === "riding"
            ? 12
            : requestedMode === "transit"
              ? 18
              : 26;
      return {
        id: leg.id,
        ok: false,
        source: "fallback",
        baiduMode: requestedMode,
        transitMode: toTransitMode(requestedMode),
        distanceMeters: Math.round(km * 1000),
        durationMinutes: Math.max(2, Math.round((km / speedKmh) * 60)),
        polyline: [fromBd, toBd],
      };
    };

    const queryMode = async (
      mode: BaiduRouteMode,
    ): Promise<ResolvedDayRouteLeg | null> => {
      const routeInput = {
        mode,
        origin: {
          name: leg.from.name,
          longitude: fromBd[0],
          latitude: fromBd[1],
        },
        destination: {
          name: leg.to.name,
          longitude: toBd[0],
          latitude: toBd[1],
        },
        ...(mode === "transit" && cleanCity ? { city: cleanCity } : {}),
      };
      const key = routeCacheKey(routeInput);
      const cached = await getCachedMapRoutePersistent(key);
      if (cached && cached.routes.length > 0) {
        const best = cached.routes[0];
        const poly = downsampleTuplePolyline(best.polyline);
        return {
          id: leg.id,
          ok: true,
          source: "baidu",
          baiduMode: mode,
          transitMode: toTransitMode(mode),
          distanceMeters: best.distanceMeters,
          durationMinutes: best.durationMinutes,
          summary: best.summary,
          polyline: poly.length >= 2 ? poly : [fromBd, toBd],
          cached: true,
          stale: cached.stale,
        };
      }

      try {
        await consumeQuota();
      } catch (error) {
        if (
          error instanceof MapAccessError &&
          error.code === "MAP_DAILY_QUOTA_EXHAUSTED"
        ) {
          const stale = await getCachedMapRoutePersistent(key, {
            allowStale: true,
          });
          if (stale && stale.routes.length > 0) {
            const best = stale.routes[0];
            const poly = downsampleTuplePolyline(best.polyline);
            return {
              id: leg.id,
              ok: true,
              source: "baidu",
              baiduMode: mode,
              transitMode: toTransitMode(mode),
              distanceMeters: best.distanceMeters,
              durationMinutes: best.durationMinutes,
              summary: best.summary,
              polyline: poly.length >= 2 ? poly : [fromBd, toBd],
              cached: true,
              stale: true,
            };
          }
        }
        throw error;
      }

      const result = await searchBaiduRoutes(routeInput);
      await cacheMapRoute(key, result);
      if (result.routes.length === 0) return null;
      const best = result.routes[0];
      const poly = downsampleTuplePolyline(best.polyline);
      return {
        id: leg.id,
        ok: true,
        source: "baidu",
        baiduMode: mode,
        transitMode: toTransitMode(mode),
        distanceMeters: best.distanceMeters,
        durationMinutes: best.durationMinutes,
        summary: best.summary,
        polyline: poly.length >= 2 ? poly : [fromBd, toBd],
        cached: false,
      };
    };

    try {
      const primary = await queryMode(requestedMode);
      if (primary) return primary;
      if (requestedMode === "transit") {
        const drivingFallback = await queryMode("driving");
        if (drivingFallback) return drivingFallback;
      }
      return fallbackResult();
    } catch (error) {
      if (
        error instanceof MapAccessError ||
        error instanceof MapProviderError
      ) {
        return fallbackResult();
      }
      return fallbackResult();
    }
  });

  return apiSuccess({ legs: resolvedLegs });
}
