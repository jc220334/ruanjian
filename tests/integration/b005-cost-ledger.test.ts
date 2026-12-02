import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  GET as getCostsRoute,
  POST as createCostRoute,
} from "@/app/api/trips/[tripId]/costs/route";
import {
  DELETE as deleteCostRoute,
  PATCH as updateCostRoute,
} from "@/app/api/trips/[tripId]/costs/[costId]/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createMemberSession } from "@/lib/db-services/member-service";
import { createTripInDatabase } from "@/lib/db-services/trip-service";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";
import { resetMockStore } from "@/lib/mock-services/store";
import {
  createCostItem,
  deleteCostItem,
  getCostLedger,
  updateCostItem,
} from "@/lib/services/cost-ledger-service";
import type { CostLedgerResponse } from "@/types/trip";

const createdTripIds: string[] = [];

function requestWithMember(
  path: string,
  memberId: string,
  init?: RequestInit,
) {
  return new Request(`http://localhost${path}`, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      "X-Demo-Member-Id": memberId,
      "Content-Type": "application/json",
    },
  });
}

function requestWithToken(path: string, token: string, init?: RequestInit) {
  return new Request(`http://localhost${path}`, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      "Content-Type": "application/json",
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
  });
}

beforeEach(() => {
  resetMockStore();
  vi.stubEnv("TRIP_DATA_MODE", "mock");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  if (createdTripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: { id: { in: createdTripIds.splice(0) } },
    });
  }
});

describe("B-005 cost ledger", () => {
  it("returns team totals while redacting other members' budgets and detail amounts", async () => {
    const ledger = await getCostLedger(
      requestWithMember("/api/costs", "member-a"),
      DEMO_TRIP_ID,
    );
    const self = ledger.memberBudgets.find(
      (item) => item.memberId === "member-a",
    );
    const peer = ledger.memberBudgets.find(
      (item) => item.memberId === "member-b",
    );

    expect(ledger.isDemo).toBe(true);
    expect(ledger.teamTotalCents).toBe(198000);
    expect(self).toMatchObject({
      memberId: "member-a",
      maxBudgetCents: 40000,
      isRedactedForViewer: false,
    });
    expect(peer).toMatchObject({
      memberId: "member-b",
      maxBudgetCents: null,
      branchCents: null,
      totalCents: null,
      isRedactedForViewer: true,
    });
    expect(
      ledger.memberBudgets.reduce(
        (sum, item) => sum + (item.totalCents ?? 0),
        0,
      ),
    ).toBe(self!.totalCents);
  });

  it("exposes a readable costs endpoint and hides other members' personal items", async () => {
    await createCostItem(
      requestWithMember("/api/costs", "member-b"),
      DEMO_TRIP_ID,
      {
        title: "成员乙私人费用",
        amountCents: 1000,
        scope: "personal",
        participantIds: ["member-b"],
        source: "mock",
      },
    );

    const response = await getCostsRoute(
      requestWithMember("/api/costs", "member-a"),
      { params: Promise.resolve({ tripId: DEMO_TRIP_ID }) },
    );
    const payload = (await response.json()) as {
      data: CostLedgerResponse;
    };

    expect(response.status).toBe(200);
    expect(payload.data.teamTotalCents).toBe(199000);
    expect(
      payload.data.items.some((item) => item.title === "成员乙私人费用"),
    ).toBe(false);
  });

  it("supports create, update and delete through the HTTP routes", async () => {
    const createdResponse = await createCostRoute(
      requestWithMember(
        `/api/trips/${DEMO_TRIP_ID}/costs`,
        "member-b",
        {
          method: "POST",
          body: JSON.stringify({
            title: "HTTP个人费用",
            amountCents: 800,
            scope: "personal",
            participantIds: ["member-b"],
          }),
        },
      ),
      { params: Promise.resolve({ tripId: DEMO_TRIP_ID }) },
    );
    const created = (await createdResponse.json()) as {
      data: { item: { id: string }, ledger: CostLedgerResponse };
    };
    expect(createdResponse.status).toBe(201);

    const updatedResponse = await updateCostRoute(
      requestWithMember(
        `/api/trips/${DEMO_TRIP_ID}/costs/${created.data.item.id}`,
        "member-b",
        {
          method: "PATCH",
          body: JSON.stringify({ amountCents: 900 }),
        },
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          costId: created.data.item.id,
        }),
      },
    );
    const updated = (await updatedResponse.json()) as {
      data: { item: { amountCents: number } };
    };
    expect(updated.data.item.amountCents).toBe(900);

    const deletedResponse = await deleteCostRoute(
      requestWithMember(
        `/api/trips/${DEMO_TRIP_ID}/costs/${created.data.item.id}`,
        "member-b",
        { method: "DELETE" },
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          costId: created.data.item.id,
        }),
      },
    );
    const deleted = (await deletedResponse.json()) as {
      data: CostLedgerResponse;
    };
    expect(deletedResponse.status).toBe(200);
    expect(deleted.data.teamTotalCents).toBe(198000);
  });

  it("enforces shared, personal and branch permissions", async () => {
    await expect(
      createCostItem(
        requestWithMember("/api/costs", "member-b"),
        DEMO_TRIP_ID,
        {
          title: "普通成员创建共同费用",
          amountCents: 1000,
          scope: "shared",
          participantIds: ["member-a", "member-b"],
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    const personal = await createCostItem(
      requestWithMember("/api/costs", "member-b"),
      DEMO_TRIP_ID,
      {
        title: "个人费用",
        amountCents: 1200,
        scope: "personal",
        participantIds: ["member-b"],
      },
    );
    expect(personal.ledger.teamTotalCents).toBe(199200);

    const updated = await updateCostItem(
      requestWithMember("/api/costs", "member-b"),
      DEMO_TRIP_ID,
      personal.item.id,
      {
        amountCents: 1500,
      },
    );
    expect(updated.item.amountCents).toBe(1500);

    const afterDelete = await deleteCostItem(
      requestWithMember("/api/costs", "member-b"),
      DEMO_TRIP_ID,
      personal.item.id,
    );
    expect(afterDelete.teamTotalCents).toBe(198000);
  });

  it("allocates integer-cent remainders deterministically in the database", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    const created = await createTripInDatabase({
      title: "B005记账测试",
      origin: "北京",
      destinationPreference: "古镇",
      expectedMemberCount: 2,
      startAt: "2026-12-12T09:00:00+08:00",
      endAt: "2026-12-13T20:00:00+08:00",
      organizer: { name: "发起人", maxBudgetCents: 30000 },
      sharedPreferences: [],
      initialConstraints: [],
      mustTravelTogether: false,
    });
    createdTripIds.push(created.tripId);
    const joined = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name: "成员甲",
    });

    const organizerRequest = requestWithToken(
      `/api/trips/${created.tripId}/costs`,
      created.sessionToken,
    );
    const createdCost = await createCostItem(
      organizerRequest,
      created.tripId,
      {
        title: "共同费用101分",
        amountCents: 101,
        scope: "shared",
        participantIds: [created.memberId, joined.member.memberId],
        source: "mock",
      },
    );

    expect(createdCost.ledger.teamTotalCents).toBe(101);
    expect(createdCost.ledger.memberBudgets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          memberId: created.memberId,
          totalCents: 51,
          isRedactedForViewer: false,
        }),
        expect.objectContaining({
          memberId: joined.member.memberId,
          totalCents: null,
          maxBudgetCents: null,
          isRedactedForViewer: true,
        }),
      ]),
    );

    await expect(
      createCostItem(
        requestWithToken(
          `/api/trips/${created.tripId}/costs`,
          joined.token,
        ),
        created.tripId,
        {
          title: "普通成员共同费用",
          amountCents: 100,
          scope: "shared",
          participantIds: [created.memberId, joined.member.memberId],
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });
});
