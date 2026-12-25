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
