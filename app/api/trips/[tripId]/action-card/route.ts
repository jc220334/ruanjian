import { apiSuccess } from "@/lib/api-response";
import { verifyCalendarFeedToken } from "@/lib/auth/token";
import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { isDatabaseMode, parseWorkspaceJson } from "@/lib/db-services/trip-service";
import { MockServiceError } from "@/lib/mock-services/errors";
import { getMockStore, isDemoTrip } from "@/lib/mock-services/store";
import { handleRouteError } from "@/lib/route-error";
import type { FinalTripPlan } from "@/types/trip";

/**
 * Low-sensitivity Light Action Card JSON endpoint for OPPO negative-screen /
 * Wear Engine / Fluid Cloud / Car+ Carlink or OS desktop widget integrations.
 * Strictly excludes private budgets, peer statuses, and negotiation texts.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    const token = new URL(request.url).searchParams.get("token")?.trim();

    if (token) {
      const claims = verifyCalendarFeedToken(token);
      if (!claims || claims.tripId !== tripId) {
        throw new MockServiceError(401, "SESSION_INVALID", "卡片令牌无效");
      }
    } else if (isDatabaseMode() && !isDemoTrip(tripId)) {
      await getActiveMemberContext(request, tripId);
    } else if (!isDemoTrip(tripId)) {
      throw new MockServiceError(401, "SESSION_INVALID", "请先登录");
    }

    const nowMs = Date.now();

    if (isDemoTrip(tripId)) {
      const state = getMockStore();
      const final =
        state.finalPlans[state.selectedPlanId ?? "plan-experience"] ??
        Object.values(state.finalPlans)[0] ??
        null;
      const upcoming = final?.sharedSegments.find(
        (s) => Date.parse(s.endAt) >= nowMs,
      ) ?? final?.sharedSegments[0] ?? null;
      const countdownMinutes = upcoming
        ? Math.max(0, Math.round((Date.parse(upcoming.startAt) - nowMs) / 60_000))
        : null;
      return apiSuccess({
        schemaVersion: "1.0",
        tripId,
        title: final?.title ?? state.workspace.trip.title,
        version: final?.version ?? 0,
        destination: state.workspace.trip.destinationPreference,
        nextStop: upcoming
          ? {
              title: upcoming.title,
              location: upcoming.location,
              startAt: upcoming.startAt,
              endAt: upcoming.endAt,
            }
          : null,
        countdownMinutes,
        meetupLocation: upcoming?.location ?? null,
        pendingTaskCount: (final?.tasks ?? []).filter((t) => t.status !== "done").length,
        quickUrl: `/trips/${tripId}/plan`,
        oppoCardHints: {
          fluidCloudTitle: upcoming ? upcoming.title : state.workspace.trip.title,
          capsuleText:
            countdownMinutes !== null && upcoming
              ? `${countdownMinutes}分钟后 · ${upcoming.title.slice(0, 12)}`
              : "查看行程",
          watchSummary: upcoming
            ? `${upcoming.title} @ ${upcoming.location}`
            : state.workspace.trip.title,
          carLinkDestination: upcoming?.location ?? state.workspace.trip.destinationPreference,
        },
      });
    }

    const trip = await prisma.trip.findUnique({
      where: { id: tripId },
      include: {
        versions: {
          where: { status: "published" },
          orderBy: { version: "desc" },
          take: 1,
        },
      },
    });
    if (!trip) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const stored = parseWorkspaceJson(trip.workspaceJson);
    const final = trip.versions[0]
      ? (JSON.parse(trip.versions[0].snapshotJson) as FinalTripPlan)
      : null;
    const upcoming = final?.sharedSegments
      .slice()
      .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
      .find((s) => Date.parse(s.endAt) >= nowMs) ?? final?.sharedSegments[0] ?? null;
    const countdownMinutes = upcoming
      ? Math.max(0, Math.round((Date.parse(upcoming.startAt) - nowMs) / 60_000))
      : null;
    const pendingTaskCount = (stored.tasks ?? []).filter(
      (t) => t.status !== "done",
    ).length;

    return apiSuccess({
      schemaVersion: "1.0",
      tripId: trip.id,
      title: final?.title ?? trip.title,
      version: trip.currentVersion,
      destination: trip.destination ?? trip.destinationPreference,
      nextStop: upcoming
        ? {
            title: upcoming.title,
            location: upcoming.location,
            startAt: upcoming.startAt,
            endAt: upcoming.endAt,
          }
        : null,
      countdownMinutes,
      meetupLocation: upcoming?.location ?? null,
      pendingTaskCount,
      quickUrl: `/trips/${trip.id}/plan`,
      oppoCardHints: {
        fluidCloudTitle: upcoming ? upcoming.title : trip.title,
        capsuleText:
          countdownMinutes !== null && upcoming
            ? `${countdownMinutes}分钟后 · ${upcoming.title.slice(0, 12)}`
            : `v${trip.currentVersion} 行程已就绪`,
        watchSummary: upcoming
          ? `${upcoming.title} @ ${upcoming.location}`
          : trip.title,
        carLinkDestination:
          upcoming?.location ?? trip.destination ?? trip.destinationPreference,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
