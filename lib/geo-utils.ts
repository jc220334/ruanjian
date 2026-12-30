import type { CoordSystem, ItineraryItem, TransitMode } from "@/types/editorial-trip";

const EARTH_RADIUS_KM = 6371;
const TILE_SIZE = 256;
const X_PI = (Math.PI * 3000.0) / 180.0;

/** 将国测局 GCJ-02 坐标转换为百度 BD-09 坐标 [lng, lat]。 */
export function gcj02ToBd09(lng: number, lat: number): [number, number] {
  const z = Math.hypot(lng, lat) + 0.00002 * Math.sin(lat * X_PI);
  const theta = Math.atan2(lat, lng) + 0.000003 * Math.cos(lng * X_PI);
  return [
    Number((z * Math.cos(theta) + 0.0065).toFixed(6)),
    Number((z * Math.sin(theta) + 0.006).toFixed(6)),
  ];
}

/** 将百度 BD-09 坐标转换为国测局 GCJ-02 坐标 [lng, lat]。 */
export function bd09ToGcj02(lng: number, lat: number): [number, number] {
  const x = lng - 0.0065;
  const y = lat - 0.006;
  const z = Math.hypot(x, y) - 0.00002 * Math.sin(y * X_PI);
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * X_PI);
  return [
    Number((z * Math.cos(theta)).toFixed(6)),
    Number((z * Math.sin(theta)).toFixed(6)),
  ];
}

/** 按坐标类型统一规范化为百度 BD-09 坐标（未标记默认为 GCJ-02）。 */
export function toBd09Coords(
  coords: [number, number],
  coordSystem?: CoordSystem,
): [number, number] {
  if (coordSystem === "bd09") return coords;
  return gcj02ToBd09(coords[0], coords[1]);
}

/** 按坐标类型统一规范化为 GCJ-02 坐标（用于非百度 SVG/瓦片回退层）。 */
export function toGcj02Coords(
  coords: [number, number],
  coordSystem?: CoordSystem,
): [number, number] {
  if (coordSystem === "bd09") return bd09ToGcj02(coords[0], coords[1]);
  return coords;
}

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** 计算两个 [lng, lat] 坐标点之间的球面距离（公里）。 */
export function haversineKm(
  a: [number, number],
  b: [number, number],
): number {
  const [lng1, lat1] = a;
  const [lng2, lat2] = b;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 将经纬度转换为指定 zoom 下的 Web Mercator 世界像素坐标。 */
export function lngLatToWorld(
  lng: number,
  lat: number,
  zoom: number,
): { x: number; y: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const x = ((lng + 180) / 360) * scale;
  const sinLat = Math.sin(toRadians(clampedLat));
  const y =
    (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/** 将 Web Mercator 世界像素坐标逆投影为 [lng, lat]。 */
export function worldToLngLat(
  x: number,
  y: number,
  zoom: number,
): [number, number] {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return [lng, lat];
}

export type FitBoundsPadding =
  | number
  | { top: number; right: number; bottom: number; left: number };

/**
 * Baidu Maps (BD09MC) defines Resolution = 2^(18 - z) meters/pixel, while
 * standard Web Mercator defines (2πR / 256) / 2^z ≈ 156543.033928 / 2^z.
 * Adding this offset converts a Web Mercator zoom to the equivalent Baidu zoom.
 */
export const BAIDU_ZOOM_OFFSET = Math.log2(
  262144 / ((2 * Math.PI * 6378137) / TILE_SIZE),
);

function normalizePadding(padding: FitBoundsPadding): {
  top: number;
  right: number;
  bottom: number;
  left: number;
} {
  return typeof padding === "number"
    ? { top: padding, right: padding, bottom: padding, left: padding }
    : { ...padding };
}

function isValidCoord(pt: [number, number]): boolean {
  return (
    Number.isFinite(pt[0]) &&
    Number.isFinite(pt[1]) &&
    !(Math.abs(pt[0]) < 1e-6 && Math.abs(pt[1]) < 1e-6)
  );
}

/**
 * Compute optimal Baidu (BD-09) viewport center and zoom purely from math,
 * avoiding asynchronous BMapGL camera mutations during calculation.
 */
export function computeBaiduFitViewport(
  bdPoints: [number, number][],
  viewportWidth: number,
  viewportHeight: number,
  padding: FitBoundsPadding = 64,
  options?: {
    fallbackCenter?: [number, number];
    minZoom?: number;
    maxZoom?: number;
    singlePointZoom?: number;
  },
): { center: [number, number]; zoom: number } {
  const fallbackCenter = options?.fallbackCenter ?? [120.3265, 36.066];
  const minZoom = options?.minZoom ?? 7;
  const maxZoom = options?.maxZoom ?? 16.5;
  const singlePointZoom = Math.max(
    minZoom,
    Math.min(maxZoom, options?.singlePointZoom ?? 15),
  );

  const valid = bdPoints.filter(isValidCoord);
  if (valid.length === 0) {
    return { center: fallbackCenter, zoom: Math.max(minZoom, Math.min(maxZoom, 13)) };
  }
  if (valid.length === 1) {
    return { center: valid[0], zoom: singlePointZoom };
  }

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of valid) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  const bboxCenter: [number, number] = [
    (minLng + maxLng) / 2,
    (minLat + maxLat) / 2,
  ];
  if (haversineKm([minLng, minLat], [maxLng, maxLat]) < 0.03) {
    return { center: bboxCenter, zoom: singlePointZoom };
  }

  const safeW = Math.max(240, viewportWidth);
  const safeH = Math.max(200, viewportHeight);
  const pad = normalizePadding(padding);

  const maxPadX = safeW * 0.45;
  if (pad.left + pad.right > maxPadX && pad.left + pad.right > 0) {
    const scaleX = maxPadX / (pad.left + pad.right);
    pad.left *= scaleX;
    pad.right *= scaleX;
  }
  const maxPadY = safeH * 0.45;
  if (pad.top + pad.bottom > maxPadY && pad.top + pad.bottom > 0) {
    const scaleY = maxPadY / (pad.top + pad.bottom);
    pad.top *= scaleY;
    pad.bottom *= scaleY;
  }

  const usableW = Math.max(120, safeW - pad.left - pad.right);
  const usableH = Math.max(100, safeH - pad.top - pad.bottom);

  const pMin = lngLatToWorld(minLng, maxLat, 0);
  const pMax = lngLatToWorld(maxLng, minLat, 0);
  const dx = Math.max(0.0001, Math.abs(pMax.x - pMin.x));
  const dy = Math.max(0.0001, Math.abs(pMax.y - pMin.y));

  const webZoom = Math.min(Math.log2(usableW / dx), Math.log2(usableH / dy));
  const rawBaiduZoom = webZoom + BAIDU_ZOOM_OFFSET - 0.15;
  const zoom = Number(
    Math.max(minZoom, Math.min(maxZoom, rawBaiduZoom)).toFixed(2),
  );

  const effectiveWebZoom = zoom - BAIDU_ZOOM_OFFSET;
  const centerWorld = lngLatToWorld(
    bboxCenter[0],
    bboxCenter[1],
    effectiveWebZoom,
  );
  const offsetX = (pad.right - pad.left) / 2;
  const offsetY = (pad.bottom - pad.top) / 2;
  const center = worldToLngLat(
    centerWorld.x + offsetX,
    centerWorld.y + offsetY,
    effectiveWebZoom,
  );

  return { center, zoom };
}

/**
 * Project a BD-09 coordinate to screen pixels relative to a Baidu viewport.
 */
export function projectBaiduPointToPixel(
  bdPoint: [number, number],
  center: [number, number],
  zoom: number,
  viewportWidth: number,
  viewportHeight: number,
): { x: number; y: number } {
  const effectiveWebZoom = zoom - BAIDU_ZOOM_OFFSET;
  const centerWorld = lngLatToWorld(center[0], center[1], effectiveWebZoom);
  const ptWorld = lngLatToWorld(bdPoint[0], bdPoint[1], effectiveWebZoom);
  return {
    x: viewportWidth / 2 + (ptWorld.x - centerWorld.x),
    y: viewportHeight / 2 + (ptWorld.y - centerWorld.y),
  };
}

/**
 * Check whether every valid BD-09 point lies inside the padded Baidu viewport.
 */
export function areBaiduPointsWithinViewport(
  bdPoints: [number, number][],
  viewport: {
    center: [number, number];
    zoom: number;
    width: number;
    height: number;
  },
  marginPx = 24,
): boolean {
  const minX = marginPx;
  const maxX = viewport.width - marginPx;
  const minY = marginPx;
  const maxY = viewport.height - marginPx;
  for (const pt of bdPoints) {
    if (!isValidCoord(pt)) continue;
    const px = projectBaiduPointToPixel(
      pt,
      viewport.center,
      viewport.zoom,
      viewport.width,
      viewport.height,
    );
    if (px.x < minX || px.x > maxX || px.y < minY || px.y > maxY) {
      return false;
    }
  }
  return true;
}

/** 根据一组坐标计算适配视口的中心点与缩放等级，支持非对称安全边距。 */
export function computeFitBounds(
  points: [number, number][],
  viewportWidth: number,
  viewportHeight: number,
  padding: FitBoundsPadding = 72,
): { center: [number, number]; zoom: number } {
  if (points.length === 0) {
    return { center: [120.32, 36.06], zoom: 12 };
  }
  if (points.length === 1) {
    return { center: points[0], zoom: 13.6 };
  }

  const pad =
    typeof padding === "number"
      ? { top: padding, right: padding, bottom: padding, left: padding }
      : padding;

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of points) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  const usableW = Math.max(120, viewportWidth - pad.left - pad.right);
  const usableH = Math.max(120, viewportHeight - pad.top - pad.bottom);

  const pMin = lngLatToWorld(minLng, maxLat, 0);
  const pMax = lngLatToWorld(maxLng, minLat, 0);
  const dx = Math.max(0.0004, Math.abs(pMax.x - pMin.x));
  const dy = Math.max(0.0004, Math.abs(pMax.y - pMin.y));

  const zoomX = Math.log2(usableW / dx);
  const zoomY = Math.log2(usableH / dy);
  const zoom = Math.max(9.2, Math.min(15.2, Math.min(zoomX, zoomY) - 0.12));

  // 将几何中心向安全区中央偏移（避开右侧控件或底边栏）
  const bboxCenterLng = (minLng + maxLng) / 2;
  const bboxCenterLat = (minLat + maxLat) / 2;
  const centerWorld = lngLatToWorld(bboxCenterLng, bboxCenterLat, zoom);
  const offsetX = (pad.right - pad.left) / 2;
  const offsetY = (pad.bottom - pad.top) / 2;
  const center = worldToLngLat(
    centerWorld.x + offsetX,
    centerWorld.y + offsetY,
    zoom,
  );

  return { center, zoom };
}

/** 估算两点之间的合理通勤方式与分钟数。 */
export function estimateTransitBetween(
  a: [number, number],
  b: [number, number],
): { mode: TransitMode; durationMin: number; distanceKm: number } {
  const distanceKm = Number(haversineKm(a, b).toFixed(2));
  if (distanceKm <= 1.2) {
    return {
      mode: "walk",
      durationMin: Math.max(4, Math.round((distanceKm / 4.2) * 60)),
      distanceKm,
    };
  }
  if (distanceKm <= 4.5) {
    return {
      mode: "metro",
      durationMin: Math.max(10, Math.round(distanceKm * 4.5 + 6)),
      distanceKm,
    };
  }
  return {
    mode: "drive",
    durationMin: Math.max(12, Math.round(distanceKm * 2.4 + 5)),
    distanceKm,
  };
}

/** 拖拽或增删节点后，刷新当日所有相邻节点的通勤衔接（清除旧路网轨迹以便重新规划）。 */
export function recalculateDayTransits(items: ItineraryItem[]): ItineraryItem[] {
  return items.map((item, idx) => {
    const next = items[idx + 1];
    if (!next) {
      const rest = { ...item };
      delete rest.transitToNext;
      return rest;
    }
    const est = estimateTransitBetween(item.coordinates, next.coordinates);
    return {
      ...item,
      transitToNext: {
        mode: est.mode,
        durationMin: est.durationMin,
        distanceKm: est.distanceKm,
        routeSource: "estimated",
      },
    };
  });
}

export function totalRouteDistanceKm(items: ItineraryItem[]): number {
  let total = 0;
  for (let i = 0; i < items.length - 1; i++) {
    total += haversineKm(items[i].coordinates, items[i + 1].coordinates);
  }
  return Number(total.toFixed(2));
}

/** 计算顺路优化后的排序（固定首站或尝试全排列/最近邻 + 2-opt，保证最优性）。 */
export function optimizeDayOrder(items: ItineraryItem[]): ItineraryItem[] {
  if (items.length <= 2) {
    return recalculateDayTransits(items);
  }

  // 小规模景点直接尝试固定起点后的最近邻，并运行 2-opt
  const remaining = items.slice(1);
  const ordered: ItineraryItem[] = [items[0]];
  let current = items[0];

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const dist = haversineKm(current.coordinates, remaining[i].coordinates);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    ordered.push(picked);
    current = picked;
  }

  // 2-opt 局部改进（保留第 0 项为出发首站）
  let improved = true;
  while (improved && ordered.length >= 4) {
    improved = false;
    for (let i = 1; i < ordered.length - 2; i++) {
      for (let j = i + 1; j < ordered.length - 1; j++) {
        const before =
          haversineKm(ordered[i - 1].coordinates, ordered[i].coordinates) +
          haversineKm(ordered[j].coordinates, ordered[j + 1].coordinates);
        const after =
          haversineKm(ordered[i - 1].coordinates, ordered[j].coordinates) +
          haversineKm(ordered[i].coordinates, ordered[j + 1].coordinates);
        if (after + 0.05 < before) {
          const slice = ordered.slice(i, j + 1).reverse();
          ordered.splice(i, j - i + 1, ...slice);
          improved = true;
        }
      }
    }
  }

  return recalculateDayTransits(ordered);
}

export type DetourAnalysis = {
  isDetour: boolean;
  currentKm: number;
  optimalKm: number;
  savedKm: number;
  optimizedItems: ItineraryItem[];
};

/** 检测当日行程是否存在明显绕路（超过最优顺路 18% 且多出 >= 1.2 km）。 */
export function detectDayDetour(items: ItineraryItem[]): DetourAnalysis {
  const currentKm = totalRouteDistanceKm(items);
  if (items.length <= 2) {
    return {
      isDetour: false,
      currentKm,
      optimalKm: currentKm,
      savedKm: 0,
      optimizedItems: items,
    };
  }
  const optimizedItems = optimizeDayOrder(items);
  const optimalKm = totalRouteDistanceKm(optimizedItems);
  const savedKm = Number((currentKm - optimalKm).toFixed(2));
  const isDetour =
    savedKm >= 1.2 && currentKm > optimalKm * 1.18;
  return {
    isDetour,
    currentKm,
    optimalKm,
    savedKm,
    optimizedItems,
  };
}
