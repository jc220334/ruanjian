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
  BMapGLLabel,
  BMapGLMapInstance,
  BMapGLNamespace,
  BMapGLOverlay,
  BMapGLPoint,
} from "@/components/map/bmapgl-types";
import { haversineKm, toBd09Coords } from "@/lib/geo-utils";
import {
  ROUTE_MODE_COLORS,
  ROUTE_MODE_HIGHLIGHT_COLORS,
  ROUTE_MODE_SHORT_LABELS,
} from "@/lib/maps/baidu-journal-style";
import type { ResolvedDayRouteLeg } from "@/lib/maps/day-route-types";
import {
  formatLegBadgeText,
  polylineTotalKm,
  samplePointAlongPolyline,
  smoothRoadPolyline,
} from "@/lib/maps/route-geometry";
import type { DaySchedule, ItineraryItem, NearbyPoi } from "@/types/editorial-trip";

export interface BaiduViewportMetrics {
  zoom: number;
  centerLat: number;
}

export interface BaiduMapGLHandle {
  zoomIn: () => void;
  zoomOut: () => void;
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
  label: BMapGLLabel;
  baseZIndex: number;
  render: (emphasized: boolean) => string;
  lastEmphasized: boolean;
}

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
  try {
    overlay.domElement?.remove();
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

function buildActiveItemMarkerHtml(
  item: ItineraryItem,
  idx: number,
  total: number,
  emphasized: boolean,
): string {
  const hasCover = Boolean(item.coverUrl && item.coverUrl.trim());
  const showBubble =
    emphasized || idx === 0 || idx === total - 1 || total <= 6;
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
    hasCover ? "has-cover" : "no-cover",
  ]
    .filter(Boolean)
    .join(" ");

  const safeName = escapeHtml(item.name);
  const safeCover = hasCover ? escapeHtml(item.coverUrl.trim()) : "";
  const safeSubtitle = subtitle ? escapeHtml(subtitle) : "";

  return `<div class="${classes}" role="button" aria-label="${safeName}"><span class="map-poi-pin"><span class="map-poi-index">${idx + 1}</span>${hasCover ? `<img src="${safeCover}" alt="" class="map-poi-thumb" />` : ""}</span>${showBubble ? `<span class="map-poi-bubble"><strong>${safeName}</strong>${safeSubtitle ? `<small>${safeSubtitle}</small>` : ""}</span>` : ""}</div>`;
}

function buildNearbyMarkerHtml(poi: NearbyPoi, isSelected: boolean): string {
  const safeName = escapeHtml(poi.name);
  return `<div class="bmap-native-marker map-nearby-marker ${isSelected ? "is-selected" : ""}" role="button" aria-label="查看周边推荐 ${safeName}"><span class="map-nearby-dot" aria-hidden="true">+</span>${isSelected ? `<span class="map-nearby-label">${safeName}</span>` : ""}</div>`;
}

function buildMutedDotMarkerHtml(dayIndex: number, item: ItineraryItem): string {
  const safeTitle = escapeHtml(`Day ${dayIndex} · ${item.name}（点击查看）`);
  return `<div class="bmap-native-marker map-muted-dot-marker" role="button" title="${safeTitle}" aria-label="${safeTitle}"></div>`;
}

function buildRouteArrowHtml(color: string, angleDeg: number): string {
  const deg = angleDeg.toFixed(1);
  return `<div class="bmap-native-marker bmap-route-decor map-route-arrow" style="background:${color};" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 12 12" fill="none" style="transform:rotate(${deg}deg);display:block;"><path d="M4.2 2.2L8.4 6L4.2 9.8" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`;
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
  const polylineOverlaysRef = useRef<BMapGLOverlay[]>([]);
  const routeDecorOverlaysRef = useRef<BMapGLLabel[]>([]);
  const markerOverlaysRef = useRef<BMapGLLabel[]>([]);
  const markerEntriesRef = useRef<Map<string, MarkerEntry>>(new Map());
  const didInitialViewportRef = useRef(false);
  const [mapReady, setMapReady] = useState(false);

  const latestPropsRef = useRef({
    days,
    nearbyPois,
    activeDayIndex,
    activeDayLegs,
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

  const emitViewport = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const mapCenter = map.getCenter();
    latestPropsRef.current.onViewportChange?.({
      zoom: map.getZoom(),
      centerLat: mapCenter?.lat ?? center[1],
    });
  }, [center]);

  const fitBdPoints = useCallback(
    (
      points: Array<{ coords: [number, number]; coordSystem?: "gcj02" | "bd09" }>,
    ) => {
      const map = mapRef.current;
      const BMapGL = nsRef.current;
      if (!map || !BMapGL) return;

      const resolved = points.map((p) =>
        toBd09Coords(p.coords, p.coordSystem),
      );
      if (resolved.length === 0) {
        const [lng, lat] = toBd09Coords(center, centerCoordSystem);
        map.centerAndZoom(new BMapGL.Point(lng, lat), 13);
        emitViewport();
        return;
      }
      if (resolved.length === 1) {
        const pt = new BMapGL.Point(resolved[0][0], resolved[0][1]);
        map.centerAndZoom(pt, 14);
        emitViewport();
        return;
      }

      const bPoints: BMapGLPoint[] = resolved.map(
        ([lng, lat]) => new BMapGL.Point(lng, lat),
      );
      map.setViewport(bPoints, {
        margins: [64, 140, 72, 64],
        enableAnimation: false,
      });
      emitViewport();
    },
    [center, centerCoordSystem, emitViewport],
  );

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => {
        mapRef.current?.zoomIn();
        emitViewport();
      },
      zoomOut: () => {
        mapRef.current?.zoomOut();
        emitViewport();
      },
      fitPoints: (pts) => fitBdPoints(pts),
      flyTo: (coords, zoom, coordSystem) => {
        const map = mapRef.current;
        const BMapGL = nsRef.current;
        if (!map || !BMapGL) return;
        const [lng, lat] = toBd09Coords(coords, coordSystem);
        const pt = new BMapGL.Point(lng, lat);
        const currentZoom = map.getZoom();
        const targetZoom =
          zoom !== undefined
            ? Math.round(Math.max(9, Math.min(18, zoom)))
            : currentZoom < 12
              ? 14
              : Math.round(currentZoom);

        if (
          Math.abs(currentZoom - targetZoom) < 0.5 &&
          typeof map.panTo === "function"
        ) {
          map.panTo(pt);
        } else {
          map.centerAndZoom(pt, targetZoom);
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

    loadBMapGL(ak)
      .then((BMapGL) => {
        if (!active || !hostRef.current) return;
        nsRef.current = BMapGL;
        const map = new BMapGL.Map(hostRef.current, {
          enableRotate: false,
          enableTilt: false,
        });
        mapRef.current = map;

        const [initLng, initLat] = toBd09Coords(center, centerCoordSystem);
        map.centerAndZoom(new BMapGL.Point(initLng, initLat), 13);
        map.enableScrollWheelZoom(true);
        map.setTilt(0);

        if (customStyleId) {
          try {
            map.setMapStyleV2({ styleId: customStyleId });
          } catch {
            // Fall back cleanly to Baidu default vector map style
          }
        }

        const events = ["zoomend", "moveend", "resize"];
        for (const evt of events) {
          map.addEventListener(evt, emitViewport);
        }

        didInitialViewportRef.current = false;
        const initialPts = collectActiveFitPoints(
          latestPropsRef.current.days,
          activeDayIndex,
          latestPropsRef.current.activeDayLegs,
        );
        if (initialPts.length > 0) {
          fitBdPoints(initialPts);
        } else {
          emitViewport();
        }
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
      const currentMap = mapRef.current;
      if (currentMap) {
        for (const overlay of routeDecorOverlaysRef.current) {
          removeLabelOverlay(currentMap, overlay);
        }
        for (const overlay of markerOverlaysRef.current) {
          removeLabelOverlay(currentMap, overlay);
        }
      }
      polylineOverlaysRef.current = [];
      routeDecorOverlaysRef.current = [];
      markerOverlaysRef.current = [];
      markerEntries.clear();
      if (currentMap) {
        try {
          currentMap.clearOverlays();
          currentMap.destroy?.();
        } catch {
          // ignore cleanup issues
        }
      }
      mapRef.current = null;
      nsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak]);

  // 原地切换标准地图与卫星影像图，不销毁重挂载地图实例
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
    } catch {
      // ignore unsupported map type switches
    }
  }, [mapReady, mapType]);

  // 点位或天数变更时适配视口
  const activeDayCoordsSignature = days
    .find((d) => d.dayIndex === activeDayIndex)
    ?.items.map(
      (i) =>
        `${i.id}:${i.coordinates[0].toFixed(4)},${i.coordinates[1].toFixed(4)}`,
    )
    .join("|");

  useEffect(() => {
    if (!mapReady || !mapRef.current || !didInitialViewportRef.current) return;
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

  // 绘制非当前日虚线与当前日真实路网双层轨迹（独立于标记层）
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
    polylineOverlaysRef.current = createdPolylines;
    routeDecorOverlaysRef.current = createdDecor;

    const addLine = (
      coords: [number, number][],
      options: {
        strokeColor: string;
        strokeWeight: number;
        strokeOpacity: number;
        strokeStyle?: "solid" | "dashed";
      },
    ) => {
      if (coords.length < 2) return;
      const pts = coords.map(([lng, lat]) => new BMapGL.Point(lng, lat));
      const polyline = new BMapGL.Polyline(pts, options);
      map.addOverlay(polyline);
      createdPolylines.push(polyline);
    };

    const addDecorLabel = (
      point: [number, number],
      html: string,
      zIndex: number,
    ) => {
      if (!BMapGL.Label || !BMapGL.Size) return;
      const label = new BMapGL.Label(html, {
        position: new BMapGL.Point(point[0], point[1]),
        offset: new BMapGL.Size(0, 0),
      });
      label.setStyle(TRANSPARENT_ROUTE_DECOR_STYLE);
      label.setZIndex(zIndex);
      map.addOverlay(label);
      createdDecor.push(label);
    };

    for (const day of days) {
      if (day.dayIndex === activeDayIndex || day.items.length < 2) continue;
      const coords = day.items.map((item) =>
        toBd09Coords(item.coordinates, item.coordSystem),
      );
      addLine(coords, {
        strokeColor: theme === "dark" ? "#94a3b8" : "#64748b",
        strokeWeight: 2.5,
        strokeOpacity: 0.28,
        strokeStyle: "dashed",
      });
    }

    const activeDay = days.find((d) => d.dayIndex === activeDayIndex);
    if (activeDay && activeDay.items.length >= 2) {
      const legById = new Map(activeDayLegs.map((leg) => [leg.id, leg]));
      for (let i = 0; i < activeDay.items.length - 1; i++) {
        const from = activeDay.items[i];
        const to = activeDay.items[i + 1];
        const fromBd = toBd09Coords(from.coordinates, from.coordSystem);
        const toBd = toBd09Coords(to.coordinates, to.coordSystem);
        const legId = `${from.id}__${to.id}`;
        const resolved = legById.get(legId) ?? activeDayLegs[i];

        if (resolved && resolved.polyline.length >= 2) {
          const isFallback = resolved.source === "fallback";
          const color = ROUTE_MODE_COLORS[resolved.transitMode] ?? "#0d9488";
          const highlightColor =
            ROUTE_MODE_HIGHLIGHT_COLORS[resolved.transitMode] ?? "#5eead4";
          const isDashed = isFallback || resolved.transitMode === "walk";
          const coords: [number, number][] = [...resolved.polyline];

          const startGapKm = haversineKm(fromBd, coords[0]);
          if (startGapKm > 0.01 && startGapKm < 0.8) {
            coords.unshift(fromBd);
          }
          const endGapKm = haversineKm(toBd, coords[coords.length - 1]);
          if (endGapKm > 0.01 && endGapKm < 0.8) {
            coords.push(toBd);
          }

          const smoothed = smoothRoadPolyline(coords, 0.035);

          // 1. 柔和投影层
          addLine(smoothed, {
            strokeColor: theme === "dark" ? "#020617" : "#0f172a",
            strokeWeight: isFallback ? 8 : 13,
            strokeOpacity: theme === "dark" ? 0.42 : 0.14,
            strokeStyle: "solid",
          });
          // 2. 清晰白边/暗边描边层
          addLine(smoothed, {
            strokeColor: theme === "dark" ? "#0f172a" : "#ffffff",
            strokeWeight: isFallback ? 5.5 : 9,
            strokeOpacity: 0.96,
            strokeStyle: "solid",
          });
          // 3. 主色彩路径层
          addLine(smoothed, {
            strokeColor: color,
            strokeWeight: isFallback ? 3.2 : 5.2,
            strokeOpacity: isFallback ? 0.78 : 0.96,
            strokeStyle: isDashed ? "dashed" : "solid",
          });
          // 4. 中心微高光质感层（仅真实非虚线路径）
          if (!isFallback && !isDashed) {
            addLine(smoothed, {
              strokeColor: highlightColor,
              strokeWeight: 1.5,
              strokeOpacity: 0.55,
              strokeStyle: "solid",
            });
          }

          // 方向箭头与中段耗时胶囊
          const legKm = polylineTotalKm(smoothed);
          if (legKm >= 0.25 && BMapGL.Label && BMapGL.Size) {
            const mid = samplePointAlongPolyline(smoothed, 0.5);
            if (mid) {
              const badgeText = formatLegBadgeText({
                transitMode: resolved.transitMode,
                durationMinutes: resolved.durationMinutes,
                distanceMeters: resolved.distanceMeters,
                shortLabels: ROUTE_MODE_SHORT_LABELS,
              });
              addDecorLabel(
                mid.point,
                buildRouteLegPillHtml(color, badgeText, mid.angleDeg),
                10,
              );
            }
            if (legKm >= 1.4) {
              for (const fraction of [0.24, 0.76]) {
                const sample = samplePointAlongPolyline(smoothed, fraction);
                if (sample) {
                  addDecorLabel(
                    sample.point,
                    buildRouteArrowHtml(color, sample.angleDeg),
                    8,
                  );
                }
              }
            }
          }
        } else {
          addLine([fromBd, toBd], {
            strokeColor: theme === "dark" ? "#020617" : "#0f172a",
            strokeWeight: 8,
            strokeOpacity: theme === "dark" ? 0.36 : 0.1,
            strokeStyle: "solid",
          });
          addLine([fromBd, toBd], {
            strokeColor: theme === "dark" ? "#0f172a" : "#ffffff",
            strokeWeight: 5.5,
            strokeOpacity: 0.9,
            strokeStyle: "solid",
          });
          addLine([fromBd, toBd], {
            strokeColor: "#0d9488",
            strokeWeight: 3,
            strokeOpacity: 0.68,
            strokeStyle: "dashed",
          });
        }
      }
    }

    return () => {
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
    };
  }, [mapReady, days, activeDayIndex, activeDayLegs, theme]);

  // 原生 BMapGL.Label 标记层：与底图投影 100% 同步，仅在业务数据变化时重建并彻底移除旧节点
  useEffect(() => {
    const map = mapRef.current;
    const BMapGL = nsRef.current;
    if (!mapReady || !map || !BMapGL || !BMapGL.Label || !BMapGL.Size) return;

    const LabelCtor = BMapGL.Label;
    const zeroOffset = new BMapGL.Size(0, 0);
    const markerEntries = markerEntriesRef.current;

    for (const overlay of markerOverlaysRef.current) {
      removeLabelOverlay(map, overlay);
    }
    const createdMarkers: BMapGLLabel[] = [];
    markerOverlaysRef.current = createdMarkers;
    markerEntries.clear();

    const {
      days: currentDays,
      nearbyPois: currentNearbyPois,
      activeDayIndex: currentActiveDayIndex,
      readOnly: currentReadOnly,
      hoveredItemId: currentHoveredId,
      selectedItemId: currentSelectedId,
      selectedNearbyPoiId: currentSelectedNearbyId,
    } = latestPropsRef.current;

    const mountLabel = (
      coords: [number, number],
      coordSystem: "gcj02" | "bd09" | undefined,
      html: string,
      zIndex: number,
    ): BMapGLLabel => {
      const [lng, lat] = toBd09Coords(coords, coordSystem);
      const label = new LabelCtor(html, {
        position: new BMapGL.Point(lng, lat),
        offset: zeroOffset,
      });
      label.setStyle(TRANSPARENT_LABEL_STYLE);
      label.setZIndex(zIndex);
      map.addOverlay(label);
      createdMarkers.push(label);
      return label;
    };

    // 1. 周边推荐 POI
    if (!currentReadOnly) {
      for (const poi of currentNearbyPois) {
        const isSelected = currentSelectedNearbyId === poi.id;
        const baseZIndex = 18;
        const render = (emphasized: boolean) =>
          buildNearbyMarkerHtml(poi, emphasized);
        const label = mountLabel(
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
          label,
          baseZIndex,
          render,
          lastEmphasized: isSelected,
        });
      }
    }

    // 2. 非当前日小灰点
    for (const day of currentDays) {
      if (day.dayIndex === currentActiveDayIndex) continue;
      for (const item of day.items) {
        const label = mountLabel(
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

    // 3. 当前日编号点位
    const activeDay = currentDays.find(
      (d) => d.dayIndex === currentActiveDayIndex,
    );
    if (activeDay) {
      const total = activeDay.items.length;
      activeDay.items.forEach((item, idx) => {
        const emphasized =
          currentHoveredId === item.id || currentSelectedId === item.id;
        const baseZIndex = 18 + idx;
        const render = (isEmph: boolean) =>
          buildActiveItemMarkerHtml(item, idx, total, isEmph);
        const label = mountLabel(
          item.coordinates,
          item.coordSystem,
          render(emphasized),
          emphasized ? 35 : baseZIndex,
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
          label,
          baseZIndex,
          render,
          lastEmphasized: emphasized,
        });
      });
    }

    return () => {
      for (const overlay of createdMarkers) {
        removeLabelOverlay(map, overlay);
      }
      if (markerOverlaysRef.current === createdMarkers) {
        markerOverlaysRef.current = [];
      }
      markerEntries.clear();
    };
  }, [mapReady, markerDataSignature]);

  // 仅增量更新高亮/选中态对应的 Label 内容与层级
  useEffect(() => {
    if (!mapReady) return;
    for (const entry of markerEntriesRef.current.values()) {
      const nextEmphasized =
        entry.kind === "item"
          ? hoveredItemId === entry.id || selectedItemId === entry.id
          : selectedNearbyPoiId === entry.id;
      if (nextEmphasized !== entry.lastEmphasized) {
        entry.label.setContent(entry.render(nextEmphasized));
        entry.label.setZIndex(nextEmphasized ? 35 : entry.baseZIndex);
        entry.lastEmphasized = nextEmphasized;
      }
    }
  }, [mapReady, hoveredItemId, selectedItemId, selectedNearbyPoiId]);

  return (
    <div
      ref={hostRef}
      className={`baidu-map-host ${theme === "dark" && mapType === "normal" ? "is-dark-map" : ""}`}
      aria-label={mapType === "satellite" ? "百度卫星地图底图" : "百度标准地图底图"}
    />
  );
});
