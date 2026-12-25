import { afterEach, describe, expect, it, vi } from "vitest";

import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import {
  createMemberSession,
  removeOrLeaveDatabaseMember,
} from "@/lib/db-services/member-service";
import { createTripInDatabase } from "@/lib/db-services/trip-service";
import { prisma } from "@/lib/db";
import {
  confirmTransportEvidence,
  extractTransportEvidence,
  listTransportEvidence,
  organizerSelectTransportEvidence,
  selectTransportEvidence,
  updateTransportBookingStatus,
} from "@/lib/services/transport-evidence-service";

const createdTripIds: string[] = [];

function requestWithToken(
  url: string,
  token: string,
  init?: RequestInit,
) {
  return new Request(url, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
  });
}

async function createFixture() {
  const trip = await createTripInDatabase({
    title: "Task3交通证据测试",
    origin: "北京",
    destinationPreference: "西安",
    expectedMemberCount: 2,
    startAt: "2026-12-20T09:00:00+08:00",
    endAt: "2026-12-21T20:00:00+08:00",
    organizer: {
      name: "发起人",
      maxBudgetCents: 200000,
    },
    sharedPreferences: ["博物馆"],
    initialConstraints: [],
    mustTravelTogether: false,
  });
  createdTripIds.push(trip.tripId);
  const member = await createMemberSession({
    tripId: trip.tripId,
    shareToken: trip.shareToken,
    name: "同行者",
  });
  return { trip, member };
}

async function extractFixture(params: {
  tripId: string;
  token: string;
  memberId: string;
  priceVisibility?: "public_reference" | "private_personal";
}) {
  const request = requestWithToken(
    `http://localhost/api/trips/${params.tripId}/transport-evidence/extract`,
    params.token,
  );
  return extractTransportEvidence({
    request,
    tripId: params.tripId,
    configOverride: {
      mode: "mock",
      apiKey: "unused",
      baseUrl: "http://localhost/unused",
      model: "mock-transport-vision",
    },
    body: {
      direction: "outbound",
      scope: "shared",
      applicableMemberIds: [params.memberId],
      priceVisibility:
        params.priceVisibility ?? "private_personal",
      images: [
        {
          sourceId: "transport-screenshot-test",
          imageUri: "data:image/png;base64,iVBORw0KGgo=",
          mimeType: "image/png",
        },
      ],
    },
  });
}

afterEach(async () => {
  if (createdTripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: { id: { in: createdTripIds.splice(0) } },
    });
  }
});

describe("B3 transport screenshot evidence", () => {
  it("extracts into an unconfirmed draft, then lets the uploader confirm and select it", async () => {
    const { trip, member } = await createFixture();
    const extracted = await extractFixture({
      tripId: trip.tripId,
      token: member.token,
      memberId: member.member.memberId,
    });

    expect(extracted).toMatchObject({
      rawImageRetained: false,
      providerMode: "mock",
      evidence: {
        serviceNumber: "G1001",
        selectionStatus: "pending_confirmation",
        dataConfidence: "unconfirmed_screenshot",
      },
    });

    const request = requestWithToken(
      `http://localhost/api/trips/${trip.tripId}/transport-evidence/${extracted.evidence.id}/confirm`,
      member.token,
    );
    const fields = extracted.evidence;
    const confirmed = await confirmTransportEvidence({
      request,
      tripId: trip.tripId,
      evidenceId: extracted.evidence.id,
      body: {
        category: fields.category,
        channel: fields.channel,
        serviceNumber: fields.serviceNumber,
        originName: fields.originName,
        destinationName: fields.destinationName,
        departAt: fields.departAt,
        arriveAt: fields.arriveAt,
        dateInferred: fields.dateInferred,
        uncertainFields: fields.uncertainFields,
        durationMinutes: fields.durationMinutes ?? undefined,
        passengerCount: fields.passengerCount ?? undefined,
        priceCents: fields.priceCents ?? undefined,
        seatClass: fields.seatClass ?? undefined,
        baggage: fields.baggage ?? undefined,
        transferInfo: fields.transferInfo ?? undefined,
        extractionConfidence: fields.extractionConfidence,
      },
    });
    expect(confirmed).toMatchObject({
      dataConfidence: "user_confirmed_screenshot",
      selectionStatus: "confirmed",
    });

    const selected = await selectTransportEvidence({
      request,
      tripId: trip.tripId,
      evidenceId: extracted.evidence.id,
    });
    expect(selected.selectionStatus).toBe("member_selected");

    const booked = await updateTransportBookingStatus({
      request,
      tripId: trip.tripId,
      evidenceId: extracted.evidence.id,
      body: { bookingStatus: "self_booked" },
    });
    expect(booked).toMatchObject({
      selectionStatus: "member_selected",
      bookingStatus: "self_booked",
    });
  });

  it("hides private personal prices from other members", async () => {
    const { trip, member } = await createFixture();
    await extractFixture({
      tripId: trip.tripId,
      token: member.token,
      memberId: member.member.memberId,
      priceVisibility: "private_personal",
    });

    const organizerRequest = requestWithToken(
      `http://localhost/api/trips/${trip.tripId}/transport-evidence`,
      trip.sessionToken,
    );
    const organizerView = await listTransportEvidence({
      request: organizerRequest,
      tripId: trip.tripId,
    });
    expect(organizerView[0]?.priceCents).toBeNull();
  });

  it("prevents another member from editing the uploader's evidence", async () => {
    const { trip, member } = await createFixture();
    const extracted = await extractFixture({
      tripId: trip.tripId,
      token: member.token,
      memberId: member.member.memberId,
    });
    const organizerRequest = requestWithToken(
      `http://localhost/api/trips/${trip.tripId}/transport-evidence`,
      trip.sessionToken,
    );

    await expect(
      updateTransportBookingStatus({
        request: organizerRequest,
        tripId: trip.tripId,
        evidenceId: extracted.evidence.id,
        body: { bookingStatus: "self_booked" },
      }),
    ).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN",
    });
  });

  it("lets only the organizer mount member-selected evidence to a draft without publishing", async () => {
    const { trip, member } = await createFixture();
    const extracted = await extractFixture({
      tripId: trip.tripId,
      token: member.token,
      memberId: member.member.memberId,
    });
    const memberRequest = requestWithToken(
      `http://localhost/api/trips/${trip.tripId}/transport-evidence`,
      member.token,
    );
    const confirmed = await confirmTransportEvidence({
      request: memberRequest,
      tripId: trip.tripId,
      evidenceId: extracted.evidence.id,
      body: {
        category: extracted.evidence.category,
        channel: extracted.evidence.channel,
        serviceNumber: extracted.evidence.serviceNumber,
        originName: extracted.evidence.originName,
        destinationName: extracted.evidence.destinationName,
        departAt: extracted.evidence.departAt,
        arriveAt: extracted.evidence.arriveAt,
        dateInferred: extracted.evidence.dateInferred,
        uncertainFields: extracted.evidence.uncertainFields,
        durationMinutes: extracted.evidence.durationMinutes ?? undefined,
        passengerCount: extracted.evidence.passengerCount ?? undefined,
        priceCents: extracted.evidence.priceCents ?? undefined,
        seatClass: extracted.evidence.seatClass ?? undefined,
        baggage: extracted.evidence.baggage ?? undefined,
        transferInfo: extracted.evidence.transferInfo ?? undefined,
        extractionConfidence: extracted.evidence.extractionConfidence,
      },
    });
    expect(confirmed.selectionStatus).toBe("confirmed");
    await selectTransportEvidence({
      request: memberRequest,
      tripId: trip.tripId,
      evidenceId: extracted.evidence.id,
    });

    await prisma.plan.create({
      data: {
        id: `plan-transport-${trip.tripId}`,
        tripId: trip.tripId,
        type: "safe",
        title: "待发布方案",
        payloadJson: "{}",
      },
    });
    const organizerRequest = requestWithToken(
      `http://localhost/api/trips/${trip.tripId}/transport-evidence/organizer-select`,
      trip.sessionToken,
    );
    const result = await organizerSelectTransportEvidence({
      request: organizerRequest,
      tripId: trip.tripId,
      body: {
        planId: `plan-transport-${trip.tripId}`,
        evidenceIds: [extracted.evidence.id],
      },
    });
    expect(result).toMatchObject({
      planId: `plan-transport-${trip.tripId}`,
      published: false,
      evidence: [
        {
          selectionStatus: "organizer_selected",
          planId: `plan-transport-${trip.tripId}`,
        },
      ],
    });

    await expect(
      organizerSelectTransportEvidence({
        request: memberRequest,
        tripId: trip.tripId,
        body: {
          planId: `plan-transport-${trip.tripId}`,
          evidenceIds: [extracted.evidence.id],
        },
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("uses no tools and rejects extra model fields from prompt injection", async () => {
    const { trip, member } = await createFixture();
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                category: "rail",
                channel: "12306",
                serviceNumber: "G1001",
                originName: "北京西",
                destinationName: "西安北",
                departAt: "2026-12-20T09:00:00+08:00",
                arriveAt: "2026-12-20T13:30:00+08:00",
                dateInferred: false,
                uncertainFields: [],
                extractionConfidence: 0.9,
                executePayment: true,
              }),
            },
          },
        ],
      }),
    );
    const request = requestWithToken(
      `http://localhost/api/trips/${trip.tripId}/transport-evidence/extract`,
      member.token,
    );

    await expect(
      extractTransportEvidence({
        request,
        tripId: trip.tripId,
        configOverride: {
          mode: "live",
          apiKey: "test-vision-key",
          baseUrl: "https://vision.example.test/v1",
          model: "test-vl",
          fetchFn,
        },
        body: {
          direction: "outbound",
          scope: "shared",
          applicableMemberIds: [member.member.memberId],
          priceVisibility: "private_personal",
          images: [
            {
              sourceId: "injection-image",
              imageUri: "data:image/png;base64,iVBORw0KGgo=",
              mimeType: "image/png",
            },
          ],
        },
      }),
    ).rejects.toMatchObject({
      status: 502,
      code: "AI_INVALID_RESPONSE",
    });

    const requestInit = fetchFn.mock.calls[0]?.[1];
    const requestBody = JSON.parse(String(requestInit?.body)) as Record<
      string,
      unknown
    >;
    expect(requestBody).not.toHaveProperty("tools");
    expect(JSON.stringify(requestBody)).not.toContain("test-vision-key");
  });

  it("prevents removing a member who still has active transport evidence", async () => {
    const { trip, member } = await createFixture();
    await extractFixture({
      tripId: trip.tripId,
      token: member.token,
      memberId: member.member.memberId,
    });
    const memberRequest = requestWithToken(
      `http://localhost/api/trips/${trip.tripId}/members/${member.member.memberId}`,
      member.token,
    );

    await expect(
      removeOrLeaveDatabaseMember({
        request: memberRequest,
        tripId: trip.tripId,
        targetMemberId: member.member.memberId,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "MEMBER_HAS_TRANSPORT_EVIDENCE",
    });
  });
});
