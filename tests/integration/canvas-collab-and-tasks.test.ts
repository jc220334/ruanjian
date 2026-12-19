import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as canvasSyncRoute } from "@/app/api/trips/[tripId]/canvas-sync/route";
import { POST as extractReceiptRoute } from "@/app/api/trips/[tripId]/costs/extract-receipt/route";
import { POST as toggleSettlementRoute } from "@/app/api/trips/[tripId]/costs/settlements/route";
import {
  DELETE as deleteTaskRoute,
  PATCH as patchTaskRoute,
} from "@/app/api/trips/[tripId]/tasks/[taskId]/route";
import {
  GET as listTasksRoute,
  POST as createTaskRoute,
} from "@/app/api/trips/[tripId]/tasks/route";
import { GET as versionsRoute } from "@/app/api/trips/[tripId]/versions/route";
import { POST as fromCanvasRoute } from "@/app/api/trips/from-canvas/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createMemberSession } from "@/lib/db-services/member-service";
import { diffPlanVersions } from "@/lib/plan-version-diff";
import { createCostItem } from "@/lib/services/cost-ledger-service";
import type { FinalTripPlan, PlanVersionWithSnapshot } from "@/types/trip";

const createdTripIds: string[] = [];

function authedRequest(
  path: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  token: string,
  body?: unknown,
): Request {
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function extractSessionToken(response: Response): string {
  const cookieHeader = response.headers.get("set-cookie") ?? "";
  const match = cookieHeader.match(
    new RegExp(`${MEMBER_SESSION_COOKIE}=([^;]+)`),
  );
  if (!match) {
    throw new Error("missing session cookie");
  }
  return decodeURIComponent(match[1]);
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "db");
  vi.stubEnv("VISION_PROVIDER_MODE", "mock");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  const ids = [...createdTripIds];
  createdTripIds.length = 0;
  for (const tripId of ids) {
    await prisma.trip.deleteMany({ where: { id: tripId } });
  }
});

describe("Four feature pillars DB integration", () => {
  it("converts canvas to DB trip, syncs draft & change proposal, manages tasks, diffs versions, OCRs receipt, and marks AA settled", async () => {
    const fromCanvasRes = await fromCanvasRoute(
      new Request("http://localhost/api/trips/from-canvas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "青岛周末海风共创",
          origin: "北京",
          destination: "青岛",
          startDate: "2026-12-19",
          endDate: "2026-12-20",
          organizerName: "小张",
          expectedMemberCount: 3,
          estimatedBudgetYuan: 700,
          days: [
            {
              dayIndex: 1,
              date: "2026-12-19",
              summary: "老城与海岸",
              items: [
                {
                  id: "spot-1",
                  name: "栈桥日落",
                  category: "sight",
                  startTime: "10:00",
                  durationMin: 90,
                  address: "市南区太平路",
                  estimatedCostYuan: 0,
                },
                {
                  id: "spot-2",
                  name: "海鲜晚餐",
                  category: "food",
                  startTime: "18:00",
                  durationMin: 90,
                  address: "台东步行街",
                  estimatedCostYuan: 120,
                },
              ],
            },
          ],
        }),
      }),
    );

    expect(fromCanvasRes.status).toBe(201);
    const organizerToken = extractSessionToken(fromCanvasRes);
    const fromCanvasPayload = (await fromCanvasRes.json()) as {
      data: {
        tripId: string;
        isDemo: boolean;
        shareToken: string;
        invitePath: string;
      };
    };
    const tripId = fromCanvasPayload.data.tripId;
    createdTripIds.push(tripId);
    expect(fromCanvasPayload.data.isDemo).toBe(false);
    expect(fromCanvasPayload.data.invitePath).toContain(
      `/trips/${tripId}/join?invite=`,
    );

    const organizer = await prisma.member.findFirstOrThrow({
      where: { tripId, role: "organizer" },
    });
    const peerB = await createMemberSession({
      tripId,
      shareToken: fromCanvasPayload.data.shareToken,
      name: "小李",
    });
    const peerC = await createMemberSession({
      tripId,
      shareToken: fromCanvasPayload.data.shareToken,
      name: "小王",
    });

    // Save draft from canvas
    const draftSyncRes = await canvasSyncRoute(
      authedRequest(`/api/trips/${tripId}/canvas-sync`, "POST", organizerToken, {
        mode: "save_draft",
        days: [
          {
            dayIndex: 1,
            date: "2026-12-19",
            summary: "微调后",
            items: [
              {
                id: "spot-1",
                name: "栈桥日落",
                category: "sight",
                startTime: "10:30",
                durationMin: 90,
              },
              {
                id: "spot-3",
                name: "青岛美术馆",
                category: "sight",
                startTime: "14:00",
                durationMin: 90,
              },
            ],
          },
        ],
      }),
      { params: Promise.resolve({ tripId }) },
    );
    expect(draftSyncRes.status).toBe(200);
    const draftSyncPayload = (await draftSyncRes.json()) as {
      data: { mode: string; segmentCount: number };
    };
    expect(draftSyncPayload.data).toMatchObject({
      mode: "save_draft",
      segmentCount: 2,
    });

    // Propose change from canvas creates real ChangeEventRecord + notifications
    const proposeRes = await canvasSyncRoute(
      authedRequest(`/api/trips/${tripId}/canvas-sync`, "POST", organizerToken, {
        mode: "propose_change",
        title: "改去美术馆避风",
        summary: "下午风大改为室内美术馆",
        days: [
          {
            dayIndex: 1,
            date: "2026-12-19",
            summary: "避风版",
            items: [
              {
                id: "spot-3",
                name: "青岛美术馆",
                category: "sight",
                startTime: "14:00",
                durationMin: 120,
              },
            ],
          },
        ],
      }),
      { params: Promise.resolve({ tripId }) },
    );
    expect(proposeRes.status).toBe(200);
    const proposePayload = (await proposeRes.json()) as {
      data: { changeId: string; impactedMemberIds: string[] };
    };
    expect(proposePayload.data.impactedMemberIds).toHaveLength(3);
    const notifications = await prisma.notification.count({
      where: { tripId, changeId: proposePayload.data.changeId },
    });
    expect(notifications).toBe(3);

    // Interactive task board CRUD
    const initialTasksRes = await listTasksRoute(
      authedRequest(`/api/trips/${tripId}/tasks`, "GET", organizerToken),
      { params: Promise.resolve({ tripId }) },
    );
    const initialTasks = (await initialTasksRes.json()) as {
      data: { tasks: Array<{ id: string; title: string }> };
    };
    expect(initialTasks.data.tasks.length).toBeGreaterThanOrEqual(2);

    const createTaskRes = await createTaskRoute(
      authedRequest(`/api/trips/${tripId}/tasks`, "POST", peerB.token, {
        title: "带充电宝与雨伞",
      }),
      { params: Promise.resolve({ tripId }) },
    );
    expect(createTaskRes.status).toBe(201);
    const createdTask = (await createTaskRes.json()) as {
      data: { task: { id: string; status: string; ownerMemberId: string } };
    };
    expect(createdTask.data.task.ownerMemberId).toBe(peerB.member.memberId);

    const patchTaskRes = await patchTaskRoute(
      authedRequest(
        `/api/trips/${tripId}/tasks/${createdTask.data.task.id}`,
        "PATCH",
        peerB.token,
        { status: "done" },
      ),
      { params: Promise.resolve({ tripId, taskId: createdTask.data.task.id }) },
    );
    expect(patchTaskRes.status).toBe(200);
    const patched = (await patchTaskRes.json()) as {
      data: { task: { status: string } };
    };
    expect(patched.data.task.status).toBe("done");

    const deleteTaskRes = await deleteTaskRoute(
      authedRequest(
        `/api/trips/${tripId}/tasks/${createdTask.data.task.id}`,
        "DELETE",
        peerB.token,
      ),
      { params: Promise.resolve({ tripId, taskId: createdTask.data.task.id }) },
    );
    expect(deleteTaskRes.status).toBe(200);

    // Versions endpoint includes snapshot for Diff
    const verRes = await versionsRoute(
      authedRequest(`/api/trips/${tripId}/versions`, "GET", organizerToken),
      { params: Promise.resolve({ tripId }) },
    );
    const verPayload = (await verRes.json()) as {
      data: { versions: PlanVersionWithSnapshot[] };
    };
    expect(verPayload.data.versions[0]?.snapshot?.sharedSegments.length).toBe(2);
    const v1 = verPayload.data.versions[0].snapshot!;
    const v2: FinalTripPlan = {
      ...v1,
      version: 2,
      totals: {
        teamTotalCents: v1.totals.teamTotalCents + 5000,
        memberTotals: v1.totals.memberTotals.map((m) => ({
          ...m,
          costCents: m.costCents + 5000,
        })),
      },
    };
    const diff = diffPlanVersions(v1, v2);
    expect(diff.teamDeltaCents).toBe(5000);

    // Receipt OCR mock mode (raw image not retained)
    const ocrRes = await extractReceiptRoute(
      authedRequest(
        `/api/trips/${tripId}/costs/extract-receipt`,
        "POST",
        organizerToken,
        {
          mimeType: "image/png",
          dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
          fileName: "seafood_dinner.png",
          hintText: "海鲜晚餐 240元",
        },
      ),
      { params: Promise.resolve({ tripId }) },
    );
    expect(ocrRes.status).toBe(200);
    const ocrPayload = (await ocrRes.json()) as {
      data: {
        amountCents: number;
        category: string;
        rawImageRetained: boolean;
      };
    };
    expect(ocrPayload.data.amountCents).toBe(24000);
    expect(ocrPayload.data.category).toBe("餐饮");
    expect(ocrPayload.data.rawImageRetained).toBe(false);

    // Create a shared paid expense & test AA settlement toggle + authorization
    await createCostItem(
      authedRequest(`/api/trips/${tripId}/costs`, "POST", organizerToken),
      tripId,
      {
        title: "海鲜晚饭",
        category: "餐饮",
        amountCents: 30000,
        scope: "shared",
        participantIds: [
          organizer.id,
          peerB.member.memberId,
          peerC.member.memberId,
        ],
        payerId: organizer.id,
        source: "live",
        status: "paid",
      },
    );
    const transferKey = `${peerB.member.memberId}->${organizer.id}:10000`;

    // Unrelated peerC cannot toggle peerB -> organizer settlement
    const forbiddenRes = await toggleSettlementRoute(
      authedRequest(
        `/api/trips/${tripId}/costs/settlements`,
        "POST",
        peerC.token,
        { transferKey, settled: true },
      ),
      { params: Promise.resolve({ tripId }) },
    );
    expect(forbiddenRes.status).toBe(403);

    // peerB can mark settled
    const settleRes = await toggleSettlementRoute(
      authedRequest(
        `/api/trips/${tripId}/costs/settlements`,
        "POST",
        peerB.token,
        { transferKey, settled: true },
      ),
      { params: Promise.resolve({ tripId }) },
    );
    expect(settleRes.status).toBe(200);
    const settlePayload = (await settleRes.json()) as {
      data: { settledTransferKeys?: string[] };
    };
    expect(settlePayload.data.settledTransferKeys).toContain(transferKey);
  });
});
