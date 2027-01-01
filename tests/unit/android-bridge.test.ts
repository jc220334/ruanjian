import { afterEach, describe, expect, it, vi } from "vitest";

import {
  WANDER_ANDROID_BRIDGE_METHODS,
  buildMapNavigationUrls,
  detectAndroidEnvironment,
  exportCalendarIcsNativeOrWeb,
  openNativeMapNavigation,
  shareNativeOrCopy,
  speakLowSensitivityBriefing,
  triggerHaptic,
  type WanderAndroidNativeInterface,
} from "@/lib/android/bridge";

afterEach(() => {
  vi.unstubAllGlobals();
});

function createMockBridge(): WanderAndroidNativeInterface {
  return {
    getAppInfo: vi.fn(() =>
      JSON.stringify({
        packageName: "com.wanderjournal.app",
        versionName: "1.0.0",
        versionCode: 1,
        manufacturer: "OPPO",
        brand: "OPPO",
        model: "Find X8",
        sdkInt: 35,
        isColorOs: true,
        serverBaseUrl: "http://10.0.2.2:3000",
      }),
    ),
    setSystemBars: vi.fn(),
    haptic: vi.fn(),
    shareText: vi.fn(() => true),
    readClipboardText: vi.fn(() => "小红书分享口令 青岛栈桥"),
    speakTts: vi.fn(() => true),
    stopTts: vi.fn(),
    importCalendarIcs: vi.fn(() => true),
    openMapNavigation: vi.fn(() => true),
    syncActiveTrip: vi.fn(),
    openServerSettings: vi.fn(),
  };
}

describe("Android native bridge", () => {
  it("detects Android WebView bridge and OPPO/ColorOS accurately", () => {
    const mockBridge = createMockBridge();
    vi.stubGlobal("window", {
      WanderAndroid: mockBridge,
      matchMedia: () => ({ matches: false }),
    });

    const info = detectAndroidEnvironment(
      "Mozilla/5.0 (Linux; Android 15; Find X8) WanderJournalAndroid/1.0.0",
    );

    expect(info.isAndroidBridge).toBe(true);
    expect(info.isAndroidOs).toBe(true);
    expect(info.isColorOs).toBe(true);
    expect(info.appInfo?.packageName).toBe("com.wanderjournal.app");
  });

  it("detects ColorOS browser UA and desktop browser without bridge", () => {
    expect(
      detectAndroidEnvironment(
        "Mozilla/5.0 (Linux; U; Android 14; zh-cn; OPPO) HeyTapBrowser/45.0",
      ),
    ).toMatchObject({
      isAndroidBridge: false,
      isAndroidOs: true,
      isColorOs: true,
    });

    expect(
      detectAndroidEnvironment(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0",
      ),
    ).toMatchObject({
      isAndroidBridge: false,
      isAndroidOs: false,
      isColorOs: false,
    });
  });

  it("converts [lng, lat] to (lat, lng) for BD-09 and GCJ-02 navigation URIs", () => {
    // Qingdao Zhanqiao in GCJ-02: [lng=120.319, lat=36.060]
    const urls = buildMapNavigationUrls({
      coordinates: [120.319, 36.06],
      coordSystem: "gcj02",
      name: "栈桥",
      mode: "walk",
    });

    expect(urls.gcjLng).toBeCloseTo(120.319, 3);
    expect(urls.gcjLat).toBeCloseTo(36.06, 3);
    expect(urls.bdLng).toBeGreaterThan(120.32);
    expect(urls.bdLat).toBeGreaterThan(36.06);
    expect(urls.baiduWebUrl).toContain(
      `location=${urls.bdLat},${urls.bdLng}`,
    );
    expect(urls.baiduAppUri).toContain("mode=walking");
    expect(urls.amapAppUri).toContain(`dlat=${urls.gcjLat}&dlon=${urls.gcjLng}`);
    expect(urls.geoUri).toContain(`geo:${urls.gcjLat},${urls.gcjLng}`);
  });

  it("dispatches haptics, share, TTS, calendar, and maps to native bridge first", async () => {
    const mockBridge = createMockBridge();
    vi.stubGlobal("window", {
      WanderAndroid: mockBridge,
      matchMedia: () => ({ matches: false }),
      open: vi.fn(),
    });

    triggerHaptic("impact");
    expect(mockBridge.haptic).toHaveBeenCalledWith("impact");

    const shareRes = await shareNativeOrCopy({
      title: "青岛周末游",
      text: "周六 14:35 出发",
      url: "https://wanderjournal.app/share/demo",
    });
    expect(shareRes).toBe("native");
    expect(mockBridge.shareText).toHaveBeenCalled();

    const ttsRes = speakLowSensitivityBriefing("下一站前往栈桥");
    expect(ttsRes).toBe("native");
    expect(mockBridge.speakTts).toHaveBeenCalledWith(
      "trip-briefing",
      "下一站前往栈桥",
    );

    const icsRes = exportCalendarIcsNativeOrWeb("trip.ics", "BEGIN:VCALENDAR");
    expect(icsRes).toBe("native");
    expect(mockBridge.importCalendarIcs).toHaveBeenCalledWith(
      "trip.ics",
      "BEGIN:VCALENDAR",
    );

    const navRes = openNativeMapNavigation({
      coordinates: [120.319, 36.06],
      coordSystem: "gcj02",
      name: "栈桥",
    });
    expect(navRes).toBe("native");
    expect(mockBridge.openMapNavigation).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      "栈桥",
      "bd09",
      "drive",
    );
  });

  it("exposes all 11 bridge method names in WANDER_ANDROID_BRIDGE_METHODS", () => {
    expect(WANDER_ANDROID_BRIDGE_METHODS).toHaveLength(11);
    expect(WANDER_ANDROID_BRIDGE_METHODS).toContain("syncActiveTrip");
    expect(WANDER_ANDROID_BRIDGE_METHODS).toContain("openMapNavigation");
  });
});
