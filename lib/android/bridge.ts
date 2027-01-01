import { toBd09Coords, toGcj02Coords } from "@/lib/geo-utils";
import { copyText } from "@/lib/web-client";
import type { CoordSystem, TransitMode } from "@/types/editorial-trip";

export type HapticKind = "tick" | "impact" | "success" | "warning";

export const WANDER_ANDROID_BRIDGE_METHODS = [
  "getAppInfo",
  "setSystemBars",
  "haptic",
  "shareText",
  "readClipboardText",
  "speakTts",
  "stopTts",
  "importCalendarIcs",
  "openMapNavigation",
  "syncActiveTrip",
  "openServerSettings",
] as const;

export type WanderAndroidBridgeMethod =
  (typeof WANDER_ANDROID_BRIDGE_METHODS)[number];

export interface WanderAndroidAppInfo {
  packageName: string;
  versionName: string;
  versionCode: number;
  manufacturer: string;
  brand: string;
  model: string;
  sdkInt: number;
  isColorOs: boolean;
  serverBaseUrl: string;
}

export interface WanderAndroidNativeInterface {
  getAppInfo(): string;
  setSystemBars(
    statusBarColor: string,
    navBarColor: string,
    darkIcons: boolean,
  ): void;
  haptic(kind: string): void;
  shareText(title: string, text: string, url: string): boolean;
  readClipboardText(): string;
  speakTts(utteranceId: string, text: string): boolean;
  stopTts(): void;
  importCalendarIcs(filename: string, icsContent: string): boolean;
  openMapNavigation(
    lat: number,
    lng: number,
    label: string,
    coordSystem: string,
    mode: string,
  ): boolean;
  syncActiveTrip(
    tripId: string,
    title: string,
    sessionToken: string,
    calendarToken: string,
  ): void;
  openServerSettings(): void;
}

declare global {
  interface Window {
    WanderAndroid?: WanderAndroidNativeInterface;
  }
}

export interface AndroidEnvironmentInfo {
  isAndroidBridge: boolean;
  isAndroidOs: boolean;
  isStandalonePwa: boolean;
  isColorOs: boolean;
  appInfo: WanderAndroidAppInfo | null;
}

function getBridge(): WanderAndroidNativeInterface | null {
  if (typeof window === "undefined") return null;
  const candidate = window.WanderAndroid;
  if (!candidate || typeof candidate.getAppInfo !== "function") {
    return null;
  }
  return candidate;
}

export function detectAndroidEnvironment(
  uaOverride?: string,
): AndroidEnvironmentInfo {
  const bridge = getBridge();
  let appInfo: WanderAndroidAppInfo | null = null;
  if (bridge) {
    try {
      const parsed = JSON.parse(
        bridge.getAppInfo(),
      ) as Partial<WanderAndroidAppInfo>;
      if (parsed && typeof parsed.packageName === "string") {
        appInfo = {
          packageName: parsed.packageName,
          versionName: parsed.versionName ?? "1.0.0",
          versionCode: parsed.versionCode ?? 1,
          manufacturer: parsed.manufacturer ?? "",
          brand: parsed.brand ?? "",
          model: parsed.model ?? "",
          sdkInt: parsed.sdkInt ?? 0,
          isColorOs: Boolean(parsed.isColorOs),
          serverBaseUrl: parsed.serverBaseUrl ?? "",
        };
      }
    } catch {
      appInfo = null;
    }
  }

  const ua =
    uaOverride ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  const isAndroidBridge = Boolean(
    bridge || /WanderJournalAndroid\//i.test(ua),
  );
  const isAndroidOs = isAndroidBridge || /Android/i.test(ua);
  const isStandalonePwa =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const isColorOs = Boolean(
    appInfo?.isColorOs ||
      /ColorOS|HeyTapBrowser|\bOPPO\b|\bOnePlus\b|\brealme\b/i.test(ua),
  );

  return {
    isAndroidBridge,
    isAndroidOs,
    isStandalonePwa,
    isColorOs,
    appInfo,
  };
}

function prefersReducedMotion(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function triggerHaptic(kind: HapticKind = "tick"): void {
  const bridge = getBridge();
  if (bridge && typeof bridge.haptic === "function") {
    try {
      bridge.haptic(kind);
      return;
    } catch {
      // fall through to web vibration
    }
  }
  if (prefersReducedMotion()) return;
  if (
    typeof navigator === "undefined" ||
    typeof navigator.vibrate !== "function"
  ) {
    return;
  }
  try {
    if (kind === "tick") navigator.vibrate(10);
    else if (kind === "impact") navigator.vibrate(18);
    else if (kind === "success") navigator.vibrate([12, 40, 16]);
    else navigator.vibrate([20, 30, 20]);
  } catch {
    // ignore unsupported vibration API
  }
}

export function syncAndroidSystemBars(theme: "light" | "dark"): void {
  const statusBarColor = theme === "dark" ? "#07090e" : "#f4f5f7";
  const navBarColor = theme === "dark" ? "#0f131c" : "#ffffff";
  const darkIcons = theme === "light";

  const bridge = getBridge();
  if (bridge && typeof bridge.setSystemBars === "function") {
    try {
      bridge.setSystemBars(statusBarColor, navBarColor, darkIcons);
    } catch {
      // ignore bridge error
    }
  }

  if (typeof document !== "undefined") {
    let meta = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]:not([media])',
    );
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", statusBarColor);
  }
}

export async function shareNativeOrCopy(payload: {
  title: string;
  text: string;
  url?: string;
}): Promise<"native" | "web-share" | "clipboard" | "failed"> {
  const shareUrl = payload.url ?? "";
  const bridge = getBridge();
  if (bridge && typeof bridge.shareText === "function") {
    try {
      if (bridge.shareText(payload.title, payload.text, shareUrl)) {
        return "native";
      }
    } catch {
      // fall through
    }
  }

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function"
  ) {
    try {
      await navigator.share({
        title: payload.title,
        text: payload.text,
        ...(shareUrl ? { url: shareUrl } : {}),
      });
      return "web-share";
    } catch {
      // User dismissed or Web Share unsupported in this context; fall through to clipboard
    }
  }

  const combined = shareUrl ? `${payload.text}\n${shareUrl}` : payload.text;
  const ok = await copyText(combined);
  return ok ? "clipboard" : "failed";
}

export function speakLowSensitivityBriefing(
  text: string,
  utteranceId = "trip-briefing",
): "native" | "web" | "unsupported" {
  const cleaned = text.trim();
  if (!cleaned) return "unsupported";

  const bridge = getBridge();
  if (bridge && typeof bridge.speakTts === "function") {
    try {
      if (bridge.speakTts(utteranceId, cleaned)) {
        return "native";
      }
    } catch {
      // fall through
    }
  }

  if (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof window.SpeechSynthesisUtterance === "function"
  ) {
    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(cleaned);
    utterance.lang = "zh-CN";
    window.speechSynthesis.speak(utterance);
    return "web";
  }

  return "unsupported";
}

export function stopLowSensitivityBriefing(): void {
  const bridge = getBridge();
  if (bridge && typeof bridge.stopTts === "function") {
    try {
      bridge.stopTts();
    } catch {
      // ignore
    }
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export function exportCalendarIcsNativeOrWeb(
  filename: string,
  icsContent: string,
): "native" | "download" {
  const bridge = getBridge();
  if (bridge && typeof bridge.importCalendarIcs === "function") {
    try {
      if (bridge.importCalendarIcs(filename, icsContent)) {
        return "native";
      }
    } catch {
      // fall through to blob download
    }
  }

  if (typeof document !== "undefined") {
    const blob = new Blob([icsContent], {
      type: "text/calendar;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return "download";
}

export interface MapNavigationUrls {
  bdLat: number;
  bdLng: number;
  gcjLat: number;
  gcjLng: number;
  baiduWebUrl: string;
  baiduAppUri: string;
  amapAppUri: string;
  geoUri: string;
}

export function buildMapNavigationUrls(params: {
  coordinates: [number, number]; // [lng, lat]
  coordSystem?: CoordSystem;
  name: string;
  mode?: TransitMode;
}): MapNavigationUrls {
  const [bdLng, bdLat] = toBd09Coords(params.coordinates, params.coordSystem);
  const [gcjLng, gcjLat] = toGcj02Coords(
    params.coordinates,
    params.coordSystem,
  );
  const encodedName = encodeURIComponent(params.name);
  const baiduMode =
    params.mode === "walk"
      ? "walking"
      : params.mode === "metro"
        ? "transit"
        : "driving";
  const amapT =
    params.mode === "walk" ? "2" : params.mode === "metro" ? "1" : "0";

  return {
    bdLat,
    bdLng,
    gcjLat,
    gcjLng,
    baiduWebUrl: `https://api.map.baidu.com/marker?location=${bdLat},${bdLng}&title=${encodedName}&content=${encodedName}&output=html&coord_type=bd09ll&src=webapp.wanderjournal.app`,
    baiduAppUri: `baidumap://map/direction?destination=latlng:${bdLat},${bdLng}|name:${encodedName}&mode=${baiduMode}&coord_type=bd09ll&src=andr.wanderjournal.app`,
    amapAppUri: `androidamap://route?sourceApplication=wanderjournal&dlat=${gcjLat}&dlon=${gcjLng}&dname=${encodedName}&dev=0&t=${amapT}`,
    geoUri: `geo:${gcjLat},${gcjLng}?q=${gcjLat},${gcjLng}(${encodedName})`,
  };
}

export function openNativeMapNavigation(params: {
  coordinates: [number, number]; // [lng, lat]
  coordSystem?: CoordSystem;
  name: string;
  mode?: TransitMode;
}): "native" | "web" {
  const urls = buildMapNavigationUrls(params);
  const bridge = getBridge();
  if (bridge && typeof bridge.openMapNavigation === "function") {
    try {
      const ok = bridge.openMapNavigation(
        urls.bdLat,
        urls.bdLng,
        params.name,
        "bd09",
        params.mode ?? "drive",
      );
      if (ok) return "native";
    } catch {
      // fall through
    }
  }

  if (typeof window !== "undefined") {
    window.open(urls.baiduWebUrl, "_blank", "noopener,noreferrer");
  }
  return "web";
}

export async function readClipboardSmart(): Promise<string> {
  const bridge = getBridge();
  if (bridge && typeof bridge.readClipboardText === "function") {
    try {
      const value = bridge.readClipboardText();
      if (typeof value === "string" && value.trim()) {
        return value;
      }
    } catch {
      // fall through
    }
  }

  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.readText === "function"
  ) {
    try {
      return await navigator.clipboard.readText();
    } catch {
      return "";
    }
  }
  return "";
}

export function syncActiveTripToNativeWidget(params: {
  tripId: string;
  title: string;
  sessionToken?: string;
  calendarToken?: string;
}): boolean {
  const bridge = getBridge();
  if (!bridge || typeof bridge.syncActiveTrip !== "function") {
    return false;
  }
  try {
    bridge.syncActiveTrip(
      params.tripId,
      params.title,
      params.sessionToken ?? "",
      params.calendarToken ?? "",
    );
    return true;
  } catch {
    return false;
  }
}

export function openNativeServerSettings(): boolean {
  const bridge = getBridge();
  if (!bridge || typeof bridge.openServerSettings !== "function") {
    return false;
  }
  try {
    bridge.openServerSettings();
    return true;
  } catch {
    return false;
  }
}
