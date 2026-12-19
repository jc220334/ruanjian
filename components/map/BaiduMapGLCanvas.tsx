"use client";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import type {
  BMapGLMapInstance,
  BMapGLNamespace,
  BMapGLOverlay,
  BMapGLPoint,
} from "@/components/map/bmapgl-types";
import { toBd09Coords } from "@/lib/geo-utils";
import {
  BAIDU_JOURNAL_DARK_STYLE_JSON,
  BAIDU_JOURNAL_LIGHT_STYLE_JSON,
  ROUTE_MODE_COLORS,
} from "@/lib/maps/baidu-journal-style";
import type { ResolvedDayRouteLeg } from "@/lib/maps/day-route-types";
import type { DaySchedule, NearbyPoi } from "@/types/editorial-trip";

export interface BaiduProjectedPositions {
  items: Map<string, { x: number; y: number }>;
  nearby: Map<string, { x: number; y: number }>;
  zoom: number;
  centerLat: number;
}

export interface BaiduMapGLHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  fitPoints: (points: Array<{ coords: [number, number]; coordSystem?: "gcj02" | "bd09" }>) => void;
  flyTo: (coords: [number, number], zoom?: number, coordSystem?: "gcj02" | "bd09") => void;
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
  pitch3D: boolean;
  onProjectedChange: (projected: BaiduProjectedPositions) => void;
  onReady?: () => void;
  onError: () => void;
}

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
    pitch3D,
    onProjectedChange,
    onReady,
    onError,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<BMapGLMapInstance | null>(null);
  const nsRef = useRef<BMapGLNamespace | null>(null);
  const overlaysRef = useRef<BMapGLOverlay[]>([]);
  const rafProjectionRef = useRef<number | null>(null);
  const didInitialViewportRef = useRef(false);

  const latestPropsRef = useRef({
    days,
    nearbyPois,
    onProjectedChange,
    onReady,
    onError,
  });
  useEffect(() => {
    latestPropsRef.current = {
      days,
      nearbyPois,
      onProjectedChange,
      onReady,
      onError,
    };
  });

  const emitProjection = useCallback(() => {
    const map = mapRef.current;
    const BMapGL = nsRef.current;
    if (!map || !BMapGL) return;

    const itemMap = new Map<string, { x: number; y: number }>();
    for (const day of latestPropsRef.current.days) {
      for (const item of day.items) {
        const [lng, lat] = toBd09Coords(item.coordinates, item.coordSystem);
        const px = map.pointToPixel(new BMapGL.Point(lng, lat));
        if (Number.isFinite(px.x) && Number.isFinite(px.y)) {
          itemMap.set(item.id, { x: px.x, y: px.y });
        }
      }
    }

    const nearbyMap = new Map<string, { x: number; y: number }>();
    for (const poi of latestPropsRef.current.nearbyPois) {
      const [lng, lat] = toBd09Coords(poi.coordinates, poi.coordSystem);
      const px = map.pointToPixel(new BMapGL.Point(lng, lat));
      if (Number.isFinite(px.x) && Number.isFinite(px.y)) {
        nearbyMap.set(poi.id, { x: px.x, y: px.y });
      }
    }

    const mapCenter = map.getCenter();
    latestPropsRef.current.onProjectedChange({
      items: itemMap,
      nearby: nearbyMap,
      zoom: map.getZoom(),
      centerLat: mapCenter?.lat ?? center[1],
    });
  }, [center]);

  const scheduleProjection = useCallback(() => {
    if (rafProjectionRef.current != null) return;
    rafProjectionRef.current = window.requestAnimationFrame(() => {
      rafProjectionRef.current = null;
      emitProjection();
    });
  }, [emitProjection]);

  const fitBdPoints = useCallback(
    (
      points: Array<{ coords: [number, number]; coordSystem?: "gcj02" | "bd09" }>,
      animate = true,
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
        scheduleProjection();
        return;
      }
      if (resolved.length === 1) {
        const pt = new BMapGL.Point(resolved[0][0], resolved[0][1]);
        if (animate && typeof map.flyTo === "function" && !prefersReducedMotion()) {
          map.flyTo(pt, 14);
        } else {
          map.centerAndZoom(pt, 14);
        }
        scheduleProjection();
        return;
      }

      const bPoints: BMapGLPoint[] = resolved.map(
        ([lng, lat]) => new BMapGL.Point(lng, lat),
      );
      map.setViewport(bPoints, {
        margins: [68, 152, 76, 68],
        enableAnimation: animate && !prefersReducedMotion(),
      });
      scheduleProjection();
    },
    [center, centerCoordSystem, scheduleProjection],
  );

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => {
        mapRef.current?.zoomIn();
        scheduleProjection();
      },
      zoomOut: () => {
        mapRef.current?.zoomOut();
        scheduleProjection();
      },
      fitPoints: (pts) => fitBdPoints(pts, true),
      flyTo: (coords, zoom, coordSystem) => {
        const map = mapRef.current;
        const BMapGL = nsRef.current;
        if (!map || !BMapGL) return;
        const [lng, lat] = toBd09Coords(coords, coordSystem);
        const pt = new BMapGL.Point(lng, lat);
        const targetZoom = Math.round(
          Math.max(9, Math.min(18, zoom ?? Math.max(map.getZoom(), 14))),
        );
        if (typeof map.flyTo === "function" && !prefersReducedMotion()) {
          map.flyTo(pt, targetZoom);
        } else {
          map.centerAndZoom(pt, targetZoom);
        }
        scheduleProjection();
      },
    }),
    [fitBdPoints, scheduleProjection],
  );

  useEffect(() => {
    let active = true;
    const container = hostRef.current;
    if (!container) return;

    loadBMapGL(ak)
      .then((BMapGL) => {
        if (!active || !hostRef.current) return;
        nsRef.current = BMapGL;
        const map = new BMapGL.Map(hostRef.current, {
          enableRotate: true,
          enableTilt: true,
        });
        mapRef.current = map;

        const [initLng, initLat] = toBd09Coords(center, centerCoordSystem);
        map.centerAndZoom(new BMapGL.Point(initLng, initLat), 13);
        map.enableScrollWheelZoom(true);
        map.setMapStyleV2({
          styleJson:
            theme === "dark"
              ? BAIDU_JOURNAL_DARK_STYLE_JSON
              : BAIDU_JOURNAL_LIGHT_STYLE_JSON,
        });
        if (pitch3D) {
          map.setTilt(48);
        }

        const events = [
          "moving",
          "zooming",
          "moveend",
          "zoomend",
          "dragging",
          "resize",
          "tilesloaded",
        ];
        for (const evt of events) {
          map.addEventListener(evt, scheduleProjection);
        }

        didInitialViewportRef.current = false;
        latestPropsRef.current.onReady?.();

        const activeDay = latestPropsRef.current.days.find(
          (d) => d.dayIndex === activeDayIndex,
        );
        const initialPts =
          activeDay && activeDay.items.length > 0
            ? activeDay.items.map((i) => ({
                coords: i.coordinates,
                coordSystem: i.coordSystem,
              }))
            : latestPropsRef.current.days
                .flatMap((d) => d.items)
                .map((i) => ({
                  coords: i.coordinates,
                  coordSystem: i.coordSystem,
                }));
        if (initialPts.length > 0) {
          fitBdPoints(initialPts, false);
        } else {
          scheduleProjection();
        }
        didInitialViewportRef.current = true;
      })
      .catch(() => {
        if (active) {
          latestPropsRef.current.onError();
        }
      });

    return () => {
      active = false;
      if (rafProjectionRef.current != null) {
        window.cancelAnimationFrame(rafProjectionRef.current);
      }
      if (mapRef.current) {
        try {
          mapRef.current.clearOverlays();
          mapRef.current.destroy?.();
        } catch {
          // ignore cleanup issues
        }
      }
      mapRef.current = null;
      overlaysRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ak]);

  // 响应主题切换更新手账底图配色
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setMapStyleV2({
      styleJson:
        theme === "dark"
          ? BAIDU_JOURNAL_DARK_STYLE_JSON
          : BAIDU_JOURNAL_LIGHT_STYLE_JSON,
    });
  }, [theme]);

  // 响应 2D / 2.5D 倾角切换
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setTilt(pitch3D ? 48 : 0);
    scheduleProjection();
  }, [pitch3D, scheduleProjection]);

  // 点位或天数变更时重新投影并适配视口
  const activeDayCoordsSignature = days
    .find((d) => d.dayIndex === activeDayIndex)
    ?.items.map(
      (i) =>
        `${i.id}:${i.coordinates[0].toFixed(4)},${i.coordinates[1].toFixed(4)}`,
    )
    .join("|");

  useEffect(() => {
    if (!mapRef.current || !didInitialViewportRef.current) return;
    const activeDay = days.find((d) => d.dayIndex === activeDayIndex);
    const pts =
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
    if (pts.length > 0) {
      fitBdPoints(pts, true);
    } else {
      scheduleProjection();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDayIndex, activeDayCoordsSignature]);

  useEffect(() => {
    scheduleProjection();
  }, [nearbyPois, scheduleProjection]);

  // 绘制非当前日虚线与当前日真实路网贴路双层轨迹
  useEffect(() => {
    const map = mapRef.current;
    const BMapGL = nsRef.current;
    if (!map || !BMapGL) return;

    for (const overlay of overlaysRef.current) {
      try {
        map.removeOverlay(overlay);
      } catch {
        // ignore
      }
    }
    overlaysRef.current = [];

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
      overlaysRef.current.push(polyline);
    };

    // 非当前日：淡灰虚线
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

    // 当前日：优先使用百度真实路网 polyline；否则用点位间虚线过渡
    const activeDay = days.find((d) => d.dayIndex === activeDayIndex);
    if (activeDay && activeDay.items.length >= 2) {
      const legById = new Map(activeDayLegs.map((leg) => [leg.id, leg]));
      for (let i = 0; i < activeDay.items.length - 1; i++) {
        const from = activeDay.items[i];
        const to = activeDay.items[i + 1];
        const legId = `${from.id}__${to.id}`;
        const resolved = legById.get(legId) ?? activeDayLegs[i];
        if (resolved && resolved.polyline.length >= 2) {
          const isFallback = resolved.source === "fallback";
          const color = ROUTE_MODE_COLORS[resolved.transitMode] ?? "#0f766e";
          // 底部描边增强与底图对比度
          addLine(resolved.polyline, {
            strokeColor: theme === "dark" ? "#0f172a" : "#ffffff",
            strokeWeight: isFallback ? 5 : 8.5,
            strokeOpacity: 0.9,
            strokeStyle: "solid",
          });
          addLine(resolved.polyline, {
            strokeColor: color,
            strokeWeight: isFallback ? 3 : 4.6,
            strokeOpacity: isFallback ? 0.68 : 0.95,
            strokeStyle:
              isFallback || resolved.transitMode === "walk"
                ? "dashed"
                : "solid",
          });
        } else {
          const fromBd = toBd09Coords(from.coordinates, from.coordSystem);
          const toBd = toBd09Coords(to.coordinates, to.coordSystem);
          addLine([fromBd, toBd], {
            strokeColor: theme === "dark" ? "#0f172a" : "#ffffff",
            strokeWeight: 5.5,
            strokeOpacity: 0.85,
            strokeStyle: "solid",
          });
          addLine([fromBd, toBd], {
            strokeColor: "#0f766e",
            strokeWeight: 3,
            strokeOpacity: 0.55,
            strokeStyle: "dashed",
          });
        }
      }
    }
  }, [days, activeDayIndex, activeDayLegs, theme]);

  return (
    <div
      ref={hostRef}
      className="baidu-map-host"
      aria-label="百度实景手账地图底图"
    />
  );
});
