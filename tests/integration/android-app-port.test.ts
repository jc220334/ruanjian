import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GET as getAssetLinks } from "@/app/.well-known/assetlinks.json/route";
import { GET as getAndroidConfig } from "@/app/api/android/config/route";
import { GET as getEditorialTrip } from "@/app/api/editorial/trips/[id]/route";
import { GET as listEditorialTrips } from "@/app/api/editorial/trips/route";
import { GET as getActionCard } from "@/app/api/trips/[tripId]/action-card/route";
import { WANDER_ANDROID_BRIDGE_METHODS } from "@/lib/android/bridge";
import {
  ANDROID_APP_PLATFORM,
  CLIENT_PLATFORM_HEADER,
  MEMBER_SESSIONS_COOKIE,
  TRIP_SESSIONS_HEADER,
  buildMobileSessionPayload,
  readAllSessionTokens,
  readSessionToken,
  readSessionTokenMap,
} from "@/lib/auth/session";
import { getHealthStatus } from "@/lib/health";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Android mobile session auth helpers", () => {
  it("prioritizes Bearer token and merges X-Trip-Sessions with Cookie map", () => {
    const req = new Request("http://localhost/api/trips", {
      headers: {
        cookie: `${MEMBER_SESSIONS_COOKIE}=${encodeURIComponent("trip-a:cookie-a,trip-b:cookie-b")}`,
        [TRIP_SESSIONS_HEADER]: "trip-b:header-b,trip-c:header-c",
        authorization: "Bearer android-bearer-tok",
      },
    });

    expect(readSessionTokenMap(req)).toEqual({
      "trip-a": "cookie-a",
      "trip-b": "header-b",
      "trip-c": "header-c",
    });
    expect(readSessionToken(req, "trip-a")).toBe("android-bearer-tok");
    expect(readAllSessionTokens(req)).toContain("android-bearer-tok");
    expect(readAllSessionTokens(req)).toContain("header-c");
  });

  it("exposes sessionToken ONLY for mobile token clients", () => {
    const webReq = new Request("http://localhost/api/trips");
    const androidReq = new Request("http://localhost/api/trips", {
      headers: { [CLIENT_PLATFORM_HEADER]: ANDROID_APP_PLATFORM },
    });
    const exp = new Date("2027-01-10T00:00:00.000Z");

    expect(buildMobileSessionPayload(webReq, "tok-123", exp)).toEqual({});
    expect(buildMobileSessionPayload(androidReq, "tok-123", exp)).toEqual({
      sessionToken: "tok-123",
      sessionExpiresAt: exp.toISOString(),
    });
  });
});

describe("Android backend endpoints", () => {
  it("serves /api/android/config and /.well-known/assetlinks.json", async () => {
    vi.stubEnv("ANDROID_PACKAGE_NAME", "com.wanderjournal.app");
    vi.stubEnv("ANDROID_APP_SHA256_CERT_FINGERPRINTS", "AA:BB:CC");

    const cfgRes = await getAndroidConfig();
    expect(cfgRes.status).toBe(200);
    const cfgJson = (await cfgRes.json()) as {
      data: { packageName: string; shareTargetPath: string; capabilities: { actionCardWidget: boolean } };
    };
    expect(cfgJson.data.packageName).toBe("com.wanderjournal.app");
    expect(cfgJson.data.shareTargetPath).toBe("/share-target");
    expect(cfgJson.data.capabilities.actionCardWidget).toBe(true);

    const linksRes = await getAssetLinks();
    expect(linksRes.status).toBe(200);
    const linksJson = (await linksRes.json()) as Array<{
      relation: string[];
      target: { namespace: string; package_name: string; sha256_cert_fingerprints: string[] };
    }>;
    expect(linksJson[0]?.target.package_name).toBe("com.wanderjournal.app");
    expect(linksJson[0]?.target.sha256_cert_fingerprints).toEqual(["AA:BB:CC"]);

    const health = getHealthStatus();
    expect(health.integrations?.androidPackageName).toBe("com.wanderjournal.app");
    expect(health.integrations?.androidAppLinksConfigured).toBe(true);
  });

  it("filters editorial trips for mobile browsing and resolves single trip", async () => {
    const listRes = await listEditorialTrips(
      new Request("http://localhost/api/editorial/trips?theme=coastal"),
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      data: { trips: Array<{ id: string }>; total: number; demoTripId: string };
    };
    expect(listJson.data.total).toBeGreaterThan(0);
    expect(listJson.data.demoTripId).toBe(DEMO_TRIP_ID);

    const firstId = listJson.data.trips[0]!.id;
    const detailRes = await getEditorialTrip(
      new Request(`http://localhost/api/editorial/trips/${firstId}`),
      { params: Promise.resolve({ id: firstId }) },
    );
    expect(detailRes.status).toBe(200);

    const missingRes = await getEditorialTrip(
      new Request("http://localhost/api/editorial/trips/not-found-id"),
      { params: Promise.resolve({ id: "not-found-id" }) },
    );
    expect(missingRes.status).toBe(404);
  });

  it("returns low-sensitivity action card payload for Android Widget", async () => {
    const res = await getActionCard(
      new Request(`http://localhost/api/trips/${DEMO_TRIP_ID}/action-card`, {
        headers: { [CLIENT_PLATFORM_HEADER]: ANDROID_APP_PLATFORM },
      }),
      { params: Promise.resolve({ tripId: DEMO_TRIP_ID }) },
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: { tripId: string; oppoCardHints: { capsuleText: string } };
    };
    expect(json.data.tripId).toBe(DEMO_TRIP_ID);
    expect(json.data.oppoCardHints.capsuleText.length).toBeGreaterThan(0);
  });
});

describe("Native Android Kotlin contract parity", () => {
  it("keeps WanderJsBridge.kt @JavascriptInterface methods in 1-to-1 parity with TypeScript bridge", () => {
    const ktPath = path.join(
      process.cwd(),
      "android/app/src/main/java/com/wanderjournal/app/bridge/WanderJsBridge.kt",
    );
    const ktSource = fs.readFileSync(ktPath, "utf8");
    const ktMethods = Array.from(
      ktSource.matchAll(/@JavascriptInterface\s+fun\s+([a-zA-Z0-9_]+)\s*\(/g),
    ).map((m) => m[1]);

    expect([...ktMethods].sort()).toEqual([...WANDER_ANDROID_BRIDGE_METHODS].sort());
  });

  it("declares ShareReceiverActivity, ActionCard Widget, FileProvider, and webmanifest share_target", () => {
    const manifest = fs.readFileSync(
      path.join(process.cwd(), "android/app/src/main/AndroidManifest.xml"),
      "utf8",
    );
    expect(manifest).toContain(".MainActivity");
    expect(manifest).toContain(".share.ShareReceiverActivity");
    expect(manifest).toContain("android.intent.action.SEND");
    expect(manifest).toContain(".widget.TripActionCardWidgetProvider");
    expect(manifest).toContain("androidx.core.content.FileProvider");
    expect(manifest).toContain('android:scheme="wanderjournal"');

    const webManifest = JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), "public/manifest.webmanifest"),
        "utf8",
      ),
    ) as { share_target: { action: string } };
    expect(webManifest.share_target.action).toBe("/share-target");
  });
});
