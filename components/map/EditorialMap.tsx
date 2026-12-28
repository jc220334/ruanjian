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
  type BaiduViewportMetrics,
} from "@/components/map/BaiduMapGLCanvas";
import { useTheme } from "@/components/theme-provider";
import {
  IconLayers,
  IconList,
  IconMaximize,
  IconPlus,
} from "@/components/ui-icons";
import { resolveCityMapContext } from "@/lib/city-map-context";
import {
  computeFitBounds,
  lngLatToWorld,
  toBd09Coords,
  toGcj02Coords,
  worldToLngLat,
  type FitBoundsPadding,
} from "@/lib/geo-utils";
import {
  BAIDU_MODE_LABELS,
  ROUTE_MODE_CASING_COLORS,
  ROUTE_MODE_COLORS,
  ROUTE_MODE_HIGHLIGHT_COLORS,
} from "@/lib/maps/baidu-journal-style";
import type { ResolvedDayRouteLeg } from "@/lib/maps/day-route-types";
import {
  buildConnectedRouteLeg,
  computeOptimalLabelPlacement,
  samplePointAlongPolyline,
  smoothRoadPolyline,
  type LabelPlacement,
} from "@/lib/maps/route-geometry";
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

const EMPTY_NEARBY_POIS: NearbyPoi[] = [];

function truncateLabel(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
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
  const flyToRequest = useTripCanvasStore((s) => s.flyToRequest);
  const fitBoundsRequest = useTripCanvasStore((s) => s.fitBoundsRequest);

  const baiduAk = (process.env.NEXT_PUBLIC_BAIDU_MAP_AK ?? "").trim();
  const [baiduFailed, setBaiduFailed] = useState(false);
  const isBaiduMode =
    (mapLayer === "baidu" || mapLayer === "satellite") &&
    Boolean(baiduAk) &&
    !baiduFailed;

  const baiduHandleRef = useRef<BaiduMapGLHandle | null>(null);
  const [baiduViewport, setBaiduViewport] =
    useState<BaiduViewportMetrics | null>(null);

  const handleBaiduViewportChange = useCallback(
    (next: BaiduViewportMetrics) => {
      setBaiduViewport((prev) =>
        prev &&
        Math.abs(prev.zoom - next.zoom) < 0.05 &&
        Math.abs(prev.centerLat - next.centerLat) < 0.05
          ? prev
          : next,
      );
    },
    [],
  );

  const [resolvedDayRoutes, setResolvedDayRoutes] = useState<
    Record<string, ResolvedDayRouteLeg[]>
  >({});
  const [routesLoading, setRoutesLoading] = useState(false);
  const [routeAnimationEnabled, setRouteAnimationEnabled] = useState(true);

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
  const activeDayRef = useRef(activeDay);
  const resolvedDayRoutesRef = useRef(resolvedDayRoutes);
  useEffect(() => {
    onDayRoutesResolvedRef.current = onDayRoutesResolved;
    activeDayRef.current = activeDay;
    resolvedDayRoutesRef.current = resolvedDayRoutes;
  });

  // 按需调用百度批量路径规划接口，获取当前日真实道路与换乘 polyline（带 550ms 防抖与缓存）
  useEffect(() => {
    if (externalRouteLegs) return;
    const currentDay = activeDayRef.current;
    if (!currentDay || currentDay.items.length < 2) return;
    if (resolvedDayRoutesRef.current[activeDayCoordsKey]) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const targetDay = activeDayRef.current;
      if (!targetDay || targetDay.items.length < 2) return;
      if (resolvedDayRoutesRef.current[activeDayCoordsKey]) return;

      setRoutesLoading(true);
      try {
        const legs = targetDay.items.slice(0, -1).map((from, idx) => {
          const to = targetDay.items[idx + 1];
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
        onDayRoutesResolvedRef.current?.(targetDay.dayIndex, resolved);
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
  }, [externalRouteLegs, activeDayCoordsKey, tripId, destinationName]);

  const didInitialFitRef = useRef(false);
  const [centerLng, centerLat] = center;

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
          : [toGcj02Coords([centerLng, centerLat], centerCoordSystem)];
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
    centerLng,
    centerLat,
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
    (_itemId: string, coords: [number, number], coordSystem?: CoordSystem) => {
      return projectPoint(coords, coordSystem);
    },
    [projectPoint],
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
      isBaiduMode && baiduViewport
        ? baiduViewport.centerLat
        : viewport.center[1];
    const activeZoom =
      isBaiduMode && baiduViewport ? baiduViewport.zoom : viewport.zoom;
    const metersPerPixel =
      (156543.03392 * Math.cos((activeLat * Math.PI) / 180)) /
      Math.pow(2, activeZoom);
    const targetMeters = metersPerPixel * 88;
    const candidates = [200, 500, 1000, 2000, 5000, 10000];
    const picked = candidates.find((c) => c >= targetMeters * 0.7) ?? 1000;
    const barPx = Math.max(40, Math.min(120, Math.round(picked / metersPerPixel)));
    const label = picked >= 1000 ? `${picked / 1000} km` : `${picked} m`;
    return { barPx, label };
  }, [isBaiduMode, baiduViewport, viewport.center, viewport.zoom]);

  const cycleLayer = () => {
    if (!baiduAk || baiduFailed) return;
    tripCanvasActions.setMapLayer(
      mapLayer === "satellite" ? "baidu" : "satellite",
    );
  };

  const layerLabel: Record<MapLayerMode, string> = {
    baidu: "标准地图",
    satellite: "卫星地图",
    editorial: "示意图",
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

  const svgStationPlacements = useMemo(() => {
    const map = new Map<string, LabelPlacement>();
    if (!activeDay || activeDay.items.length === 0) return map;
    const legById = new Map(activeDayLegs.map((leg) => [leg.id, leg]));
    const items = activeDay.items;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const stationBd = toBd09Coords(item.coordinates, item.coordSystem);
      const adjacent: [number, number][] = [];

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
  }, [activeDay, activeDayLegs]);

  const renderMarkers = () => (
    <>
      {/* 周边推荐 POI 虚线加号标记 */}
      {!readOnly &&
        nearbyPois.map((poi) => {
          const pt = projectPoint(poi.coordinates, poi.coordSystem);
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
            const smartPlacement = svgStationPlacements.get(item.id) ?? "bottom";
            let bubblePlacement: LabelPlacement = smartPlacement;
            if (bubblePlacement === "bottom" && pt.y > size.height - 98) {
              bubblePlacement = "top";
            } else if (bubblePlacement === "top" && pt.y < 84) {
              bubblePlacement = "bottom";
            } else if (bubblePlacement === "right" && pt.x > size.width - 175) {
              bubblePlacement = "left";
            } else if (bubblePlacement === "left" && pt.x < 175) {
              bubblePlacement = "right";
            }
            const bubblePlacementClass =
              bubblePlacement === "top"
                ? "is-above"
                : bubblePlacement === "left"
                  ? "is-left"
                  : bubblePlacement === "right"
                    ? "is-right"
                    : "";
            const isStart = idx === 0;
            const isEnd = day.items.length > 1 && idx === day.items.length - 1;
            const hasCover = Boolean(item.coverUrl && item.coverUrl.trim());
            const subtitle = emphasized
              ? item.durationMin > 0
                ? `${item.startTime ?? "全天"} · ${item.durationMin} 分钟`
                : item.address?.trim()
                  ? truncateLabel(item.address.trim(), 22)
                  : ""
              : "";

            return (
              <button
                key={item.id}
                type="button"
                data-map-interactive="true"
                className={`map-poi-marker ${emphasized ? "is-emphasized" : ""} ${item.isBranch ? "is-branch" : ""} ${isStart ? "is-start" : ""} ${isEnd ? "is-end" : ""} ${hasCover ? "has-cover" : "no-cover"}`}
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
                  {hasCover && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.coverUrl}
                      alt=""
                      className="map-poi-thumb"
                      loading="lazy"
                    />
                  )}
                </span>
                {showBubble && (
                  <span className={`map-poi-bubble ${bubblePlacementClass}`}>
                    <strong>{item.name}</strong>
                    {subtitle && <small>{subtitle}</small>}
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
      className={`editorial-map-stage ${isBaiduMode ? "is-baidu" : ""} ${className}`}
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
            nearbyPois={readOnly ? EMPTY_NEARBY_POIS : nearbyPois}
            activeDayIndex={activeDayIndex}
            activeDayLegs={activeDayLegs}
            theme={theme}
            mapType={mapLayer === "satellite" ? "satellite" : "normal"}
            animateRoutes={routeAnimationEnabled}
            readOnly={readOnly}
            hoveredItemId={hoveredItemId}
            selectedItemId={selectedItemId}
            selectedNearbyPoiId={selectedNearbyPoiId}
            onSelectItem={(itemId, coords) => {
              tripCanvasActions.selectItem(itemId);
              tripCanvasActions.flyTo(coords);
            }}
            onHoverItem={(itemId) => tripCanvasActions.setHoveredItem(itemId)}
            onSelectOtherDay={(dayIndex, itemId) => {
              tripCanvasActions.setActiveDay(dayIndex);
              tripCanvasActions.selectItem(itemId);
            }}
            onSelectNearbyPoi={(poiId, coords) => {
              tripCanvasActions.selectNearbyPoi(poiId);
              tripCanvasActions.flyTo(coords);
            }}
            onViewportChange={handleBaiduViewportChange}
            onError={() => {
              setBaiduFailed(true);
              tripCanvasActions.setMapLayer("editorial");
            }}
          />
        </div>
      ) : (
        <div className="editorial-map-plane">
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

            <rect
              width={size.width}
              height={size.height}
              fill="var(--map-land)"
            />

            <rect
              width={size.width}
              height={size.height}
              fill="url(#editorial-grid)"
            />

            {/* 离线回退示意图要素 */}
            {!isBaiduMode && (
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
                    const fromItem = activeDay.items[legIdx];
                    const toItem = activeDay.items[legIdx + 1];
                    const fromPt = fromItem
                      ? projectPoint(fromItem.coordinates, fromItem.coordSystem)
                      : null;
                    const toPt = toItem
                      ? projectPoint(toItem.coordinates, toItem.coordSystem)
                      : null;
                    const connected =
                      fromItem && toItem
                        ? buildConnectedRouteLeg(
                            toBd09Coords(
                              fromItem.coordinates,
                              fromItem.coordSystem,
                            ),
                            toBd09Coords(toItem.coordinates, toItem.coordSystem),
                            leg.polyline,
                          )
                        : {
                            mainPath: leg.polyline,
                            startConnector: null,
                            endConnector: null,
                          };
                    const smoothedPts = smoothRoadPolyline(
                      connected.mainPath,
                      0.008,
                    );
                    const screenPts = smoothedPts.map((pt) =>
                      projectPoint(pt, "bd09"),
                    );
                    const d = buildPolylinePath(screenPts);
                    const color =
                      ROUTE_MODE_COLORS[leg.transitMode] ??
                      "var(--accent-destination)";
                    const casingColor =
                      ROUTE_MODE_CASING_COLORS[leg.transitMode] ?? "#007A52";
                    const highlightColor =
                      ROUTE_MODE_HIGHLIGHT_COLORS[leg.transitMode] ?? "#86EFAC";
                    const isWalk = leg.transitMode === "walk";
                    const startConnPt =
                      connected.startConnector && fromPt
                        ? projectPoint(connected.startConnector[1], "bd09")
                        : null;
                    const endConnPt =
                      connected.endConnector && toPt
                        ? projectPoint(connected.endConnector[0], "bd09")
                        : null;
                    return (
                      <g key={`${leg.id}-${legIdx}`}>
                        <path
                          d={d}
                          fill="none"
                          stroke="#0f172a"
                          strokeOpacity={0.14}
                          strokeWidth={13}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <path
                          d={d}
                          fill="none"
                          stroke="#ffffff"
                          strokeOpacity={0.94}
                          strokeWidth={10.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {!isWalk && (
                          <path
                            d={d}
                            fill="none"
                            stroke={casingColor}
                            strokeWidth={8.2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                        <path
                          d={d}
                          fill="none"
                          stroke={color}
                          strokeWidth={isWalk ? 4.8 : 5.6}
                          strokeDasharray={isWalk ? "4 6" : undefined}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {!isWalk && (
                          <path
                            d={d}
                            fill="none"
                            stroke={highlightColor}
                            strokeOpacity={0.5}
                            strokeWidth={1.6}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                        {routeAnimationEnabled && (
                          <path
                            d={d}
                            fill="none"
                            stroke="#ffffff"
                            strokeOpacity={0.78}
                            strokeWidth={2.2}
                            strokeDasharray="10 26"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="editorial-route-flow"
                          />
                        )}
                        {fromPt && startConnPt && (
                          <g>
                            <line
                              x1={fromPt.x}
                              y1={fromPt.y}
                              x2={startConnPt.x}
                              y2={startConnPt.y}
                              stroke={color}
                              strokeWidth={2.6}
                              strokeDasharray="4 4"
                              strokeLinecap="round"
                            />
                            <circle
                              cx={startConnPt.x}
                              cy={startConnPt.y}
                              r={4}
                              fill={color}
                              stroke="#ffffff"
                              strokeWidth={1.5}
                            />
                          </g>
                        )}
                        {toPt && endConnPt && (
                          <g>
                            <line
                              x1={endConnPt.x}
                              y1={endConnPt.y}
                              x2={toPt.x}
                              y2={toPt.y}
                              stroke={color}
                              strokeWidth={2.6}
                              strokeDasharray="4 4"
                              strokeLinecap="round"
                            />
                            <circle
                              cx={endConnPt.x}
                              cy={endConnPt.y}
                              r={4}
                              fill={color}
                              stroke="#ffffff"
                              strokeWidth={1.5}
                            />
                          </g>
                        )}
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
                          className={
                            routeAnimationEnabled ? "editorial-route-flow" : undefined
                          }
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
      <div className="map-top-legend glass-panel">
        <span className="legend-dot active" aria-hidden="true" />
        <span>Day {activeDayIndex} 路线</span>
        {activeLegModes.map((mode) => (
          <span key={mode} className="legend-mode-chip">
            <span
              className="legend-mode-dot"
              style={{ background: ROUTE_MODE_COLORS[mode] }}
              aria-hidden="true"
            />
            <span>{BAIDU_MODE_LABELS[mode]}</span>
          </span>
        ))}
        {activeDay && activeDay.items.length >= 2 && (
          <button
            type="button"
            data-map-interactive="true"
            className={`map-flow-toggle-btn ${routeAnimationEnabled ? "is-active" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              setRouteAnimationEnabled((prev) => !prev);
            }}
            title={routeAnimationEnabled ? "暂停路线动态流光" : "开启动态路线流光"}
            aria-pressed={routeAnimationEnabled}
          >
            <span className="map-flow-dot" aria-hidden="true" />
            <span>{routeAnimationEnabled ? "动态流光" : "已暂停"}</span>
          </button>
        )}
        {routesLoading && (
          <span className="legend-loading-pill">规划实景路线中…</span>
        )}
        {!readOnly && nearbyPois.length > 0 && (
          <>
            <span className="legend-sep" aria-hidden="true" />
            <span className="legend-dot nearby" aria-hidden="true" />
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
        {baiduAk && !baiduFailed && (
          <button
            type="button"
            className="glass-pill-btn"
            onClick={cycleLayer}
            title="切换标准地图 / 卫星地图"
          >
            <IconLayers size={15} />
            <span>
              {layerLabel[mapLayer === "satellite" ? "satellite" : "baidu"]}
            </span>
          </button>
        )}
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
