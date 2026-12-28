import { haversineKm } from "@/lib/geo-utils";
import type { TransitMode } from "@/types/editorial-trip";

function lerpPoint(
  a: [number, number],
  b: [number, number],
  t: number,
): [number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function quadBezierPoint(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  t: number,
): [number, number] {
  const mt = 1 - t;
  return [
    mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
    mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1],
  ];
}

/**
 * 对折线拐角做受控圆角（二次贝塞尔倒角），保留精确首尾点并避免过弯失真。
 */
export function smoothRoadPolyline(
  coords: [number, number][],
  maxFilletKm = 0.035,
): [number, number][] {
  if (coords.length < 3) return coords;

  const out: [number, number][] = [coords[0]];
  for (let i = 1; i < coords.length - 1; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const c = coords[i + 1];

    const dAB = haversineKm(a, b);
    const dBC = haversineKm(b, c);
    if (dAB < 0.005 || dBC < 0.005) {
      out.push(b);
      continue;
    }

    const latScale = Math.cos((b[1] * Math.PI) / 180);
    const v1x = (b[0] - a[0]) * latScale;
    const v1y = b[1] - a[1];
    const v2x = (c[0] - b[0]) * latScale;
    const v2y = c[1] - b[1];
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 1e-7 || len2 < 1e-7) {
      out.push(b);
      continue;
    }

    const cosAngle = (v1x * v2x + v1y * v2y) / (len1 * len2);
    if (cosAngle > 0.985) {
      out.push(b);
      continue;
    }

    const radiusKm = Math.min(maxFilletKm, dAB * 0.35, dBC * 0.35);
    const p1 = lerpPoint(b, a, radiusKm / dAB);
    const p2 = lerpPoint(b, c, radiusKm / dBC);

    out.push(p1);
    out.push(quadBezierPoint(p1, b, p2, 0.25));
    out.push(quadBezierPoint(p1, b, p2, 0.5));
    out.push(quadBezierPoint(p1, b, p2, 0.75));
    out.push(p2);
  }

  out.push(coords[coords.length - 1]);
  return out;
}

export function polylineTotalKm(coords: [number, number][]): number {
  let total = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    total += haversineKm(coords[i], coords[i + 1]);
  }
  return total;
}

/**
 * 按总长度比例在折线上采样点位与屏幕方向角（0°=正东/右，-90°=正北/上，90°=正南/下）。
 */
export function samplePointAlongPolyline(
  coords: [number, number][],
  fraction: number,
): { point: [number, number]; angleDeg: number } | null {
  if (coords.length < 2) return null;

  const clamped = Math.max(0, Math.min(1, fraction));
  const segLengths: number[] = [];
  let total = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const len = haversineKm(coords[i], coords[i + 1]);
    segLengths.push(len);
    total += len;
  }

  if (total <= 1e-6) {
    return null;
  }

  const targetDist = total * clamped;
  let walked = 0;
  let segIdx = segLengths.length - 1;
  let localT = 1;

  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (walked + len >= targetDist || i === segLengths.length - 1) {
      segIdx = i;
      localT = len > 1e-9 ? Math.max(0, Math.min(1, (targetDist - walked) / len)) : 0;
      break;
    }
    walked += len;
  }

  const p1 = coords[segIdx];
  const p2 = coords[segIdx + 1];
  const point = lerpPoint(p1, p2, localT);
  const latScale = Math.cos(((p1[1] + p2[1]) / 2) * (Math.PI / 180));
  const dx = (p2[0] - p1[0]) * latScale;
  const dy = -(p2[1] - p1[1]);
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

  return { point, angleDeg };
}

export type LabelPlacement = "top" | "bottom" | "left" | "right";

export interface ConnectedRouteLeg {
  mainPath: [number, number][];
  startConnector: [[number, number], [number, number]] | null;
  endConnector: [[number, number], [number, number]] | null;
}

const DUPLICATE_POINT_THRESHOLD_KM = 0.0005;

function dedupeConsecutivePoints(
  coords: [number, number][],
  thresholdKm = DUPLICATE_POINT_THRESHOLD_KM,
): [number, number][] {
  const out: [number, number][] = [];
  for (const pt of coords) {
    const prev = out[out.length - 1];
    if (!prev || haversineKm(prev, pt) >= thresholdKm) {
      out.push(pt);
    }
  }
  return out;
}

/**
 * 将路网折线与真实站点圆心无缝衔接：
 * - 距路网端点 <= snapThresholdKm（默认 40m）直接吸附入主路径，消除缩放缝隙；
 * - 位于 (snapThresholdKm, maxConnectorKm]（默认 40m~3km）输出末段虚线接驳，避免粗实线穿楼。
 */
export function buildConnectedRouteLeg(
  fromBd: [number, number],
  toBd: [number, number],
  rawPolyline: [number, number][],
  options?: {
    snapThresholdKm?: number;
    maxConnectorKm?: number;
  },
): ConnectedRouteLeg {
  const snapThresholdKm = options?.snapThresholdKm ?? 0.04;
  const maxConnectorKm = options?.maxConnectorKm ?? 3.0;

  const cleaned = dedupeConsecutivePoints(rawPolyline);
  if (cleaned.length < 2) {
    return {
      mainPath: [fromBd, toBd],
      startConnector: null,
      endConnector: null,
    };
  }

  const mainPath: [number, number][] = [...cleaned];
  let startConnector: [[number, number], [number, number]] | null = null;
  let endConnector: [[number, number], [number, number]] | null = null;

  const startGapKm = haversineKm(fromBd, mainPath[0]);
  if (startGapKm <= snapThresholdKm) {
    if (startGapKm > DUPLICATE_POINT_THRESHOLD_KM) {
      mainPath.unshift(fromBd);
    } else {
      mainPath[0] = fromBd;
    }
  } else if (startGapKm <= maxConnectorKm) {
    startConnector = [fromBd, mainPath[0]];
  }

  const endIdx = mainPath.length - 1;
  const endGapKm = haversineKm(mainPath[endIdx], toBd);
  if (endGapKm <= snapThresholdKm) {
    if (endGapKm > DUPLICATE_POINT_THRESHOLD_KM) {
      mainPath.push(toBd);
    } else {
      mainPath[endIdx] = toBd;
    }
  } else if (endGapKm <= maxConnectorKm) {
    endConnector = [mainPath[endIdx], toBd];
  }

  return { mainPath, startConnector, endConnector };
}

/**
 * 基于屏幕空间方位向量，计算站点气泡最不遮挡关联路线（入边/出边）的停靠方向。
 */
export function computeOptimalLabelPlacement(
  stationCoord: [number, number],
  adjacentCoords: [number, number][],
): LabelPlacement {
  const latScale = Math.cos((stationCoord[1] * Math.PI) / 180);
  const dirs: Array<[number, number]> = [];

  for (const adj of adjacentCoords) {
    const dx = (adj[0] - stationCoord[0]) * latScale;
    const dy = -(adj[1] - stationCoord[1]);
    const len = Math.hypot(dx, dy);
    if (len < 1e-7) continue;
    dirs.push([dx / len, dy / len]);
  }

  if (dirs.length === 0) {
    return "bottom";
  }

  const candidates: Array<{
    placement: LabelPlacement;
    vx: number;
    vy: number;
    tieBias: number;
  }> = [
    { placement: "top", vx: 0, vy: -1, tieBias: 0.02 },
    { placement: "bottom", vx: 0, vy: 1, tieBias: 0.02 },
    { placement: "right", vx: 1, vy: 0, tieBias: 0 },
    { placement: "left", vx: -1, vy: 0, tieBias: 0 },
  ];

  let bestPlacement: LabelPlacement = "top";
  let bestScore = -Infinity;

  for (const cand of candidates) {
    // 最大化与所有关联路线方向之间的最小夹角（即最小化最大余弦相似度）
    let maxCos = -1;
    for (const [dx, dy] of dirs) {
      const cos = cand.vx * dx + cand.vy * dy;
      if (cos > maxCos) maxCos = cos;
    }
    const score = -maxCos + cand.tieBias;
    if (score > bestScore) {
      bestScore = score;
      bestPlacement = cand.placement;
    }
  }

  return bestPlacement;
}

/**
 * 按折线总长度比例截取 [startFraction, endFraction] 的连续子折线（含精确插值端点），
 * 供动态流光彗星沿真实道路弯道贴合绘制。
 */
export function sampleSubPolyline(
  coords: [number, number][],
  startFraction: number,
  endFraction: number,
): [number, number][] {
  if (coords.length < 2) return [];

  const start = Math.max(0, Math.min(1, startFraction));
  const end = Math.max(0, Math.min(1, endFraction));
  if (end <= start) return [];

  const cumDist: number[] = [0];
  let total = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    total += haversineKm(coords[i], coords[i + 1]);
    cumDist.push(total);
  }
  if (total <= 1e-6) return [];

  const startDist = total * start;
  const endDist = total * end;

  const interpolateAt = (target: number): [number, number] => {
    for (let i = 0; i < coords.length - 1; i++) {
      const d0 = cumDist[i];
      const d1 = cumDist[i + 1];
      if (target <= d1 || i === coords.length - 2) {
        const segLen = d1 - d0;
        const t = segLen > 1e-9 ? Math.max(0, Math.min(1, (target - d0) / segLen)) : 0;
        return lerpPoint(coords[i], coords[i + 1], t);
      }
    }
    return coords[coords.length - 1];
  };

  const out: [number, number][] = [interpolateAt(startDist)];
  for (let i = 1; i < coords.length - 1; i++) {
    if (cumDist[i] > startDist + 1e-9 && cumDist[i] < endDist - 1e-9) {
      out.push(coords[i]);
    }
  }
  out.push(interpolateAt(endDist));
  return out;
}

export function formatLegBadgeText(params: {
  transitMode: TransitMode;
  durationMinutes?: number;
  distanceMeters?: number;
  shortLabels: Record<TransitMode, string>;
}): string {
  const label = params.shortLabels[params.transitMode];
  if (params.durationMinutes && params.durationMinutes > 0) {
    const base = `${label} ${Math.round(params.durationMinutes)}分`;
    if (params.distanceMeters && params.distanceMeters >= 1000) {
      return `${base} · ${(params.distanceMeters / 1000).toFixed(1)}km`;
    }
    return base;
  }
  return label;
}

const METERS_PER_DEGREE_LAT = 111320;

interface PolylineMeta {
  coords: [number, number][];
  cumDistKm: number[];
  totalKm: number;
  tangents: Array<[number, number]>;
  bbox: {
    minLng: number;
    maxLng: number;
    minLat: number;
    maxLat: number;
  };
}

/**
 * 将同走廊平行/往返重叠的多条折线（如往返同一座跨江大桥）沿各自法向平稳错开，
 * 并锁定首尾站点坐标不变，避免十字路口（夹角近 90°）被错误扭曲。
 */
export function separateOverlappingPolylines(
  polylines: Array<[number, number][]>,
  options?: {
    proximityKm?: number;
    offsetMeters?: number;
    endpointTaperKm?: number;
  },
): Array<[number, number][]> {
  if (polylines.length < 2) {
    return polylines.map((poly) => poly.map((pt) => [pt[0], pt[1]]));
  }

  const proximityKm = options?.proximityKm ?? 0.032;
  const offsetMeters = options?.offsetMeters ?? 14;
  const endpointTaperKm = options?.endpointTaperKm ?? 0.045;

  const metas: PolylineMeta[] = polylines.map((coords) => {
    const cumDistKm: number[] = [0];
    let totalKm = 0;
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;

    for (let i = 0; i < coords.length; i++) {
      const [lng, lat] = coords[i];
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (i > 0) {
        totalKm += haversineKm(coords[i - 1], coords[i]);
        cumDistKm.push(totalKm);
      }
    }

    const latAvg =
      Number.isFinite(minLat) && Number.isFinite(maxLat)
        ? (minLat + maxLat) / 2
        : 30;
    const latScale = Math.max(0.1, Math.cos((latAvg * Math.PI) / 180));
    const padLat = proximityKm / 111.32;
    const padLng = padLat / latScale;

    const tangents: Array<[number, number]> = coords.map((_, k) => {
      if (coords.length < 2) return [1, 0];
      const prev = coords[Math.max(0, k - 1)];
      const next = coords[Math.min(coords.length - 1, k + 1)];
      const dx = (next[0] - prev[0]) * latScale * METERS_PER_DEGREE_LAT;
      const dy = (next[1] - prev[1]) * METERS_PER_DEGREE_LAT;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) return [1, 0];
      return [dx / len, dy / len];
    });

    return {
      coords,
      cumDistKm,
      totalKm,
      tangents,
      bbox: {
        minLng: minLng - padLng,
        maxLng: maxLng + padLng,
        minLat: minLat - padLat,
        maxLat: maxLat + padLat,
      },
    };
  });

  const result: Array<[number, number][]> = [];

  for (let i = 0; i < metas.length; i++) {
    const meta = metas[i];
    const len = meta.coords.length;
    if (len < 3) {
      result.push(meta.coords.map((pt) => [pt[0], pt[1]]));
      continue;
    }

    let offsets: Array<[number, number]> = meta.coords.map(() => [0, 0]);

    for (let k = 1; k < len - 1; k++) {
      const pt = meta.coords[k];
      const dFromStart = meta.cumDistKm[k];
      const dToEnd = meta.totalKm - dFromStart;
      const endTaper =
        endpointTaperKm > 0
          ? Math.max(0, Math.min(1, Math.min(dFromStart, dToEnd) / endpointTaperKm))
          : 1;
      if (endTaper <= 0) continue;

      const [tix, tiy] = meta.tangents[k];
      let bestDistKm = Infinity;
      let bestOtherIdx = -1;
      let bestDot = 0;

      for (let j = 0; j < metas.length; j++) {
        if (j === i) continue;
        const other = metas[j];
        if (other.coords.length < 2) continue;
        if (
          pt[0] < other.bbox.minLng ||
          pt[0] > other.bbox.maxLng ||
          pt[1] < other.bbox.minLat ||
          pt[1] > other.bbox.maxLat
        ) {
          continue;
        }

        for (let m = 0; m < other.coords.length; m++) {
          const distKm = haversineKm(pt, other.coords[m]);
          if (distKm > proximityKm || distKm >= bestDistKm) continue;
          const [tjx, tjy] = other.tangents[m];
          const dot = tix * tjx + tiy * tjy;
          if (Math.abs(dot) > 0.65) {
            bestDistKm = distKm;
            bestOtherIdx = j;
            bestDot = dot;
          }
        }
      }

      if (bestOtherIdx !== -1) {
        // 右手系法向量：前进方向的右侧
        const nx = tiy;
        const ny = -tix;
        // 反向往返各自靠右；同向并行则按索引分居左右
        const sign = bestDot < 0 ? 1 : i < bestOtherIdx ? -1 : 1;
        offsets[k] = [
          nx * sign * offsetMeters * endTaper,
          ny * sign * offsetMeters * endTaper,
        ];
      }
    }

    // 两次 [0.25, 0.5, 0.25] 移动平均平滑偏移向量，锁定首尾为 (0, 0)
    for (let pass = 0; pass < 2; pass++) {
      const next: Array<[number, number]> = offsets.map((v) => [v[0], v[1]]);
      next[0] = [0, 0];
      next[len - 1] = [0, 0];
      for (let k = 1; k < len - 1; k++) {
        next[k] = [
          0.25 * offsets[k - 1][0] +
            0.5 * offsets[k][0] +
            0.25 * offsets[k + 1][0],
          0.25 * offsets[k - 1][1] +
            0.5 * offsets[k][1] +
            0.25 * offsets[k + 1][1],
        ];
      }
      offsets = next;
    }

    const shifted: [number, number][] = meta.coords.map((pt, k) => {
      const [ox, oy] = offsets[k];
      if (ox === 0 && oy === 0) return [pt[0], pt[1]];
      const latScale = Math.max(0.1, Math.cos((pt[1] * Math.PI) / 180));
      const dlng = ox / (latScale * METERS_PER_DEGREE_LAT);
      const dlat = oy / METERS_PER_DEGREE_LAT;
      return [pt[0] + dlng, pt[1] + dlat];
    });
    result.push(shifted);
  }

  return result;
}
