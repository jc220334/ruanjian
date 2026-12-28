import { prisma } from "@/lib/db";
import {
  convertFinalPlanToEditorialTrip,
  CURATED_TRIP_PLANS,
  DEMO_FIVE_PERSON_TRAVELOGUE,
  getCuratedTripById,
  inferCityProfile,
} from "@/lib/editorial-trips";
import { hydrateFinalPlanCoordinates } from "@/lib/editorial-plan-coordinates";
import { recalculateDayTransits } from "@/lib/geo-utils";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";
import { geocodeBaiduAddress } from "@/lib/providers";
import { ACCENT_PALETTES, resolveDestinationAccent } from "@/lib/theme-accents";
import type { TripPlan } from "@/types/editorial-trip";
import type { FinalTripPlan, PlanSummary } from "@/types/trip";

/**
 * 在服务端解析任意 /trip/[id] 或 /share/[id] 对应的空间行程数据：
 * 1) 精选策展模板 ID；
 * 2) demo-five-person 五人协作演示；
 * 3) Prisma 数据库中的真实多人旅行（含未发布候选方案兜底）。
 */
export async function resolveEditorialTripServer(
  id: string,
): Promise<TripPlan | null> {
  const curated = getCuratedTripById(id);
  if (curated) return curated;

  if (id === DEMO_TRIP_ID) {
    return DEMO_FIVE_PERSON_TRAVELOGUE;
  }

  try {
    const trip = await prisma.trip.findUnique({
      where: { id },
      include: {
        members: true,
        plans: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!trip) return null;

    const targetPlan =
      trip.plans.find((p) => p.id === trip.currentPlanId) ?? trip.plans[0];

    if (targetPlan?.finalPayloadJson) {
      let parsedFinal = JSON.parse(
        targetPlan.finalPayloadJson,
      ) as FinalTripPlan;
      const destinationText =
        trip.destination ?? trip.destinationPreference ?? undefined;
      if (
        process.env.MAP_API_KEY?.trim() &&
        process.env.VITEST !== "true"
      ) {
        const hydrated = await hydrateFinalPlanCoordinates(
          parsedFinal,
          destinationText,
          geocodeBaiduAddress,
        );
        if (hydrated.changed) {
          parsedFinal = hydrated.plan;
          try {
            await prisma.plan.update({
              where: { id: targetPlan.id },
              data: { finalPayloadJson: JSON.stringify(parsedFinal) },
            });
          } catch {
            // 坐标已用于本次渲染；缓存写入失败不应阻断工作台。
          }
        }
      }
      return convertFinalPlanToEditorialTrip(parsedFinal, {
        trip: {
          id: trip.id,
          title: trip.title,
          origin: trip.origin,
          destinationPreference:
            trip.destination ?? trip.destinationPreference,
          expectedMemberCount: trip.expectedMemberCount,
          startAt: trip.startAt.toISOString(),
          endAt: trip.endAt.toISOString(),
          status: trip.status as FinalTripPlan["status"],
          isDemo: false,
        },
        members: trip.members.map((m) => ({
          id: m.id,
          name: m.name,
          role: (m.role === "organizer" ? "organizer" : "member"),
          budgetStatus: "within",
        })),
        signals: [],
        consensus: { agreed: [], conflicts: [], unknowns: [] },
        nextPage: `/trips/${trip.id}/plan`,
      });
    }

    const summaryPlan = targetPlan
      ? (JSON.parse(targetPlan.payloadJson) as PlanSummary)
      : null;
    const destName =
      summaryPlan?.destination ||
      trip.destination ||
      trip.destinationPreference ||
      "青岛";
    const accentKey = resolveDestinationAccent(destName);
    const profile = inferCityProfile(destName);
    const baseTemplate =
      CURATED_TRIP_PLANS.find((t) => destName.includes(t.destination.name)) ??
      CURATED_TRIP_PLANS[0];

    return {
      id: trip.id,
      title: trip.title,
      subtitle: `${trip.origin}出发 · ${trip.members.length} 位同行成员共创`,
      region: destName,
      coverUrl: profile.coverUrl,
      accentKey,
      destination: {
        name: destName,
        themeAccent: ACCENT_PALETTES[accentKey].hex,
        center: profile.center,
      },
      dateRange: {
        start: trip.startAt.toISOString().slice(0, 10),
        end: trip.endAt.toISOString().slice(0, 10),
      },
      pace: "balanced",
      days: baseTemplate.days.map((d) => ({
        ...d,
        items: recalculateDayTransits(d.items),
      })),
      nearbyPois: baseTemplate.nearbyPois,
      estimatedBudgetYuan: summaryPlan
        ? Math.round(summaryPlan.estimatedTotalCostCents / 100)
        : 700,
      likes: 24,
      sourceTripId: trip.id,
      collaborativeUrl: `/trips/${encodeURIComponent(trip.id)}/collaborate`,
      isCoastal: profile.isCoastal,
      isDemo: false,
    };
  } catch {
    return null;
  }
}
