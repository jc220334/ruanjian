import { validateRideCapacityAllocation, type RideCapacityCarInput } from "./tool-guardrails";
import type { RideComparisonOptionType } from "../schemas";

export type RealityGuardViolation = {
  guard: "vehicle_capacity" | "spatiotemporal_buffer" | "venue_operating" | "weather_safety";
  severity: "blocking" | "warning" | "safety_critical";
  message: string;
  segmentId?: string;
};

export type RealityGuardResult = {
  passed: boolean;
  safetyPreempted: boolean;
  safetyBanner: string | null;
  violations: RealityGuardViolation[];
  reminders: string[];
};

const MONDAY_CLOSED_VENUE_REGEX = /(博物馆|美术馆|科技馆|纪念馆|图书馆|展览馆)/;
const POPULAR_RESERVATION_REGEX = /(博物馆|美术馆|兵马俑|故宫|长城|颐和园|鼓浪屿|龙门石窟|栈桥)/;
const OUTDOOR_VENUE_REGEX = /(栈桥|八大关|小鱼山|公园|海边|沙滩|长城|西湖|步道|徒步|山|古镇|广场|夜市)/;

function haversineKmLocal(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLng = (b[0] - a[0]) * rad;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * sinLng * sinLng;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function getChinaDayOfWeek(iso: string): number {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return -1;
  // Convert to UTC+8
  return new Date(ms + 8 * 60 * 60 * 1000).getUTCDay();
}

export const RAIL_BOARDING_BUFFER_MINUTES = 40;
export const FLIGHT_BOARDING_BUFFER_MINUTES = 90;
export const ADVANCE_RESERVATION_HOURS = 72;

/**
 * Unified Symbolic Reality Guard enforcing 4 deterministic physical & compliance checks
 * across both pre-trip (`v1`) and live-repair (`v2`) plans:
 * 1) Universal vehicle capacity (N_seg <= seats - 1; 5-seat <= 4, 7-seat <= 6);
 * 2) Spatiotemporal reachability & rail/flight boarding buffers;
 * 3) Venue Monday-closure checks & 72h advance reservation reminders;
 * 4) Weather rain risk (>= 40%) & L4 severe safety preemption.
 */
export function validateSymbolicRealityGuards(params: {
  segments: Array<{
    id: string;
    title: string;
    location: string;
    startAt: string;
    endAt: string;
    participantIds: string[];
    coordinates?: [number, number];
    transitKind?: "rail" | "flight" | "local";
  }>;
  rideAllocations?: Array<{
    passengerIds: string[];
    optionType: RideComparisonOptionType;
    cars: RideCapacityCarInput[];
    segmentId?: string;
  }>;
  weather?: {
    precipitationProbability?: number;
    hasSevereAlert?: boolean;
    alertTitle?: string;
  };
  tripStartAt?: string;
  nowMs?: number;
}): RealityGuardResult {
  const violations: RealityGuardViolation[] = [];
  const reminders: string[] = [];
  let safetyPreempted = false;
  let safetyBanner: string | null = null;

  // 1. Universal vehicle capacity guard
  for (const ride of params.rideAllocations ?? []) {
    const check = validateRideCapacityAllocation({
      passengerIds: ride.passengerIds,
      optionType: ride.optionType,
      cars: ride.cars,
    });
    if (!check.valid) {
      for (const err of check.errors) {
        violations.push({
          guard: "vehicle_capacity",
          severity: "blocking",
          message: err,
          ...(ride.segmentId ? { segmentId: ride.segmentId } : {}),
        });
      }
    }
  }

  // 2. Spatiotemporal reachability & boarding buffers
  const ordered = [...params.segments].sort(
    (a, b) => Date.parse(a.startAt) - Date.parse(b.startAt),
  );
  for (let i = 0; i < ordered.length; i += 1) {
    const seg = ordered[i]!;
    if (i > 0) {
      const prev = ordered[i - 1]!;
      const gapMinutes = (Date.parse(seg.startAt) - Date.parse(prev.endAt)) / 60_000;

      if (prev.coordinates && seg.coordinates && gapMinutes > 0) {
        const km = haversineKmLocal(prev.coordinates, seg.coordinates);
        const impliedSpeedKmh = km / (gapMinutes / 60);
        if (km > 15 && impliedSpeedKmh > 90) {
          violations.push({
            guard: "spatiotemporal_buffer",
            severity: "warning",
            message: `「${prev.title}」到「${seg.title}」直线距离约 ${km.toFixed(1)} km，间隔仅 ${Math.round(gapMinutes)} 分钟，存在时空不可达风险`,
            segmentId: seg.id,
          });
        }
      }

      if (seg.transitKind === "rail" || /高铁|火车|动车|12306/.test(seg.title)) {
        if (gapMinutes >= 0 && gapMinutes < RAIL_BOARDING_BUFFER_MINUTES) {
          violations.push({
            guard: "spatiotemporal_buffer",
            severity: "blocking",
            message: `「${seg.title}」前仅预留 ${Math.round(gapMinutes)} 分钟，低于高铁进站安检缓冲下限（${RAIL_BOARDING_BUFFER_MINUTES} 分钟）`,
            segmentId: seg.id,
          });
        }
      } else if (seg.transitKind === "flight" || /航班|机场|登机/.test(seg.title)) {
        if (gapMinutes >= 0 && gapMinutes < FLIGHT_BOARDING_BUFFER_MINUTES) {
          violations.push({
            guard: "spatiotemporal_buffer",
            severity: "blocking",
            message: `「${seg.title}」前仅预留 ${Math.round(gapMinutes)} 分钟，低于机场值机安检缓冲下限（${FLIGHT_BOARDING_BUFFER_MINUTES} 分钟）`,
            segmentId: seg.id,
          });
        }
      }
    }

    // 3. Venue operating & 72h reservation window
    const combinedName = `${seg.title} ${seg.location}`;
    if (
      MONDAY_CLOSED_VENUE_REGEX.test(combinedName) &&
      getChinaDayOfWeek(seg.startAt) === 1
    ) {
      violations.push({
        guard: "venue_operating",
        severity: "blocking",
        message: `「${seg.title}」安排在周一，常见博物馆/美术馆周一闭馆，请核对开放日或调整至其他日期`,
        segmentId: seg.id,
      });
    }

    if (POPULAR_RESERVATION_REGEX.test(combinedName)) {
      const startMs = Date.parse(params.tripStartAt ?? seg.startAt);
      const nowMs = params.nowMs ?? Date.now();
      const hoursAway = (startMs - nowMs) / (60 * 60 * 1000);
      if (hoursAway <= ADVANCE_RESERVATION_HOURS || Number.isNaN(hoursAway)) {
        reminders.push(
          `行前 72h 预约提醒：「${seg.title}」属热门景点，请尽快核对官方预约窗口与实名入园名额`,
        );
      }
    }

    // 4. Weather & L4 safety check
    if (
      params.weather?.precipitationProbability !== undefined &&
      params.weather.precipitationProbability >= 40 &&
      OUTDOOR_VENUE_REGEX.test(combinedName)
    ) {
      violations.push({
        guard: "weather_safety",
        severity: "warning",
        message: `「${seg.title}」为户外节点，预报降水概率 ${params.weather.precipitationProbability}%，建议准备同城室内备选`,
        segmentId: seg.id,
      });
    }
  }

  if (params.weather?.hasSevereAlert) {
    safetyPreempted = true;
    safetyBanner =
      params.weather.alertTitle
        ? `L4 人身安全避险抢占：${params.weather.alertTitle}。已暂停常规游玩推荐，请优先就近室内避险并联系现场工作人员或紧急救援。`
        : "L4 人身安全避险抢占：检测到极端灾害预警，请立即暂停户外活动，优先就近室内避险并联系现场工作人员或紧急救援。";
    violations.push({
      guard: "weather_safety",
      severity: "safety_critical",
      message: safetyBanner,
    });
  }

  const hasBlocking = violations.some(
    (v) => v.severity === "blocking" || v.severity === "safety_critical",
  );

  return {
    passed: !hasBlocking,
    safetyPreempted,
    safetyBanner,
    violations,
    reminders: Array.from(new Set(reminders)),
  };
}
