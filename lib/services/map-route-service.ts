import { z } from "zod";

import {
  BaiduRouteInputSchema,
  searchBaiduRoutes,
} from "@/lib/providers";
import {
  authorizeMapAccess,
  cacheMapRoute,
  consumeMapQuota,
  getCachedMapRoute,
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
  const cached = getCachedMapRoute(cacheKey);
  if (cached) {
    return {
      ...cached,
      cached: true,
    };
  }

  consumeMapQuota({
    tripId: parsed.tripId,
    memberId: access.memberId,
  });
  const result = await searchBaiduRoutes(routeInput);
  cacheMapRoute(cacheKey, result);
  return {
    ...result,
    cached: false,
  };
}
