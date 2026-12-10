import { afterEach, describe, expect, it, vi } from "vitest";

import type { MaterialApplyInput, MaterialApplyResult } from "@/ai";
import { POST as applyMaterialsRoute } from "@/app/api/trips/[tripId]/materials/apply/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createMemberSession } from "@/lib/db-services/member-service";
import {
  createTripInDatabase,
  getDatabaseWorkspace,
} from "@/lib/db-services/trip-service";
import { getWorkspace } from "@/lib/mock-services/trip-service";
import { resetMockStore } from "@/lib/mock-services/store";

const createdTripIds: string[] = [];

function requestWithToken(
  url: string,
  token: string,
  body: MaterialApplyInput,
): Request {
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
    body: JSON.stringify(body),
  });
}

async function createTripFixture() {
  const created = await createTripInDatabase({
    title: "B2-02材料写回测试",
    origin: "北京",
    destinationPreference: "青岛",
    expectedMemberCount: 2,
    startAt: "2026-12-19T09:00:00+08:00",
    endAt: "2026-12-20T20:00:00+08:00",
    organizer: {
      name: "测试发起人",
      maxBudgetCents: 60000,
    },
    sharedPreferences: ["海边"],
    initialConstraints: [],
    mustTravelTogether: false,
  });

  createdTripIds.push(created.tripId);
  const joined = await createMemberSession({
    tripId: created.tripId,
    shareToken: created.shareToken,
    name: "测试成员",
  });

  return { created, joined };
}

function materialInput(params: {
  idempotencyKey: string;
  targetMemberId: string;
  content?: string;
  expectedWorkspaceUpdatedAt?: string;
}): MaterialApplyInput {
  const content = params.content ?? "周日20:00前必须到家";
  return {
    idempotencyKey: params.idempotencyKey,
    retainRawMedia: false,
    ...(params.expectedWorkspaceUpdatedAt
      ? { expectedWorkspaceUpdatedAt: params.expectedWorkspaceUpdatedAt }
      : {}),
    decisions: [
      {
        candidateId: `${params.idempotencyKey}-candidate`,
        action: "confirm",
        targetMemberId: params.targetMemberId,
        kind: "hard_constraint",
        polarity: "negative",
        hardness: "hard",
        content,
        confidence: 0.94,
        source: {
          type: "chat",
          label: "群聊原文",
          quote: content,
          sourceId: `${params.idempotencyKey}-source`,
        },
        evidence: [
          {
            sourceId: `${params.idempotencyKey}-source`,
            quote: content,
          },
        ],
        securityFlags: [],
      },
    ],
  };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  resetMockStore();
  if (createdTripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: { id: { in: createdTripIds.splice(0) } },
    });
  }
});

describe("B2-02 material confirmation writeback", () => {
  it("persists member-owned evidence, recomputes consensus, and replays idempotently", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    const { created, joined } = await createTripFixture();
    const input = materialInput({
      idempotencyKey: "apply-db-001",
      targetMemberId: joined.member.memberId,
    });
    const request = requestWithToken(
      `http://localhost/api/trips/${created.tripId}/materials/apply`,
      joined.token,
      input,
    );

    const firstResponse = await applyMaterialsRoute(request, {
      params: Promise.resolve({ tripId: created.tripId }),
    });
    const first = (await firstResponse.json()) as {
      data: MaterialApplyResult;
    };

    expect(firstResponse.status).toBe(200);
    expect(first.data.appliedSignalIds).toHaveLength(1);
    expect(first.data.updatedMemberBudgets).toEqual([
      { memberId: joined.member.memberId, maxBudgetCents: null },
    ]);

    const workspace = await getDatabaseWorkspace(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/workspace`,
        joined.token,
        input,
      ),
      created.tripId,
    );
    expect(workspace.signals).toHaveLength(1);
    expect(workspace.signals[0]).toMatchObject({
      memberId: joined.member.memberId,
      status: "confirmed",
      hardness: "hard",
      content: "周日20:00前必须到家",
    });
    expect(workspace.signals[0]?.evidence?.[0]?.sourceId).toBe(
      "apply-db-001-source",
    );

    const replayResponse = await applyMaterialsRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/materials/apply`,
        joined.token,
        input,
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    const replay = (await replayResponse.json()) as {
      data: MaterialApplyResult;
    };
    expect(replayResponse.status).toBe(200);
    expect(replay.data.idempotentReplay).toBe(true);

    const count = await prisma.trip.findUnique({
      where: { id: created.tripId },
      select: { workspaceJson: true },
    });
    expect(JSON.parse(count!.workspaceJson).signals).toHaveLength(1);
  });

  it("blocks the organizer from writing another member's hard constraint", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    const { created, joined } = await createTripFixture();
    const input = materialInput({
      idempotencyKey: "apply-db-forbidden",
      targetMemberId: joined.member.memberId,
    });
    const response = await applyMaterialsRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/materials/apply`,
        created.sessionToken,
        input,
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    const payload = (await response.json()) as {
      error: { code: string };
    };

    expect(response.status).toBe(409);
    expect(payload.error.code).toBe("UNRESOLVED_HARD_CONSTRAINT");
  });

  it("rejects a stale workspace timestamp before writing", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    const { created, joined } = await createTripFixture();
    const response = await applyMaterialsRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/materials/apply`,
        joined.token,
        materialInput({
          idempotencyKey: "apply-db-stale",
          targetMemberId: joined.member.memberId,
          expectedWorkspaceUpdatedAt: "2020-01-01T00:00:00+08:00",
        }),
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    const payload = (await response.json()) as {
      error: { code: string };
    };

    expect(response.status).toBe(409);
    expect(payload.error.code).toBe("MATERIAL_APPLY_CONFLICT");
  });

  it("supports the demo workspace without making the flow DB-only", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "mock");
    resetMockStore();
    const input: MaterialApplyInput = {
      idempotencyKey: "apply-mock-001",
      retainRawMedia: false,
      decisions: [
        {
          candidateId: "candidate-mock-preference",
          action: "confirm",
          targetMemberId: "member-b",
          kind: "preference",
          polarity: "positive",
          hardness: "soft",
          content: "希望安排海边拍照",
          confidence: 0.91,
          source: {
            type: "chat",
            label: "群聊原文",
            quote: "想去海边拍照",
            sourceId: "mock-chat-source",
          },
          evidence: [
            { sourceId: "mock-chat-source", quote: "想去海边拍照" },
          ],
          securityFlags: [],
        },
      ],
    };
    const request = new Request(
      "http://localhost/api/trips/demo-five-person/materials/apply",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Demo-Member-Id": "member-b",
        },
        body: JSON.stringify(input),
      },
    );
    const response = await applyMaterialsRoute(request, {
      params: Promise.resolve({ tripId: "demo-five-person" }),
    });
    const payload = (await response.json()) as {
      data: MaterialApplyResult;
    };

    expect(response.status).toBe(200);
    expect(payload.data.idempotentReplay).toBe(false);
    expect(
      getWorkspace("demo-five-person").signals.some(
        (signal) =>
          signal.memberId === "member-b" &&
          signal.content === "希望安排海边拍照",
      ),
    ).toBe(true);
  });
});
