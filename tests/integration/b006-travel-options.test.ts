import { describe, expect, it } from "vitest";

import { POST as confirmRideRoute } from "@/app/api/trips/[tripId]/rides/order-confirm/route";
import { POST as createRideDraftRoute } from "@/app/api/trips/[tripId]/rides/order-draft/route";
import { POST as quoteRideRoute } from "@/app/api/trips/[tripId]/rides/quote/route";
import { POST as searchTransportRoute } from "@/app/api/trips/[tripId]/transport/search/route";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";

function request(
  path: string,
  body: unknown,
  memberId = "member-a",
): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Demo-Member-Id": memberId,
    },
    body: JSON.stringify(body),
  });
}

const tripContext = { params: Promise.resolve({ tripId: DEMO_TRIP_ID }) };

describe("B-006 travel and ride providers", () => {
  it("queries transport through the unified provider", async () => {
    const response = await searchTransportRoute(
      request(`/api/trips/${DEMO_TRIP_ID}/transport/search`, {
        origin: "北京",
        destination: "青岛",
        departDate: "2026-12-05",
        returnDate: "2026-12-06",
        passengers: 5,
        mode: "all",
      }),
      tripContext,
    );
    const payload = (await response.json()) as {
      data: {
        offers: Array<{ mode: string; confidence: string }>;
        sourceKind: string;
      };
    };

    expect(response.status).toBe(200);
    expect(payload.data.offers.map((offer) => offer.mode).sort()).toEqual([
      "drive",
      "flight",
      "rail",
    ]);
    expect(payload.data.offers.every((offer) => offer.confidence === "mock" || offer.confidence === "estimated")).toBe(true);
    expect(payload.data.sourceKind).toBe("mock_adapter");
  });

  it("never offers a standard five-seat car for five passengers", async () => {
    const response = await quoteRideRoute(
      request(`/api/trips/${DEMO_TRIP_ID}/rides/quote`, {
        origin: "酒店",
        destination: "景点",
        passengerCount: 5,
        departAt: "2026-12-05T18:20:00+08:00",
      }),
      tripContext,
    );
    const payload = (await response.json()) as {
      data: {
        quotes: Array<{
          quoteId: string;
          vehicleType: string;
          maxPassengers: number;
        }>;
        excludedOptions: Array<{ vehicleType: string; reason: string }>;
      };
    };

    expect(response.status).toBe(200);
    expect(payload.data.quotes).toHaveLength(3);
    expect(
      payload.data.quotes.every((quote) => quote.maxPassengers >= 5),
    ).toBe(true);
    expect(payload.data.excludedOptions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ vehicleType: "普通五座车" }),
      ]),
    );
  });

  it("creates a ride draft and requires a single-use user confirmation", async () => {
    const quoteResponse = await quoteRideRoute(
      request(`/api/trips/${DEMO_TRIP_ID}/rides/quote`, {
        origin: "酒店",
        destination: "景点",
        passengerCount: 5,
        departAt: "2026-12-05T18:20:00+08:00",
      }),
      tripContext,
    );
    const quotePayload = (await quoteResponse.json()) as {
      data: {
        quotes: Array<{
          quoteId: string;
          estimatedPriceCents: number;
        }>;
      };
    };
    const quote = quotePayload.data.quotes[0];

    const draftResponse = await createRideDraftRoute(
      request(`/api/trips/${DEMO_TRIP_ID}/rides/order-draft`, {
        quoteId: quote.quoteId,
        passengerIds: [
          "member-a",
          "member-b",
          "member-c",
          "member-d",
          "member-e",
        ],
      }),
      tripContext,
    );
    const draftPayload = (await draftResponse.json()) as {
      data: {
        order: { orderId: string; status: string };
        confirmationToken: string;
        dispatchPerformed: boolean;
      };
    };

    expect(draftResponse.status).toBe(200);
    expect(draftPayload.data.order.status).toBe("draft");
    expect(draftPayload.data.dispatchPerformed).toBe(false);

    const confirmBody = {
      draftId: draftPayload.data.order.orderId,
      userConfirmationToken: draftPayload.data.confirmationToken,
      confirmedPriceCents: quote.estimatedPriceCents,
    };
    const confirmResponse = await confirmRideRoute(
      request(
        `/api/trips/${DEMO_TRIP_ID}/rides/order-confirm`,
        confirmBody,
      ),
      tripContext,
    );
    const confirmPayload = (await confirmResponse.json()) as {
      data: { confirmationAccepted: boolean; dispatchPerformed: boolean };
    };

    expect(confirmResponse.status).toBe(200);
    expect(confirmPayload.data.confirmationAccepted).toBe(true);
    expect(confirmPayload.data.dispatchPerformed).toBe(false);

    const replayResponse = await confirmRideRoute(
      request(
        `/api/trips/${DEMO_TRIP_ID}/rides/order-confirm`,
        confirmBody,
      ),
      tripContext,
    );
    const replayPayload = (await replayResponse.json()) as {
      error: { code: string };
    };

    expect(replayResponse.status).toBe(409);
    expect(replayPayload.error.code).toBe("USER_CONFIRMATION_REQUIRED");
  });

  it("allows a standard car only for four or fewer passengers", async () => {
    const response = await quoteRideRoute(
      request(`/api/trips/${DEMO_TRIP_ID}/rides/quote`, {
        origin: "酒店",
        destination: "景点",
        passengerCount: 4,
        departAt: "2026-12-05T18:20:00+08:00",
      }),
      tripContext,
    );
    const payload = (await response.json()) as {
      data: {
        quotes: Array<{ vehicleType: string; maxPassengers: number }>;
        excludedOptions: unknown[];
      };
    };

    expect(response.status).toBe(200);
    expect(payload.data.quotes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          vehicleType: "普通五座车",
          maxPassengers: 4,
        }),
      ]),
    );
    expect(payload.data.excludedOptions).toHaveLength(0);
  });
});
