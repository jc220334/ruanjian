import { verifyCalendarFeedToken } from "@/lib/auth/token";
import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { getMockStore, getRequestMemberId, isDemoTrip } from "@/lib/mock-services/store";
import { MockServiceError } from "@/lib/mock-services/errors";
import { handleRouteError } from "@/lib/route-error";
import { generateTripIcs } from "@/lib/trip-export";
import type { FinalTripPlan, TripWorkspaceV04 } from "@/types/trip";

async function loadTripFinalForFeed(params: {
  request: Request;
  tripId: string;
}): Promise<{
  final: FinalTripPlan;
  workspace: TripWorkspaceV04 | null;
  viewerMemberId: string;
  personalOnly: boolean;
}> {
  const url = new URL(params.request.url);
  const token = url.searchParams.get("token")?.trim();
  const scopeParam = url.searchParams.get("scope");

  let viewerMemberId = "";
  let personalOnly = scopeParam === "mine";

  if (token) {
    const claims = verifyCalendarFeedToken(token);
    if (!claims || claims.tripId !== params.tripId) {
      throw new MockServiceError(401, "SESSION_INVALID", "日历订阅令牌无效");
    }
    viewerMemberId = claims.memberId;
    if (scopeParam === null) {
      personalOnly = claims.personalOnly;
    }
  } else if (isDatabaseMode() && !isDemoTrip(params.tripId)) {
    const ctx = await getActiveMemberContext(params.request, params.tripId);
    viewerMemberId = ctx.member.id;
  } else if (isDemoTrip(params.tripId)) {
    viewerMemberId = getRequestMemberId(params.request) || "member-a";
  } else {
    throw new MockServiceError(401, "SESSION_INVALID", "请先登录或携带有效订阅令牌");
  }

  if (isDemoTrip(params.tripId)) {
    const state = getMockStore();
    const final =
      state.finalPlans[state.selectedPlanId ?? "plan-experience"] ??
      Object.values(state.finalPlans)[0] ??
      null;
    if (!final) {
      throw new MockServiceError(404, "PLAN_NOT_FOUND", "当前尚无已发布行程");
    }
    return {
      final,
      workspace: null,
      viewerMemberId,
      personalOnly,
    };
  }

  const trip = await prisma.trip.findUnique({
    where: { id: params.tripId },
    include: {
      members: { select: { id: true, name: true, role: true } },
      versions: {
        where: { status: "published" },
        orderBy: { version: "desc" },
        take: 1,
      },
    },
  });
  if (!trip || !trip.versions[0]) {
    throw new MockServiceError(404, "PLAN_NOT_FOUND", "当前尚无已发布行程");
  }
  const final = JSON.parse(trip.versions[0].snapshotJson) as FinalTripPlan;
  const workspace: TripWorkspaceV04 = {
    trip: {
      id: trip.id,
      title: trip.title,
      origin: trip.origin,
      destinationPreference: trip.destinationPreference,
      expectedMemberCount: trip.expectedMemberCount,
      startAt: trip.startAt.toISOString(),
      endAt: trip.endAt.toISOString(),
      status: trip.status as TripWorkspaceV04["trip"]["status"],
      isDemo: false,
    },
    members: trip.members.map((m) => ({
      id: m.id,
      name: m.name,
      role: m.role === "organizer" ? "organizer" : "member",
      budgetStatus: "not_shared",
    })),
    signals: [],
    consensus: { agreed: [], conflicts: [], unknowns: [] },
    nextPage: `/trips/${trip.id}/plan`,
    sharedState: {
      currentPlanId: trip.currentPlanId,
      currentVersion: trip.currentVersion,
      publishedByMemberId: trip.publishedByMemberId,
      publishedAt: trip.publishedAt?.toISOString() ?? null,
      lastUpdatedAt: trip.updatedAt.toISOString(),
      pendingConflictMemberIds: [],
      unresolvedBlockingConflictIds: [],
    },
  };

  return { final, workspace, viewerMemberId, personalOnly };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    const loaded = await loadTripFinalForFeed({ request, tripId });
    const baseIcs = generateTripIcs({
      final: loaded.final,
      workspace: loaded.workspace,
      personalOnly: loaded.personalOnly,
      viewerMemberId: loaded.viewerMemberId,
    });
    const ics = baseIcs.replace(
      "X-WR-TIMEZONE:Asia/Shanghai\r\n",
      "X-WR-TIMEZONE:Asia/Shanghai\r\nX-PUBLISHED-TTL:PT15M\r\nREFRESH-INTERVAL;VALUE=DURATION:PT15M\r\n",
    );

    return new Response(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Cache-Control": "no-cache",
        "Content-Disposition": `inline; filename="trip-${loaded.final.tripId}-v${loaded.final.version}.ics"`,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
