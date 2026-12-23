import { getDatabaseWorkspace, isDatabaseMode } from "@/lib/db-services/trip-service";
import { getWorkspace } from "@/lib/mock-services/trip-service";
import { resolveConcreteDestination } from "@/lib/destination-intent";
import type { TripWorkspaceV04 } from "@/types/trip";

export type PlanAgentContext = {
  tripId: string;
  isDemo: boolean;
  destination: string;
  lodging: {
    name: string;
    address: string;
    latitude: number;
    longitude: number;
  } | null;
  selectedPlaces: Array<{
    id?: string;
    name: string;
    address?: string;
    city?: string;
    category?: string;
    latitude: number;
    longitude: number;
    openingHours?: string | null;
    ticketPriceCents?: number | null;
  }>;
  origin: string;
  startAt: string;
  endAt: string;
  members: Array<{
    id: string;
    name: string;
    role: string;
    budgetStatus: string;
  }>;
  confirmedSignals: Array<{
    id: string;
    memberId: string | null;
    kind: string;
    hardness: string;
    content: string;
  }>;
  agreed: string[];
  conflicts: Array<{
    id: string;
    severity: string;
    title: string;
    resolutionStatus: string;
  }>;
  sharedState: TripWorkspaceV04["sharedState"];
};

export async function buildPlanAgentContext(
  request: Request,
  tripId: string,
): Promise<PlanAgentContext> {
  const workspace: TripWorkspaceV04 = isDatabaseMode()
    ? await getDatabaseWorkspace(request, tripId)
    : {
        ...getWorkspace(tripId),
        sharedState: {
          currentPlanId: null,
          currentVersion: 0,
          publishedByMemberId: null,
          publishedAt: null,
          lastUpdatedAt: new Date().toISOString(),
          pendingConflictMemberIds: [],
          unresolvedBlockingConflictIds: [],
        },
      };

  return {
    tripId,
    isDemo: workspace.trip.isDemo,
    destination:
      resolveConcreteDestination(workspace.trip.destinationPreference) ??
      (workspace.trip.isDemo ? "青岛" : ""),
    lodging: workspace.lodging
      ? {
          name: workspace.lodging.name,
          address: workspace.lodging.address,
          latitude: workspace.lodging.latitude,
          longitude: workspace.lodging.longitude,
        }
      : null,
    selectedPlaces: [],
    origin: workspace.trip.origin,
    startAt: workspace.trip.startAt,
    endAt: workspace.trip.endAt,
    members: workspace.members.map((member) => ({
      id: member.id,
      name: member.name,
      role: member.role,
      budgetStatus: member.budgetStatus,
    })),
    confirmedSignals: workspace.signals
      .filter((signal) => signal.status === "confirmed")
      .map((signal) => ({
        id: signal.id,
        memberId: signal.memberId,
        kind: signal.kind,
        hardness: signal.hardness,
        content: signal.content,
      })),
    agreed: workspace.consensus.agreed,
    conflicts: workspace.consensus.conflicts.map((conflict) => ({
      id: conflict.id,
      severity: conflict.severity,
      title: conflict.title,
      resolutionStatus: conflict.resolutionStatus,
    })),
    sharedState: workspace.sharedState,
  };
}
