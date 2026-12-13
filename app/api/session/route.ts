import {
  apiError,
  apiSuccess,
  appendSetCookies,
} from "@/lib/api-response";
import { buildClearedSessionSetCookies } from "@/lib/auth/session";
import {
  getCurrentMember,
  revokeCurrentSession,
} from "@/lib/db-services/member-service";
import { handleRouteError } from "@/lib/route-error";

export async function GET(request: Request) {
  const tripId = new URL(request.url).searchParams.get("tripId");

  if (!tripId) {
    return apiError(400, "INVALID_REQUEST", "缺少tripId", "tripId");
  }

  try {
    const member = await getCurrentMember(request, tripId);
    return apiSuccess({ member });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(request: Request) {
  const tripId = new URL(request.url).searchParams.get("tripId") ?? undefined;
  try {
    await revokeCurrentSession(request, tripId);
    return appendSetCookies(
      apiSuccess({ signedOut: true, tripId: tripId ?? null }),
      buildClearedSessionSetCookies(request, tripId),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
