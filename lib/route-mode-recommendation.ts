import type { MemberAgeBand } from "@/lib/member-age";

export type RouteTravelMode =
  | "driving"
  | "walking"
  | "riding"
  | "transit";

export type SharedMobilityStatus =
  | "detected"
  | "not_detected"
  | "unknown";

export type CyclingSeasonSuitability =
  | "suitable"
  | "caution"
  | "unsuitable";

export type CyclingAssessment = {
  season: CyclingSeasonSuitability;
  seasonReason: string;
  walkingAllowed: boolean;
  walkingBlockReason: string | null;
  sharedBicycle: SharedMobilityStatus;
  sharedEBike: SharedMobilityStatus;
  ordinaryBikeEligible: boolean;
  eBikeEligible: boolean;
  recommendedVehicle: "shared_bicycle" | "shared_e_bike" | null;
  blockers: string[];
};

export type RouteModeRecommendation = {
  mode: RouteTravelMode;
  label: string;
  reason: string;
  negativeReason?: string;
  distanceKm: number;
  source: "recommended" | "manual";
  vehicle?: "shared_bicycle" | "shared_e_bike";
};

export const routeModeLabels: Record<RouteTravelMode, string> = {
  driving: "打车/驾车",
  walking: "步行",
  riding: "骑行",
  transit: "公共交通",
};

export function straightLineDistanceKm(
  origin: { latitude: number; longitude: number },
  destination: { latitude: number; longitude: number },
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = radians(destination.latitude - origin.latitude);
  const dLng = radians(destination.longitude - origin.longitude);
  const lat1 = radians(origin.latitude);
  const lat2 = radians(destination.latitude);
  const value =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

export function estimateTaxiFareCents(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return 0;
  const distanceKm = distanceMeters / 1000;
  return Math.round(1000 + Math.max(0, distanceKm - 3) * 220);
}

export function estimateSharedRideFareCents(
  durationMinutes: number,
): number {
  const minutes = Math.max(1, Math.ceil(durationMinutes));
  return Math.ceil(minutes / 30) * 150;
}

export function estimateTransitWaitMinutes(
  segments: ReadonlyArray<{
    kind: "walking" | "bus" | "subway" | "rail" | "other";
  }>,
): number {
  return segments.reduce((sum, segment) => {
    if (segment.kind === "walking") return sum;
    if (segment.kind === "subway") return sum + 4;
    if (segment.kind === "bus") return sum + 8;
    if (segment.kind === "rail") return sum + 15;
    return sum + 6;
  }, 0);
}

export function isRouteModeAllowedForActualDistance(params: {
  mode: RouteTravelMode;
  distanceMeters: number;
  cycling?: CyclingAssessment;
}): boolean {
  if (params.mode === "walking") {
    return (
      params.distanceMeters <= 1000 &&
      params.cycling?.walkingAllowed !== false
    );
  }
  if (params.mode === "riding") {
    return (
      params.distanceMeters <= 2500 &&
      Boolean(params.cycling?.recommendedVehicle)
    );
  }
  return true;
}

function chinaDateKey(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function classifySharedMobilityPlaces(
  places: ReadonlyArray<{
    name: string;
    address?: string | null;
    category?: string | null;
  }>,
  kind: "bicycle" | "e_bike",
): SharedMobilityStatus {
  const positive =
    kind === "bicycle"
      ? /共享单车|哈啰单车|美团单车|青桔单车|公共自行车|单车停放|单车驿|单车服务/
      : /共享电(?:动|瓶)?(?:单)?车|共享电动自行车|电单车|哈啰电单车|青桔电单车|美团电单车|小遛|松果出行/;
  const negative =
    /有限公司|科技公司|运营中心|总部|招聘|专卖|维修|修理|二手|批发|客服/;
  const detected = places.some((place) => {
    const text = `${place.name} ${place.category ?? ""}`;
    return positive.test(text) && !negative.test(text);
  });
  return detected ? "detected" : "not_detected";
}

export function assessCyclingConditions(params: {
  ageBands: readonly MemberAgeBand[];
  startAt: string;
  endAt: string;
  destinationLatitude: number;
  forecasts?: ReadonlyArray<{
    date: string;
    dayText?: string | null;
    nightText?: string | null;
    lowC: number;
    highC: number;
  }>;
  sharedBicycle: SharedMobilityStatus;
  sharedEBike: SharedMobilityStatus;
}): CyclingAssessment {
  const startDate = chinaDateKey(params.startAt);
  const endDate = chinaDateKey(params.endAt);
  const matchingForecasts = (params.forecasts ?? []).filter(
    (forecast) =>
      forecast.date >= startDate && forecast.date <= endDate,
  );
  const startMonth = Number(startDate.slice(5, 7));
  let season: CyclingSeasonSuitability = "suitable";
  let seasonReason = "旅行日期的季节与气温适合骑行";
  let walkingAllowed = true;
  let walkingBlockReason: string | null = null;

  if (matchingForecasts.length > 0) {
    const rain = matchingForecasts.some((forecast) =>
      /雨|雪|雷|冰雹/.test(
        `${forecast.dayText ?? ""}${forecast.nightText ?? ""}`,
      ),
    );
    const high = Math.max(...matchingForecasts.map((item) => item.highC));
    const low = Math.min(...matchingForecasts.map((item) => item.lowC));
    if (rain || high >= 35 || low <= 0) {
      season = "unsuitable";
      walkingAllowed = false;
      seasonReason = rain
        ? "所选日期预报有雨雪，湿滑路况不适合骑行"
        : high >= 35
          ? "预报最高温超过35℃，不建议长时间骑行"
          : "预报最低温接近或低于0℃，路面与体感不适合骑行";
      walkingBlockReason = rain
        ? "雨雪或雷暴天气不适合步行"
        : high >= 35
          ? "高温天气不适合步行"
          : "低温路面湿滑，不适合步行";
    } else if (high >= 30 || low <= 8) {
      season = "caution";
      seasonReason =
        high >= 30
          ? "天气偏热，若骑行需避开正午并做好防晒"
          : "天气偏凉，若骑行需保暖并缩短在途时间";
    }
  } else if (startMonth >= 4 && startMonth <= 5) {
    seasonReason = "春季气温通常较适合骑行";
  } else if (startMonth >= 9 && startMonth <= 10) {
    seasonReason = "秋季气温通常较适合骑行";
  } else if (startMonth >= 6 && startMonth <= 8) {
    if (params.destinationLatitude < 32) {
      season = "caution";
      seasonReason = "南方夏季炎热，骑行需避开正午并做好防晒";
    } else {
      seasonReason = "北方夏季通常可骑行，仍需关注高温与阵雨";
    }
  } else if (startMonth === 11 || startMonth <= 2) {
    if (params.destinationLatitude >= 32) {
      season = "unsuitable";
      seasonReason = "北方冬季寒冷，默认不推荐用骑行作为主要接驳方式";
    } else if (params.destinationLatitude >= 28) {
      season = "caution";
      seasonReason = "冬季早晚偏凉，骑行需保暖并避开低温时段";
    } else {
      seasonReason = "南方冬季通常可骑行，仍应出发前查看当日天气";
    }
  } else {
    season = "caution";
    seasonReason = "换季天气变化较大，骑行前需复核天气";
  }

  const knownBands = params.ageBands.filter((band) => band !== "unknown");
  const ageKnown =
    params.ageBands.length > 0 &&
    params.ageBands.every((band) => band !== "unknown");
  const ordinaryBikeEligible =
    ageKnown && knownBands.every((band) => band !== "under_12");
  const eBikeEligible =
    ageKnown && knownBands.every((band) => band === "age_16_plus");
  const blockers: string[] = [];
  if (!ageKnown) {
    blockers.push("有成员未填写年龄，不能判断骑行资格");
  } else if (!ordinaryBikeEligible) {
    blockers.push("团队中有未满12周岁的成员，不推荐统一骑行");
  }

  if (season === "unsuitable") {
    blockers.push(seasonReason);
  }

  let recommendedVehicle: CyclingAssessment["recommendedVehicle"] = null;
  if (season !== "unsuitable") {
    if (
      eBikeEligible &&
      params.sharedEBike === "detected"
    ) {
      recommendedVehicle = "shared_e_bike";
    } else if (
      ordinaryBikeEligible &&
      params.sharedBicycle === "detected"
    ) {
      recommendedVehicle = "shared_bicycle";
    } else if (
      params.sharedBicycle !== "detected" &&
      params.sharedEBike !== "detected"
    ) {
      blockers.push("未在地图中检索到共享单车或共享电瓶车服务点");
    } else if (ordinaryBikeEligible) {
      blockers.push(
        params.sharedEBike === "detected"
          ? "共享电瓶车要求成员均已满16周岁，当前条件不满足"
          : "当地未检索到共享单车",
      );
    }
  }

  return {
    season,
    seasonReason,
    walkingAllowed,
    walkingBlockReason,
    sharedBicycle: params.sharedBicycle,
    sharedEBike: params.sharedEBike,
    ordinaryBikeEligible,
    eBikeEligible,
    recommendedVehicle,
    blockers: [...new Set(blockers)],
  };
}

export function recommendRouteMode(params: {
  origin: { latitude: number; longitude: number };
  destination: { latitude: number; longitude: number };
  override?: RouteTravelMode | "auto";
  transitAvailable?: boolean;
  cycling?: CyclingAssessment;
}): RouteModeRecommendation {
  const distanceKm = straightLineDistanceKm(
    params.origin,
    params.destination,
  );

  if (params.override && params.override !== "auto") {
    return {
      mode: params.override,
      label: routeModeLabels[params.override],
      reason: `已按你的选择采用${routeModeLabels[params.override]}`,
      distanceKm,
      source: "manual",
    };
  }

  const cycling = params.cycling;
  if (distanceKm <= 1 && cycling?.walkingAllowed !== false) {
    return {
      mode: "walking",
      label: routeModeLabels.walking,
      reason: "1公里内步行最直接，不需要等车或寻找停车位",
      distanceKm,
      source: "recommended",
    };
  }
  if (distanceKm <= 2.5 && cycling?.recommendedVehicle) {
    const electric = cycling.recommendedVehicle === "shared_e_bike";
    return {
      mode: "riding",
      label: electric ? "骑行（共享电瓶车）" : "骑行（共享单车）",
      reason: electric
        ? "2.5公里内且有共享电瓶车，成员年龄、路程和季节符合骑行条件"
        : "2.5公里内且有共享单车，成员年龄、路程和季节符合骑行条件",
      distanceKm,
      source: "recommended",
      vehicle: cycling.recommendedVehicle,
    };
  }
  if (distanceKm <= 1.5 && cycling?.walkingAllowed !== false) {
    return {
      mode: "walking",
      label: routeModeLabels.walking,
      reason: "距离较近，步行最直接，不需要等车或寻找停车位",
      distanceKm,
      source: "recommended",
    };
  }
  if (distanceKm <= 15 && params.transitAvailable !== false) {
    return {
      mode: "transit",
      label: routeModeLabels.transit,
      reason: "公共交通成本较低，按百度地图班次与换乘方案出行更稳妥",
      ...(distanceKm <= 6 && cycling?.blockers.length
        ? { negativeReason: cycling.blockers[0] }
        : {}),
      distanceKm,
      source: "recommended",
    };
  }
  return {
    mode: "driving",
    label: routeModeLabels.driving,
    reason:
      distanceKm > 15
        ? "距离较远，驾车能减少换乘并缩短在途时间"
        : distanceKm <= 6 && cycling?.blockers.length
          ? "驾车可以直接到达，减少等待与换乘"
          : "当前路线缺少公交城市信息，先按驾车估算",
    ...(distanceKm <= 6 && cycling?.blockers.length
      ? { negativeReason: cycling.blockers[0] }
      : {}),
    distanceKm,
    source: "recommended",
  };
}

export type BaiduRouteCandidateMetrics = {
  durationMinutes: number;
  distanceMeters: number;
  fareCents: number;
  tollCents?: number;
  taxiFareCents?: number;
  taxiDurationMinutes?: number;
  transferCount?: number;
  transitSegments?: ReadonlyArray<{
    kind: "walking" | "bus" | "subway" | "rail" | "other";
    durationMinutes: number;
    distanceMeters: number;
  }>;
};

/**
 * Baidu can return several valid schemes for the same mode. Prefer fewer
 * transfers and less walking for transit, while using elapsed time as the
 * primary factor for every other mode.
 */
export function selectBestBaiduRoute<
  T extends BaiduRouteCandidateMetrics,
>(routes: readonly T[], mode: RouteTravelMode): T | undefined {
  if (routes.length === 0) return undefined;
  const score = (route: T) => {
    const fareYuan = route.fareCents / 100;
    if (mode === "transit") {
      const walkingMinutes = (route.transitSegments ?? [])
        .filter((segment) => segment.kind === "walking")
        .reduce((sum, segment) => sum + segment.durationMinutes, 0);
      const segments = route.transitSegments ?? [];
      const waitMinutes = estimateTransitWaitMinutes(segments);
      const hasRail = segments.some((segment) => segment.kind === "subway");
      const hasBus = segments.some((segment) => segment.kind === "bus");
      return (
        route.durationMinutes +
        waitMinutes +
        (route.transferCount ?? 0) * 8 +
        walkingMinutes * 0.35 +
        fareYuan * 0.8 +
        (hasBus ? 8 : 0) -
        (hasRail && !hasBus ? 4 : 0)
      );
    }
    if (mode === "driving") {
      return route.durationMinutes + (route.tollCents ?? 0) / 5_000;
    }
    return route.durationMinutes + fareYuan * 0.6;
  };

  return [...routes].sort(
    (left, right) =>
      score(left) - score(right) ||
      left.distanceMeters - right.distanceMeters,
  )[0];
}

export function candidateModesForLeg(params: {
  origin: { latitude: number; longitude: number };
  destination: { latitude: number; longitude: number };
  override?: RouteTravelMode | "auto";
  transitAvailable: boolean;
  cycling?: CyclingAssessment;
}): RouteTravelMode[] {
  if (params.override && params.override !== "auto") {
    return [params.override];
  }
  const distanceKm = straightLineDistanceKm(
    params.origin,
    params.destination,
  );
  if (distanceKm <= 1 && params.cycling?.walkingAllowed !== false) {
    return ["walking"];
  }
  if (distanceKm <= 2.5 && params.cycling?.recommendedVehicle) {
    return ["riding"];
  }
  if (
    distanceKm <= 1.5 &&
    params.cycling?.walkingAllowed !== false
  ) {
    return ["walking"];
  }
  return params.transitAvailable ? ["transit", "driving"] : ["driving"];
}

export function chooseBestRouteMode<
  T extends BaiduRouteCandidateMetrics,
>(candidates: ReadonlyArray<{ mode: RouteTravelMode; route: T }>): {
  mode: RouteTravelMode;
  route: T;
} | null {
  if (candidates.length === 0) return null;
  const priority: Record<RouteTravelMode, number> = {
    transit: 0,
    walking: 1,
    riding: 2,
    driving: 3,
  };
  const score = (mode: RouteTravelMode, route: T) => {
    const fareYuan = route.fareCents / 100;
    if (mode === "transit") {
      const segments = route.transitSegments ?? [];
      const walkingMinutes = segments
        .filter((segment) => segment.kind === "walking")
        .reduce((sum, segment) => sum + segment.durationMinutes, 0);
      const hasSubway = segments.some((segment) => segment.kind === "subway");
      const hasBus = segments.some((segment) => segment.kind === "bus");
      const waitMinutes = estimateTransitWaitMinutes(segments);
      return (
        route.durationMinutes +
        waitMinutes +
        (route.transferCount ?? 0) * 6 +
        walkingMinutes * 0.3 +
        fareYuan * 0.2 +
        1 -
        (hasSubway ? 3 : 0) +
        (hasBus ? 4 : 0)
      );
    }
    if (mode === "driving") {
      return route.durationMinutes + 8 + (route.tollCents ?? 0) / 5_000;
    }
    if (mode === "riding") {
      // 取车、停车、暴晒与安全风险需要额外时间成本，只有明显更快才优先。
      return route.durationMinutes + 5;
    }
    return route.durationMinutes;
  };
  const transit = candidates.find((candidate) => candidate.mode === "transit");
  const taxi = candidates.find((candidate) => candidate.mode === "driving");
  if (transit && taxi) {
    const transitBurden = score("transit", transit.route);
    const taxiDuration =
      transit.route.taxiDurationMinutes ??
      taxi.route.taxiDurationMinutes ??
      taxi.route.durationMinutes;
    const taxiFareYuan =
      (transit.route.taxiFareCents ??
        taxi.route.taxiFareCents ??
        0) / 100;
    // 5 元费用约折算为 1 分钟决策成本；只有公共交通多消耗 20 分钟
    // 以上时，打车才值得优先。
    const taxiBurden =
      taxiDuration + 5 + taxiFareYuan * 0.2;
    return transitBurden - taxiBurden >= 20 ? taxi : transit;
  }
  return [...candidates].sort(
    (left, right) =>
      score(left.mode, left.route) - score(right.mode, right.route) ||
      priority[left.mode] - priority[right.mode] ||
      left.route.distanceMeters - right.route.distanceMeters,
  )[0]!;
}
