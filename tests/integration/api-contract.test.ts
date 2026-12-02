import { beforeEach, describe, expect, it } from "vitest";

import { GET as getFinalPlan } from "@/app/api/trips/[tripId]/final/route";
import { GET as getPlans } from "@/app/api/trips/[tripId]/plans/route";
import { POST as selectPlan } from "@/app/api/trips/[tripId]/plans/[planId]/select/route";
import { POST as confirmConflict } from "@/app/api/trips/[tripId]/conflicts/[conflictId]/confirm/route";
import { PATCH as updateSignal } from "@/app/api/trips/[tripId]/signals/[signalId]/route";
import { GET as getWorkspace } from "@/app/api/trips/[tripId]/workspace/route";
import { POST as createTrip } from "@/app/api/trips/route";
import {
  DEMO_TRIP_ID,
  demoFinalPlans,
} from "@/lib/mock-data/five-person-trip";
import { resetMockStore } from "@/lib/mock-services/store";
import type {
  ApiError,
  ApiSuccess,
  ConsensusConflict,
  FinalTripPlan,
  MemberSignal,
  PlanList,
  TripWorkspace,
} from "@/types/trip";

function jsonRequest(
  url: string,
  method: string,
  body: unknown,
  memberId?: string,
): Request {
  return new Request(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(memberId ? { "X-Demo-Member-Id": memberId } : {}),
    },
    body: JSON.stringify(body),
  });
}

function tripContext(tripId = DEMO_TRIP_ID) {
  return { params: Promise.resolve({ tripId }) };
}

async function readSuccess<T>(response: Response): Promise<T> {
  expect(response.status).toBeGreaterThanOrEqual(200);
  expect(response.status).toBeLessThan(300);
  return ((await response.json()) as ApiSuccess<T>).data;
}

async function readError(response: Response): Promise<ApiError["error"]> {
  return ((await response.json()) as ApiError).error;
}

describe("four-page mock API contract", () => {
  beforeEach(() => {
    resetMockStore();
  });

  it("creates a demo trip and returns the next page", async () => {
    const response = await createTrip(
      jsonRequest("http://localhost/api/trips", "POST", {
        title: "五个人周末去青岛",
        origin: "北京",
        destinationPreference: "海边",
        expectedMemberCount: 5,
        startAt: "2026-12-05T14:00:00+08:00",
        endAt: "2026-12-06T20:00:00+08:00",
        organizer: {
          name: "小张",
          maxBudgetCents: 40000,
        },
      }),
    );

    expect(response.status).toBe(201);
    const data = await readSuccess<{
      tripId: string;
      nextPage: string;
      isDemo: boolean;
    }>(response);

    expect(data.tripId).toBe(DEMO_TRIP_ID);
    expect(data.isDemo).toBe(true);
    expect(data.nextPage).toBe("/trips/demo-five-person/collaborate");
  });

  it("rejects an invalid date range", async () => {
    const response = await createTrip(
      jsonRequest("http://localhost/api/trips", "POST", {
        title: "错误时间",
        origin: "北京",
        expectedMemberCount: 5,
        startAt: "2026-12-06T20:00:00+08:00",
        endAt: "2026-12-05T14:00:00+08:00",
        organizer: { name: "小张" },
      }),
    );

    expect(response.status).toBe(400);
    expect((await readError(response)).code).toBe("INVALID_REQUEST");
  });

  it("returns the shared workspace without leaking member budgets", async () => {
    const response = await getWorkspace(
      new Request("http://localhost/api/trips/demo-five-person/workspace"),
      tripContext(),
    );
    const workspace = await readSuccess<TripWorkspace>(response);

    expect(workspace.members).toHaveLength(5);
    expect(
      workspace.members.every(
        (member) => !Object.hasOwn(member, "maxBudgetCents"),
      ),
    ).toBe(true);
    expect(workspace.consensus.conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "conflict-return-time",
          severity: "blocking",
        }),
        expect.objectContaining({
          id: "warning-rain",
          severity: "warning",
        }),
      ]),
    );
  });

  it("returns 404 for an unknown trip", async () => {
    const response = await getWorkspace(
      new Request("http://localhost/api/trips/missing/workspace"),
      tripContext("missing"),
    );

    expect(response.status).toBe(404);
    expect((await readError(response)).code).toBe("TRIP_NOT_FOUND");
  });

  it("allows a member to confirm their own signal", async () => {
    const response = await updateSignal(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/signals/signal-comfort-hotel",
        "PATCH",
        { action: "confirm" },
        "member-c",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          signalId: "signal-comfort-hotel",
        }),
      },
    );
    const data = await readSuccess<{ signal: MemberSignal }>(response);

    expect(data.signal.status).toBe("confirmed");
  });

  it("does not allow a member to edit another member's signal", async () => {
    const response = await updateSignal(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/signals/signal-comfort-hotel",
        "PATCH",
        { action: "edit", content: "改成私人内容" },
        "member-d",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          signalId: "signal-comfort-hotel",
        }),
      },
    );

    expect(response.status).toBe(403);
    expect((await readError(response)).code).toBe("FORBIDDEN");
  });

  it("does not allow the organizer to silently edit another member's hard constraint", async () => {
    const response = await updateSignal(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/signals/signal-hard-arrival",
        "PATCH",
        {
          action: "edit",
          content: "周日21:00前到家即可",
          hardness: "soft",
        },
        "member-a",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          signalId: "signal-hard-arrival",
        }),
      },
    );

    expect(response.status).toBe(403);
    expect((await readError(response)).code).toBe("FORBIDDEN");
  });

  it("forbids the organizer from relaxing or rejecting another member's hard constraint", async () => {
    const editResponse = await updateSignal(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/signals/signal-hard-arrival",
        "PATCH",
        { action: "edit", content: "周日几点到都行", hardness: "soft" },
        "member-a",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          signalId: "signal-hard-arrival",
        }),
      },
    );
    expect(editResponse.status).toBe(403);
    expect((await readError(editResponse)).code).toBe("FORBIDDEN");

    const rejectResponse = await updateSignal(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/signals/signal-hard-arrival",
        "PATCH",
        { action: "reject", reason: "取消该约束" },
        "member-a",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          signalId: "signal-hard-arrival",
        }),
      },
    );
    expect(rejectResponse.status).toBe(403);
    expect((await readError(rejectResponse)).code).toBe("FORBIDDEN");

    const workspaceRes = await getWorkspace(
      new Request("http://localhost/api/trips/demo-five-person/workspace"),
      tripContext(),
    );
    const workspace = await readSuccess<TripWorkspace>(workspaceRes);
    const hardSignal = workspace.signals.find(
      (s) => s.id === "signal-hard-arrival",
    );
    expect(hardSignal?.hardness).toBe("hard");
    expect(hardSignal?.status).toBe("confirmed");
    expect(
      workspace.consensus.conflicts.find(
        (c) => c.id === "conflict-return-time",
      )?.resolutionStatus,
    ).toBe("unresolved");
  });

  it("keeps conflict status declined when another affected member accepts after a decline", async () => {
    const declined = await confirmConflict(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/conflicts/conflict-return-time/confirm",
        "POST",
        {
          memberId: "member-b",
          decision: "decline",
        },
        "member-b",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          conflictId: "conflict-return-time",
        }),
      },
    );
    const declinedData = await readSuccess<{ conflict: ConsensusConflict }>(
      declined,
    );
    expect(declinedData.conflict.resolutionStatus).toBe("declined");

    const otherAccepts = await confirmConflict(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/conflicts/conflict-return-time/confirm",
        "POST",
        {
          memberId: "member-c",
          decision: "accept",
        },
        "member-c",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          conflictId: "conflict-return-time",
        }),
      },
    );
    const otherAcceptsData = await readSuccess<{ conflict: ConsensusConflict }>(
      otherAccepts,
    );
    expect(otherAcceptsData.conflict.resolutionStatus).toBe("declined");
    expect(otherAcceptsData.conflict.declinedByMemberIds).toEqual(["member-b"]);
    expect(otherAcceptsData.conflict.confirmedByMemberIds).toEqual(["member-c"]);

    const blockedSelect = await selectPlan(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/plans/plan-experience/select",
        "POST",
        {
          selectedByMemberId: "member-a",
          userConfirmed: true,
        },
        "member-a",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          planId: "plan-experience",
        }),
      },
    );
    expect(blockedSelect.status).toBe(409);

    const recovered = await confirmConflict(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/conflicts/conflict-return-time/confirm",
        "POST",
        {
          memberId: "member-b",
          decision: "accept",
        },
        "member-b",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          conflictId: "conflict-return-time",
        }),
      },
    );
    const recoveredData = await readSuccess<{ conflict: ConsensusConflict }>(
      recovered,
    );
    expect(recoveredData.conflict.resolutionStatus).toBe("resolved");
    expect(recoveredData.conflict.declinedByMemberIds).toEqual([]);
  });

  it("resolves the return conflict after both affected members accept", async () => {
    const first = await confirmConflict(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/conflicts/conflict-return-time/confirm",
        "POST",
        {
          memberId: "member-b",
          decision: "accept",
        },
        "member-b",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          conflictId: "conflict-return-time",
        }),
      },
    );
    const firstData = await readSuccess<{ conflict: ConsensusConflict }>(first);
    expect(firstData.conflict.resolutionStatus).toBe("partially_resolved");

    const second = await confirmConflict(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/conflicts/conflict-return-time/confirm",
        "POST",
        {
          memberId: "member-c",
          decision: "accept",
        },
        "member-c",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          conflictId: "conflict-return-time",
        }),
      },
    );
    const secondData = await readSuccess<{ conflict: ConsensusConflict }>(second);
    expect(secondData.conflict.resolutionStatus).toBe("resolved");
  });

  it("keeps a conflict declined when another member later accepts", async () => {
    const decline = await confirmConflict(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/conflicts/conflict-return-time/confirm",
        "POST",
        {
          memberId: "member-b",
          decision: "decline",
        },
        "member-b",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          conflictId: "conflict-return-time",
        }),
      },
    );
    const declined = await readSuccess<{ conflict: ConsensusConflict }>(decline);
    expect(declined.conflict.resolutionStatus).toBe("declined");

    const accept = await confirmConflict(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/conflicts/conflict-return-time/confirm",
        "POST",
        {
          memberId: "member-c",
          decision: "accept",
        },
        "member-c",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          conflictId: "conflict-return-time",
        }),
      },
    );
    const afterAccept = await readSuccess<{ conflict: ConsensusConflict }>(accept);
    expect(afterAccept.conflict.resolutionStatus).toBe("declined");
  });

  it("returns three plans with private-budget cost estimates", async () => {
    const response = await getPlans(
      new Request("http://localhost/api/trips/demo-five-person/plans"),
      tripContext(),
    );
    const data = await readSuccess<PlanList>(response);

    expect(data.isDemo).toBe(true);
    expect(data.plans).toHaveLength(3);
    expect(data.plans[1]).toMatchObject({
      id: "plan-experience",
      hardConstraintStatus: "needs_confirmation",
      blockingConflictIds: ["conflict-return-time"],
    });
    expect(data.plans[1].memberCosts).toHaveLength(5);
    for (const plan of data.plans) {
      expect(
        plan.memberCosts.reduce(
          (sum, member) => sum + member.estimatedCostCents,
          0,
        ),
      ).toBe(plan.estimatedTotalCostCents);
    }
  });

  it("blocks an ordinary member from publishing a plan", async () => {
    const response = await selectPlan(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/plans/plan-safe/select",
        "POST",
        {
          selectedByMemberId: "member-b",
          userConfirmed: true,
        },
        "member-b",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          planId: "plan-safe",
        }),
      },
    );

    expect(response.status).toBe(403);
    expect((await readError(response)).code).toBe("FORBIDDEN");
  });

  it("rejects a request identity that differs from the publisher", async () => {
    const response = await selectPlan(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/plans/plan-safe/select",
        "POST",
        {
          selectedByMemberId: "member-b",
          userConfirmed: true,
        },
        "member-a",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          planId: "plan-safe",
        }),
      },
    );

    expect(response.status).toBe(403);
    expect((await readError(response)).message).toContain("身份");
  });

  it("blocks the organizer when a blocking conflict is unresolved", async () => {
    const response = await selectPlan(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/plans/plan-experience/select",
        "POST",
        {
          selectedByMemberId: "member-a",
          userConfirmed: true,
        },
        "member-a",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          planId: "plan-experience",
        }),
      },
    );

    expect(response.status).toBe(409);
    expect((await readError(response)).code).toBe(
      "UNRESOLVED_HARD_CONSTRAINT",
    );
  });

  it("returns the final plan corresponding to the selected plan", async () => {
    const selectResponse = await selectPlan(
      jsonRequest(
        "http://localhost/api/trips/demo-five-person/plans/plan-safe/select",
        "POST",
        {
          selectedByMemberId: "member-a",
          userConfirmed: true,
        },
        "member-a",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          planId: "plan-safe",
        }),
      },
    );
    await readSuccess(selectResponse);

    const response = await getFinalPlan(
      new Request("http://localhost/api/trips/demo-five-person/final"),
      tripContext(),
    );
    const finalPlan = await readSuccess<FinalTripPlan>(response);

    expect(finalPlan.planId).toBe("plan-safe");
    expect(finalPlan.title).toBe(demoFinalPlans["plan-safe"].title);
    expect(finalPlan.isDemo).toBe(true);
    expect(
      finalPlan.totals.memberTotals.reduce(
        (sum, member) => sum + member.costCents,
        0,
      ),
    ).toBe(finalPlan.totals.teamTotalCents);
    expect(
      finalPlan.costItems.reduce((sum, item) => sum + item.amountCents, 0),
    ).toBe(finalPlan.totals.teamTotalCents);
  });

  it("requires a selected plan before returning the final plan", async () => {
    const response = await getFinalPlan(
      new Request("http://localhost/api/trips/demo-five-person/final"),
      tripContext(),
    );

    expect(response.status).toBe(409);
    expect((await readError(response)).code).toBe("PLAN_NOT_SELECTED");
  });
});
