"use client";

import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTheme } from "@/components/theme-provider";
import {
  IconCompass,
  IconLayers,
  IconList,
  IconMaximize,
  IconPlus,
} from "@/components/ui-icons";
import {
  computeFitBounds,
  lngLatToWorld,
  worldToLngLat,
} from "@/lib/geo-utils";
import {
  tripCanvasActions,
  useTripCanvasStore,
  type MapLayerMode,
} from "@/stores/useTripCanvasStore";
import type { DaySchedule, NearbyPoi } from "@/types/editorial-trip";

const TILE_SIZE = 256;

interface EditorialMapProps {
  center: [number, number];
  days: DaySchedule[];
  nearbyPois?: NearbyPoi[];
  isCoastal?: boolean;
  readOnly?: boolean;
  showDegradeToggle?: boolean;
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

function buildCurvedPath(
  pts: Array<{ x: number; y: number }>,
): string {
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

/** 根据中心点和缩放生成稳定的背景街道与水系装饰几何（随经纬度平移而自然移动）。 */
function generateEditorialBackdrop(
  center: [number, number],
  zoom: number,
  width: number,
  height: number,
  isCoastal: boolean,
) {
  const originWorld = lngLatToWorld(center[0], center[1], zoom);
  const toScreen = (lng: number, lat: number) => {
    const w = lngLatToWorld(lng, lat, zoom);
    return {
      x: width / 2 + (w.x - originWorld.x),
      y: height / 2 + (w.y - originWorld.y),
    };
  };

  // 生成若干固定经纬度的柔和地形与水系带（锚定在真实坐标附近，缩放平移同步跟随）
  const [baseLng, baseLat] = [
    Math.round(center[0] * 10) / 10,
    Math.round(center[1] * 10) / 10,
  ];

  const waterPts = isCoastal
    ? [
        [baseLng - 0.18, baseLat - 0.12],
        [baseLng - 0.04, baseLat - 0.035],
        [baseLng + 0.06, baseLat - 0.025],
        [baseLng + 0.18, baseLat - 0.09],
        [baseLng + 0.22, baseLat - 0.22],
        [baseLng - 0.22, baseLat - 0.22],
      ].map(([lng, lat]) => toScreen(lng, lat))
    : [];

  const parkPolygons = [
    [
      [baseLng - 0.035, baseLat + 0.015],
      [baseLng - 0.012, baseLat + 0.025],
      [baseLng - 0.008, baseLat + 0.006],
      [baseLng - 0.032, baseLat + 0.002],
    ],
    [
      [baseLng + 0.015, baseLat + 0.02],
      [baseLng + 0.042, baseLat + 0.03],
      [baseLng + 0.046, baseLat + 0.009],
      [baseLng + 0.018, baseLat + 0.004],
    ],
  ].map((poly) => poly.map(([lng, lat]) => toScreen(lng, lat)));

  const roads: Array<Array<{ x: number; y: number }>> = [];
  for (let i = -3; i <= 3; i++) {
    roads.push([
      toScreen(baseLng - 0.15, baseLat + i * 0.018),
      toScreen(baseLng, baseLat + i * 0.018 + (i % 2 === 0 ? 0.004 : -0.003)),
      toScreen(baseLng + 0.15, baseLat + i * 0.018),
    ]);
    roads.push([
      toScreen(baseLng + i * 0.022, baseLat - 0.12),
      toScreen(baseLng + i * 0.022 + (i % 2 === 0 ? 0.005 : -0.004), baseLat),
      toScreen(baseLng + i * 0.022, baseLat + 0.12),
    ]);
  }

  return { waterPts, parkPolygons, roads };
}

function EditorialMapInner({
  center,
  days,
  nearbyPois = [],
  isCoastal = true,
  readOnly = false,
  showDegradeToggle = true,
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

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 720, height: 600 });
  const [viewport, setViewport] = useState<ViewportState>({
    center,
    zoom: 12.6,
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
    startCenter: center,
    moved: false,
  });
  const [failedTiles, setFailedTiles] = useState<Record<string, true>>({});

  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);

  // 监测容器尺寸以保持精准经纬度投影
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const animateViewportTo = useCallback(
    (targetCenter: [number, number], targetZoom: number, durationMs = 540) => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
      const clampedZoom = Math.max(8.5, Math.min(16, targetZoom));
      if (prefersReducedMotion()) {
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

  // 初始化或切换目的地时自动 fitBounds
  const allCoords = useMemo(
    () =>
      days.flatMap((d) => d.items.map((i) => i.coordinates)),
    [days],
  );

  useEffect(() => {
    const activeDay = days.find((d) => d.dayIndex === activeDayIndex);
    const pts =
      activeDay && activeDay.items.length > 0
        ? activeDay.items.map((i) => i.coordinates)
        : allCoords.length > 0
          ? allCoords
          : [center];
    const fitted = computeFitBounds(pts, size.width, size.height, 118);
    const rafId = requestAnimationFrame(() => {
      animateViewportTo(fitted.center, fitted.zoom, 520);
    });
    return () => cancelAnimationFrame(rafId);
    // 仅在天数切换或初始居中时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDayIndex, center[0], center[1]]);

  // 响应 Store 触发的 flyTo 请求
  useEffect(() => {
    if (!flyToRequest) return;
    const rafId = requestAnimationFrame(() => {
      animateViewportTo(
        flyToRequest.coords,
        flyToRequest.zoom ?? Math.max(viewportRef.current.zoom, 13.4),
        480,
      );
    });
    return () => cancelAnimationFrame(rafId);
  }, [flyToRequest, animateViewportTo]);

  // 响应 Store 触发的 fitBounds 请求
  useEffect(() => {
    if (!fitBoundsRequest || fitBoundsRequest.points.length === 0) return;
    const fitted = computeFitBounds(
      fitBoundsRequest.points,
      size.width,
      size.height,
      118,
    );
    const rafId = requestAnimationFrame(() => {
      animateViewportTo(fitted.center, fitted.zoom, 540);
    });
    return () => cancelAnimationFrame(rafId);
  }, [fitBoundsRequest, size.width, size.height, animateViewportTo]);

  useEffect(() => {
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  const projectPoint = useCallback(
    (coords: [number, number]) => {
      const originWorld = lngLatToWorld(
        viewport.center[0],
        viewport.center[1],
        viewport.zoom,
      );
      const ptWorld = lngLatToWorld(coords[0], coords[1], viewport.zoom);
      return {
        x: size.width / 2 + (ptWorld.x - originWorld.x),
        y: size.height / 2 + (ptWorld.y - originWorld.y),
      };
    },
    [viewport.center, viewport.zoom, size.width, size.height],
  );

  const handleRecenter = useCallback(() => {
    const activeDay = days.find((d) => d.dayIndex === activeDayIndex);
    const pts =
      activeDay && activeDay.items.length > 0
        ? activeDay.items.map((i) => i.coordinates)
        : allCoords;
    const fitted = computeFitBounds(
      pts.length ? pts : [center],
      size.width,
      size.height,
      118,
    );
    animateViewportTo(fitted.center, fitted.zoom, 480);
  }, [days, activeDayIndex, allCoords, center, size.width, size.height, animateViewportTo]);

  // 鼠标拖拽平移
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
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
    if (!dragRef.current.active) return;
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
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.35 : 0.35;
    setViewport((prev) => ({
      ...prev,
      zoom: Math.max(8.5, Math.min(16, prev.zoom + delta)),
    }));
  };

  const backdrop = useMemo(
    () =>
      generateEditorialBackdrop(
        viewport.center,
        viewport.zoom,
        size.width,
        size.height,
        isCoastal,
      ),
    [viewport.center, viewport.zoom, size.width, size.height, isCoastal],
  );

  // 栅格瓦片网格计算（当图层切换为 tiles 时叠加）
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
    const order: MapLayerMode[] = ["editorial", "tiles", "minimal"];
    const next = order[(order.indexOf(mapLayer) + 1) % order.length];
    tripCanvasActions.setMapLayer(next);
  };

  const layerLabel: Record<MapLayerMode, string> = {
    editorial: "杂志地形",
    tiles: "实景底图",
    minimal: "极简线稿",
  };

  return (
    <div
      ref={containerRef}
      className={`editorial-map-stage ${mapPitch3D ? "is-3d" : ""} ${className}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onWheel={handleWheel}
      role="region"
      aria-label="目的地空间交互地图"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "+" || e.key === "=") {
          setViewport((v) => ({ ...v, zoom: Math.min(16, v.zoom + 0.5) }));
        } else if (e.key === "-") {
          setViewport((v) => ({ ...v, zoom: Math.max(8.5, v.zoom - 0.5) }));
        }
      }}
    >
      {/* 2.5D 透视平面容器 */}
      <div className="editorial-map-plane">
        {/* 在线实景瓦片层（可选，失败自动保留杂志矢量底图） */}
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
                  opacity: 0.88,
                }}
              />
            ))}
          </div>
        )}

        {/* 美学底图与矢量路线 SVG 层 */}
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
            <linearGradient id="coastal-water-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--map-water)" />
              <stop offset="100%" stopColor="var(--map-water-deep)" />
            </linearGradient>
          </defs>

          {/* 1. 底图陆地 */}
          {mapLayer !== "tiles" && (
            <rect
              width={size.width}
              height={size.height}
              fill="var(--map-land)"
            />
          )}

          {/* 2. 经纬网格 */}
          {mapLayer !== "tiles" && (
            <rect
              width={size.width}
              height={size.height}
              fill="url(#editorial-grid)"
            />
          )}

          {/* 3. 杂志风海域/公园与路网 */}
          {mapLayer === "editorial" && (
            <g>
              {backdrop.waterPts.length > 0 && (
                <polygon
                  points={backdrop.waterPts
                    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                    .join(" ")}
                  fill="url(#coastal-water-grad)"
                />
              )}
              {backdrop.parkPolygons.map((poly, idx) => (
                <polygon
                  key={`park-${idx}`}
                  points={poly
                    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                    .join(" ")}
                  fill="var(--map-park)"
                  opacity="0.85"
                />
              ))}
              {backdrop.roads.map((road, idx) => (
                <path
                  key={`road-${idx}`}
                  d={buildCurvedPath(road)}
                  fill="none"
                  stroke={idx % 3 === 0 ? "var(--map-road-major)" : "var(--map-road)"}
                  strokeWidth={idx % 3 === 0 ? 1.8 : 1}
                />
              ))}
            </g>
          )}

          {/* 4. 行程路线连线：非当前日低透明度灰线，当前日高亮主题色 */}
          {days.map((day) => {
            const isActive = day.dayIndex === activeDayIndex;
            if (isActive || day.items.length < 2) return null;
            const pts = day.items.map((item) => projectPoint(item.coordinates));
            return (
              <path
                key={`route-inactive-${day.dayIndex}`}
                d={buildCurvedPath(pts)}
                fill="none"
                stroke="var(--ink-muted)"
                strokeOpacity={0.28}
                strokeWidth={2}
                strokeDasharray="5 5"
              />
            );
          })}

          {days
            .filter((day) => day.dayIndex === activeDayIndex && day.items.length >= 2)
            .map((day) => {
              const pts = day.items.map((item) => projectPoint(item.coordinates));
              const d = buildCurvedPath(pts);
              return (
                <g key={`route-active-${day.dayIndex}`}>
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
                </g>
              );
            })}
        </svg>

        {/* 5. 周边推荐 POI 虚线圆点 Marker */}
        {!readOnly &&
          nearbyPois.map((poi) => {
            const pt = projectPoint(poi.coordinates);
            const isSelected = selectedNearbyPoiId === poi.id;
            return (
              <button
                key={poi.id}
                type="button"
                data-map-interactive="true"
                className={`map-nearby-marker ${isSelected ? "is-selected" : ""}`}
                style={{
                  transform: `translate3d(${pt.x}px, ${pt.y}px, 0)`,
                  zIndex: isSelected ? 28 : 19,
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

        {/* 6. 行程景点缩略图气泡 Marker */}
        {days.map((day) => {
          const isActiveDay = day.dayIndex === activeDayIndex;
          return day.items.map((item, idx) => {
            const pt = projectPoint(item.coordinates);
            const isHovered = hoveredItemId === item.id;
            const isSelected = selectedItemId === item.id;
            const emphasized = isHovered || isSelected;
            const showBubble =
              emphasized ||
              (isActiveDay && (idx === 0 || idx === day.items.length - 1));

            return (
              <button
                key={item.id}
                type="button"
                data-map-interactive="true"
                className={`map-poi-marker ${isActiveDay ? "is-active-day" : "is-muted-day"} ${emphasized ? "is-emphasized" : ""} ${item.isBranch ? "is-branch" : ""}`}
                style={{
                  transform: `translate3d(${pt.x}px, ${pt.y}px, 0)`,
                  zIndex: emphasized ? 25 : isActiveDay ? 12 + idx : 4,
                }}
                onMouseEnter={() => tripCanvasActions.setHoveredItem(item.id)}
                onMouseLeave={() => tripCanvasActions.setHoveredItem(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!isActiveDay) {
                    tripCanvasActions.setActiveDay(day.dayIndex);
                  }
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
                  <span className="map-poi-bubble">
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
          });
        })}
      </div>

      {/* 左上角精简地理图例 */}
      <div className="map-top-legend glass-panel" aria-hidden="true">
        <span className="legend-dot active" />
        <span>Day {activeDayIndex} 路线</span>
        {!readOnly && nearbyPois.length > 0 && (
          <>
            <span className="legend-sep" />
            <span className="legend-dot nearby" />
            <span>周边宝藏</span>
          </>
        )}
      </div>

      {/* 右下角毛玻璃悬浮地图控件 */}
      <div className="map-controls-stack" data-map-interactive="true">
        <button
          type="button"
          className="glass-pill-btn"
          onClick={cycleLayer}
          title="切换地图图层样式"
        >
          <IconLayers size={15} />
          <span>{layerLabel[mapLayer]}</span>
        </button>
        <button
          type="button"
          className={`glass-pill-btn ${mapPitch3D ? "is-active" : ""}`}
          onClick={() => tripCanvasActions.togglePitch3D()}
          title="切换 2.5D 透视视角"
        >
          <IconCompass size={15} />
          <span>{mapPitch3D ? "2.5D" : "2D"}</span>
        </button>
        <button
          type="button"
          className="glass-icon-btn"
          onClick={handleRecenter}
          aria-label="居中显示全部行程点位"
          title="居中全部点位"
        >
          <IconMaximize size={15} />
        </button>
        <div className="glass-zoom-group" role="group" aria-label="地图缩放">
          <button
            type="button"
            className="glass-icon-btn"
            onClick={() =>
              setViewport((v) => ({ ...v, zoom: Math.min(16, v.zoom + 0.7) }))
            }
            aria-label="放大地图"
          >
            +
          </button>
          <button
            type="button"
            className="glass-icon-btn"
            onClick={() =>
              setViewport((v) => ({ ...v, zoom: Math.max(8.5, v.zoom - 0.7) }))
            }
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
            title="切换为单栏居中杂志阅读视图"
          >
            <IconList size={15} />
            <span>杂志视图</span>
          </button>
        )}
      </div>
    </div>
  );
}

export const EditorialMap = memo(EditorialMapInner);
