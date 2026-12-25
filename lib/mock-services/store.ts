import {
  DEMO_ORGANIZER_ID,
  DEMO_TRIP_ID,
  demoFinalPlans,
  demoMembers,
  demoPlans,
  demoWorkspace,
} from "@/lib/mock-data/five-person-trip";
import { createDemoGovernance } from "@/lib/services/governance-service";
import type {
  CostItem,
  FinalTripPlan,
  MemberSummary,
  PlanSummary,
  PlanVoteItem,
  TripGovernanceState,
  TripTaskItem,
  TripWorkspace,
} from "@/types/trip";

export type MockTripState = {
  workspace: TripWorkspace;
  plans: PlanSummary[];
  finalPlans: Record<string, FinalTripPlan>;
  selectedPlanId: string | null;
  planVotes: Record<string, PlanVoteItem[]>;
  costItems: CostItem[];
  memberBudgets: Record<string, number | null>;
  tasks: TripTaskItem[];
  settledTransferKeys: string[];
  governance: TripGovernanceState;
  materialApplication: {
    idempotencyKeys: string[];
    lastUpdatedAt: string | null;
  };
};

type MockGlobal = typeof globalThis & {
  __weekendTripMockStore?: MockTripState;
};

function createInitialState(): MockTripState {
  return structuredClone({
    workspace: demoWorkspace,
    plans: demoPlans,
    finalPlans: demoFinalPlans,
    selectedPlanId: null,
    planVotes: {},
    costItems: structuredClone(demoFinalPlans["plan-experience"].costItems),
    memberBudgets: Object.fromEntries(
      demoMembers.map((member) => [
        member.id,
        member.maxBudgetCents ?? null,
      ]),
    ),
    tasks: demoFinalPlans["plan-experience"].tasks.map((task) => ({
      id: task.id,
      title: task.title,
      category: "other" as const,
      ownerMemberId: task.ownerMemberId,
      dueAt: task.dueAt,
      status: task.status === "canceled" ? "done" : task.status,
      updatedAt: new Date().toISOString(),
    })),
    settledTransferKeys: [],
    governance: createDemoGovernance(),
    materialApplication: {
      idempotencyKeys: [],
      lastUpdatedAt: null,
    },
  });
}

export function getMockStore(): MockTripState {
  const scopedGlobal = globalThis as MockGlobal;

  if (!scopedGlobal.__weekendTripMockStore) {
    scopedGlobal.__weekendTripMockStore = createInitialState();
  }

  return scopedGlobal.__weekendTripMockStore;
}

export function resetMockStore(): void {
  const scopedGlobal = globalThis as MockGlobal;
  scopedGlobal.__weekendTripMockStore = createInitialState();
}

export function getMockMembers(): MemberSummary[] {
  const state = getMockStore();
  return demoMembers.map((member) => ({
    ...member,
    maxBudgetCents: state.memberBudgets[member.id] ?? null,
  }));
}

export function getRequestMemberId(request: Request): string {
  return request.headers.get("x-demo-member-id") ?? DEMO_ORGANIZER_ID;
}

export function isDemoTrip(tripId: string): boolean {
  return tripId === DEMO_TRIP_ID;
}
