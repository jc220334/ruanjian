import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as confirmRideRoute } from "@/app/api/trips/[tripId]/rides/order-confirm/route";
import { POST as createRideDraftRoute } from "@/app/api/trips/[tripId]/rides/order-draft/route";
import { GET as getRideOrderRoute } from "@/app/api/trips/[tripId]/rides/orders/[orderId]/route";
import { POST as quoteRideRoute } from "@/app/api/trips/[tripId]/rides/quote/route";
import { POST as searchTransportRoute } from "@/app/api/trips/[tripId]/transport/search/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createMemberSession } from "@/lib/db-services/member-service";
import { createTripInDatabase } from "@/lib/db-services/trip-service";

const createdTripIds: string[] = [];

function authedPost(path: string, token: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
    body: JSON.stringify(body),
  });
}

function authedGet(path: string, token: string): Request {
  return new Request(`http://localhost${path}`, {
    method: "GET",
    headers: {
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
  });
}

async function createDbTrip(title: string, memberNames: string[] = []) {
  const created = await createTripInDatabase({
    title,
    origin: "北京",
    destinationPreference: "青岛",
    expectedMemberCount: 1 + memberNames.length,
    startAt: "2026-12-12T09:00:00+08:00",
    endAt: "2026-12-13T20:00:00+08:00",
    organizer: { name: "发起人", maxBudgetCents: 60000 },
    sharedPreferences: [],
    initialConstraints: [],
    mustTravelTogether: true,
  });
  createdTripIds.push(created.tripId);

  const memberIds = [created.memberId];
  for (const name of memberNames) {
    const joined = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name,
    });
    memberIds.push(joined.member.memberId);
  }
  return { ...created, memberIds };
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "db");
  vi.stubEnv("RIDE_PROVIDER_MODE", "mock");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  const tripIds = [...createdTripIds];
  createdTripIds.length = 0;
  for (const tripId of tripIds) {
    await prisma.mapCacheEntry.deleteMany({
      where: {
        OR: [
          { key: { startsWith: `ride-quote:${tripId}:` } },
          { key: { startsWith: `ride-order:${tripId}:` } },
        ],
      },
    });
    await prisma.trip.deleteMany({ where: { id: tripId } });
  }
});

describe("B-006 travel and ride services in DB mode", () => {
  it("supports real DB trips, persists ride orders across memory resets, and isolates trips", async () => {
    const tripA = await createDbTrip("DB交通测试A", ["小王", "小李", "小周", "小陈"]);
    const tripB = await createDbTrip("DB交通测试B");

    const searchRes = await searchTransportRoute(
      authedPost(`/api/trips/${tripA.tripId}/transport/search`, tripA.sessionToken, {
        origin: "北京",
        destination: "青岛",
        departDate: "2026-12-12",
        returnDate: "2026-12-13",
        passengers: 5,
        mode: "all",
      }),
      { params: Promise.resolve({ tripId: tripA.tripId }) },
    );
    const searchPayload = (await searchRes.json()) as {
      data: { isDemo: boolean; offers: unknown[] };
    };
    expect(searchRes.status).toBe(200);
    expect(searchPayload.data.isDemo).toBe(false);
    expect(searchPayload.data.offers).toHaveLength(3);

    const quoteRes = await quoteRideRoute(
      authedPost(`/api/trips/${tripA.tripId}/rides/quote`, tripA.sessionToken, {
        origin: "酒店",
        destination: "栈桥",
        passengerCount: 5,
        departAt: "2026-12-12T15:00:00+08:00",
      }),
      { params: Promise.resolve({ tripId: tripA.tripId }) },
    );
    const quotePayload = (await quoteRes.json()) as {
      data: {
        isDemo: boolean;
        quotes: Array<{
          quoteId: string;
          vehicleType: string;
          estimatedPriceCents: number;
        }>;
        optionDetails: Array<{
          quoteId: string;
          assignments: Array<{ passengerIds: string[] }>;
        }>;
      };
    };
    expect(quoteRes.status).toBe(200);
    expect(quotePayload.data.isDemo).toBe(false);

    const sevenSeat = quotePayload.data.quotes.find(
      (q) => q.vehicleType === "七座商务车",
    )!;
    const sevenSeatDetail = quotePayload.data.optionDetails.find(
      (d) => d.quoteId === sevenSeat.quoteId,
    )!;
    expect(sevenSeatDetail.assignments[0].passengerIds).toEqual(tripA.memberIds);

    // Cross-trip quote isolation
    const crossQuoteRes = await createRideDraftRoute(
      authedPost(`/api/trips/${tripB.tripId}/rides/order-draft`, tripB.sessionToken, {
        quoteId: sevenSeat.quoteId,
        passengerIds: tripB.memberIds,
      }),
      { params: Promise.resolve({ tripId: tripB.tripId }) },
    );
    expect(crossQuoteRes.status).toBe(404);

    // Draft -> confirm
    const draftRes = await createRideDraftRoute(
      authedPost(`/api/trips/${tripA.tripId}/rides/order-draft`, tripA.sessionToken, {
        quoteId: sevenSeat.quoteId,
        passengerIds: tripA.memberIds,
      }),
      { params: Promise.resolve({ tripId: tripA.tripId }) },
    );
    const draftPayload = (await draftRes.json()) as {
      data: {
        isDemo: boolean;
        order: { orderId: string; status: string };
        confirmationToken: string;
        dispatchPerformed: boolean;
      };
    };
    expect(draftRes.status).toBe(200);
    expect(draftPayload.data.isDemo).toBe(false);
    expect(draftPayload.data.dispatchPerformed).toBe(false);

    // Simulate process restart clearing in-memory provider & scope maps
    const globals = globalThis as Record<string, unknown>;
    delete globals.__mockRideProviderState;
    delete globals.__weekendTravelOptionsScope;

    const confirmRes = await confirmRideRoute(
      authedPost(`/api/trips/${tripA.tripId}/rides/order-confirm`, tripA.sessionToken, {
        draftId: draftPayload.data.order.orderId,
        userConfirmationToken: draftPayload.data.confirmationToken,
        confirmedPriceCents: sevenSeat.estimatedPriceCents,
      }),
      { params: Promise.resolve({ tripId: tripA.tripId }) },
    );
    const confirmPayload = (await confirmRes.json()) as {
      data: {
        isDemo: boolean;
        dispatchPerformed: boolean;
        order: { status: string; userConfirmedPriceCents: number | null };
      };
    };
    expect(confirmRes.status).toBe(200);
    expect(confirmPayload.data.isDemo).toBe(false);
    expect(confirmPayload.data.dispatchPerformed).toBe(false);
    expect(confirmPayload.data.order.status).toBe("matching");
    expect(confirmPayload.data.order.userConfirmedPriceCents).toBe(
      sevenSeat.estimatedPriceCents,
    );

    // Replay is blocked
    const replayRes = await confirmRideRoute(
      authedPost(`/api/trips/${tripA.tripId}/rides/order-confirm`, tripA.sessionToken, {
        draftId: draftPayload.data.order.orderId,
        userConfirmationToken: draftPayload.data.confirmationToken,
        confirmedPriceCents: sevenSeat.estimatedPriceCents,
      }),
      { params: Promise.resolve({ tripId: tripA.tripId }) },
    );
    expect(replayRes.status).toBe(409);

    // Simulate another restart before GET
    delete globals.__mockRideProviderState;
    delete globals.__weekendTravelOptionsScope;

    const getRes = await getRideOrderRoute(
      authedGet(
        `/api/trips/${tripA.tripId}/rides/orders/${draftPayload.data.order.orderId}`,
        tripA.sessionToken,
      ),
      {
        params: Promise.resolve({
          tripId: tripA.tripId,
          orderId: draftPayload.data.order.orderId,
        }),
      },
    );
    const getPayload = (await getRes.json()) as {
      data: { isDemo: boolean; order: { status: string } };
    };
    expect(getRes.status).toBe(200);
    expect(getPayload.data.isDemo).toBe(false);
    expect(getPayload.data.order.status).toBe("matching");

    // Cross-trip order isolation
    const crossOrderRes = await getRideOrderRoute(
      authedGet(
        `/api/trips/${tripB.tripId}/rides/orders/${draftPayload.data.order.orderId}`,
        tripB.sessionToken,
      ),
      {
        params: Promise.resolve({
          tripId: tripB.tripId,
          orderId: draftPayload.data.order.orderId,
        }),
      },
    );
    expect(crossOrderRes.status).toBe(404);
  });
});
