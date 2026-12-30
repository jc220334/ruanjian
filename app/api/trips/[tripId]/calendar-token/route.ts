import { apiSuccess } from "@/lib/api-response";
import { createCalendarFeedToken } from "@/lib/auth/token";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { getRequestMemberId, isDemoTrip } from "@/lib/mock-services/store";
import { MockServiceError } from "@/lib/mock-services/errors";
import { handleRouteError } from "@/lib/route-error";

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    let memberId: string;
    if (isDatabaseMode() && !isDemoTrip(tripId)) {
      const ctx = await getActiveMemberContext(request, tripId);
      memberId = ctx.member.id;
    } else if (isDemoTrip(tripId)) {
      memberId = getRequestMemberId(request) || "member-a";
    } else {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }

    const teamToken = createCalendarFeedToken({
      tripId,
      memberId,
      personalOnly: false,
    });
    const mineToken = createCalendarFeedToken({
      tripId,
      memberId,
      personalOnly: true,
    });

    const url = new URL(request.url);
    const origin = url.origin;
    const webcalOrigin = origin.replace(/^https?:\/\//i, "webcal://");
    const teamFeedPath = `/api/trips/${encodeURIComponent(tripId)}/calendar.ics?scope=team&token=${encodeURIComponent(teamToken)}`;
    const mineFeedPath = `/api/trips/${encodeURIComponent(tripId)}/calendar.ics?scope=mine&token=${encodeURIComponent(mineToken)}`;

    return apiSuccess({
      tripId,
      teamFeedPath,
      mineFeedPath,
      teamHttpsUrl: `${origin}${teamFeedPath}`,
      mineHttpsUrl: `${origin}${mineFeedPath}`,
      teamWebcalUrl: `${webcalOrigin}${teamFeedPath}`,
      mineWebcalUrl: `${webcalOrigin}${mineFeedPath}`,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
