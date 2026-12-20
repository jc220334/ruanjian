"use client";

import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BaiduMapGLCanvas,
  type BaiduMapGLHandle,
  type BaiduProjectedPositions,
} from "@/components/map/BaiduMapGLCanvas";
import { useTheme } from "@/components/theme-provider";
import {
  IconCompass,
  IconLayers,
  IconList,
  IconMaximize,
  IconPlus,
} from "@/components/ui-icons";
import { resolveCityMapContext } from "@/lib/city-map-context";
import {
  computeFitBounds,
  lngLatToWorld,
  toGcj02Coords,
  worldToLngLat,
  type FitBoundsPadding,
} from "@/lib/geo-utils";
import {
  BAIDU_MODE_LABELS,
  ROUTE_MODE_COLORS,
} from "@/lib/maps/baidu-journal-style";
import type { ResolvedDayRouteLeg } from "@/lib/maps/day-route-types";
import {
  tripCanvasActions,
  useTripCanvasStore,
  type MapLayerMode,
} from "@/stores/useTripCanvasStore";
import type {
  CoordSystem,
  DaySchedule,
  NearbyPoi,
  TransitMode,
} from "@/types/editorial-trip";

const TILE_SIZE = 256;

interface EditorialMapProps {
  center: [number, number];
  centerCoordSystem?: CoordSystem;
  destinationName?: string;
  tripId?: string;
  days: DaySchedule[];
  nearbyPois?: NearbyPoi[];
  isCoastal?: boolean;
  readOnly?: boolean;
  showDegradeToggle?: boolean;
  externalRouteLegs?: ResolvedDayRouteLeg[];
  onDayRoutesResolved?: (
    dayIndex: number,
    legs: ResolvedDayRouteLeg[],
  ) => void;
  className?: string;
}

interface ViewportState {
  center: [number, number];
  zoom: number;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function buildCurvedPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const cx = (p0.x + p1.x) / 2 - dy * 0.14;
    const cy = (p0.y + p1.y) / 2 + dx * 0.14;
    d += ` Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function buildPolylinePath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return "";
  return pts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
}

function getSafeFitPadding(height: number): FitBoundsPadding {
  if (height < 430) {
    return { top: 54, right: 138, bottom: 72, left: 56 };
  }
  return { top: 68, right: 152, bottom: 76, left: 68 };
}

/** 根据城市真实地理上下文或兜底几何生成地图底图要素。 */
function buildMapFeatures(
  center: [number, number],
  zoom: number,
  width: number,
  height: number,
  isCoastal: boolean,
  destinationName?: string,
) {
  const originWorld = lngLatToWorld(center[0], center[1], zoom);
  const toScreen = (lng: number, lat: number) => {
    const w = lngLatToWorld(lng, lat, zoom);
    return {
      x: width / 2 + (w.x - originWorld.x),
      y: height / 2 + (w.y - originWorld.y),
    };
  };

  const ctx = resolveCityMapContext(destinationName, center);
  if (ctx) {
    return {
      waters: ctx.waters.map((w) => ({
        name: w.name,
        label: toScreen(w.labelCoords[0], w.labelCoords[1]),
        pts: w.polygon.map(([lng, lat]) => toScreen(lng, lat)),
      })),
      parks: ctx.parks.map((poly) => poly.map(([lng, lat]) => toScreen(lng, lat))),
      roads: ctx.roads.map((r) => {
        const pts = r.points.map(([lng, lat]) => toScreen(lng, lat));
        const mid = pts[Math.floor(pts.length / 2)] ?? pts[0];
        return {
          name: r.name,
          major: Boolean(r.major),
          pts,
          labelPos: mid,
        };
      }),
      districts: ctx.districts.map((d) => ({
        name: d.name,
        pos: toScreen(d.coords[0], d.coords[1]),
      })),
    };
  }

  const [baseLng, baseLat] = [
    Math.round(center[0] * 10) / 10,
    Math.round(center[1] * 10) / 10,
  ];

  const waters = isCoastal
    ? [
        {
          name: "海域",
          label: toScreen(baseLng, baseLat - 0.045),
          pts: [
            [baseLng - 0.18, baseLat - 0.12],
            [baseLng - 0.04, baseLat - 0.035],
            [baseLng + 0.06, baseLat - 0.025],
            [baseLng + 0.18, baseLat - 0.09],
            [baseLng + 0.22, baseLat - 0.22],
            [baseLng - 0.22, baseLat - 0.22],
          ].map(([lng, lat]) => toScreen(lng, lat)),
        },
      ]
    : [];

  const roads = [-2, 0, 2].flatMap((i) => [
    {
      name: "",
      major: i === 0,
      pts: [
        toScreen(baseLng - 0.12, baseLat + i * 0.014),
        toScreen(baseLng + 0.12, baseLat + i * 0.014),
      ],
      labelPos: toScreen(baseLng, baseLat + i * 0.014),
    },
    {
      name: "",
      major: i === 0,
      pts: [
        toScreen(baseLng + i * 0.018, baseLat - 0.09),
        toScreen(baseLng + i * 0.018, baseLat + 0.09),
      ],
      labelPos: toScreen(baseLng + i * 0.018, baseLat),
    },
  ]);

  return {
    waters,
    parks: [],
    roads,
    districts: destinationName
      ? [{ name: destinationName, pos: toScreen(center[0], center[1] + 0.015) }]
      : [],
  };
}

function EditorialMapInner({
  center,
  centerCoordSystem,
  destinationName,
  tripId,
  days,
  nearbyPois = [],
  isCoastal = false,
  readOnly = false,
  showDegradeToggle = true,
  externalRouteLegs,
  onDayRoutesResolved,
  className = "",
}: EditorialMapProps) {
  const { theme } = useTheme();
  const activeDayIndex = useTripCanvasStore((s) => s.activeDayIndex);
  const hoveredItemId = useTripCanvasStore((s) => s.hoveredItemId);
  const selectedItemId = useTripCanvasStore((s) => s.selectedItemId);
  const selectedNearbyPoiId = useTripCanvasStore((s) => s.selectedNearbyPoiId);
  const mapLayer = useTripCanvasStore((s) => s.mapLayer);
  const mapPitch3D = useTripCanvasStore((s) => s.mapPitch3D);
  const flyToRequest = useTripCanvasStore((s) => s.flyToRequest);
  const fitBoundsRequest = useTripCanvasStore((s) => s.fitBoundsRequest);

  const baiduAk = (process.env.NEXT_PUBLIC_BAIDU_MAP_AK ?? "").trim();
  const [baiduFailed, setBaiduFailed] = useState(false);
  const isBaiduMode =
    mapLayer === "baidu" && Boolean(baiduAk) && !baiduFailed;

  const baiduHandleRef = useRef<BaiduMapGLHandle | null>(null);
  const [baiduProjected, setBaiduProjected] =
    useState<BaiduProjectedPositions | null>(null);

  const [resolvedDayRoutes, setResolvedDayRoutes] = useState<
    Record<string, ResolvedDayRouteLeg[]>
  >({});
  const [routesLoading, setRoutesLoading] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 720, height: 560 });
  const [hasMeasuredSize, setHasMeasuredSize] = useState(false);
  const [viewport, setViewport] = useState<ViewportState>({
    center: toGcj02Coords(center, centerCoordSystem),
    zoom: 12.8,
  });
  const viewportRef = useRef<ViewportState>(viewport);
  const animFrameRef = useRef<number | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startCenter: [number, number];
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startCenter: toGcj02Coords(center, centerCoordSystem),
    moved: false,
  });
  const [failedTiles, setFailedTiles] = useState<Record<string, true>>({});

  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setSize({ width: rect.width, height: rect.height });
        setHasMeasuredSize(true);
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const animateViewportTo = useCallback(
    (targetCenter: [number, number], targetZoom: number, durationMs = 500) => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
      const clampedZoom = Math.max(8.5, Math.min(16, targetZoom));
      if (durationMs <= 0 || prefersReducedMotion()) {
        animFrameRef.current = requestAnimationFrame(() => {
          setViewport({ center: targetCenter, zoom: clampedZoom });
        });
        return;
      }

      const start = viewportRef.current;
      const startTime = performance.now();
      const easeOutExpo = (t: number) =>
        t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);

      const step = (now: number) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / durationMs);
        const eased = easeOutExpo(progress);
        const nextCenter: [number, number] = [
          start.center[0] + (targetCenter[0] - start.center[0]) * eased,
          start.center[1] + (targetCenter[1] - start.center[1]) * eased,
        ];
        const nextZoom = start.zoom + (clampedZoom - start.zoom) * eased;
        setViewport({ center: nextCenter, zoom: nextZoom });
        if (progress < 1) {
          animFrameRef.current = requestAnimationFrame(step);
        }
      };

      animFrameRef.current = requestAnimationFrame(step);
    },
    [],
  );

  const allGcjCoords = useMemo(
    () =>
      days.flatMap((d) =>
        d.items.map((i) => toGcj02Coords(i.coordinates, i.coordSystem)),
      ),
    [days],
  );

  const activeDay = useMemo(
    () => days.find((d) => d.dayIndex === activeDayIndex),
    [days, activeDayIndex],
  );

  const activeDayCoordsKey = useMemo(() => {
    const pts =
      activeDay && activeDay.items.length > 0
        ? activeDay.items.map(
            (i) =>
              `${i.id}:${i.coordinates[0].toFixed(4)},${i.coordinates[1].toFixed(4)},${i.coordSystem ?? "gcj02"}`,
          )
        : allGcjCoords.map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`);
    return `${activeDayIndex}|${destinationName ?? ""}|${pts.join("|")}`;
  }, [activeDay, activeDayIndex, destinationName, allGcjCoords]);

  const activeDayLegs = useMemo(() => {
    if (externalRouteLegs && externalRouteLegs.length > 0) {
      return externalRouteLegs;
    }
    return resolvedDayRoutes[activeDayCoordsKey] ?? [];
  }, [externalRouteLegs, resolvedDayRoutes, activeDayCoordsKey]);

  const onDayRoutesResolvedRef = useRef(onDayRoutesResolved);
  useEffect(() => {
    onDayRoutesResolvedRef.current = onDayRoutesResolved;
  });

  // 按需调用百度批量路径规划接口，获取当前日真实道路与换乘 polyline（带 550ms 防抖与缓存）
  useEffect(() => {
    if (externalRouteLegs) return;
    if (!activeDay || activeDay.items.length < 2) return;
    if (resolvedDayRoutes[activeDayCoordsKey]) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setRoutesLoading(true);
      try {
        const legs = activeDay.items.slice(0, -1).map((from, idx) => {
          const to = activeDay.items[idx + 1];
          return {
            id: `${from.id}__${to.id}`,
            mode: "auto" as const,
            from: {
              name: from.name,
              lng: from.coordinates[0],
              lat: from.coordinates[1],
              coordSystem: from.coordSystem ?? "gcj02",
            },
            to: {
              name: to.name,
              lng: to.coordinates[0],
              lat: to.coordinates[1],
              coordSystem: to.coordSystem ?? "gcj02",
            },
          };
        });

        const res = await fetch("/api/maps/day-routes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            ...(tripId ? { tripId } : {}),
            ...(destinationName ? { city: destinationName } : {}),
            legs,
          }),
        });
        if (!res.ok) return;
        const payload = (await res.json()) as {
          data?: { legs?: ResolvedDayRouteLeg[] };
        };
        const resolved = payload?.data?.legs;
        if (!resolved || resolved.length === 0) return;
        setResolvedDayRoutes((prev) => ({
          ...prev,
          [activeDayCoordsKey]: resolved,
        }));
        onDayRoutesResolvedRef.current?.(activeDay.dayIndex, resolved);
      } catch {
        // 静默忽略中止或网络失败，保留平滑回退曲线
      } finally {
        if (!controller.signal.aborted) {
          setRoutesLoading(false);
        }
      }
    }, 550);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    externalRouteLegs,
    activeDay,
    activeDayCoordsKey,
    resolvedDayRoutes,
    tripId,
    destinationName,
  ]);

  const didInitialFitRef = useRef(false);

  // 非百度 SVG 底图模式下：容器尺寸就绪或切换 Day 时，按当天点位自动缩放居中
  useEffect(() => {
    if (!hasMeasuredSize || isBaiduMode) return;
    const pts =
      activeDay && activeDay.items.length > 0
        ? activeDay.items.map((i) =>
            toGcj02Coords(i.coordinates, i.coordSystem),
          )
        : allGcjCoords.length > 0
          ? allGcjCoords
          : [toGcj02Coords(center, centerCoordSystem)];
    const fitted = computeFitBounds(
      pts,
      size.width,
      size.height,
      getSafeFitPadding(size.height),
    );
    const duration = didInitialFitRef.current ? 460 : 0;
    didInitialFitRef.current = true;
    const rafId = requestAnimationFrame(() => {
      animateViewportTo(fitted.center, fitted.zoom, duration);
    });
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hasMeasuredSize,
    isBaiduMode,
    activeDayIndex,
    activeDayCoordsKey,
    center[0],
    center[1],
    size.width,
    size.height,
  ]);

  // 查找某坐标对应的原始 coordSystem，确保 flyTo 精确落位
  const resolveCoordSystemForCoords = useCallback(
    (coords: [number, number]): CoordSystem | undefined => {
      for (const d of days) {
        const match = d.items.find(
          (i) =>
            Math.abs(i.coordinates[0] - coords[0]) < 0.0001 &&
            Math.abs(i.coordinates[1] - coords[1]) < 0.0001,
        );
        if (match) return match.coordSystem;
      }
      const poiMatch = nearbyPois.find(
        (p) =>
          Math.abs(p.coordinates[0] - coords[0]) < 0.0001 &&
          Math.abs(p.coordinates[1] - coords[1]) < 0.0001,
      );
      return poiMatch?.coordSystem ?? centerCoordSystem;
    },
    [days, nearbyPois, centerCoordSystem],
  );

  useEffect(() => {
    if (!flyToRequest) return;
    const cs = resolveCoordSystemForCoords(flyToRequest.coords);
    if (isBaiduMode && baiduHandleRef.current) {
      baiduHandleRef.current.flyTo(
        flyToRequest.coords,
        flyToRequest.zoom,
        cs,
      );
      return;
    }
    const gcj = toGcj02Coords(flyToRequest.coords, cs);
    const rafId = requestAnimationFrame(() => {
      animateViewportTo(
        gcj,
        flyToRequest.zoom ?? Math.max(viewportRef.current.zoom, 13.6),
        460,
      );
    });
    return () => cancelAnimationFrame(rafId);
  }, [flyToRequest, isBaiduMode, resolveCoordSystemForCoords, animateViewportTo]);

  useEffect(() => {
    if (!fitBoundsRequest || fitBoundsRequest.points.length === 0) return;
    if (isBaiduMode && baiduHandleRef.current) {
      baiduHandleRef.current.fitPoints(
        fitBoundsRequest.points.map((pt) => ({
          coords: pt,
          coordSystem: resolveCoordSystemForCoords(pt),
        })),
      );
      return;
    }
    const gcjPoints = fitBoundsRequest.points.map((pt) =>
      toGcj02Coords(pt, resolveCoordSystemForCoords(pt)),
    );
    const fitted = computeFitBounds(
      gcjPoints,
      size.width,
      size.height,
      getSafeFitPadding(size.height),
    );
    const rafId = requestAnimationFrame(() => {
      animateViewportTo(fitted.center, fitted.zoom, 500);
    });
    return () => cancelAnimationFrame(rafId);
  }, [
    fitBoundsRequest,
    isBaiduMode,
    resolveCoordSystemForCoords,
    size.width,
    size.height,
    animateViewportTo,
  ]);

  useEffect(() => {
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  const projectPoint = useCallback(
    (coords: [number, number], coordSystem?: CoordSystem) => {
      const gcj = toGcj02Coords(coords, coordSystem);
      const originWorld = lngLatToWorld(
        viewport.center[0],
        viewport.center[1],
        viewport.zoom,
      );
      const ptWorld = lngLatToWorld(gcj[0], gcj[1], viewport.zoom);
      return {
        x: size.width / 2 + (ptWorld.x - originWorld.x),
        y: size.height / 2 + (ptWorld.y - originWorld.y),
      };
    },
    [viewport.center, viewport.zoom, size.width, size.height],
  );

  const handleRecenter = useCallback(() => {
    if (isBaiduMode && baiduHandleRef.current) {
      const pts =
        activeDay && activeDay.items.length > 0
          ? activeDay.items.map((i) => ({
              coords: i.coordinates,
              coordSystem: i.coordSystem,
            }))
          : days.flatMap((d) =>
              d.items.map((i) => ({
                coords: i.coordinates,
                coordSystem: i.coordSystem,
              })),
            );
      baiduHandleRef.current.fitPoints(
        pts.length
          ? pts
          : [{ coords: center, coordSystem: centerCoordSystem }],
      );
      return;
    }

    const pts =
      activeDay && activeDay.items.length > 0
        ? activeDay.items.map((i) =>
            toGcj02Coords(i.coordinates, i.coordSystem),
          )
        : allGcjCoords;
    const fallbackCenter = toGcj02Coords(center, centerCoordSystem);
    const fitted = computeFitBounds(
      pts.length ? pts : [fallbackCenter],
      size.width,
      size.height,
      getSafeFitPadding(size.height),
    );
    animateViewportTo(fitted.center, fitted.zoom, 460);
  }, [
    isBaiduMode,
    activeDay,
    days,
    allGcjCoords,
    center,
    centerCoordSystem,
    size.width,
    size.height,
    animateViewportTo,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isBaiduMode) return;
    if ((e.target as HTMLElement).closest("[data-map-interactive='true']")) {
      return;
    }
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startCenter: viewportRef.current.center,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isBaiduMode || !dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      dragRef.current.moved = true;
    }
    const worldStart = lngLatToWorld(
      dragRef.current.startCenter[0],
      dragRef.current.startCenter[1],
      viewportRef.current.zoom,
    );
    const nextCenter = worldToLngLat(
      worldStart.x - dx,
      worldStart.y - dy,
      viewportRef.current.zoom,
    );
    setViewport((prev) => ({ ...prev, center: nextCenter }));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.active) {
      dragRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (isBaiduMode) return;
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.35 : 0.35;
    setViewport((prev) => ({
      ...prev,
      zoom: Math.max(8.5, Math.min(16, prev.zoom + delta)),
    }));
  };

  const mapFeatures = useMemo(
    () =>
      isBaiduMode
        ? { waters: [], parks: [], roads: [], districts: [] }
        : buildMapFeatures(
            viewport.center,
            viewport.zoom,
            size.width,
            size.height,
            isCoastal,
            destinationName,
          ),
    [
      isBaiduMode,
      viewport.center,
      viewport.zoom,
      size.width,
      size.height,
      isCoastal,
      destinationName,
    ],
  );

  const getItemScreenPos = useCallback(
    (itemId: string, coords: [number, number], coordSystem?: CoordSystem) => {
      if (isBaiduMode && baiduProjected) {
        const px = baiduProjected.items.get(itemId);
        if (px) return px;
      }
      return projectPoint(coords, coordSystem);
    },
    [isBaiduMode, baiduProjected, projectPoint],
  );

  const getNearbyScreenPos = useCallback(
    (poiId: string, coords: [number, number], coordSystem?: CoordSystem) => {
      if (isBaiduMode && baiduProjected) {
        const px = baiduProjected.nearby.get(poiId);
        if (px) return px;
      }
      return projectPoint(coords, coordSystem);
    },
    [isBaiduMode, baiduProjected, projectPoint],
  );

  // 计算当前日点位在屏幕上的位置，并对像素间距 <36px 的点做微调散开以避免数字标重叠
  const activeDayPositions = useMemo(() => {
    if (!activeDay) return new Map<string, { x: number; y: number }>();

    const raw = activeDay.items.map((item) => ({
      id: item.id,
      ...getItemScreenPos(item.id, item.coordinates, item.coordSystem),
    }));

    const adjusted = raw.map((p) => ({ ...p }));
    for (let i = 0; i < adjusted.length; i++) {
      for (let j = i + 1; j < adjusted.length; j++) {
        const dx = adjusted[j].x - adjusted[i].x;
        const dy = adjusted[j].y - adjusted[i].y;
        const dist = Math.hypot(dx, dy);
        if (dist < 36) {
          const angle = dist < 1 ? j * 1.1 : Math.atan2(dy, dx);
          const push = Math.min(18, (36 - dist) / 2 + 4);
          adjusted[i].x -= Math.cos(angle) * push;
          adjusted[i].y -= Math.sin(angle) * push;
          adjusted[j].x += Math.cos(angle) * push;
          adjusted[j].y += Math.sin(angle) * push;
        }
      }
    }

    const map = new Map<string, { x: number; y: number }>();
    for (const p of adjusted) {
      map.set(p.id, { x: p.x, y: p.y });
    }
    return map;
  }, [activeDay, getItemScreenPos]);

  // 比例尺估算
  const scaleInfo = useMemo(() => {
    const activeLat =
      isBaiduMode && baiduProjected
        ? baiduProjected.centerLat
        : viewport.center[1];
    const activeZoom =
      isBaiduMode && baiduProjected ? baiduProjected.zoom : viewport.zoom;
    const metersPerPixel =
      (156543.03392 * Math.cos((activeLat * Math.PI) / 180)) /
      Math.pow(2, activeZoom);
    const targetMeters = metersPerPixel * 88;
    const candidates = [200, 500, 1000, 2000, 5000, 10000];
    const picked = candidates.find((c) => c >= targetMeters * 0.7) ?? 1000;
    const barPx = Math.max(40, Math.min(120, Math.round(picked / metersPerPixel)));
    const label = picked >= 1000 ? `${picked / 1000} km` : `${picked} m`;
    return { barPx, label };
  }, [isBaiduMode, baiduProjected, viewport.center, viewport.zoom]);

  const tiles = useMemo(() => {
    if (mapLayer !== "tiles") return [];
    const intZoom = Math.max(8, Math.min(16, Math.round(viewport.zoom)));
    const scaleFactor = Math.pow(2, viewport.zoom - intZoom);
    const worldCenter = lngLatToWorld(
      viewport.center[0],
      viewport.center[1],
      intZoom,
    );
    const halfW = size.width / 2 / scaleFactor;
    const halfH = size.height / 2 / scaleFactor;
    const minTileX = Math.floor((worldCenter.x - halfW) / TILE_SIZE);
    const maxTileX = Math.floor((worldCenter.x + halfW) / TILE_SIZE);
    const minTileY = Math.floor((worldCenter.y - halfH) / TILE_SIZE);
    const maxTileY = Math.floor((worldCenter.y + halfH) / TILE_SIZE);
    const n = Math.pow(2, intZoom);
    const subdomain = ["a", "b", "c", "d"];
    const stylePath =
      theme === "dark" ? "dark_all" : "rastertiles/voyager";

    const list: Array<{
      key: string;
      url: string;
      left: number;
      top: number;
      tilePx: number;
    }> = [];
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        if (ty < 0 || ty >= n) continue;
        const wrappedX = ((tx % n) + n) % n;
        const key = `${stylePath}-${intZoom}-${wrappedX}-${ty}`;
        if (failedTiles[key]) continue;
        const left =
          size.width / 2 + (tx * TILE_SIZE - worldCenter.x) * scaleFactor;
        const top =
          size.height / 2 + (ty * TILE_SIZE - worldCenter.y) * scaleFactor;
        const s = subdomain[(wrappedX + ty) % subdomain.length];
        list.push({
          key,
          url: `https://${s}.basemaps.cartocdn.com/${stylePath}/${intZoom}/${wrappedX}/${ty}.png`,
          left,
          top,
          tilePx: TILE_SIZE * scaleFactor + 0.5,
        });
      }
    }
    return list;
  }, [mapLayer, viewport.center, viewport.zoom, size.width, size.height, theme, failedTiles]);

  const cycleLayer = () => {
    const order: MapLayerMode[] =
      baiduAk && !baiduFailed
        ? ["baidu", "editorial", "tiles", "minimal"]
        : ["editorial", "tiles", "minimal"];
    const currentIdx = order.indexOf(mapLayer);
    const next = order[(currentIdx + 1) % order.length];
    tripCanvasActions.setMapLayer(next);
  };

  const layerLabel: Record<MapLayerMode, string> = {
    baidu: "实景手账",
    editorial: "手绘底图",
    tiles: "在线瓦片",
    minimal: "极简底图",
  };

  const activeLegModes = useMemo(() => {
    const modes: TransitMode[] = [];
    for (const leg of activeDayLegs) {
      if (leg.source === "baidu" && !modes.includes(leg.transitMode)) {
        modes.push(leg.transitMode);
      }
    }
    return modes;
  }, [activeDayLegs]);

  const renderMarkers = () => (
    <>
      {/* 周边推荐 POI 虚线加号标记 */}
      {!readOnly &&
        nearbyPois.map((poi) => {
          const pt = getNearbyScreenPos(
            poi.id,
            poi.coordinates,
            poi.coordSystem,
          );
          const isSelected = selectedNearbyPoiId === poi.id;
          return (
            <button
              key={poi.id}
              type="button"
              data-map-interactive="true"
              className={`map-nearby-marker ${isSelected ? "is-selected" : ""}`}
              style={{
                transform: `translate3d(${pt.x}px, ${pt.y}px, 0)`,
                zIndex: isSelected ? 28 : 18,
              }}
              onClick={(e) => {
                e.stopPropagation();
                tripCanvasActions.selectNearbyPoi(poi.id);
                tripCanvasActions.flyTo(poi.coordinates);
              }}
              aria-label={`查看周边推荐 ${poi.name}`}
            >
              <span className="map-nearby-dot" aria-hidden="true">
                <IconPlus size={11} />
              </span>
              {isSelected && (
                <span className="map-nearby-label">{poi.name}</span>
              )}
            </button>
          );
        })}

      {/* 非当前日标记：无数字小灰点，点击可切到该天 */}
      {days
        .filter((day) => day.dayIndex !== activeDayIndex)
        .map((day) =>
          day.items.map((item) => {
            const pt = getItemScreenPos(
              item.id,
              item.coordinates,
              item.coordSystem,
            );
            return (
              <button
                key={item.id}
                type="button"
                data-map-interactive="true"
                className="map-muted-dot-marker"
                style={{
                  transform: `translate3d(${pt.x}px, ${pt.y}px, 0)`,
                  zIndex: 4,
                }}
                title={`Day ${day.dayIndex} · ${item.name}（点击查看）`}
                aria-label={`切换到 Day ${day.dayIndex} 查看 ${item.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  tripCanvasActions.setActiveDay(day.dayIndex);
                  tripCanvasActions.selectItem(item.id);
                }}
              />
            );
          }),
        )}

      {/* 当前日编号标记与防遮挡气泡 */}
      {days
        .filter((day) => day.dayIndex === activeDayIndex)
        .map((day) =>
          day.items.map((item, idx) => {
            const pt =
              activeDayPositions.get(item.id) ??
              getItemScreenPos(item.id, item.coordinates, item.coordSystem);
            const isHovered = hoveredItemId === item.id;
            const isSelected = selectedItemId === item.id;
            const emphasized = isHovered || isSelected;
            const showBubble =
              emphasized || idx === 0 || idx === day.items.length - 1;
            const placeBubbleAbove = pt.y > size.height - 98;
            const placeBubbleLeft = pt.x > size.width - 175;

            return (
              <button
                key={item.id}
                type="button"
                data-map-interactive="true"
                className={`map-poi-marker ${emphasized ? "is-emphasized" : ""} ${item.isBranch ? "is-branch" : ""}`}
                style={{
                  transform: `translate3d(${pt.x}px, ${pt.y}px, 0)`,
                  zIndex: emphasized ? 25 : 14 + idx,
                }}
                onMouseEnter={() => tripCanvasActions.setHoveredItem(item.id)}
                onMouseLeave={() => tripCanvasActions.setHoveredItem(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  tripCanvasActions.selectItem(item.id);
                  tripCanvasActions.flyTo(item.coordinates);
                }}
                aria-label={`Day ${day.dayIndex} 第 ${idx + 1} 站：${item.name}`}
              >
                <span className="map-poi-pin">
                  <span className="map-poi-index">{idx + 1}</span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.coverUrl}
                    alt=""
                    className="map-poi-thumb"
                    loading="lazy"
                  />
                </span>
                {showBubble && (
                  <span
                    className={`map-poi-bubble ${placeBubbleAbove ? "is-above" : ""} ${placeBubbleLeft ? "is-left" : ""}`}
                  >
                    <strong>{item.name}</strong>
                    {emphasized && (
                      <small>
                        {item.startTime ?? "全天"} · {item.durationMin} 分钟
                      </small>
                    )}
                  </span>
                )}
              </button>
            );
          }),
        )}
    </>
  );

  return (
    <div
      ref={containerRef}
      className={`editorial-map-stage ${isBaiduMode ? "is-baidu" : ""} ${mapPitch3D ? "is-3d" : ""} ${className}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onWheel={handleWheel}
      role="region"
      aria-label="目的地路线地图"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "+" || e.key === "=") {
          if (isBaiduMode) {
            baiduHandleRef.current?.zoomIn();
          } else {
            setViewport((v) => ({ ...v, zoom: Math.min(16, v.zoom + 0.5) }));
          }
        } else if (e.key === "-") {
          if (isBaiduMode) {
            baiduHandleRef.current?.zoomOut();
          } else {
            setViewport((v) => ({ ...v, zoom: Math.max(8.5, v.zoom - 0.5) }));
          }
        }
      }}
    >
      {isBaiduMode ? (
        <div className="editorial-map-plane">
          <BaiduMapGLCanvas
            ref={baiduHandleRef}
            ak={baiduAk}
            center={center}
            centerCoordSystem={centerCoordSystem}
            days={days}
            nearbyPois={readOnly ? [] : nearbyPois}
            activeDayIndex={activeDayIndex}
            activeDayLegs={activeDayLegs}
            theme={theme}
            pitch3D={mapPitch3D}
            onProjectedChange={setBaiduProjected}
            onError={() => {
              setBaiduFailed(true);
              if (mapLayer === "baidu") {
                tripCanvasActions.setMapLayer("editorial");
              }
            }}
          />
          <div className="baidu-marker-overlay">{renderMarkers()}</div>
        </div>
      ) : (
        <div className="editorial-map-plane">
          {mapLayer === "tiles" && (
            <div className="editorial-tile-layer" aria-hidden="true">
              {tiles.map((tile) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={tile.key}
                  src={tile.url}
                  alt=""
                  loading="lazy"
                  draggable={false}
                  onError={() =>
                    setFailedTiles((prev) => ({ ...prev, [tile.key]: true }))
                  }
                  style={{
                    position: "absolute",
                    left: `${tile.left}px`,
                    top: `${tile.top}px`,
                    width: `${tile.tilePx}px`,
                    height: `${tile.tilePx}px`,
                    pointerEvents: "none",
                    userSelect: "none",
                    opacity: 0.9,
                  }}
                />
              ))}
            </div>
          )}

          <svg
            className="editorial-map-svg"
            width={size.width}
            height={size.height}
            viewBox={`0 0 ${size.width} ${size.height}`}
            aria-hidden="true"
          >
            <defs>
              <pattern
                id="editorial-grid"
                width="56"
                height="56"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 56 0 L 0 0 0 56"
                  fill="none"
                  stroke="var(--map-grid)"
                  strokeWidth="1"
                />
              </pattern>
              <linearGradient
                id="coastal-water-grad"
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="var(--map-water)" />
                <stop offset="100%" stopColor="var(--map-water-deep)" />
              </linearGradient>
            </defs>

            {mapLayer !== "tiles" && (
              <rect
                width={size.width}
                height={size.height}
                fill="var(--map-land)"
              />
            )}

            {mapLayer !== "tiles" && (
              <rect
                width={size.width}
                height={size.height}
                fill="url(#editorial-grid)"
              />
            )}

            {/* 真实地理水系、绿地、主干道及地名路名标注 */}
            {mapLayer === "editorial" && (
              <g>
                {mapFeatures.waters.map((w, idx) => (
                  <g key={`water-${idx}`}>
                    <polygon
                      points={w.pts
                        .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                        .join(" ")}
                      fill="url(#coastal-water-grad)"
                    />
                    {w.name && (
                      <text
                        x={w.label.x}
                        y={w.label.y}
                        textAnchor="middle"
                        className="map-svg-water-label"
                      >
                        {w.name}
                      </text>
                    )}
                  </g>
                ))}

                {mapFeatures.parks.map((poly, idx) => (
                  <polygon
                    key={`park-${idx}`}
                    points={poly
                      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                      .join(" ")}
                    fill="var(--map-park)"
                    opacity="0.9"
                  />
                ))}

                {mapFeatures.roads.map((road, idx) => (
                  <g key={`road-${idx}`}>
                    <path
                      d={buildPolylinePath(road.pts)}
                      fill="none"
                      stroke={
                        road.major ? "var(--map-road-major)" : "var(--map-road)"
                      }
                      strokeWidth={road.major ? 2.4 : 1.4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {road.name && (
                      <text
                        x={road.labelPos.x}
                        y={road.labelPos.y - 5}
                        textAnchor="middle"
                        className="map-svg-road-label"
                      >
                        {road.name}
                      </text>
                    )}
                  </g>
                ))}

                {mapFeatures.districts.map((dist, idx) => (
                  <text
                    key={`dist-${idx}`}
                    x={dist.pos.x}
                    y={dist.pos.y}
                    textAnchor="middle"
                    className="map-svg-district-label"
                  >
                    {dist.name}
                  </text>
                ))}
              </g>
            )}

            {/* 非当前日路线：低透明度细线 */}
            {days.map((day) => {
              const isActive = day.dayIndex === activeDayIndex;
              if (isActive || day.items.length < 2) return null;
              const pts = day.items.map((item) =>
                projectPoint(item.coordinates, item.coordSystem),
              );
              return (
                <path
                  key={`route-inactive-${day.dayIndex}`}
                  d={buildCurvedPath(pts)}
                  fill="none"
                  stroke="var(--ink-muted)"
                  strokeOpacity={0.18}
                  strokeWidth={1.6}
                  strokeDasharray="4 5"
                />
              );
            })}

            {/* 当前日高亮路线：优先使用百度真实路网 polyline，否则回退飞线 */}
            {activeDay && activeDay.items.length >= 2 && (
              activeDayLegs.some(
                (leg) => leg.source === "baidu" && leg.polyline.length >= 2,
              ) ? (
                <g key={`route-baidu-svg-${activeDay.dayIndex}`}>
                  {activeDayLegs.map((leg, legIdx) => {
                    const screenPts = leg.polyline.map((pt) =>
                      projectPoint(pt, "bd09"),
                    );
                    const d = buildPolylinePath(screenPts);
                    const color =
                      ROUTE_MODE_COLORS[leg.transitMode] ??
                      "var(--accent-destination)";
                    return (
                      <g key={`${leg.id}-${legIdx}`}>
                        <path
                          d={d}
                          fill="none"
                          stroke="#ffffff"
                          strokeOpacity={0.85}
                          strokeWidth={7}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <path
                          d={d}
                          fill="none"
                          stroke={color}
                          strokeWidth={3.4}
                          strokeDasharray={
                            leg.transitMode === "walk" ? "4 6" : undefined
                          }
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </g>
                    );
                  })}
                </g>
              ) : (
                <g key={`route-active-${activeDay.dayIndex}`}>
                  {(() => {
                    const pts = activeDay.items.map(
                      (item) =>
                        activeDayPositions.get(item.id) ??
                        projectPoint(item.coordinates, item.coordSystem),
                    );
                    const d = buildCurvedPath(pts);
                    return (
                      <>
                        <path
                          d={d}
                          fill="none"
                          stroke="var(--accent-destination)"
                          strokeOpacity={0.22}
                          strokeWidth={7}
                          strokeLinecap="round"
                        />
                        <path
                          d={d}
                          fill="none"
                          stroke="var(--accent-destination)"
                          strokeWidth={2.75}
                          strokeDasharray="7 6"
                          strokeLinecap="round"
                          className="editorial-route-flow"
                        />
                      </>
                    );
                  })()}
                </g>
              )
            )}
          </svg>

          {renderMarkers()}
        </div>
      )}

      {/* 左上角图例 */}
      <div className="map-top-legend glass-panel" aria-hidden="true">
        <span className="legend-dot active" />
        <span>Day {activeDayIndex} 路线</span>
        {activeLegModes.map((mode) => (
          <span key={mode} className="legend-mode-chip">
            <span
              className="legend-mode-dot"
              style={{ background: ROUTE_MODE_COLORS[mode] }}
            />
            <span>{BAIDU_MODE_LABELS[mode]}</span>
          </span>
        ))}
        {routesLoading && (
          <span className="legend-loading-pill">规划实景路线中…</span>
        )}
        {!readOnly && nearbyPois.length > 0 && (
          <>
            <span className="legend-sep" />
            <span className="legend-dot nearby" />
            <span>顺路推荐</span>
          </>
        )}
      </div>

      {/* 左下角指北与比例尺 */}
      <div className="map-scale-bar" aria-hidden="true">
        <span>N ↑</span>
        <span
          className="map-scale-line"
          style={{ width: `${scaleInfo.barPx}px` }}
        />
        <span className="tabular-nums">{scaleInfo.label}</span>
      </div>

      {/* 右下角地图控件 */}
      <div className="map-controls-stack" data-map-interactive="true">
        <button
          type="button"
          className="glass-pill-btn"
          onClick={cycleLayer}
          title="切换地图图层"
        >
          <IconLayers size={15} />
          <span>{layerLabel[isBaiduMode ? "baidu" : mapLayer]}</span>
        </button>
        <button
          type="button"
          className={`glass-pill-btn ${mapPitch3D ? "is-active" : ""}`}
          onClick={() => tripCanvasActions.togglePitch3D()}
          title="切换 2D / 2.5D 视角"
        >
          <IconCompass size={15} />
          <span>{mapPitch3D ? "2.5D" : "2D"}</span>
        </button>
        <button
          type="button"
          className="glass-icon-btn"
          onClick={handleRecenter}
          aria-label="居中显示当天路线"
          title="居中当天路线"
        >
          <IconMaximize size={15} />
        </button>
        <div className="glass-zoom-group" role="group" aria-label="地图缩放">
          <button
            type="button"
            className="glass-icon-btn"
            onClick={() => {
              if (isBaiduMode) {
                baiduHandleRef.current?.zoomIn();
              } else {
                setViewport((v) => ({ ...v, zoom: Math.min(16, v.zoom + 0.7) }));
              }
            }}
            aria-label="放大地图"
          >
            +
          </button>
          <button
            type="button"
            className="glass-icon-btn"
            onClick={() => {
              if (isBaiduMode) {
                baiduHandleRef.current?.zoomOut();
              } else {
                setViewport((v) => ({ ...v, zoom: Math.max(8.5, v.zoom - 0.7) }));
              }
            }}
            aria-label="缩小地图"
          >
            −
          </button>
        </div>
        {showDegradeToggle && (
          <button
            type="button"
            className="glass-pill-btn"
            onClick={() => tripCanvasActions.setMapDegraded(true)}
            title="切换为纯列表视图"
          >
            <IconList size={15} />
            <span>纯列表</span>
          </button>
        )}
      </div>
    </div>
  );
}

export const EditorialMap = memo(EditorialMapInner);
