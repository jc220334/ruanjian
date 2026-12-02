import {
  DEMO_ORGANIZER_ID,
  DEMO_TRIP_ID,
  demoFinalPlans,
  demoMembers,
  demoPlans,
  demoWorkspace,
} from "@/lib/mock-data/five-person-trip";
import type {
  CostItem,
  FinalTripPlan,
  MemberSummary,
  PlanSummary,
  TripWorkspace,
} from "@/types/trip";

export type MockTripState = {
  workspace: TripWorkspace;
  plans: PlanSummary[];
  finalPlans: Record<string, FinalTripPlan>;
  selectedPlanId: string | null;
  costItems: CostItem[];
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
    costItems: structuredClone(demoFinalPlans["plan-experience"].costItems),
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
  return demoMembers;
}

export function getRequestMemberId(request: Request): string {
  return request.headers.get("x-demo-member-id") ?? DEMO_ORGANIZER_ID;
}

export function isDemoTrip(tripId: string): boolean {
  return tripId === DEMO_TRIP_ID;
}
