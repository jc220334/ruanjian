import { z } from "zod";

import {
  BaiduStaticRouteInputSchema,
  fetchBaiduStaticRouteImage,
} from "@/lib/providers";
import {
  authorizeMapAccess,
  consumeMapQuota,
} from "@/lib/maps/map-access";

const AuthenticatedRouteImageInputSchema = BaiduStaticRouteInputSchema.and(
  z.object({
    tripId: z.string().trim().min(1),
  }),
);

export async function renderAuthenticatedMapRouteImage(params: {
  request: Request;
  body: unknown;
}) {
  const parsed = AuthenticatedRouteImageInputSchema.parse(params.body);
  const access = await authorizeMapAccess({
    request: params.request,
    tripId: parsed.tripId,
  });
  await consumeMapQuota({
    tripId: parsed.tripId,
    memberId: access.memberId,
  });
  return fetchBaiduStaticRouteImage({
    points: parsed.points,
    width: parsed.width,
    height: parsed.height,
    withPath: parsed.withPath,
  });
}
