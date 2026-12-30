import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as claimAccountRoute } from "@/app/api/account/claim/route";
import {
  DELETE as clearMemoryRoute,
  GET as getAccountRoute,
} from "@/app/api/account/me/route";
import { POST as issueMcpTokenRoute } from "@/app/api/account/mcp-token/route";
import { POST as mcpServerRoute } from "@/app/api/mcp/route";
import { POST as forkRecipeRoute } from "@/app/api/recipes/[recipeId]/fork/route";
import { GET as actionCardRoute } from "@/app/api/trips/[tripId]/action-card/route";
import { GET as calendarIcsRoute } from "@/app/api/trips/[tripId]/calendar.ics/route";
import { GET as calendarTokenRoute } from "@/app/api/trips/[tripId]/calendar-token/route";
import { POST as softenConflictRoute } from "@/app/api/trips/[tripId]/conflicts/[conflictId]/soften/route";
import {
  DELETE as rejoinPendingRoute,
  POST as isolatePendingRoute,
} from "@/app/api/trips/[tripId]/governance/pending-branch/route";
import { DELETE as removeMemberRoute } from "@/app/api/trips/[tripId]/members/[memberId]/route";
import { POST as archiveRecipeRoute } from "@/app/api/trips/[tripId]/recipe/route";
import { POST as setPinRoute } from "@/app/api/trips/[tripId]/session/pin/route";
import { POST as recoverRoute } from "@/app/api/trips/[tripId]/session/recover/route";
import { POST as parseSmsRoute } from "@/app/api/trips/[tripId]/transport-evidence/parse-sms/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createMemberSession } from "@/lib/db-services/member-service";
import { createTripInDatabase } from "@/lib/db-services/trip-service";
import { resetPinLockoutForTests } from "@/lib/security/rate-limit";
import type { FinalTripPlan } from "@/types/trip";

const createdTripIds: string[] = [];

function memberReq(
  url: string,
  token: string,
  method = "GET",
  body?: unknown,
  extraCookies = "",
): Request {
  const cookie = [
    `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    extraCookies,
  ]
    .filter(Boolean)
    .join("; ");
  return new Request(url, {
    method,
    headers: {
      cookie,
      "Content-Type": "application/json",
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function seedPublishedTrip() {
  const created = await createTripInDatabase({
    title: "全量缺口集成测试",
    origin: "北京",
    destinationPreference: "青岛",
    expectedMemberCount: 2,
    startAt: "2026-12-19T09:00:00+08:00",
    endAt: "2026-12-20T20:00:00+08:00",
    organizer: { name: "发起人", maxBudgetCents: 100000, age: 30 },
    sharedPreferences: [],
    initialConstraints: [],
    mustTravelTogether: false,
  });
  createdTripIds.push(created.tripId);

  const member = await createMemberSession({
    tripId: created.tripId,
    shareToken: created.shareToken,
    name: "同行乙",
    maxBudgetCents: 50000,
    pin: "3947",
  });

  const finalPlan: FinalTripPlan = {
    tripId: created.tripId,
    planId: `plan-${created.tripId}`,
    title: "青岛两日行",
    status: "confirmed",
    version: 1,
    isDemo: false,
    sharedSegments: [
      {
        id: "seg-1",
        startAt: "2026-12-19T09:00:00+08:00",
        endAt: "2026-12-19T11:30:00+08:00",
        title: "栈桥海风漫步",
        location: "市南区栈桥",
        participantIds: [created.memberId, member.member.memberId],
        status: "confirmed",
      },
    ],
    branches: [],
    costItems: [],
    totals: {
      teamTotalCents: 60000,
      memberTotals: [
        { memberId: created.memberId, costCents: 30000 },
        { memberId: member.member.memberId, costCents: 30000 },
      ],
    },
    risks: [],
    tasks: [],
  };

  await prisma.plan.create({
    data: {
      id: finalPlan.planId,
      tripId: created.tripId,
      type: "safe",
      title: finalPlan.title,
      payloadJson: JSON.stringify({ id: finalPlan.planId, type: "safe" }),
      finalPayloadJson: JSON.stringify(finalPlan),
    },
  });
  await prisma.planVersion.create({
    data: {
      tripId: created.tripId,
      planId: finalPlan.planId,
      version: 1,
      status: "published",
      snapshotJson: JSON.stringify(finalPlan),
      publishedByMemberId: created.memberId,
      publishedAt: new Date(),
    },
  });
  await prisma.trip.update({
    where: { id: created.tripId },
    data: {
      status: "confirmed",
      currentPlanId: finalPlan.planId,
      currentVersion: 1,
      publishedByMemberId: created.memberId,
      publishedAt: new Date(),
    },
  });

  return { created, member };
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "db");
  resetPinLockoutForTests();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  resetPinLockoutForTests();
  if (createdTripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: { id: { in: createdTripIds.splice(0) } },
    });
  }
});

describe("plan-gaps integration workflows", () => {
  it("supports 4-digit PIN setup, recovery, and 5-failure 30-min lockout", async () => {
    const { created, member } = await seedPublishedTrip();

    // Update PIN with weak PIN rejected
    const weakRes = await setPinRoute(
      memberReq(
        `http://localhost/api/trips/${created.tripId}/session/pin`,
        member.token,
        "POST",
        { pin: "1234" },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(weakRes.status).toBe(400);

    // Correct PIN recovers session
    const okRecover = await recoverRoute(
      new Request(`http://localhost/api/trips/${created.tripId}/session/recover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberName: "同行乙", pin: "3947" }),
      }),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(okRecover.status).toBe(200);

    // 5 wrong PIN attempts trigger lockout (429)
    for (let i = 0; i < 4; i += 1) {
      const fail = await recoverRoute(
        new Request(`http://localhost/api/trips/${created.tripId}/session/recover`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ memberName: "同行乙", pin: "9991" }),
        }),
        { params: Promise.resolve({ tripId: created.tripId }) },
      );
      expect(fail.status).toBe(401);
    }
    const locked = await recoverRoute(
      new Request(`http://localhost/api/trips/${created.tripId}/session/recover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberName: "同行乙", pin: "9991" }),
      }),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(locked.status).toBe(429);
  });

  it("blocks organizer wiping confirmed hard constraints while allowing pending branch isolation and self-soften", async () => {
    const { created, member } = await seedPublishedTrip();

    // Seed a confirmed hard constraint & conflict for member
    const trip = await prisma.trip.findUniqueOrThrow({ where: { id: created.tripId } });
    const ws = JSON.parse(trip.workspaceJson) as Record<string, unknown>;
    await prisma.trip.update({
      where: { id: created.tripId },
      data: {
        workspaceJson: JSON.stringify({
          ...ws,
          signals: [
            {
              id: "sig-hard-1",
              memberId: member.member.memberId,
              kind: "hard_constraint",
              hardness: "hard",
              status: "confirmed",
              content: "周日 20:00 前必须到家",
              source: { type: "member_input", label: "本人输入" },
            },
          ],
          consensus: {
            agreed: [],
            unknowns: [],
            conflicts: [
              {
                id: "conf-1",
                severity: "blocking",
                title: "返程时间冲突",
                description: "需要协商",
                memberIds: [created.memberId, member.member.memberId],
                signalIds: ["sig-hard-1"],
                resolutionStatus: "unresolved",
                confirmedByMemberIds: [created.memberId],
                declinedByMemberIds: [],
              },
            ],
          },
        }),
      },
    });

    // Organizer cannot wipe member with confirmed hard constraint
    const wipeRes = await removeMemberRoute(
      memberReq(
        `http://localhost/api/trips/${created.tripId}/members/${member.member.memberId}`,
        created.sessionToken,
        "DELETE",
      ),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          memberId: member.member.memberId,
        }),
      },
    );
    expect(wipeRes.status).toBe(409);

    // Organizer can isolate to Pending Branch with public notification
    const isoRes = await isolatePendingRoute(
      memberReq(
        `http://localhost/api/trips/${created.tripId}/governance/pending-branch`,
        created.sessionToken,
        "POST",
        {
          targetMemberId: member.member.memberId,
          confirmed: true,
          reason: "超时未回复，先发主干",
        },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(isoRes.status).toBe(200);
    const notices = await prisma.notification.findMany({
      where: { tripId: created.tripId, kind: "pending_branch_isolated" },
    });
    expect(notices).toHaveLength(2);

    // Member rejoins and self-softens their own hard constraint
    const rejoinRes = await rejoinPendingRoute(
      memberReq(
        `http://localhost/api/trips/${created.tripId}/governance/pending-branch`,
        member.token,
        "DELETE",
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(rejoinRes.status).toBe(200);

    const softenRes = await softenConflictRoute(
      memberReq(
        `http://localhost/api/trips/${created.tripId}/conflicts/conf-1/soften`,
        member.token,
        "POST",
        { reason: "可以推迟一小时" },
      ),
      { params: Promise.resolve({ tripId: created.tripId, conflictId: "conf-1" }) },
    );
    expect(softenRes.status).toBe(200);
    const softenPayload = (await softenRes.json()) as {
      data: { softenedSignalCount: number };
    };
    expect(softenPayload.data.softenedSignalCount).toBe(1);
  });

  it("parses ticket SMS, serves signed WebCal + low-sensitivity action card, claims account, runs MCP server, and forks recipes", async () => {
    const { created, member } = await seedPublishedTrip();

    // 1. Parse 12306 ticket SMS (auto-redacting name & order number)
    const smsRes = await parseSmsRoute(
      memberReq(
        `http://localhost/api/trips/${created.tripId}/transport-evidence/parse-sms`,
        member.token,
        "POST",
        {
          smsText:
            "【铁路12306】李四，您已购得订单号E987654321，12月19日G1061次03车05A号北京南站08:05开，青岛北站11:30到，二等座，检票口12B。",
          direction: "outbound",
          scope: "personal",
          applicableMemberIds: [member.member.memberId],
          priceVisibility: "private_personal",
        },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(smsRes.status).toBe(201);
    const smsData = (await smsRes.json()) as {
      data: {
        sanitizedSms: string;
        piiRedactionCount: number;
        missingPriceNeedsBackfill: boolean;
        evidence: { serviceNumber: string; source: string };
      };
    };
    expect(smsData.data.sanitizedSms).not.toContain("李四");
    expect(smsData.data.sanitizedSms).not.toContain("E987654321");
    expect(smsData.data.missingPriceNeedsBackfill).toBe(true);
    expect(smsData.data.evidence.serviceNumber).toBe("G1061");
    expect(smsData.data.evidence.source).toBe("ticket_sms");

    // 2. WebCal token -> calendar.ics feed & Light Action Card JSON
    const tokenRes = await calendarTokenRoute(
      memberReq(
        `http://localhost/api/trips/${created.tripId}/calendar-token`,
        member.token,
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(tokenRes.status).toBe(200);
    const tokenData = (await tokenRes.json()) as {
      data: { mineHttpsUrl: string; mineWebcalUrl: string };
    };
    expect(tokenData.data.mineWebcalUrl.startsWith("webcal://")).toBe(true);

    const icsRes = await calendarIcsRoute(
      new Request(tokenData.data.mineHttpsUrl),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(icsRes.status).toBe(200);
    const icsBody = await icsRes.text();
    expect(icsBody).toContain("X-PUBLISHED-TTL:PT15M");
    expect(icsBody).toContain("SEQUENCE:0");

    const cardRes = await actionCardRoute(
      memberReq(
        `http://localhost/api/trips/${created.tripId}/action-card`,
        member.token,
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(cardRes.status).toBe(200);
    const cardText = await cardRes.text();
    expect(cardText).toContain("fluidCloudTitle");
    expect(cardText).not.toContain("maxBudget");

    // 3. Lightweight account claim + MCP token + Outbound MCP Server
    const claimRes = await claimAccountRoute(
      memberReq("http://localhost/api/account/claim", created.sessionToken, "POST", {
        tripId: created.tripId,
        contact: "demo@example.com",
        standingPreferences: {
          defaultOrigin: "北京",
          dietaryLimits: ["不吃海鲜"],
          pacePreference: "relaxed",
          budgetBand: "moderate",
        },
      }),
    );
    expect(claimRes.status).toBe(201);
    const setCookie = claimRes.headers.get("set-cookie") ?? "";
    const accountCookie = setCookie.split(";")[0] ?? "";

    const meRes = await getAccountRoute(
      memberReq("http://localhost/api/account/me", created.sessionToken, "GET", undefined, accountCookie),
    );
    expect(meRes.status).toBe(200);

    const mcpTokRes = await issueMcpTokenRoute(
      memberReq("http://localhost/api/account/mcp-token", created.sessionToken, "POST", { label: "test" }, accountCookie),
    );
    expect(mcpTokRes.status).toBe(201);
    const mcpTok = (await mcpTokRes.json()) as { data: { token: string } };

    const mcpInit = await mcpServerRoute(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${mcpTok.data.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
      }),
    );
    expect(mcpInit.status).toBe(200);

    const mcpCall = await mcpServerRoute(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${mcpTok.data.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "get_trip_summary",
            arguments: { tripId: created.tripId },
          },
        }),
      }),
    );
    const mcpCallData = (await mcpCall.json()) as {
      result?: { content: Array<{ text: string }> };
    };
    expect(mcpCallData.result?.content[0]?.text).toContain("teamBudgetWarning");
    expect(mcpCallData.result?.content[0]?.text).not.toContain("100000");

    const cleared = await clearMemoryRoute(
      memberReq("http://localhost/api/account/me", created.sessionToken, "DELETE", undefined, accountCookie),
    );
    expect(cleared.status).toBe(200);

    // 4. Archive & Fork Trip Recipe
    const recipeRes = await archiveRecipeRoute(
      memberReq(
        `http://localhost/api/trips/${created.tripId}/recipe`,
        created.sessionToken,
        "POST",
        { pitfallNotes: ["博物馆周一闭馆"] },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(recipeRes.status).toBe(201);
    const recipeData = (await recipeRes.json()) as {
      data: { recipe: { recipeId: string; title: string } };
    };

    const forkRes = await forkRecipeRoute(
      new Request(`http://localhost/api/recipes/${recipeData.data.recipe.recipeId}/fork`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: "上海",
          startAt: "2026-12-26T09:00:00+08:00",
          endAt: "2026-12-27T20:00:00+08:00",
          expectedMemberCount: 2,
          organizerName: "新发起人",
        }),
      }),
      { params: Promise.resolve({ recipeId: recipeData.data.recipe.recipeId }) },
    );
    expect(forkRes.status).toBe(201);
    const forkData = (await forkRes.json()) as { data: { tripId: string } };
    createdTripIds.push(forkData.data.tripId);
  });
});
