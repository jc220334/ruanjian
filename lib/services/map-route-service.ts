import { z } from "zod";

import {
  BaiduRouteInputSchema,
  searchBaiduRoutes,
} from "@/lib/providers";
import {
  MapAccessError,
  authorizeMapAccess,
  cacheMapRoute,
  consumeMapQuota,
  getCachedMapRoutePersistent,
  routeCacheKey,
} from "@/lib/maps/map-access";

export const TripMapRouteInputSchema = BaiduRouteInputSchema.and(
  z.object({
    tripId: z.string().trim().min(1),
  }),
);
export type TripMapRouteInput = z.infer<typeof TripMapRouteInputSchema>;

export async function searchAuthenticatedMapRoutes(params: {
  request: Request;
  body: unknown;
}) {
  const parsed = TripMapRouteInputSchema.parse(params.body);
  const access = await authorizeMapAccess({
    request: params.request,
    tripId: parsed.tripId,
  });
  const { tripId, ...routeInput } = parsed;
  const cacheKey = routeCacheKey({ tripId, ...routeInput });
  const cached = await getCachedMapRoutePersistent(cacheKey);
  if (cached) {
    return {
      ...cached,
      cached: true,
    };
  }

  try {
    await consumeMapQuota({
      tripId: parsed.tripId,
      memberId: access.memberId,
    });
  } catch (error) {
    if (
      error instanceof MapAccessError &&
      error.code === "MAP_DAILY_QUOTA_EXHAUSTED"
    ) {
      const stale = await getCachedMapRoutePersistent(cacheKey, {
        allowStale: true,
      });
      if (stale) {
        return {
          ...stale,
          cached: true,
          stale: true,
        };
      }
    }
    throw error;
  }
  const result = await searchBaiduRoutes(routeInput);
  await cacheMapRoute(cacheKey, result);
  return {
    ...result,
    cached: false,
  };
}
