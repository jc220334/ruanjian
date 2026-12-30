"use client";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  BMapGLDisplayOptions,
  BMapGLLabel,
  BMapGLMapInstance,
  BMapGLNamespace,
  BMapGLOverlay,
  BMapGLPolylineOptions,
} from "@/components/map/bmapgl-types";
import {
  areBaiduPointsWithinViewport,
  computeBaiduFitViewport,
  haversineKm,
  toBd09Coords,
} from "@/lib/geo-utils";
import {
  ROUTE_MODE_CASING_COLORS,
  ROUTE_MODE_COLORS,
  ROUTE_MODE_HIGHLIGHT_COLORS,
  ROUTE_MODE_PULSE_COLORS,
  ROUTE_MODE_SHORT_LABELS,
} from "@/lib/maps/baidu-journal-style";
import type { ResolvedDayRouteLeg } from "@/lib/maps/day-route-types";
import {
  buildConnectedRouteLeg,
  computeOptimalLabelPlacement,
  formatLegBadgeText,
  polylineTotalKm,
  samplePointAlongPolyline,
  separateOverlappingPolylines,
  smoothRoadPolyline,
  type LabelPlacement,
} from "@/lib/maps/route-geometry";
import {
  getDashedFallbackTexture,
  getNavigationRouteTexture,
} from "@/lib/maps/route-textures";
import type {
  DaySchedule,
  ItineraryItem,
  NearbyPoi,
  TransitMode,
} from "@/types/editorial-trip";

export interface BaiduViewportMetrics {
  zoom: number;
  centerLat: number;
}

export interface BaiduMapGLHandle {
  fitPoints: (
    points: Array<{ coords: [number, number]; coordSystem?: "gcj02" | "bd09" }>,
  ) => void;
  flyTo: (
    coords: [number, number],
    zoom?: number,
    coordSystem?: "gcj02" | "bd09",
  ) => void;
}

interface BaiduMapGLCanvasProps {
  ak: string;
  center: [number, number];
  centerCoordSystem?: "gcj02" | "bd09";
  days: DaySchedule[];
  nearbyPois: NearbyPoi[];
  activeDayIndex: number;
  activeDayLegs: ResolvedDayRouteLeg[];
  theme: "light" | "dark";
  mapType: "normal" | "satellite";
  animateRoutes?: boolean;
  readOnly?: boolean;
  hoveredItemId?: string | null;
  selectedItemId?: string | null;
  selectedNearbyPoiId?: string | null;
  onSelectItem?: (itemId: string, coords: [number, number]) => void;
  onHoverItem?: (itemId: string | null) => void;
  onSelectOtherDay?: (dayIndex: number, itemId: string) => void;
  onSelectNearbyPoi?: (poiId: string, coords: [number, number]) => void;
  onViewportChange?: (viewport: BaiduViewportMetrics) => void;
  onReady?: () => void;
  onError: () => void;
}

interface MarkerEntry {
  kind: "item" | "nearby";
  id: string;
  idx: number;
  total: number;
  bdCoord: [number, number];
  label: BMapGLLabel;
  baseZIndex: number;
  render: (
    emphasized: boolean,
    placement: LabelPlacement,
    showBubble: boolean,
  ) => string;
  lastEmphasized: boolean;
  lastPlacement: LabelPlacement;
  lastShowBubble: boolean;
}

interface RoutePillEntry {
  label: BMapGLLabel;
  midPoint: [number, number];
  startPoint: [number, number];
  endPoint: [number, number];
  polyline: [number, number][];
  candidates: Array<{ point: [number, number]; angleDeg: number }>;
  color: string;
  badgeText: string;
  activeCandidateIdx: number;
  visible: boolean;
}

interface AnimatedLegData {
  id: string;
  fromId: string;
  toId: string;
  mode: TransitMode;
  isFallback: boolean;
  coords: [number, number][];
  lengthKm: number;
}

type CanvasPoint = { x: number; y: number };

function samplePixelSubPolyline(
  points: readonly CanvasPoint[],
  startFraction: number,
  endFraction: number,
): CanvasPoint[] {
  if (points.length < 2) return [];
  const start = Math.max(0, Math.min(1, startFraction));
  const end = Math.max(0, Math.min(1, endFraction));
  if (end <= start) return [];

  const cumulative: number[] = [0];
  let total = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    total += Math.hypot(
      points[index + 1].x - points[index].x,
      points[index + 1].y - points[index].y,
    );
    cumulative.push(total);
  }
  if (total <= 0.001) return [];

  const at = (target: number): CanvasPoint => {
    for (let index = 0; index < points.length - 1; index += 1) {
      const from = cumulative[index];
      const to = cumulative[index + 1];
      if (target <= to || index === points.length - 2) {
        const segmentLength = to - from;
        const ratio =
          segmentLength > 1e-9
            ? Math.max(0, Math.min(1, (target - from) / segmentLength))
            : 0;
        return {
          x: points[index].x + (points[index + 1].x - points[index].x) * ratio,
          y: points[index].y + (points[index + 1].y - points[index].y) * ratio,
        };
      }
    }
    return points[points.length - 1];
  };

  const startDistance = total * start;
  const endDistance = total * end;
  const sampled: CanvasPoint[] = [at(startDistance)];
  for (let index = 1; index < points.length - 1; index += 1) {
    if (
      cumulative[index] > startDistance + 0.001 &&
      cumulative[index] < endDistance - 0.001
    ) {
      sampled.push(points[index]);
    }
  }
  sampled.push(at(endDistance));
  return sampled;
}

interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const FLAT_VECTOR_DISPLAY_OPTIONS: BMapGLDisplayOptions = {
  building: false,
  overlay: true,
  poi: true,
  poiText: true,
  poiIcon: false,
};

const TRANSPARENT_LABEL_STYLE: Record<string, string | number> = {
  border: "0",
  backgroundColor: "transparent",
  padding: "0",
  margin: "0",
  maxWidth: "none",
  lineHeight: "normal",
  cursor: "pointer",
  boxShadow: "none",
};

const TRANSPARENT_ROUTE_DECOR_STYLE: Record<string, string | number> = {
  border: "0",
  backgroundColor: "transparent",
  padding: "0",
  margin: "0",
  maxWidth: "none",
  lineHeight: "normal",
  cursor: "default",
  pointerEvents: "none",
  boxShadow: "none",
};

let bmapLoaderPromise: Promise<BMapGLNamespace> | null = null;

function loadBMapGL(ak: string): Promise<BMapGLNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("SSR"));
  }
  const win = window as unknown as Window & {
    BMapGL?: BMapGLNamespace;
    [key: string]: unknown;
  };
  if (win.BMapGL?.Map) {
    return Promise.resolve(win.BMapGL);
  }
  if (bmapLoaderPromise) {
    return bmapLoaderPromise;
  }

  bmapLoaderPromise = new Promise<BMapGLNamespace>((resolve, reject) => {
    const callbackName = "__initBMapGLJournal";
    const timer = window.setTimeout(() => {
      bmapLoaderPromise = null;
      reject(new Error("BAIDU_MAP_SCRIPT_TIMEOUT"));
    }, 10_000);

    win[callbackName] = () => {
      window.clearTimeout(timer);
      if (win.BMapGL?.Map) {
        resolve(win.BMapGL);
      } else {
        bmapLoaderPromise = null;
        reject(new Error("BAIDU_MAP_NAMESPACE_MISSING"));
      }
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-baidu-map-gl="true"]',
    );
    if (existing) {
      existing.addEventListener("error", () => {
        window.clearTimeout(timer);
        bmapLoaderPromise = null;
        reject(new Error("BAIDU_MAP_SCRIPT_ERROR"));
      });
      return;
    }

    const script = document.createElement("script");
    script.dataset.baiduMapGl = "true";
    script.async = true;
    script.src = `https://api.map.baidu.com/api?v=1.0&type=webgl&ak=${encodeURIComponent(ak)}&callback=${callbackName}`;
    script.onerror = () => {
      window.clearTimeout(timer);
      bmapLoaderPromise = null;
      reject(new Error("BAIDU_MAP_SCRIPT_LOAD_FAILED"));
    };
    document.head.appendChild(script);
  });

  return bmapLoaderPromise;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function removeLabelOverlay(
  map: BMapGLMapInstance,
  overlay: BMapGLLabel,
): void {
  try {
    overlay.hide?.();
  } catch {
    // ignore
  }
  try {
    map.removeOverlay(overlay);
  } catch {
    // ignore
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function rectsOverlap(a: ScreenRect, b: ScreenRect, padding = 4): boolean {
  return !(
    a.right + padding < b.left ||
    a.left - padding > b.right ||
    a.bottom + padding < b.top ||
    a.top - padding > b.bottom
  );
}

function estimateBubbleRect(
  cx: number,
  cy: number,
  placement: LabelPlacement,
  textLen: number,
  emphasized: boolean,
): ScreenRect {
  const width = Math.min(208, Math.max(76, textLen * 13 + 24));
  const height = emphasized ? 42 : 28;
  const pinRadius = emphasized ? 22 : 18;
  const gap = 8;

  switch (placement) {
    case "top":
      return {
        left: cx - width / 2,
        right: cx + width / 2,
        top: cy - pinRadius - gap - height,
        bottom: cy - pinRadius - gap,
      };
    case "left":
      return {
        left: cx - pinRadius - gap - width,
        right: cx - pinRadius - gap,
        top: cy - height / 2,
        bottom: cy + height / 2,
      };
    case "right":
      return {
        left: cx + pinRadius + gap,
        right: cx + pinRadius + gap + width,
        top: cy - height / 2,
        bottom: cy + height / 2,
      };
    case "bottom":
    default:
      return {
        left: cx - width / 2,
        right: cx + width / 2,
        top: cy + pinRadius + gap,
        bottom: cy + pinRadius + gap + height,
      };
  }
}

function buildActiveItemMarkerHtml(
  item: ItineraryItem,
  idx: number,
  total: number,
  emphasized: boolean,
  placement: LabelPlacement,
  showBubble: boolean,
): string {
  const hasCover = Boolean(item.coverUrl && item.coverUrl.trim());
  const isStart = idx === 0;
  const isEnd = total > 1 && idx === total - 1;
  const subtitle = emphasized
    ? item.durationMin > 0
      ? `${item.startTime ?? "全天"} · ${item.durationMin} 分钟`
      : item.address?.trim()
        ? truncateText(item.address.trim(), 22)
        : ""
    : "";

  const classes = [
    "bmap-native-marker",
    "map-poi-marker",
    emphasized ? "is-emphasized" : "",
    item.isBranch ? "is-branch" : "",
    isStart ? "is-start" : "",
    isEnd ? "is-end" : "",
    hasCover ? "has-cover" : "no-cover",
  ]
    .filter(Boolean)
    .join(" ");

  const bubblePlacementClass =
    placement === "top"
      ? "is-above"
      : placement === "left"
        ? "is-left"
        : placement === "right"
          ? "is-right"
          : "";

  const safeName = escapeHtml(item.name);
  const safeCover = hasCover ? escapeHtml(item.coverUrl.trim()) : "";
  const safeSubtitle = subtitle ? escapeHtml(subtitle) : "";

  return `<div class="${classes}" role="button" aria-label="${safeName}"><span class="map-poi-pin"><span class="map-poi-index">${idx + 1}</span>${hasCover ? `<img src="${safeCover}" alt="" class="map-poi-thumb" />` : ""}</span>${showBubble ? `<span class="map-poi-bubble ${bubblePlacementClass}"><strong>${safeName}</strong>${safeSubtitle ? `<small>${safeSubtitle}</small>` : ""}</span>` : ""}</div>`;
}

function buildNearbyMarkerHtml(poi: NearbyPoi, isSelected: boolean): string {
  const safeName = escapeHtml(poi.name);
  return `<div class="bmap-native-marker map-nearby-marker ${isSelected ? "is-selected" : ""}" role="button" aria-label="查看周边推荐 ${safeName}"><span class="map-nearby-dot" aria-hidden="true">+</span>${isSelected ? `<span class="map-nearby-label">${safeName}</span>` : ""}</div>`;
}

function buildMutedDotMarkerHtml(dayIndex: number, item: ItineraryItem): string {
  const safeTitle = escapeHtml(`Day ${dayIndex} · ${item.name}（点击查看）`);
  return `<div class="bmap-native-marker map-muted-dot-marker" role="button" title="${safeTitle}" aria-label="${safeTitle}"></div>`;
}

function buildJunctionDotHtml(color: string): string {
  return `<div class="bmap-native-marker bmap-route-decor map-route-junction-dot" style="background:${color};" aria-hidden="true"></div>`;
}

function buildRouteLegPillHtml(
  color: string,
  text: string,
  angleDeg: number,
): string {
  const safeText = escapeHtml(text);
  const deg = angleDeg.toFixed(1);
  return `<div class="bmap-native-marker bmap-route-decor map-route-leg-pill" aria-hidden="true"><span class="map-route-leg-dot" style="background:${color};"></span><span>${safeText}</span><svg class="map-route-leg-arrow" width="10" height="10" viewBox="0 0 12 12" fill="none" style="transform:rotate(${deg}deg);"><path d="M4.2 2.2L8.4 6L4.2 9.8" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`;
}

function computeStationPlacements(
  activeDay: DaySchedule | undefined,
  activeDayLegs: ResolvedDayRouteLeg[],
): Map<string, LabelPlacement> {
  const map = new Map<string, LabelPlacement>();
  if (!activeDay || activeDay.items.length === 0) return map;

  const legById = new Map(activeDayLegs.map((leg) => [leg.id, leg]));
  const items = activeDay.items;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const stationBd = toBd09Coords(item.coordinates, item.coordSystem);
    const adjacent: [number, number][] = [];

    // 入边末段方向（来自上一站）
    if (i > 0) {
      const prev = items[i - 1];
      const leg = legById.get(`${prev.id}__${item.id}`) ?? activeDayLegs[i - 1];
      if (leg && leg.polyline.length >= 2) {
        const sample = samplePointAlongPolyline(leg.polyline, 0.85);
        if (sample) adjacent.push(sample.point);
      } else {
        adjacent.push(toBd09Coords(prev.coordinates, prev.coordSystem));
      }
    }

    // 出边首段方向（前往下一站）
    if (i < items.length - 1) {
      const next = items[i + 1];
      const leg = legById.get(`${item.id}__${next.id}`) ?? activeDayLegs[i];
      if (leg && leg.polyline.length >= 2) {
        const sample = samplePointAlongPolyline(leg.polyline, 0.15);
        if (sample) adjacent.push(sample.point);
      } else {
        adjacent.push(toBd09Coords(next.coordinates, next.coordSystem));
      }
    }

    map.set(item.id, computeOptimalLabelPlacement(stationBd, adjacent));
  }

  return map;
}

function collectActiveFitPoints(
  days: DaySchedule[],
  activeDayIndex: number,
  activeDayLegs: ResolvedDayRouteLeg[],
): Array<{ coords: [number, number]; coordSystem?: "gcj02" | "bd09" }> {
  const activeDay = days.find((d) => d.dayIndex === activeDayIndex);
  const pts: Array<{ coords: [number, number]; coordSystem?: "gcj02" | "bd09" }> =
    activeDay && activeDay.items.length > 0
      ? activeDay.items.map((i) => ({
          coords: i.coordinates,
          coordSystem: i.coordSystem,
        }))
      : days
          .flatMap((d) => d.items)
          .map((i) => ({
            coords: i.coordinates,
            coordSystem: i.coordSystem,
          }));

  if (activeDay && activeDay.items.length >= 2 && activeDayLegs.length > 0) {
    for (const leg of activeDayLegs) {
      if (leg.polyline.length < 2) continue;
      for (let i = 0; i < leg.polyline.length; i += 8) {
        pts.push({ coords: leg.polyline[i], coordSystem: "bd09" });
      }
    }
  }

  return pts;
}

function getBaiduSafePadding(width: number, height: number) {
  return {
    top: Math.max(48, Math.min(82, Math.round(height * 0.16))),
    right: Math.max(56, Math.min(96, Math.round(width * 0.16))),
    bottom: Math.max(52, Math.min(82, Math.round(height * 0.16))),
    left: Math.max(56, Math.min(96, Math.round(width * 0.16))),
  };
}

function buildDayFitKey(days: DaySchedule[], activeDayIndex: number): string {
  const activeDay = days.find((d) => d.dayIndex === activeDayIndex);
  const sig =
    activeDay?.items
      .map(
        (i) =>
          `${i.id}:${i.coordinates[0].toFixed(4)},${i.coordinates[1].toFixed(4)}`,
      )
      .join("|") ?? "";
  return `${activeDayIndex}|${sig}`;
}

function applyBaiduViewport(
  map: BMapGLMapInstance,
  BMapGL: BMapGLNamespace,
  centerBd: [number, number],
  zoom: number,
  isInitial: boolean,
): void {
  const pt = new BMapGL.Point(centerBd[0], centerBd[1]);
  if (isInitial) {
    map.centerAndZoom(pt, zoom);
    return;
  }
  if (typeof map.setZoom === "function" && typeof map.setCenter === "function") {
    map.setZoom(zoom, { noAnimation: true });
    map.setCenter(pt, { noAnimation: true });
  } else {
    map.centerAndZoom(pt, zoom);
  }
}

function collectSampledRouteBdPoints(
  days: DaySchedule[],
  activeDayIndex: number,
  activeDayLegs: ResolvedDayRouteLeg[],
): [number, number][] {
  const activeDay = days.find((d) => d.dayIndex === activeDayIndex);
  if (!activeDay || activeDay.items.length < 2 || activeDayLegs.length === 0) {
    return [];
  }
  const stationBd = activeDay.items.map((i) =>
    toBd09Coords(i.coordinates, i.coordSystem),
  );
  const lngs = stationBd.map((p) => p[0]);
  const lats = stationBd.map((p) => p[1]);
  const stationCenter: [number, number] = [
    (Math.min(...lngs) + Math.max(...lngs)) / 2,
    (Math.min(...lats) + Math.max(...lats)) / 2,
  ];
  const out: [number, number][] = [];
  for (const leg of activeDayLegs) {
    if (leg.polyline.length < 2) continue;
    for (let i = 0; i < leg.polyline.length; i += 8) {
      const pt = leg.polyline[i];
      if (haversineKm(stationCenter, pt) <= 50) {
        out.push(pt);
      }
    }
    const last = leg.polyline[leg.polyline.length - 1];
    if (last && haversineKm(stationCenter, last) <= 50) {
      out.push(last);
    }
  }
  return out;
}

function computeClipArea(rect: ScreenRect, bounds: ScreenRect): number {
  const leftClip = Math.max(0, bounds.left - rect.left);
  const rightClip = Math.max(0, rect.right - bounds.right);
  const topClip = Math.max(0, bounds.top - rect.top);
  const bottomClip = Math.max(0, rect.bottom - bounds.bottom);
  return (leftClip + rightClip) * (rect.bottom - rect.top) +
    (topClip + bottomClip) * (rect.right - rect.left);
}

function getPlacementFallbacks(preferred: LabelPlacement): LabelPlacement[] {
  switch (preferred) {
    case "top":
      return ["top", "bottom", "left", "right"];
    case "bottom":
      return ["bottom", "top", "left", "right"];
    case "left":
      return ["left", "right", "top", "bottom"];
    case "right":
      return ["right", "left", "top", "bottom"];
  }
}

function strokePolylineOnCanvas(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.stroke();
}

export const BaiduMapGLCanvas = forwardRef<
  BaiduMapGLHandle,
  BaiduMapGLCanvasProps
>(function BaiduMapGLCanvas(
  {
    ak,
    center,
    centerCoordSystem,
    days,
    nearbyPois,
    activeDayIndex,
    activeDayLegs,
    theme,
    mapType,
    animateRoutes = true,
    readOnly = false,
    hoveredItemId = null,
    selectedItemId = null,
    selectedNearbyPoiId = null,
    onSelectItem,
    onHoverItem,
    onSelectOtherDay,
    onSelectNearbyPoi,
    onViewportChange,
    onReady,
    onError,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<BMapGLMapInstance | null>(null);
  const nsRef = useRef<BMapGLNamespace | null>(null);
  const flowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const polylineOverlaysRef = useRef<BMapGLOverlay[]>([]);
  const routeDecorOverlaysRef = useRef<BMapGLLabel[]>([]);
  const routePillEntriesRef = useRef<RoutePillEntry[]>([]);
  const animatedLegsRef = useRef<AnimatedLegData[]>([]);
  const activeStationCoordsRef = useRef<Array<[number, number]>>([]);
  const markerOverlaysRef = useRef<BMapGLLabel[]>([]);
  const markerEntriesRef = useRef<Map<string, MarkerEntry>>(new Map());
  const itemNameByIdRef = useRef<Map<string, string>>(new Map());
  const didInitialViewportRef = useRef(false);
  const lastFittedDayKeyRef = useRef<string | null>(null);
  const lastFittedViewportRef = useRef<{
    center: [number, number];
    zoom: number;
    width: number;
    height: number;
  } | null>(null);
  const hasUserInteractedRef = useRef(false);
  const mapMotionRef = useRef(false);
  const [mapReady, setMapReady] = useState(false);

  const latestPropsRef = useRef({
    days,
    nearbyPois,
    activeDayIndex,
    activeDayLegs,
    animateRoutes,
    readOnly,
    hoveredItemId,
    selectedItemId,
    selectedNearbyPoiId,
    onSelectItem,
    onHoverItem,
    onSelectOtherDay,
    onSelectNearbyPoi,
    onViewportChange,
    onReady,
    onError,
  });
  useEffect(() => {
    latestPropsRef.current = {
      days,
      nearbyPois,
      activeDayIndex,
      activeDayLegs,
      animateRoutes,
      readOnly,
      hoveredItemId,
      selectedItemId,
      selectedNearbyPoiId,
      onSelectItem,
      onHoverItem,
      onSelectOtherDay,
      onSelectNearbyPoi,
      onViewportChange,
      onReady,
      onError,
    };
  });

  const activeDay = useMemo(
    () => days.find((d) => d.dayIndex === activeDayIndex),
    [days, activeDayIndex],
  );

  const stationPlacements = useMemo(
    () => computeStationPlacements(activeDay, activeDayLegs),
    [activeDay, activeDayLegs],
  );
  const stationPlacementsRef = useRef(stationPlacements);
  useEffect(() => {
    stationPlacementsRef.current = stationPlacements;
  }, [stationPlacements]);

  const markerDataSignature = useMemo(() => {
    const daySig = days
      .map((d) => {
        const itemsSig = d.items
          .map((i) =>
            [
              i.id,
              i.name,
              i.coordinates[0].toFixed(6),
              i.coordinates[1].toFixed(6),
              i.coordSystem ?? "gcj02",
              i.durationMin,
              i.startTime ?? "",
              i.address ?? "",
              i.coverUrl ?? "",
              i.isBranch ? "1" : "0",
            ].join(","),
          )
          .join(";");
        return `${d.dayIndex}:${itemsSig}`;
      })
      .join("|");
    const nearbySig = readOnly
      ? ""
      : nearbyPois
          .map((p) =>
            [
              p.id,
              p.name,
              p.coordinates[0].toFixed(6),
              p.coordinates[1].toFixed(6),
              p.coordSystem ?? "gcj02",
            ].join(","),
          )
          .join(";");
    return `${activeDayIndex}#${readOnly ? "1" : "0"}#${daySig}#${nearbySig}`;
  }, [days, nearbyPois, activeDayIndex, readOnly]);

  // 轻量屏幕空间碰撞检测：避免缩小时气泡相互压盖以及胶囊压住站点圆标
  const updateLabelCollisions = useCallback(() => {
    const map = mapRef.current;
    const BMapGL = nsRef.current;
    if (!map || !BMapGL) return;

    const {
      hoveredItemId: currentHoveredId,
      selectedItemId: currentSelectedId,
    } = latestPropsRef.current;
    const placements = stationPlacementsRef.current;

    const itemEntries = Array.from(markerEntriesRef.current.values()).filter(
      (e) => e.kind === "item",
    );

    // 1. 记录所有站点圆标的屏幕占区
    const pinRects: ScreenRect[] = [];
    const entryPixels = new Map<string, { x: number; y: number }>();
    for (const entry of itemEntries) {
      const px = map.pointToPixel(
        new BMapGL.Point(entry.bdCoord[0], entry.bdCoord[1]),
      );
      entryPixels.set(entry.id, px);
      const r =
        currentHoveredId === entry.id || currentSelectedId === entry.id
          ? 24
          : 19;
      pinRects.push({
        left: px.x - r,
        top: px.y - r,
        right: px.x + r,
        bottom: px.y + r,
      });
    }

    // 2. 高优先级：选中/悬停站 > 首站/末站 > 中间站
    const sorted = [...itemEntries].sort((a, b) => {
      const prio = (e: MarkerEntry) => {
        if (currentHoveredId === e.id || currentSelectedId === e.id) return 0;
        if (e.idx === 0 || e.idx === e.total - 1) return 1;
        return 2;
      };
      return prio(a) - prio(b) || a.idx - b.idx;
    });

    const occupiedBubbleRects: ScreenRect[] = [];
    const hostRect = hostRef.current?.getBoundingClientRect();
    const safeBounds: ScreenRect | null =
      hostRect && hostRect.width > 120 && hostRect.height > 120
        ? {
            left: 10,
            top: 52,
            right: hostRect.width - 10,
            bottom: hostRect.height - 44,
          }
        : null;

    for (const entry of sorted) {
      const px = entryPixels.get(entry.id);
      if (!px) continue;
      const emphasized =
        currentHoveredId === entry.id || currentSelectedId === entry.id;
      const preferredPlacement = placements.get(entry.id) ?? "top";
      const isTerminal = entry.idx === 0 || entry.idx === entry.total - 1;
      const nameLen = itemNameByIdRef.current.get(entry.id)?.length ?? 6;

      let chosenPlacement = preferredPlacement;
      let bubbleRect = estimateBubbleRect(
        px.x,
        px.y,
        preferredPlacement,
        nameLen,
        emphasized,
      );

      if (safeBounds && computeClipArea(bubbleRect, safeBounds) > 0) {
        const candidates = getPlacementFallbacks(preferredPlacement);
        let bestPlacement = preferredPlacement;
        let bestRect = bubbleRect;
        let bestClip = computeClipArea(bubbleRect, safeBounds);
        let foundClean = false;

        for (const cand of candidates) {
          const candRect = estimateBubbleRect(
            px.x,
            px.y,
            cand,
            nameLen,
            emphasized,
          );
          const clip = computeClipArea(candRect, safeBounds);
          const hitsPin = pinRects.some((r, idx) => {
            const owner = itemEntries[idx];
            return owner && owner.id !== entry.id && rectsOverlap(candRect, r, 4);
          });
          const hitsBubble = occupiedBubbleRects.some((r) =>
            rectsOverlap(candRect, r, 6),
          );
          if (clip === 0 && !hitsPin && !hitsBubble) {
            bestPlacement = cand;
            bestRect = candRect;
            foundClean = true;
            break;
          }
          if (!foundClean && clip < bestClip) {
            bestClip = clip;
            bestPlacement = cand;
            bestRect = candRect;
          }
        }

        chosenPlacement = bestPlacement;
        bubbleRect = bestRect;
      }

      let showBubble = emphasized || isTerminal;
      if (!showBubble) {
        const hitsPin = pinRects.some((r, idx) => {
          const owner = itemEntries[idx];
          return owner && owner.id !== entry.id && rectsOverlap(bubbleRect, r, 4);
        });
        const hitsBubble = occupiedBubbleRects.some((r) =>
          rectsOverlap(bubbleRect, r, 6),
        );
        showBubble = !hitsPin && !hitsBubble;
      }

      if (showBubble) {
        occupiedBubbleRects.push(bubbleRect);
      }

      if (
        emphasized !== entry.lastEmphasized ||
        chosenPlacement !== entry.lastPlacement ||
        showBubble !== entry.lastShowBubble
      ) {
        try {
          entry.label.setContent(
            entry.render(emphasized, chosenPlacement, showBubble),
          );
          entry.label.setZIndex(emphasized ? 38 : entry.baseZIndex);
        } catch {
          // ignore if map was torn down mid-update
        }
        entry.lastEmphasized = emphasized;
        entry.lastPlacement = chosenPlacement;
        entry.lastShowBubble = showBubble;
      }
    }

    // 3. 检测路段中段时长胶囊：屏幕长度过短或撞到圆标/气泡时隐藏
    const allObstacles = [...pinRects, ...occupiedBubbleRects];
    for (const pill of routePillEntriesRef.current) {
      if (mapRef.current !== map) return;
      let startPx: { x: number; y: number };
      let endPx: { x: number; y: number };
      let midPx: { x: number; y: number };
      try {
        startPx = map.pointToPixel(
          new BMapGL.Point(pill.startPoint[0], pill.startPoint[1]),
        );
        endPx = map.pointToPixel(
          new BMapGL.Point(pill.endPoint[0], pill.endPoint[1]),
        );
        midPx = map.pointToPixel(
          new BMapGL.Point(pill.midPoint[0], pill.midPoint[1]),
        );
      } catch {
        continue;
      }
      let screenSpan = Math.hypot(endPx.x - startPx.x, endPx.y - startPx.y);
      if (screenSpan < 95 && pill.polyline.length >= 3) {
        try {
          const q1 = pill.polyline[Math.floor(pill.polyline.length * 0.25)];
          const q3 = pill.polyline[Math.floor(pill.polyline.length * 0.75)];
          const q1Px = map.pointToPixel(new BMapGL.Point(q1[0], q1[1]));
          const q3Px = map.pointToPixel(new BMapGL.Point(q3[0], q3[1]));
          screenSpan = Math.max(
            screenSpan,
            Math.hypot(midPx.x - startPx.x, midPx.y - startPx.y) +
              Math.hypot(endPx.x - midPx.x, endPx.y - midPx.y),
            Math.hypot(q3Px.x - q1Px.x, q3Px.y - q1Px.y) * 1.4,
          );
        } catch {
          // ignore
        }
      }
      let chosenIdx = -1;
      let chosenRect: ScreenRect | null = null;
      if (screenSpan >= 95 && pill.candidates.length > 0) {
        for (let ci = 0; ci < pill.candidates.length; ci++) {
          const cand = pill.candidates[ci];
          let candPx: { x: number; y: number };
          try {
            candPx = map.pointToPixel(
              new BMapGL.Point(cand.point[0], cand.point[1]),
            );
          } catch {
            continue;
          }
          const candRect: ScreenRect = {
            left: candPx.x - 52,
            right: candPx.x + 52,
            top: candPx.y - 14,
            bottom: candPx.y + 14,
          };
          const hits = allObstacles.some((obs) =>
            rectsOverlap(candRect, obs, 5),
          );
          if (!hits) {
            chosenIdx = ci;
            chosenRect = candRect;
            break;
          }
        }
      }

      pill.visible = chosenIdx !== -1 && chosenRect !== null;
      try {
        if (chosenIdx === -1 || !chosenRect) {
          pill.label.hide?.();
        } else {
          if (chosenIdx !== pill.activeCandidateIdx) {
            const cand = pill.candidates[chosenIdx];
            pill.label.setPosition?.(
              new BMapGL.Point(cand.point[0], cand.point[1]),
            );
            pill.label.setContent(
              buildRouteLegPillHtml(pill.color, pill.badgeText, cand.angleDeg),
            );
            pill.midPoint = cand.point;
            pill.activeCandidateIdx = chosenIdx;
          }
          pill.label.show?.();
          allObstacles.push(chosenRect);
        }
      } catch {
        // ignore if overlay already detached
      }
    }
  }, []);

  const emitViewport = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      const mapCenter = map.getCenter();
      latestPropsRef.current.onViewportChange?.({
        zoom: map.getZoom(),
        centerLat: mapCenter?.lat ?? center[1],
      });
    } catch {
      return;
    }
    updateLabelCollisions();
  }, [center, updateLabelCollisions]);

  const fitBdPoints = useCallback(
    (
      points: Array<{ coords: [number, number]; coordSystem?: "gcj02" | "bd09" }>,
      options?: { isInitial?: boolean; maxZoom?: number },
    ) => {
      const map = mapRef.current;
      const BMapGL = nsRef.current;
      if (!map || !BMapGL) return;

      const resolved = points.map((p) =>
        toBd09Coords(p.coords, p.coordSystem),
      );
      const fallbackCenter = toBd09Coords(center, centerCoordSystem);
      const rect = hostRef.current?.getBoundingClientRect();
      const width = rect && rect.width > 60 ? rect.width : 720;
      const height = rect && rect.height > 60 ? rect.height : 560;
      const { center: targetCenter, zoom: targetZoom } = computeBaiduFitViewport(
        resolved,
        width,
        height,
        getBaiduSafePadding(width, height),
        {
          fallbackCenter,
          maxZoom: options?.maxZoom,
        },
      );

      if (!options?.isInitial && lastFittedViewportRef.current) {
        const prev = lastFittedViewportRef.current;
        if (
          Math.abs(prev.zoom - targetZoom) < 0.08 &&
          haversineKm(prev.center, targetCenter) < 0.015
        ) {
          return;
        }
      }

      mapMotionRef.current = true;
      const flowCanvas = flowCanvasRef.current;
      const flowContext = flowCanvas?.getContext("2d");
      if (flowCanvas && flowContext) {
        flowContext.clearRect(0, 0, flowCanvas.width, flowCanvas.height);
      }

      applyBaiduViewport(
        map,
        BMapGL,
        targetCenter,
        targetZoom,
        Boolean(options?.isInitial),
      );
      lastFittedViewportRef.current = {
        center: targetCenter,
        zoom: targetZoom,
        width,
        height,
      };
      mapMotionRef.current = false;
      emitViewport();
    },
    [center, centerCoordSystem, emitViewport],
  );

  useImperativeHandle(
    ref,
    () => ({
      fitPoints: (pts) => {
        hasUserInteractedRef.current = false;
        fitBdPoints(pts);
      },
      flyTo: (coords, zoom, coordSystem) => {
        const map = mapRef.current;
        const BMapGL = nsRef.current;
        if (!map || !BMapGL) return;
        hasUserInteractedRef.current = true;
        const [lng, lat] = toBd09Coords(coords, coordSystem);
        const pt = new BMapGL.Point(lng, lat);
        const currentZoom = map.getZoom();
        const targetZoom =
          zoom !== undefined
            ? Math.max(9, Math.min(18, zoom))
            : currentZoom < 12
              ? 14
              : currentZoom;

        if (
          Math.abs(currentZoom - targetZoom) < 0.15 &&
          typeof map.panTo === "function"
        ) {
          map.panTo(pt);
        } else {
          applyBaiduViewport(map, BMapGL, [lng, lat], targetZoom, false);
        }
        emitViewport();
      },
    }),
    [fitBdPoints, emitViewport],
  );

  useEffect(() => {
    let active = true;
    const container = hostRef.current;
    if (!container) return;

    const customStyleId = (
      process.env.NEXT_PUBLIC_BAIDU_MAP_STYLE_ID ?? ""
    ).trim();
    const markerEntries = markerEntriesRef.current;
    const handleMoveStart = () => {
      mapMotionRef.current = true;
      const flowCanvas = flowCanvasRef.current;
      const ctx = flowCanvas?.getContext("2d");
      if (flowCanvas && ctx) {
        ctx.clearRect(0, 0, flowCanvas.width, flowCanvas.height);
      }
    };
    const handleMoveEnd = () => {
      mapMotionRef.current = false;
      emitViewport();
    };
    const handleResize = () => emitViewport();
    const handleDragStart = () => {
      hasUserInteractedRef.current = true;
    };

    loadBMapGL(ak)
      .then((BMapGL) => {
        if (!active || !hostRef.current) return;
        // 确保重载或 HMR 后容器干净无残留旧节点
        try {
          hostRef.current.replaceChildren();
        } catch {
          // ignore
        }
        nsRef.current = BMapGL;
        const map = new BMapGL.Map(hostRef.current, {
          enableRotate: false,
          enableTilt: false,
          displayOptions: FLAT_VECTOR_DISPLAY_OPTIONS,
        });
        mapRef.current = map;

        const {
          days: curDays,
          activeDayIndex: curDayIndex,
          activeDayLegs: curDayLegs,
        } = latestPropsRef.current;
        const initialPts = collectActiveFitPoints(
          curDays,
          curDayIndex,
          curDayLegs,
        );
        const resolvedInitialPts = initialPts.map((p) =>
          toBd09Coords(p.coords, p.coordSystem),
        );
        const fallbackCenter = toBd09Coords(center, centerCoordSystem);
        const rect = hostRef.current.getBoundingClientRect();
        const hasRealSize = Boolean(rect && rect.width > 60 && rect.height > 60);
        const initWidth = hasRealSize ? rect.width : 720;
        const initHeight = hasRealSize ? rect.height : 560;
        const { center: initCenter, zoom: initZoom } = computeBaiduFitViewport(
          resolvedInitialPts,
          initWidth,
          initHeight,
          getBaiduSafePadding(initWidth, initHeight),
          { fallbackCenter },
        );

        map.centerAndZoom(new BMapGL.Point(initCenter[0], initCenter[1]), initZoom);
        map.enableScrollWheelZoom(false);
        map.disableDoubleClickZoom?.();
        map.disablePinchToZoom?.();
        map.setTilt(0);

        // 彻底关闭 3D 建筑白模深度遮挡，确保地面导航路线 100% 清晰可见
        try {
          map.setDisplayOptions?.(FLAT_VECTOR_DISPLAY_OPTIONS);
        } catch {
          // ignore unsupported displayOptions on older builds
        }

        if (customStyleId) {
          try {
            map.setMapStyleV2({ styleId: customStyleId });
          } catch {
            // Fall back cleanly to Baidu default vector map style
          }
        }

        for (const evt of ["movestart", "zoomstart"]) {
          map.addEventListener(evt, handleMoveStart);
        }
        for (const evt of ["moveend", "zoomend"]) {
          map.addEventListener(evt, handleMoveEnd);
        }
        map.addEventListener("resize", handleResize);
        map.addEventListener("dragstart", handleDragStart);

        hasUserInteractedRef.current = false;
        if (hasRealSize) {
          lastFittedDayKeyRef.current = buildDayFitKey(curDays, curDayIndex);
          lastFittedViewportRef.current = {
            center: initCenter,
            zoom: initZoom,
            width: initWidth,
            height: initHeight,
          };
        } else {
          lastFittedDayKeyRef.current = null;
          lastFittedViewportRef.current = null;
        }
        emitViewport();
        didInitialViewportRef.current = true;
        setMapReady(true);
        latestPropsRef.current.onReady?.();
      })
      .catch(() => {
        if (active) {
          latestPropsRef.current.onError();
        }
      });

    return () => {
      active = false;
      setMapReady(false);
      // 立即清空 ref，使所有后续事件回调、RAF 帧及子 effect cleanup 短路退出，
      // 绝不再对正在销毁或已销毁的地图实例调用 removeOverlay / pointToPixel。
      const currentMap = mapRef.current;
      mapRef.current = null;
      nsRef.current = null;
      didInitialViewportRef.current = false;
      lastFittedDayKeyRef.current = null;
      lastFittedViewportRef.current = null;
      hasUserInteractedRef.current = false;

      if (currentMap) {
        for (const [evt, handler] of [
          ["movestart", handleMoveStart],
          ["zoomstart", handleMoveStart],
          ["moveend", handleMoveEnd],
          ["zoomend", handleMoveEnd],
          ["resize", handleResize],
          ["dragstart", handleDragStart],
        ] as const) {
          try {
            currentMap.removeEventListener(evt, handler);
          } catch {
            // ignore
          }
        }
      }

      polylineOverlaysRef.current = [];
      routeDecorOverlaysRef.current = [];
      routePillEntriesRef.current = [];
      animatedLegsRef.current = [];
      activeStationCoordsRef.current = [];
      markerOverlaysRef.current = [];
      markerEntries.clear();

      if (currentMap) {
        try {
          currentMap.clearOverlays();
        } catch {
          // ignore cleanup issues
        }
        try {
          currentMap.destroy?.();
        } catch {
          // ignore cleanup issues
        }
      }
      try {
        container.replaceChildren();
      } catch {
        // ignore cleanup issues
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak]);

  // 原地切换标准地图与卫星影像图，并在切回标准地图时继续关闭 3D 建筑遮挡
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || typeof map.setMapType !== "function") return;
    const win = window as unknown as Window & {
      BMAP_NORMAL_MAP?: unknown;
      BMAP_SATELLITE_MAP?: unknown;
      BMAP_EARTH_MAP?: unknown;
    };
    const target =
      mapType === "satellite"
        ? win.BMAP_SATELLITE_MAP ?? win.BMAP_EARTH_MAP
        : win.BMAP_NORMAL_MAP;
    if (target === undefined) return;
    try {
      map.setMapType(target);
      if (mapType === "normal") {
        map.setDisplayOptions?.(FLAT_VECTOR_DISPLAY_OPTIONS);
      }
    } catch {
      // ignore unsupported map type switches
    }
  }, [mapReady, mapType]);

  // 若初始化时容器尚未完成布局，则在首次获得真实尺寸后补做一次视口适配
  useEffect(() => {
    const host = hostRef.current;
    if (!mapReady || !host || typeof ResizeObserver === "undefined") return;
    if (lastFittedDayKeyRef.current !== null) return;
    const ro = new ResizeObserver(() => {
      if (lastFittedDayKeyRef.current !== null || !mapRef.current) return;
      const rect = host.getBoundingClientRect();
      if (rect.width > 60 && rect.height > 60) {
        const {
          days: curDays,
          activeDayIndex: curDayIndex,
          activeDayLegs: curDayLegs,
        } = latestPropsRef.current;
        const pts = collectActiveFitPoints(curDays, curDayIndex, curDayLegs);
        lastFittedDayKeyRef.current = buildDayFitKey(curDays, curDayIndex);
        fitBdPoints(pts);
        ro.disconnect();
      }
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, [mapReady, fitBdPoints]);

  // 点位或天数变更时适配视口
  const activeDayCoordsSignature = activeDay?.items
    .map(
      (i) =>
        `${i.id}:${i.coordinates[0].toFixed(4)},${i.coordinates[1].toFixed(4)}`,
    )
    .join("|");
  const activeDayLegsSignature = activeDayLegs
    .map(
      (leg) =>
        `${leg.id}:${leg.polyline.length}:${leg.polyline[0]?.join(",") ?? ""}:${leg.polyline.at(-1)?.join(",") ?? ""}`,
    )
    .join("|");

  // Effect 1: 天数或站点坐标真正变化时适配视口（避免 mapReady 翻转时二次重fit）
  useEffect(() => {
    if (!mapReady || !mapRef.current || !didInitialViewportRef.current) return;
    const currentDayKey = `${activeDayIndex}|${activeDayCoordsSignature ?? ""}`;
    if (lastFittedDayKeyRef.current === currentDayKey) return;
    lastFittedDayKeyRef.current = currentDayKey;
    hasUserInteractedRef.current = false;
    const pts = collectActiveFitPoints(
      days,
      activeDayIndex,
      latestPropsRef.current.activeDayLegs,
    );
    if (pts.length > 0) {
      fitBdPoints(pts);
    } else {
      emitViewport();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, activeDayIndex, activeDayCoordsSignature]);

  // Effect 2: 异步路网返回后，仅当路线真实超出当前视口时才温和扩边（绝不主动放大）
  useEffect(() => {
    if (
      !mapReady ||
      !mapRef.current ||
      !didInitialViewportRef.current ||
      activeDayLegs.length === 0 ||
      hasUserInteractedRef.current
    ) {
      return;
    }
    const currentVp = lastFittedViewportRef.current;
    if (!currentVp) return;
    const expectedDayKey = `${activeDayIndex}|${activeDayCoordsSignature ?? ""}`;
    if (lastFittedDayKeyRef.current !== expectedDayKey) return;

    const routeBdPoints = collectSampledRouteBdPoints(
      days,
      activeDayIndex,
      activeDayLegs,
    );
    if (routeBdPoints.length === 0) return;
    if (areBaiduPointsWithinViewport(routeBdPoints, currentVp, 24)) {
      return;
    }

    const pts = collectActiveFitPoints(days, activeDayIndex, activeDayLegs);
    fitBdPoints(pts, { maxZoom: currentVp.zoom });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, activeDayLegsSignature]);

  // 使用纯 React 托管的兄弟层 Canvas 绘制动态流光，不侵入 BMapGL 独占容器 DOM
  useEffect(() => {
    const canvas = flowCanvasRef.current;
    const host = hostRef.current;
    const map = mapRef.current;
    const BMapGL = nsRef.current;
    if (!mapReady || !canvas || !host || !map || !BMapGL) {
      return;
    }

    let rafId = 0;
    let disposed = false;
    let isVisible =
      typeof document === "undefined"
        ? true
        : document.visibilityState !== "hidden";
    let projectedCache: {
      key: string;
      legs: AnimatedLegData[];
      points: CanvasPoint[][];
    } = {
      key: "",
      legs: [],
      points: [],
    };

    const syncCanvasSize = () => {
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      return { width: rect.width, height: rect.height, dpr };
    };

    const drawFrame = (timeMs: number) => {
      if (disposed || mapRef.current !== map) return;
      if (mapMotionRef.current) return;
      const { width, height, dpr } = syncCanvasSize();
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const legs = animatedLegsRef.current;
      if (
        !latestPropsRef.current.animateRoutes ||
        prefersReducedMotion() ||
        legs.length === 0
      ) {
        return;
      }
      const viewportCenter = map.getCenter();
      const projectionKey = `${map.getZoom()}|${viewportCenter.lng.toFixed(6)}|${viewportCenter.lat.toFixed(6)}`;
      if (projectedCache.key !== projectionKey || projectedCache.legs !== legs) {
        try {
          projectedCache = {
            key: projectionKey,
            legs,
            points: legs.map((leg) =>
              leg.coords.map(([lng, lat]) => {
                const pixel = map.pointToPixel(new BMapGL.Point(lng, lat));
                return { x: pixel.x, y: pixel.y };
              }),
            ),
          };
        } catch {
          return;
        }
      }

      const {
        hoveredItemId: currentHoveredId,
        selectedItemId: currentSelectedId,
      } = latestPropsRef.current;
      const focusId = currentHoveredId || currentSelectedId;

      for (let legIdx = 0; legIdx < legs.length; legIdx++) {
        const leg = legs[legIdx];
        const projectedPoints = projectedCache.points[legIdx] ?? [];
        if (projectedPoints.length < 2) continue;

        const isFocused = Boolean(
          focusId && (leg.fromId === focusId || leg.toId === focusId),
        );
        const pulseColor = ROUTE_MODE_PULSE_COLORS[leg.mode] ?? "#DBEAFE";
        const coreColor = ROUTE_MODE_COLORS[leg.mode] ?? "#2E7BFF";

        const startPx = projectedPoints[0];
        const endPx = projectedPoints[projectedPoints.length - 1];
        const roughSpan = Math.hypot(
          endPx.x - startPx.x,
          endPx.y - startPx.y,
        );
        // 过短线段跳过流光，保持画面整洁
        if (roughSpan < 32 && leg.lengthKm < 0.35) continue;

        const speedCyclesPerSec =
          leg.mode === "walk" ? 0.16 : isFocused ? 0.26 : 0.2;
        const basePhase = (timeMs * 0.001 * speedCyclesPerSec + legIdx * 0.17) % 1;
        const cometLen = isFocused ? 0.24 : 0.18;
        const pulseCount = leg.lengthKm >= 2.2 || roughSpan >= 220 ? 2 : 1;

        for (let p = 0; p < pulseCount; p++) {
          const head = (basePhase + p / pulseCount) % 1;
          const seamFade = Math.max(
            0,
            Math.min(1, head / 0.12, (1 - head) / 0.12),
          );
          if (seamFade <= 0.02) continue;
          const tail = Math.max(0, head - cometLen);
          const pts = samplePixelSubPolyline(projectedPoints, tail, head);
          if (pts.length < 2) continue;
          const first = pts[0];
          const last = pts[pts.length - 1];
          if (Math.hypot(last.x - first.x, last.y - first.y) < 6) continue;

          // 柔和流光尾迹（从透明过渡到亮白）
          const grad = ctx.createLinearGradient(
            first.x,
            first.y,
            last.x,
            last.y,
          );
          grad.addColorStop(0, "rgba(255, 255, 255, 0)");
          grad.addColorStop(
            0.55,
            isFocused ? pulseColor : "rgba(255, 255, 255, 0.55)",
          );
          grad.addColorStop(1, "rgba(255, 255, 255, 0.96)");

          ctx.save();
          ctx.lineCap = "round";
          ctx.lineJoin = "round";

          // 外圈微光晕
          if (isFocused) {
            ctx.strokeStyle = coreColor;
            ctx.globalAlpha = 0.26 * seamFade;
            ctx.lineWidth = 10;
            strokePolylineOnCanvas(ctx, pts);
          }

          // 彗星主体
          ctx.globalAlpha =
            (leg.isFallback ? 0.72 : isFocused ? 0.98 : 0.85) * seamFade;
          ctx.strokeStyle = grad;
          ctx.lineWidth = leg.isFallback ? 2.6 : isFocused ? 4.4 : 3.4;
          strokePolylineOnCanvas(ctx, pts);

          // 彗星头部锐利方向箭头
          const prev = pts[pts.length - 2];
          const angle = Math.atan2(last.y - prev.y, last.x - prev.x);
          const arrowSize = isFocused ? 5.2 : 4.2;
          ctx.translate(last.x, last.y);
          ctx.rotate(angle);
          ctx.beginPath();
          ctx.moveTo(-arrowSize, -arrowSize * 0.75);
          ctx.lineTo(arrowSize * 0.65, 0);
          ctx.lineTo(-arrowSize, arrowSize * 0.75);
          ctx.strokeStyle = "#FFFFFF";
          ctx.lineWidth = isFocused ? 2.1 : 1.7;
          ctx.stroke();

          ctx.restore();
        }
      }

      // 使用 destination-out 挖空圆标、可见气泡及可见路段胶囊区域，保证兄弟层流光绝不遮挡标注
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";

      // 1. 当前日站点圆标
      const stationCoords = activeStationCoordsRef.current;
      for (const [lng, lat] of stationCoords) {
        try {
          const px = map.pointToPixel(new BMapGL.Point(lng, lat));
          const hole = ctx.createRadialGradient(
            px.x,
            px.y,
            16,
            px.x,
            px.y,
            23,
          );
          hole.addColorStop(0, "rgba(0, 0, 0, 1)");
          hole.addColorStop(1, "rgba(0, 0, 0, 0)");
          ctx.fillStyle = hole;
          ctx.beginPath();
          ctx.arc(px.x, px.y, 23, 0, Math.PI * 2);
          ctx.fill();
        } catch {
          // ignore
        }
      }

      // 2. 当前可见地标名称气泡
      ctx.fillStyle = "rgba(0, 0, 0, 1)";
      for (const entry of markerEntriesRef.current.values()) {
        if (entry.kind !== "item" || !entry.lastShowBubble) continue;
        try {
          const px = map.pointToPixel(
            new BMapGL.Point(entry.bdCoord[0], entry.bdCoord[1]),
          );
          const nameLen = itemNameByIdRef.current.get(entry.id)?.length ?? 6;
          const r = estimateBubbleRect(
            px.x,
            px.y,
            entry.lastPlacement,
            nameLen,
            entry.lastEmphasized,
          );
          ctx.fillRect(
            r.left - 3,
            r.top - 3,
            r.right - r.left + 6,
            r.bottom - r.top + 6,
          );
        } catch {
          // ignore
        }
      }

      // 3. 当前可见路段时长胶囊
      for (const pill of routePillEntriesRef.current) {
        if (!pill.visible) continue;
        try {
          const midPx = map.pointToPixel(
            new BMapGL.Point(pill.midPoint[0], pill.midPoint[1]),
          );
          ctx.fillRect(midPx.x - 56, midPx.y - 15, 112, 30);
        } catch {
          // ignore
        }
      }

      ctx.restore();
    };

    const tick = (timeMs: number) => {
      if (disposed || mapRef.current !== map) return;
      if (isVisible) {
        drawFrame(timeMs);
      }
      if (
        latestPropsRef.current.animateRoutes &&
        !prefersReducedMotion() &&
        isVisible
      ) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const handleVisibility = () => {
      isVisible = document.visibilityState !== "hidden";
      if (
        isVisible &&
        !rafId &&
        !disposed &&
        mapRef.current === map &&
        latestPropsRef.current.animateRoutes &&
        !prefersReducedMotion()
      ) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    if (animateRoutes && !prefersReducedMotion()) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      drawFrame(0);
    }

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };
  }, [mapReady, animateRoutes]);

  // 绘制非当前日虚线与当前日高德/百度级多层次纹理导航路线
  useEffect(() => {
    const map = mapRef.current;
    const BMapGL = nsRef.current;
    if (!mapReady || !map || !BMapGL) return;

    for (const overlay of polylineOverlaysRef.current) {
      try {
        map.removeOverlay(overlay);
      } catch {
        // ignore
      }
    }
    for (const overlay of routeDecorOverlaysRef.current) {
      removeLabelOverlay(map, overlay);
    }
    const createdPolylines: BMapGLOverlay[] = [];
    const createdDecor: BMapGLLabel[] = [];
    const createdPills: RoutePillEntry[] = [];
    const nextAnimatedLegs: AnimatedLegData[] = [];

    polylineOverlaysRef.current = createdPolylines;
    routeDecorOverlaysRef.current = createdDecor;
    routePillEntriesRef.current = createdPills;

    const addLine = (
      coords: [number, number][],
      options: BMapGLPolylineOptions,
    ) => {
      if (coords.length < 2) return;
      const pts = coords.map(([lng, lat]) => new BMapGL.Point(lng, lat));
      const polyline = new BMapGL.Polyline(pts, {
        enableClicking: false,
        ...options,
      });
      map.addOverlay(polyline);
      createdPolylines.push(polyline);
    };

    const addDecorLabel = (
      point: [number, number],
      html: string,
      zIndex: number,
    ): BMapGLLabel | null => {
      if (!BMapGL.Label || !BMapGL.Size) return null;
      const label = new BMapGL.Label(html, {
        position: new BMapGL.Point(point[0], point[1]),
        offset: new BMapGL.Size(0, 0),
      });
      label.setStyle(TRANSPARENT_ROUTE_DECOR_STYLE);
      label.setZIndex(zIndex);
      map.addOverlay(label);
      createdDecor.push(label);
      return label;
    };

    const casingBg = theme === "dark" ? "#0f172a" : "#ffffff";
    const shadowColor = theme === "dark" ? "#020617" : "#0f172a";

    const drawConnector = (
      segment: [[number, number], [number, number]],
      color: string,
      junctionPoint: [number, number],
    ) => {
      addLine(segment, {
        strokeColor: casingBg,
        strokeWeight: 5.5,
        strokeOpacity: 0.92,
        strokeStyle: "solid",
      });
      const dashedTex = getDashedFallbackTexture(color, casingBg);
      if (dashedTex) {
        addLine(segment, {
          strokeColor: color,
          strokeTexture: dashedTex,
          strokeWeight: 4,
          strokeOpacity: 0.9,
          strokeStyle: "solid",
        });
      } else {
        addLine(segment, {
          strokeColor: color,
          strokeWeight: 3.5,
          strokeOpacity: 0.85,
          strokeStyle: "dashed",
        });
      }
      addDecorLabel(junctionPoint, buildJunctionDotHtml(color), 7);
    };

    // Pass 1: 非当前日淡化虚线
    for (const day of days) {
      if (day.dayIndex === activeDayIndex || day.items.length < 2) continue;
      const coords = day.items.map((item) =>
        toBd09Coords(item.coordinates, item.coordSystem),
      );
      addLine(coords, {
        strokeColor: theme === "dark" ? "#94a3b8" : "#64748b",
        strokeWeight: 2.5,
        strokeOpacity: 0.24,
        strokeStyle: "dashed",
      });
    }

    const currentActiveDay = days.find((d) => d.dayIndex === activeDayIndex);
    activeStationCoordsRef.current = currentActiveDay
      ? currentActiveDay.items.map((i) =>
          toBd09Coords(i.coordinates, i.coordSystem),
        )
      : [];

    interface PreparedLeg {
      legId: string;
      fromId: string;
      toId: string;
      mode: TransitMode;
      color: string;
      casingColor: string;
      highlightColor: string;
      kind: "real" | "fallback" | "temp";
      smoothed: [number, number][];
      startConnector: [[number, number], [number, number]] | null;
      endConnector: [[number, number], [number, number]] | null;
      durationMinutes?: number;
      distanceMeters?: number;
    }

    const preparedLegs: PreparedLeg[] = [];
    const separableIndices: number[] = [];

    if (currentActiveDay && currentActiveDay.items.length >= 2) {
      const legById = new Map(activeDayLegs.map((leg) => [leg.id, leg]));
      for (let i = 0; i < currentActiveDay.items.length - 1; i++) {
        const from = currentActiveDay.items[i];
        const to = currentActiveDay.items[i + 1];
        const fromBd = toBd09Coords(from.coordinates, from.coordSystem);
        const toBd = toBd09Coords(to.coordinates, to.coordSystem);
        const legId = `${from.id}__${to.id}`;
        const resolved = legById.get(legId) ?? activeDayLegs[i];

        if (resolved && resolved.polyline.length >= 2) {
          const isFallback = resolved.source === "fallback";
          const mode = resolved.transitMode;
          const color = ROUTE_MODE_COLORS[mode] ?? "#2E7BFF";
          const casingColor = ROUTE_MODE_CASING_COLORS[mode] ?? "#1A56C4";
          const highlightColor = ROUTE_MODE_HIGHLIGHT_COLORS[mode] ?? "#93C5FD";
          const connected = buildConnectedRouteLeg(
            fromBd,
            toBd,
            resolved.polyline,
          );
          const smoothed = smoothRoadPolyline(connected.mainPath, 0.008);

          const idx = preparedLegs.length;
          preparedLegs.push({
            legId,
            fromId: from.id,
            toId: to.id,
            mode,
            color,
            casingColor,
            highlightColor,
            kind: isFallback ? "fallback" : "real",
            smoothed,
            startConnector: connected.startConnector,
            endConnector: connected.endConnector,
            durationMinutes: resolved.durationMinutes,
            distanceMeters: resolved.distanceMeters,
          });
          if (!isFallback) {
            separableIndices.push(idx);
          }
        } else {
          // 尚未解析出真实路网前使用中性灰蓝虚线，避免闪烁绿色伪线
          preparedLegs.push({
            legId,
            fromId: from.id,
            toId: to.id,
            mode: "walk",
            color: "#64748B",
            casingColor: "#475569",
            highlightColor: "#CBD5E1",
            kind: "temp",
            smoothed: [fromBd, toBd],
            startConnector: null,
            endConnector: null,
          });
        }
      }

      // 将同走廊往返或并行路段沿法向平稳错开（保留起终点及接驳线锚定不变）
      if (separableIndices.length >= 2) {
        const separated = separateOverlappingPolylines(
          separableIndices.map((idx) => preparedLegs[idx].smoothed),
        );
        separableIndices.forEach((legIdx, sIdx) => {
          preparedLegs[legIdx].smoothed = separated[sIdx];
        });
      }
    }

    // Pass 2: 全局地面阴影层（避免后续路段的阴影切断前序路线）
    for (const leg of preparedLegs) {
      const isWalk = leg.kind === "real" && leg.mode === "walk";
      const weight = leg.kind === "real" ? (isWalk ? 12.5 : 14) : 7.5;
      const opacity =
        leg.kind === "real"
          ? theme === "dark"
            ? 0.42
            : 0.15
          : theme === "dark"
            ? 0.34
            : 0.1;
      addLine(leg.smoothed, {
        strokeColor: shadowColor,
        strokeWeight: weight,
        strokeOpacity: opacity,
        strokeStyle: "solid",
      });
    }

    // Pass 3: 全局外描边白边层
    for (const leg of preparedLegs) {
      const isWalk = leg.kind === "real" && leg.mode === "walk";
      const weight = leg.kind === "real" ? (isWalk ? 10 : 11.5) : 5.5;
      addLine(leg.smoothed, {
        strokeColor: casingBg,
        strokeWeight: weight,
        strokeOpacity: 0.92,
        strokeStyle: "solid",
      });
    }

    // Pass 4: 末段接驳线与路口衔接点
    for (const leg of preparedLegs) {
      if (leg.startConnector) {
        drawConnector(leg.startConnector, leg.color, leg.startConnector[1]);
      }
      if (leg.endConnector) {
        drawConnector(leg.endConnector, leg.color, leg.endConnector[0]);
      }
    }

    // Pass 5: 全部路线核心层（全部使用不透明 WebGL 纹理，规避原生 dashed 断裂伪影）
    const PILL_FRACTIONS = [0.5, 0.36, 0.64, 0.26, 0.74];
    for (const leg of preparedLegs) {
      if (leg.kind === "real") {
        const isWalk = leg.mode === "walk";
        const texture = getNavigationRouteTexture(leg.mode);
        if (texture) {
          addLine(leg.smoothed, {
            strokeColor: leg.color,
            strokeTexture: texture,
            strokeWeight: isWalk ? 7.5 : 8.5,
            strokeOpacity: 0.98,
            strokeStyle: "solid",
          });
        } else {
          // 无纹理环境降级为多层高饱和实线
          addLine(leg.smoothed, {
            strokeColor: leg.casingColor,
            strokeWeight: isWalk ? 8 : 9.5,
            strokeOpacity: 0.98,
            strokeStyle: "solid",
          });
          addLine(leg.smoothed, {
            strokeColor: leg.color,
            strokeWeight: isWalk ? 5.5 : 6.5,
            strokeOpacity: 0.98,
            strokeStyle: "solid",
          });
          addLine(leg.smoothed, {
            strokeColor: leg.highlightColor,
            strokeWeight: 1.5,
            strokeOpacity: 0.45,
            strokeStyle: "solid",
          });
        }
      } else {
        const isTemp = leg.kind === "temp";
        const dashedTex = getDashedFallbackTexture(leg.color, casingBg);
        if (dashedTex) {
          addLine(leg.smoothed, {
            strokeColor: leg.color,
            strokeTexture: dashedTex,
            strokeWeight: isTemp ? 4 : 4.5,
            strokeOpacity: isTemp ? 0.65 : 0.88,
            strokeStyle: "solid",
          });
        } else {
          addLine(leg.smoothed, {
            strokeColor: leg.color,
            strokeWeight: isTemp ? 3.2 : 3.6,
            strokeOpacity: isTemp ? 0.65 : 0.78,
            strokeStyle: "dashed",
          });
        }
      }

      const legKm = polylineTotalKm(leg.smoothed);
      nextAnimatedLegs.push({
        id: leg.legId,
        fromId: leg.fromId,
        toId: leg.toId,
        mode: leg.mode,
        isFallback: leg.kind !== "real",
        coords: leg.smoothed,
        lengthKm: legKm,
      });

      // 精简中段时长/模式胶囊（由 updateLabelCollisions 自动按多候选位避让）
      if (leg.kind !== "temp" && legKm >= 0.25 && BMapGL.Label && BMapGL.Size) {
        const candidates: Array<{ point: [number, number]; angleDeg: number }> =
          [];
        for (const frac of PILL_FRACTIONS) {
          const sample = samplePointAlongPolyline(leg.smoothed, frac);
          if (sample) candidates.push(sample);
        }
        if (candidates.length > 0) {
          const badgeText = formatLegBadgeText({
            transitMode: leg.mode,
            durationMinutes: leg.durationMinutes,
            distanceMeters: leg.distanceMeters,
            shortLabels: ROUTE_MODE_SHORT_LABELS,
          });
          const initial = candidates[0];
          const pillLabel = addDecorLabel(
            initial.point,
            buildRouteLegPillHtml(leg.color, badgeText, initial.angleDeg),
            12,
          );
          if (pillLabel) {
            createdPills.push({
              label: pillLabel,
              midPoint: initial.point,
              startPoint: leg.smoothed[0],
              endPoint: leg.smoothed[leg.smoothed.length - 1],
              polyline: leg.smoothed,
              candidates,
              color: leg.color,
              badgeText,
              activeCandidateIdx: 0,
              visible: true,
            });
          }
        }
      }
    }

    animatedLegsRef.current = nextAnimatedLegs;
    updateLabelCollisions();

    return () => {
      if (mapRef.current !== map) return;
      for (const overlay of createdPolylines) {
        try {
          map.removeOverlay(overlay);
        } catch {
          // ignore
        }
      }
      for (const overlay of createdDecor) {
        removeLabelOverlay(map, overlay);
      }
      if (polylineOverlaysRef.current === createdPolylines) {
        polylineOverlaysRef.current = [];
      }
      if (routeDecorOverlaysRef.current === createdDecor) {
        routeDecorOverlaysRef.current = [];
      }
      if (routePillEntriesRef.current === createdPills) {
        routePillEntriesRef.current = [];
      }
      animatedLegsRef.current = [];
    };
  }, [mapReady, days, activeDayIndex, activeDayLegs, theme, updateLabelCollisions]);

  // 原生 BMapGL.Label 标记层：与底图投影 100% 同步，仅在业务数据变化时重建并彻底移除旧节点
  useEffect(() => {
    const map = mapRef.current;
    const BMapGL = nsRef.current;
    if (!mapReady || !map || !BMapGL || !BMapGL.Label || !BMapGL.Size) return;

    const LabelCtor = BMapGL.Label;
    const zeroOffset = new BMapGL.Size(0, 0);
    const markerEntries = markerEntriesRef.current;
    const nameMap = itemNameByIdRef.current;

    for (const overlay of markerOverlaysRef.current) {
      removeLabelOverlay(map, overlay);
    }
    const createdMarkers: BMapGLLabel[] = [];
    markerOverlaysRef.current = createdMarkers;
    markerEntries.clear();
    nameMap.clear();

    const {
      days: currentDays,
      nearbyPois: currentNearbyPois,
      activeDayIndex: currentActiveDayIndex,
      readOnly: currentReadOnly,
      hoveredItemId: currentHoveredId,
      selectedItemId: currentSelectedId,
      selectedNearbyPoiId: currentSelectedNearbyId,
    } = latestPropsRef.current;
    const placements = stationPlacementsRef.current;

    const mountLabel = (
      coords: [number, number],
      coordSystem: "gcj02" | "bd09" | undefined,
      html: string,
      zIndex: number,
    ): { label: BMapGLLabel; bdCoord: [number, number] } => {
      const bdCoord = toBd09Coords(coords, coordSystem);
      const label = new LabelCtor(html, {
        position: new BMapGL.Point(bdCoord[0], bdCoord[1]),
        offset: zeroOffset,
      });
      label.setStyle(TRANSPARENT_LABEL_STYLE);
      label.setZIndex(zIndex);
      map.addOverlay(label);
      createdMarkers.push(label);
      return { label, bdCoord };
    };

    // 1. 周边推荐 POI
    if (!currentReadOnly) {
      for (const poi of currentNearbyPois) {
        const isSelected = currentSelectedNearbyId === poi.id;
        const baseZIndex = 18;
        const render = (emphasized: boolean) =>
          buildNearbyMarkerHtml(poi, emphasized);
        const { label, bdCoord } = mountLabel(
          poi.coordinates,
          poi.coordSystem,
          render(isSelected),
          isSelected ? 35 : baseZIndex,
        );
        label.addEventListener("click", () => {
          latestPropsRef.current.onSelectNearbyPoi?.(poi.id, poi.coordinates);
        });
        markerEntries.set(`nearby:${poi.id}`, {
          kind: "nearby",
          id: poi.id,
          idx: 0,
          total: 1,
          bdCoord,
          label,
          baseZIndex,
          render: (emphasized) => render(emphasized),
          lastEmphasized: isSelected,
          lastPlacement: "bottom",
          lastShowBubble: isSelected,
        });
      }
    }

    // 2. 非当前日小灰点
    for (const day of currentDays) {
      if (day.dayIndex === currentActiveDayIndex) continue;
      for (const item of day.items) {
        const { label } = mountLabel(
          item.coordinates,
          item.coordSystem,
          buildMutedDotMarkerHtml(day.dayIndex, item),
          4,
        );
        label.addEventListener("click", () => {
          latestPropsRef.current.onSelectOtherDay?.(day.dayIndex, item.id);
        });
      }
    }

    // 3. 当前日编号点位（默认首尾与高优先级气泡智能避让路线）
    const currentActiveDay = currentDays.find(
      (d) => d.dayIndex === currentActiveDayIndex,
    );
    if (currentActiveDay) {
      const total = currentActiveDay.items.length;
      currentActiveDay.items.forEach((item, idx) => {
        nameMap.set(item.id, item.name);
        const emphasized =
          currentHoveredId === item.id || currentSelectedId === item.id;
        const placement = placements.get(item.id) ?? "top";
        const initialShowBubble =
          emphasized || idx === 0 || idx === total - 1 || total <= 6;
        const baseZIndex = 20 + idx;
        const render = (
          isEmph: boolean,
          nextPlacement: LabelPlacement,
          showBubble: boolean,
        ) =>
          buildActiveItemMarkerHtml(
            item,
            idx,
            total,
            isEmph,
            nextPlacement,
            showBubble,
          );
        const { label, bdCoord } = mountLabel(
          item.coordinates,
          item.coordSystem,
          render(emphasized, placement, initialShowBubble),
          emphasized ? 38 : baseZIndex,
        );
        label.addEventListener("click", () => {
          latestPropsRef.current.onSelectItem?.(item.id, item.coordinates);
        });
        label.addEventListener("mouseover", () => {
          latestPropsRef.current.onHoverItem?.(item.id);
        });
        label.addEventListener("mouseout", () => {
          latestPropsRef.current.onHoverItem?.(null);
        });
        markerEntries.set(`item:${item.id}`, {
          kind: "item",
          id: item.id,
          idx,
          total,
          bdCoord,
          label,
          baseZIndex,
          render,
          lastEmphasized: emphasized,
          lastPlacement: placement,
          lastShowBubble: initialShowBubble,
        });
      });
    }

    updateLabelCollisions();

    return () => {
      if (mapRef.current !== map) return;
      for (const overlay of createdMarkers) {
        removeLabelOverlay(map, overlay);
      }
      if (markerOverlaysRef.current === createdMarkers) {
        markerOverlaysRef.current = [];
      }
      markerEntries.clear();
      nameMap.clear();
    };
  }, [mapReady, markerDataSignature, updateLabelCollisions]);

  // 悬停/选中或异步路线返回后重新计算最优气泡方位与碰撞隐藏
  useEffect(() => {
    if (!mapReady) return;
    for (const entry of markerEntriesRef.current.values()) {
      if (entry.kind === "nearby") {
        const nextEmphasized = selectedNearbyPoiId === entry.id;
        if (nextEmphasized !== entry.lastEmphasized) {
          entry.label.setContent(entry.render(nextEmphasized, "bottom", nextEmphasized));
          entry.label.setZIndex(nextEmphasized ? 35 : entry.baseZIndex);
          entry.lastEmphasized = nextEmphasized;
        }
      }
    }
    updateLabelCollisions();
  }, [
    mapReady,
    hoveredItemId,
    selectedItemId,
    selectedNearbyPoiId,
    stationPlacements,
    updateLabelCollisions,
  ]);

  return (
    <div
      className={`baidu-map-wrapper ${theme === "dark" && mapType === "normal" ? "is-dark-map" : ""}`}
    >
      <div
        ref={hostRef}
        className="baidu-map-host"
        aria-label={mapType === "satellite" ? "百度卫星地图底图" : "百度标准地图底图"}
      />
      <canvas
        ref={flowCanvasRef}
        className="bmap-route-flow-canvas"
        aria-hidden="true"
      />
    </div>
  );
});
