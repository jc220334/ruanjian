import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GET as getEditorialTrip } from "@/app/api/editorial/trips/[id]/route";
import { GET as listEditorialTrips } from "@/app/api/editorial/trips/route";
import { POST as canvasStreamPost } from "@/app/api/canvas/stream/route";
import { GET as getSessionRoute } from "@/app/api/session/route";
import { GET as getLiveEvents } from "@/app/api/trips/[tripId]/events/route";
import { POST as joinMemberPost } from "@/app/api/trips/[tripId]/members/route";
import { POST as recoverSessionPost } from "@/app/api/trips/[tripId]/session/recover/route";
import {
  PATCH as patchSignal,
  PUT as putSignal,
} from "@/app/api/trips/[tripId]/signals/[signalId]/route";
import {
  PATCH as patchTask,
  PUT as putTask,
} from "@/app/api/trips/[tripId]/tasks/[taskId]/route";
import { GET as getWorkspaceRoute } from "@/app/api/trips/[tripId]/workspace/route";
import { POST as fromCanvasPost } from "@/app/api/trips/from-canvas/route";
import { GET as listTripsGet, POST as createTripPost } from "@/app/api/trips/route";
import {
  GET as getWechatSession,
  POST as postWechatSession,
} from "@/app/api/wechat/session/route";
import {
  CLIENT_PLATFORM_HEADER,
  MEMBER_SESSION_COOKIE,
  MEMBER_SESSIONS_COOKIE,
  TRIP_SESSIONS_HEADER,
  WECHAT_MINIPROGRAM_PLATFORM,
  buildMiniProgramSessionPayload,
  readAllSessionTokens,
  readSessionToken,
  readSessionTokenMap,
} from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getHealthStatus } from "@/lib/health";
import { bd09ToGcj02, gcj02ToBd09 } from "@/lib/geo-utils";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";
import { resetMockStore } from "@/lib/mock-services/store";
import { exchangeWechatMiniProgramCode } from "@/lib/wechat/auth";
import type { ApiSuccess } from "@/types/trip";

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const MP_DIR = path.join(ROOT, "miniprogram");
const createdTripIds: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  resetMockStore();
  if (createdTripIds.length > 0) {
    const ids = createdTripIds.splice(0, createdTripIds.length);
    try {
      await prisma.trip.deleteMany({ where: { id: { in: ids } } });
    } catch {
      // ignore if database is unavailable in mock runs
    }
  }
});

describe("WeChat Mini Program session auth helpers", () => {
  it("prioritizes Bearer token and merges X-Trip-Sessions with Cookie map", () => {
    const req = new Request("http://localhost/api/trips", {
      headers: {
        cookie: `${MEMBER_SESSION_COOKIE}=legacy-tok; ${MEMBER_SESSIONS_COOKIE}=${encodeURIComponent("trip-a:cookie-a,trip-b:cookie-b")}`,
        [TRIP_SESSIONS_HEADER]: "trip-b:header-b,trip-c:header-c",
        authorization: "Bearer bearer-tok",
      },
    });

    expect(readSessionTokenMap(req)).toEqual({
      "trip-a": "cookie-a",
      "trip-b": "header-b",
      "trip-c": "header-c",
    });
    expect(readSessionToken(req, "trip-a")).toBe("bearer-tok");

    const all = readAllSessionTokens(req);
    expect(all).toContain("bearer-tok");
    expect(all).toContain("cookie-a");
    expect(all).toContain("header-b");
    expect(all).toContain("header-c");
    expect(all).toContain("legacy-tok");
  });

  it("exposes sessionToken payload only for mini program / bearer clients", () => {
    const webReq = new Request("http://localhost/api/trips");
    const mpReq = new Request("http://localhost/api/trips", {
      headers: { [CLIENT_PLATFORM_HEADER]: WECHAT_MINIPROGRAM_PLATFORM },
    });
    const exp = new Date("2026-12-31T00:00:00Z");

    expect(buildMiniProgramSessionPayload(webReq, "secret-token", exp)).toEqual({});
    expect(buildMiniProgramSessionPayload(mpReq, "secret-token", exp)).toEqual({
      sessionToken: "secret-token",
      sessionExpiresAt: exp.toISOString(),
    });
  });
});

describe("Mini Program backend API compatibility", () => {
  it("exports PUT alias for all PATCH endpoints used by wx.request", () => {
    expect(putSignal).toBe(patchSignal);
    expect(putTask).toBe(patchTask);
  });

  it("lists and fetches editorial trips via public JSON endpoints", async () => {
    const listRes = await listEditorialTrips(
      new Request("http://localhost/api/editorial/trips?theme=coastal"),
    );
    expect(listRes.status).toBe(200);
    const listPayload = (await listRes.json()) as ApiSuccess<{
      trips: Array<{ id: string }>;
      total: number;
      demoTripId: string;
    }>;
    expect(listPayload.data.total).toBeGreaterThan(0);
    expect(listPayload.data.demoTripId).toBe(DEMO_TRIP_ID);

    const detailRes = await getEditorialTrip(
      new Request("http://localhost/api/editorial/trips/qingdao-weekend"),
      { params: Promise.resolve({ id: "qingdao-weekend" }) },
    );
    expect(detailRes.status).toBe(200);
    const detailPayload = (await detailRes.json()) as ApiSuccess<{
      trip: { id: string; days: unknown[] };
    }>;
    expect(detailPayload.data.trip.id).toBe("qingdao-weekend");
    expect(detailPayload.data.trip.days.length).toBeGreaterThan(0);

    const notFoundRes = await getEditorialTrip(
      new Request("http://localhost/api/editorial/trips/nonexistent-trip-xyz"),
      { params: Promise.resolve({ id: "nonexistent-trip-xyz" }) },
    );
    expect(notFoundRes.status).toBe(404);
  });

  it("returns structured JSON from /api/canvas/stream?format=json", async () => {
    const res = await canvasStreamPost(
      new Request("http://localhost/api/canvas/stream?format=json", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trip: {
            id: "qingdao-weekend",
            title: "青岛周末游",
            destination: { name: "青岛", center: [120.33, 36.066] },
            days: [
              {
                dayIndex: 1,
                date: "2026-12-05",
                summary: "海滨漫步",
                items: [
                  {
                    id: "s1",
                    name: "栈桥",
                    category: "sight",
                    coordinates: [120.3198, 36.0604],
                    coverUrl: "/images/china/qingdao-zhanqiao.jpg",
                    durationMin: 60,
                    tags: ["海滨"],
                  },
                ],
              },
            ],
          },
          prompt: "下雨了换成室内方案",
          quickIntent: "indoor_rain",
          targetDayIndex: 1,
          responseMode: "json",
        }),
      }),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as ApiSuccess<{
      mode: string;
      items: unknown[];
      summary: string;
    }>;
    expect(body.data.mode).toBe("replace");
    expect(body.data.items.length).toBeGreaterThan(0);
    expect(body.data.summary).toBeTruthy();
  });

  it("supports PUT alias on mock signal updates", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "mock");
    const wsRes = await getWorkspaceRoute(
      new Request(`http://localhost/api/trips/${DEMO_TRIP_ID}/workspace`),
      { params: Promise.resolve({ tripId: DEMO_TRIP_ID }) },
    );
    const ws = ((await wsRes.json()) as ApiSuccess<{
      signals: Array<{ id: string; memberId: string | null }>;
    }>).data;
    const ownSignal = ws.signals.find((s) => s.memberId === "member-b");
    expect(ownSignal).toBeTruthy();

    const putRes = await putSignal(
      new Request(
        `http://localhost/api/trips/${DEMO_TRIP_ID}/signals/${ownSignal!.id}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "X-Demo-Member-Id": "member-b",
          },
          body: JSON.stringify({ action: "confirm" }),
        },
      ),
      { params: Promise.resolve({ tripId: DEMO_TRIP_ID, signalId: ownSignal!.id }) },
    );
    expect(putRes.status).toBe(200);
  });

  it("supports token auth lifecycle across create, join, recover, list, and snapshot in db mode", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");

    // 1. Web client must NOT receive sessionToken in JSON
    const webCreateRes = await createTripPost(
      new Request("http://localhost/api/trips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Web 不暴露令牌测试",
          origin: "北京",
          expectedMemberCount: 2,
          startAt: "2026-12-12T09:00:00+08:00",
          endAt: "2026-12-13T20:00:00+08:00",
          organizer: { name: "组织者" },
        }),
      }),
    );
    expect(webCreateRes.status).toBe(201);
    const webCreated = ((await webCreateRes.json()) as ApiSuccess<{
      tripId: string;
      sessionToken?: string;
    }>).data;
    createdTripIds.push(webCreated.tripId);
    expect(webCreated.sessionToken).toBeUndefined();

    // 2. Mini Program client receives sessionToken and authenticates via Bearer header
    const mpCreateRes = await createTripPost(
      new Request("http://localhost/api/trips", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [CLIENT_PLATFORM_HEADER]: WECHAT_MINIPROGRAM_PLATFORM,
        },
        body: JSON.stringify({
          title: "小程序全流程测试",
          origin: "北京",
          expectedMemberCount: 2,
          startAt: "2026-12-12T09:00:00+08:00",
          endAt: "2026-12-13T20:00:00+08:00",
          organizer: { name: "小张" },
        }),
      }),
    );
    expect(mpCreateRes.status).toBe(201);
    const mpCreated = ((await mpCreateRes.json()) as ApiSuccess<{
      tripId: string;
      shareToken: string;
      recoveryCode: string;
      sessionToken?: string;
    }>).data;
    createdTripIds.push(mpCreated.tripId);
    expect(mpCreated.sessionToken).toBeTruthy();

    // Bearer token accesses session + events snapshot
    const sessRes = await getSessionRoute(
      new Request(`http://localhost/api/session?tripId=${mpCreated.tripId}`, {
        headers: { authorization: `Bearer ${mpCreated.sessionToken}` },
      }),
    );
    expect(sessRes.status).toBe(200);

    const snapRes = await getLiveEvents(
      new Request(
        `http://localhost/api/trips/${mpCreated.tripId}/events?mode=snapshot`,
        {
          headers: { authorization: `Bearer ${mpCreated.sessionToken}` },
        },
      ),
      { params: Promise.resolve({ tripId: mpCreated.tripId }) },
    );
    expect(snapRes.status).toBe(200);
    const snapPayload = (await snapRes.json()) as ApiSuccess<{
      snapshot: { tripId: string; revision: string };
    }>;
    expect(snapPayload.data.snapshot.tripId).toBe(mpCreated.tripId);
    expect(snapPayload.data.snapshot.revision).toBeTruthy();

    // X-Trip-Sessions header lists trips
    const listRes = await listTripsGet(
      new Request("http://localhost/api/trips", {
        headers: {
          [TRIP_SESSIONS_HEADER]: `${mpCreated.tripId}:${mpCreated.sessionToken}`,
        },
      }),
    );
    expect(listRes.status).toBe(200);
    const listData = ((await listRes.json()) as ApiSuccess<{
      trips: Array<{ tripId: string }>;
    }>).data;
    expect(listData.trips.some((t) => t.tripId === mpCreated.tripId)).toBe(true);

    // Join as new member returns sessionToken for mini program
    const joinRes = await joinMemberPost(
      new Request(`http://localhost/api/trips/${mpCreated.tripId}/members`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [CLIENT_PLATFORM_HEADER]: WECHAT_MINIPROGRAM_PLATFORM,
        },
        body: JSON.stringify({
          shareToken: mpCreated.shareToken,
          name: "小林",
        }),
      }),
      { params: Promise.resolve({ tripId: mpCreated.tripId }) },
    );
    expect(joinRes.status).toBe(201);
    const joined = ((await joinRes.json()) as ApiSuccess<{
      sessionToken?: string;
      recoveryCode: string;
    }>).data;
    expect(joined.sessionToken).toBeTruthy();

    // Recover returns new sessionToken for mini program
    const recoverRes = await recoverSessionPost(
      new Request(
        `http://localhost/api/trips/${mpCreated.tripId}/session/recover`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [CLIENT_PLATFORM_HEADER]: WECHAT_MINIPROGRAM_PLATFORM,
          },
          body: JSON.stringify({ recoveryCode: joined.recoveryCode }),
        },
      ),
      { params: Promise.resolve({ tripId: mpCreated.tripId }) },
    );
    expect(recoverRes.status).toBe(200);
    const recovered = ((await recoverRes.json()) as ApiSuccess<{
      sessionToken?: string;
    }>).data;
    expect(recovered.sessionToken).toBeTruthy();

    // Canvas to collaborative trip returns sessionToken for mini program
    const canvasRes = await fromCanvasPost(
      new Request("http://localhost/api/trips/from-canvas", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [CLIENT_PLATFORM_HEADER]: WECHAT_MINIPROGRAM_PLATFORM,
        },
        body: JSON.stringify({
          title: "画布转共创测试",
          origin: "北京",
          destination: "青岛",
          startDate: "2026-12-12",
          endDate: "2026-12-13",
          organizerName: "小张",
          expectedMemberCount: 3,
          days: [
            {
              dayIndex: 1,
              date: "2026-12-12",
              summary: "Day 1",
              items: [{ id: "a1", name: "栈桥", category: "sight", durationMin: 60 }],
            },
          ],
        }),
      }),
    );
    expect(canvasRes.status).toBe(201);
    const canvasCreated = ((await canvasRes.json()) as ApiSuccess<{
      tripId: string;
      sessionToken?: string;
    }>).data;
    createdTripIds.push(canvasCreated.tripId);
    expect(canvasCreated.sessionToken).toBeTruthy();
  });

  it("bridges WeChat jscode2session safely with graceful mock fallback", async () => {
    vi.stubEnv("WECHAT_MINIPROGRAM_APP_ID", "");
    vi.stubEnv("WECHAT_MINIPROGRAM_APP_SECRET", "");
    vi.stubEnv("WECHAT_AUTH_MODE", "auto");

    const statusRes = await getWechatSession();
    expect(statusRes.status).toBe(200);
    const status = ((await statusRes.json()) as ApiSuccess<{
      configured: boolean;
      mode: string;
    }>).data;
    expect(status.configured).toBe(false);
    expect(status.mode).toBe("mock");

    const health = getHealthStatus();
    expect(health.integrations?.wechatMiniProgramConfigured).toBe(false);
    expect(health.integrations?.wechatAuthMode).toBe("mock");

    const mockExchangeRes = await postWechatSession(
      new Request("http://localhost/api/wechat/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: "demo-wx-code" }),
      }),
    );
    expect(mockExchangeRes.status).toBe(200);
    const mockExchange = ((await mockExchangeRes.json()) as ApiSuccess<{
      mode: string;
      openidHash: string | null;
    }>).data;
    expect(mockExchange.mode).toBe("mock");
    expect(mockExchange.openidHash).toBeNull();

    // Live exchange hashes openid and never leaks raw openid/session_key
    vi.stubEnv("WECHAT_MINIPROGRAM_APP_ID", "wx1234567890abcdef");
    vi.stubEnv("WECHAT_MINIPROGRAM_APP_SECRET", "test-secret");
    vi.stubEnv("WECHAT_AUTH_MODE", "live");
    const liveRes = await exchangeWechatMiniProgramCode(
      "real-code-123",
      async () =>
        new Response(
          JSON.stringify({
            openid: "raw-openid-secret",
            session_key: "raw-session-key",
          }),
          { status: 200 },
        ),
    );
    expect(liveRes.configured).toBe(true);
    expect(liveRes.mode).toBe("live");
    expect(liveRes.openidHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(liveRes)).not.toContain("raw-openid-secret");
    expect(JSON.stringify(liveRes)).not.toContain("raw-session-key");
  });
});

describe("miniprogram package structure & pure JS utilities", () => {
  it("contains valid project.config.json, app.json pages, and PNG tabBar icons", () => {
    const projectConfig = JSON.parse(
      readFileSync(path.join(MP_DIR, "project.config.json"), "utf8"),
    ) as { compileType: string; appid: string };
    expect(projectConfig.compileType).toBe("miniprogram");

    const appJson = JSON.parse(
      readFileSync(path.join(MP_DIR, "app.json"), "utf8"),
    ) as {
      pages: string[];
      tabBar: { list: Array<{ iconPath: string; selectedIconPath: string }> };
    };
    expect(appJson.pages.length).toBe(10);

    for (const page of appJson.pages) {
      for (const ext of [".js", ".json", ".wxml", ".wxss"]) {
        expect(existsSync(path.join(MP_DIR, `${page}${ext}`))).toBe(true);
      }
    }

    const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const tab of appJson.tabBar.list) {
      for (const iconPath of [tab.iconPath, tab.selectedIconPath]) {
        const buf = readFileSync(path.join(MP_DIR, iconPath));
        expect(buf.subarray(0, 8).equals(PNG_SIG)).toBe(true);
      }
    }

    // Static WXML audit: no JS method calls in mustache, no empty handlers, balanced tags
    for (const page of appJson.pages) {
      const wxmlPath = path.join(MP_DIR, `${page}.wxml`);
      const txt = readFileSync(wxmlPath, "utf8");
      const mustaches = txt.matchAll(/\{\{([\s\S]*?)\}\}/g);
      for (const match of mustaches) {
        expect(match[1], `JS method call in ${page}.wxml: ${match[1]}`).not.toMatch(
          /\.[a-zA-Z_]\w*\s*\(/,
        );
      }
      expect(txt, `Empty event handler in ${page}.wxml`).not.toMatch(
        /(?:bind|catch)[a-zA-Z]+=""/,
      );
      const clean = txt.replace(/<!--[\s\S]*?-->/g, "");
      const tags = clean.matchAll(/<(\/?)([a-zA-Z0-9_-]+)([^>]*)>/g);
      const stack: string[] = [];
      for (const tag of tags) {
        const [, closing, name, attrs] = tag;
        if (attrs.trimEnd().endsWith("/")) continue;
        if (closing) {
          expect(stack.pop(), `Mismatched closing </${name}> in ${page}.wxml`).toBe(name);
        } else {
          stack.push(name);
        }
      }
      expect(stack, `Unclosed tags in ${page}.wxml`).toEqual([]);
    }
  });

  it("parses all miniprogram JS files without syntax errors", () => {
    const collectJs = (dir: string): string[] => {
      const entries = readdirSync(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...collectJs(full));
        else if (entry.name.endsWith(".js")) files.push(full);
      }
      return files;
    };
    const jsFiles = collectJs(MP_DIR);
    expect(jsFiles.length).toBeGreaterThanOrEqual(15);
    for (const file of jsFiles) {
      const code = readFileSync(file, "utf8");
      expect(() => new vm.Script(code, { filename: file })).not.toThrow();
    }
  });

  it("matches lib/geo-utils coordinate transforms and builds GCJ-02 map data", () => {
    const geo = require(path.join(MP_DIR, "utils", "geo.js")) as {
      gcj02ToBd09: (lng: number, lat: number) => [number, number];
      bd09ToGcj02: (lng: number, lat: number) => [number, number];
      detectDayDetour: (items: Array<{ id: string; name: string; coordinates: [number, number] }>) => { isDetour: boolean; savedKm: number };
      buildWechatMapData: (
        items: Array<{ id: string; name: string; coordinates: [number, number]; coordSystem?: string }>,
        legs: Array<{ source: string; polyline: [number, number][] }>,
      ) => { markers: Array<{ latitude: number; longitude: number }>; polyline: Array<{ points: Array<{ latitude: number; longitude: number }> }> };
    };

    expect(geo.gcj02ToBd09(120.3198, 36.0604)).toEqual(gcj02ToBd09(120.3198, 36.0604));
    expect(geo.bd09ToGcj02(120.3263, 36.0665)).toEqual(bd09ToGcj02(120.3263, 36.0665));

    const mapData = geo.buildWechatMapData(
      [{ id: "a", name: "栈桥", coordinates: [120.3263, 36.0665], coordSystem: "bd09" }],
      [{ source: "baidu", polyline: [[120.3263, 36.0665], [120.336, 36.07]] }],
    );
    expect(mapData.markers).toHaveLength(1);
    expect(mapData.markers[0].longitude).toBeCloseTo(bd09ToGcj02(120.3263, 36.0665)[0], 5);
    expect(mapData.polyline[0].points).toHaveLength(2);
  });

  it("validates format, session-store, and invite-parser utilities", () => {
    const format = require(path.join(MP_DIR, "utils", "format.js")) as {
      formatMoney: (c: number) => string;
      formatDateTime: (iso: string) => string;
      createClientId: () => string;
      parseBudgetCents: (t: string) => number | undefined;
    };
    const store = require(path.join(MP_DIR, "utils", "session-store.js")) as {
      setStorageAdapter: (a: unknown) => void;
      saveTripSession: (id: string, e: { token: string }) => void;
      buildTripSessionsHeader: () => string;
    };
    const invite = require(path.join(MP_DIR, "utils", "invite-parser.js")) as {
      parseInviteInput: (s: string) => { tripId: string; shareToken: string } | null;
    };

    expect(format.formatMoney(12850)).toBe("¥128.5");
    expect(format.formatDateTime("2026-12-05T06:30:00Z")).toBe("12月5日 14:30");
    expect(format.createClientId()).toMatch(/^[0-9a-f-]{36}$/);
    expect(format.parseBudgetCents("人均预算500元以内")).toBe(50000);

    const backing = new Map<string, string>();
    store.setStorageAdapter({
      get: (k: string) => backing.get(k),
      set: (k: string, v: string) => backing.set(k, v),
      remove: (k: string) => backing.delete(k),
      keys: () => Array.from(backing.keys()),
    });
    store.saveTripSession("trip-1", { token: "tok-1" });
    store.saveTripSession("trip-2", { token: "tok-2" });
    expect(store.buildTripSessionsHeader()).toBe("trip-1:tok-1,trip-2:tok-2");

    expect(
      invite.parseInviteInput("https://example.com/trips/abc123/join?token=xyz789"),
    ).toEqual({ tripId: "abc123", shareToken: "xyz789" });
    expect(
      invite.parseInviteInput("pages/trip-join/index?tripId=abc123&token=xyz789"),
    ).toEqual({ tripId: "abc123", shareToken: "xyz789" });
    expect(invite.parseInviteInput("t=abc123&k=xyz789")).toEqual({
      tripId: "abc123",
      shareToken: "xyz789",
    });
  });
});
