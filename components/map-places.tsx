"use client";
import Link from "next/link";
import Image from "next/image";
import { AppShell } from "@/components/app-shell";
import { EditorialMap } from "@/components/map/DynamicEditorialMap";
import { RouteMapPreview } from "@/components/route-map-preview";
import type { ResolvedDayRouteLeg } from "@/lib/maps/day-route-types";
import { inferCityProfile } from "@/lib/editorial-trips";
import { recalculateDayTransits } from "@/lib/geo-utils";
import {
  IconCalendar,
  IconCloudSun,
  IconFileText,
  IconLayers,
  IconMapPin,
  IconRefresh,
  IconRoute,
  IconUsers,
  IconX,
} from "@/components/ui-icons";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  dateTime,
  identityKey,
  LONG_REQUEST_TIMEOUT_MS,
  money,
  request,
} from "@/lib/web-client";
import { sortPlacesForVisitPreview } from "@/lib/ai/itinerary-planning";
import {
  assessCyclingConditions,
  candidateModesForLeg,
  chooseBestRouteMode,
  classifySharedMobilityPlaces,
  estimateSharedRideFareCents,
  estimateTaxiFareCents,
  estimateTransitWaitMinutes,
  isRouteModeAllowedForActualDistance,
  recommendRouteMode,
  routeModeLabels,
  selectBestBaiduRoute,
  straightLineDistanceKm,
  type CyclingAssessment,
  type RouteModeRecommendation,
  type RouteTravelMode,
  type SharedMobilityStatus,
} from "@/lib/route-mode-recommendation";
import type {
  MemberSession,
  TripWorkspaceV04,
} from "@/types/trip";
import { dedupePlaces } from "@/lib/place-dedupe";
type Place = {
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
  id?: string;
  /** 搜索该地点时使用的城市，用于公交路线的 city 参数。 */
  city?: string;
  category?: string | null;
  openingHours?: string | null;
  ticketPriceCents?: number | null;
};
type Weather = {
  location: { name: string };
  now: {
    text: string | null;
    temperatureC: number | null;
    windDirection: string | null;
    windClass: string | null;
  } | null;
  forecasts: Array<{
    date: string;
    dayText: string | null;
    nightText: string | null;
    lowC: number;
    highC: number;
  }>;
  metadata: {
    sourceKind: string;
    confidence: string;
    fetchedAt: string;
  };
  cached: boolean;
};
type RouteResult = {
  id: string;
  mode: string;
  distanceMeters: number;
  durationMinutes: number;
  fareCents: number;
  tollCents?: number;
  summary: string;
  polyline?: Array<{ latitude: number; longitude: number }>;
  transferCount?: number;
  transitSegments?: Array<{
    kind: "walking" | "bus" | "subway" | "rail" | "other";
    label: string;
    lineName: string | null;
    fromName: string | null;
    toName: string | null;
    stopCount: number | null;
    instruction: string;
    distanceMeters: number;
    durationMinutes: number;
  }>;
};
type RouteSearchResult = {
  routes: RouteResult[];
  cached: boolean;
  metadata: { source: string; fetchedAt: string };
  taxiEstimate?: {
    totalPriceCents: number;
    minPriceCents: number;
    maxPriceCents: number;
    durationMinutes: number;
    distanceMeters: number;
    description: string | null;
    remark: string | null;
  };
};
type DisplayRoute = RouteResult & {
  cached: boolean;
  metadata: { source: string; fetchedAt: string };
  from: { name: string; latitude: number; longitude: number };
  to: { name: string; latitude: number; longitude: number };
  recommendation: RouteModeRecommendation;
  fareInfo: {
    cents: number | null;
    maxCents?: number;
    note: string;
  };
};
type DestinationRecommendation = {
  city: string;
  region: string;
  theme: string;
  whyFit: string;
  estimatedTotalPerPersonCents: number;
  distanceKm: number | null;
  withinBudget: boolean | null;
  knowledgeCitations?: Array<{
    title: string;
    sourceTitle: string;
    checkedAt: string;
    confidence: "cached" | "estimated";
  }>;
};
function cyclingConclusion(
  assessment: CyclingAssessment,
  hasWalkingLeg: boolean,
  hasCyclingLeg: boolean,
): string | null {
  if (hasWalkingLeg && !assessment.walkingAllowed) {
    return `不建议步行：${assessment.walkingBlockReason ?? assessment.seasonReason}，改为比较公共交通与打车。`;
  }
  if (
    hasCyclingLeg &&
    !assessment.recommendedVehicle &&
    assessment.season === "unsuitable"
  ) {
    return `不建议骑行：${assessment.seasonReason.replace(/[。]+$/u, "")}，改为比较公共交通与打车。`;
  }
  if (hasCyclingLeg && !assessment.recommendedVehicle) {
    const ageReason = assessment.blockers.find(
      (reason) => reason.includes("年龄") || reason.includes("未满12"),
    );
    const reason =
      ageReason ??
      assessment.blockers[0] ??
      "当前条件不足以支持安全、稳定的骑行安排";
    return `不建议骑行：${reason.replace(/[。]+$/u, "")}，改为比较公共交通与打车。`;
  }
  if (hasWalkingLeg || hasCyclingLeg) return null;
  return "不建议骑行：本次各段均超过2.5公里，按规则比较公共交通与打车。";
}

function routeHeadlineLabel(route: DisplayRoute): string {
  if (route.mode !== "transit") return route.recommendation.label;
  const kinds = new Set(
    (route.transitSegments ?? [])
      .map((segment) => segment.kind)
      .filter((kind) => kind === "subway" || kind === "bus"),
  );
  if (kinds.has("subway") && kinds.has("bus")) return "地铁 + 公交";
  if (kinds.has("subway")) return "地铁";
  if (kinds.has("bus")) return "公交";
  return "公共交通";
}

function routeFareInfo(params: {
  mode: RouteTravelMode;
  route: RouteResult;
  recommendation: RouteModeRecommendation;
  taxiEstimate?: RouteSearchResult["taxiEstimate"];
}): DisplayRoute["fareInfo"] {
  if (params.mode === "walking") {
    return { cents: 0, maxCents: 0, note: "步行" };
  }
  if (params.mode === "transit") {
    return {
      cents: params.route.fareCents > 0 ? params.route.fareCents : null,
      maxCents: params.route.fareCents > 0 ? params.route.fareCents : undefined,
      note: "百度地图公共交通参考票价",
    };
  }
  if (params.mode === "riding") {
    const vehicle =
      params.recommendation.vehicle ??
      (params.recommendation.label.includes("电瓶车")
        ? "shared_e_bike"
        : "shared_bicycle");
    const cents = estimateSharedRideFareCents(
      params.route.durationMinutes,
    );
    return {
      cents,
      maxCents: cents,
      note:
        vehicle === "shared_e_bike"
          ? "共享电瓶车统一按共享单车约1.5元/30分钟估算"
          : "按共享单车约1.5元/30分钟估算",
    };
  }
  const estimated = estimateTaxiFareCents(params.route.distanceMeters);
  const cents =
    params.taxiEstimate?.minPriceCents || Math.round(estimated * 0.85);
  const maxCents =
    params.taxiEstimate?.maxPriceCents || Math.round(estimated * 1.15);
  return {
    cents,
    maxCents,
    note: params.taxiEstimate?.minPriceCents
      ? "百度出租车预估范围"
      : "按10元起步、超出3公里约2.2元/公里估算的范围",
  };
}

export const placeDraftKey = (tripId: string) => `weekend:places:${tripId}`;
const regionDraftKey = (tripId: string) => `weekend:places-region:${tripId}`;
/** 多段路线查询并发上限，避免触发地图 QPS / 分钟配额限制。 */
const ROUTE_CONCURRENCY = 2;
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  return results;
}
export function MapPlaces({ tripId }: { tripId: string }) {
  const [places, setPlaces] = useState<Place[]>([]),
    [selected, setSelected] = useState<Place[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [updated, setUpdated] = useState(""),
    [region, setRegion] = useState(""),
    [weather, setWeather] = useState<Weather | null>(null),
    [weatherError, setWeatherError] = useState(""),
    [routeMode, setRouteMode] = useState<RouteTravelMode | "auto">("auto"),
    [routes, setRoutes] = useState<DisplayRoute[]>([]),
    [routeError, setRouteError] = useState(""),
    [cyclingAssessment, setCyclingAssessment] =
      useState<CyclingAssessment | null>(null),
    [hasWalkingRuleLeg, setHasWalkingRuleLeg] = useState(false),
    [hasCyclingRuleLeg, setHasCyclingRuleLeg] = useState(false),
    [routeImageUrl, setRouteImageUrl] = useState<string | null>(null),
    [routeImageLoading, setRouteImageLoading] = useState(false),
    [routeImageError, setRouteImageError] = useState(""),
    [recommendationBusy, setRecommendationBusy] = useState(false),
    [recommendationError, setRecommendationError] = useState(""),
    [recommendationSummary, setRecommendationSummary] = useState(""),
    [recommendations, setRecommendations] = useState<
      DestinationRecommendation[]
    >([]),
    [recommendationNotice, setRecommendationNotice] = useState(""),
    [showRecommendations, setShowRecommendations] = useState(true),
    [lastSearch, setLastSearch] = useState<{
      region: string;
      query: string;
      page: number;
    } | null>(null),
    [refreshNotice, setRefreshNotice] = useState("");
  const recommendationFormRef = useRef<HTMLFormElement | null>(null);
  const queryInputRef = useRef<HTMLInputElement | null>(null);
  const seenPlacesRef = useRef<Place[]>([]);
  const routeImageUrlRef = useRef<string | null>(null);
  // 演示旅行需要携带演示身份头；正式旅行由 Cookie 识别，此值为空。
  const actor = () => {
    try {
      return sessionStorage.getItem(identityKey(tripId)) ?? "";
    } catch {
      return "";
    }
  };
  async function detectSharedMobility(city: string): Promise<{
    sharedBicycle: SharedMobilityStatus;
    sharedEBike: SharedMobilityStatus;
    notice: string;
  }> {
    if (!city.trim()) {
      return {
        sharedBicycle: "unknown",
        sharedEBike: "unknown",
        notice: "缺少目的地城市信息，未判断当地共享单车与电瓶车情况。",
      };
    }
    const cacheKey = `weekend:shared-mobility:${tripId}:${city}`;
    try {
      const cached = JSON.parse(
        sessionStorage.getItem(cacheKey) ?? "null",
      ) as {
        sharedBicycle?: SharedMobilityStatus;
        sharedEBike?: SharedMobilityStatus;
        notice?: string;
      } | null;
      if (
        cached &&
        cached.sharedBicycle &&
        cached.sharedEBike &&
        cached.notice
      ) {
        return {
          sharedBicycle: cached.sharedBicycle,
          sharedEBike: cached.sharedEBike,
          notice: `${cached.notice}（本标签页缓存）`,
        };
      }
    } catch {
      // Ignore malformed cache and query again.
    }

    const probe = async (
      query: string,
      kind: "bicycle" | "e_bike",
    ): Promise<SharedMobilityStatus> => {
      try {
        const result = await request<{ places: Place[] }>(
          `/api/maps/places?tripId=${encodeURIComponent(tripId)}&query=${encodeURIComponent(query)}&region=${encodeURIComponent(city)}&page=0`,
          actor(),
        );
        return classifySharedMobilityPlaces(result.places, kind);
      } catch {
        return "unknown";
      }
    };
    const [sharedBicycle, sharedEBike] = await Promise.all([
      probe("共享单车", "bicycle"),
      probe("共享电瓶车", "e_bike"),
    ]);
    const notice =
      sharedBicycle === "detected" && sharedEBike === "detected"
        ? "百度地图检索到共享单车和共享电瓶车相关服务点，但不等同于现场一定有车或电量充足。"
        : sharedBicycle === "detected"
          ? "百度地图检索到共享单车服务点，未检索到共享电瓶车；现场可用性仍需出发前确认。"
          : sharedEBike === "detected"
            ? "百度地图检索到共享电瓶车服务点，未检索到共享单车；现场车辆与电量仍需出发前确认。"
            : sharedBicycle === "not_detected" &&
                sharedEBike === "not_detected"
              ? "当前地图检索未发现共享单车或共享电瓶车服务点，不把骑行作为默认推荐。"
              : "共享车辆地图查询暂不可用，缺少当地车辆数据时不推荐骑行。";
    if (sharedBicycle !== "unknown" || sharedEBike !== "unknown") {
      try {
        sessionStorage.setItem(
          cacheKey,
          JSON.stringify({ sharedBicycle, sharedEBike, notice }),
        );
      } catch {
        // Cache failures do not block route planning.
      }
    }
    return { sharedBicycle, sharedEBike, notice };
  }
  useEffect(() => {
    try {
      const value = JSON.parse(
        sessionStorage.getItem(placeDraftKey(tripId)) ?? "[]",
      );
      const savedRegion = sessionStorage.getItem(regionDraftKey(tripId)) ?? "";
      queueMicrotask(() => {
        if (Array.isArray(value)) setSelected(value);
        if (savedRegion) setRegion(savedRegion);
      });
    } catch {}
  }, [tripId]);
  useEffect(
    () => () => {
      if (routeImageUrlRef.current) {
        URL.revokeObjectURL(routeImageUrlRef.current);
        routeImageUrlRef.current = null;
      }
    },
    [],
  );
  function replaceRouteImageUrl(next: string | null) {
    if (routeImageUrlRef.current) {
      URL.revokeObjectURL(routeImageUrlRef.current);
    }
    routeImageUrlRef.current = next;
    setRouteImageUrl(next);
  }
  async function loadRouteImage(routeList: DisplayRoute[]) {
    replaceRouteImageUrl(null);
    setRouteImageError("");
    setRouteImageLoading(true);
    try {
      const points = routeList.flatMap((route) =>
        route.polyline && route.polyline.length > 1
          ? route.polyline
          : [route.from, route.to],
      );
      const response = await fetch("/api/maps/route-image", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(actor() ? { "X-Demo-Member-Id": actor() } : {}),
        },
        body: JSON.stringify({
          tripId,
          points,
          width: 720,
          height: 360,
          withPath: false,
        }),
      });
      if (!response.ok) {
        let message = "百度地图路线截图暂不可用";
        try {
          const body = (await response.json()) as {
            error?: { message?: string };
          };
          message = body.error?.message || message;
        } catch {
          // Keep the stable fallback for non-JSON errors.
        }
        throw new Error(message);
      }
      const blob = await response.blob();
      if (!blob.type.startsWith("image/")) {
        throw new Error("百度地图未返回有效路线截图");
      }
      replaceRouteImageUrl(URL.createObjectURL(blob));
    } catch (error) {
      setRouteImageError(
        error instanceof Error
          ? error.message
          : "百度地图路线截图暂不可用",
      );
    } finally {
      setRouteImageLoading(false);
    }
  }
  async function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await runSearch(
      String(f.get("region") ?? "").trim(),
      String(f.get("query") ?? "").trim(),
    );
  }
  async function runSearch(
    nextRegion: string,
    nextQuery: string,
    options: {
      page?: number;
      append?: boolean;
      includeWeather?: boolean;
    } = {},
  ) {
    if (busy) return;
    const page = options.page ?? 0;
    setBusy(true);
    setError("");
    if (!options.append) {
      setWeatherError("");
      setRefreshNotice("");
    }
    try {
      try {
        const r = await request<{
          places: Place[];
          metadata: { fetchedAt: string };
        }>(
          `/api/maps/places?tripId=${encodeURIComponent(tripId)}&query=${encodeURIComponent(nextQuery)}&region=${encodeURIComponent(nextRegion)}&page=${page}`,
          actor(),
        );
        const normalized = r.places.map((place) => ({
          ...place,
          city: nextRegion,
        }));
        if (options.append) {
          const additions = dedupePlaces(normalized, [
            ...seenPlacesRef.current,
            ...selected,
          ]);
          setPlaces(additions);
          seenPlacesRef.current = [
            ...seenPlacesRef.current,
            ...additions,
          ];
          setRefreshNotice(
            additions.length
              ? `已刷新为下一批，加载 ${additions.length} 个新景点；旧批次已替换，已选景点仍保留。`
              : "这一批没有发现新的景点，可以继续刷新或更换关键词。",
          );
        } else {
          const initialPlaces = dedupePlaces(normalized, selected);
          setPlaces(initialPlaces);
          seenPlacesRef.current = initialPlaces;
        }
        setUpdated(r.metadata.fetchedAt);
        setRegion(nextRegion);
        setLastSearch({
          region: nextRegion,
          query: nextQuery,
          page,
        });
        sessionStorage.setItem(regionDraftKey(tripId), nextRegion);
      } catch (e) {
        setError((e as Error).message);
      }
      if (options.includeWeather !== false) {
        try {
          const value = await request<Weather>(
            `/api/weather?tripId=${encodeURIComponent(tripId)}&location=${encodeURIComponent(nextRegion)}`,
            actor(),
          );
          setWeather(value);
        } catch (e) {
          setWeather(null);
          setWeatherError((e as Error).message);
        }
      }
    } finally {
      setBusy(false);
    }
  }
  async function calculateRoute() {
    if (busy) return;
    if (selected.length < 2) {
      setRouteError("请至少选择两个地点后再查询路线。");
      return;
    }
    if (
      routeMode === "transit" &&
      selected.slice(0, -1).some((p) => !(p.city || region.trim()))
    ) {
      setRouteError("公共交通路线需要城市信息，请先在上方输入城市并搜索一次地点。");
      return;
    }
    setBusy(true);
    setRouteError("");
    setRoutes([]);
    replaceRouteImageUrl(null);
    setRouteImageError("");
    setRouteImageLoading(false);
    setCyclingAssessment(null);
    setHasWalkingRuleLeg(false);
    setHasCyclingRuleLeg(false);
    try {
      const orderedSelected = sortPlacesForVisitPreview(selected);
      const legs = orderedSelected.slice(0, -1);
      const routeCity =
        orderedSelected.find((place) => place.city)?.city ||
        orderedSelected[0]?.city ||
        region.trim();
      const [workspace, mobility] = await Promise.all([
        request<TripWorkspaceV04>(
          `/api/trips/${encodeURIComponent(tripId)}/workspace`,
          actor(),
        ).catch(() => null),
        detectSharedMobility(routeCity),
      ]);
      const assessment = assessCyclingConditions({
        ageBands:
          workspace?.members.map((member) => member.ageBand ?? "unknown") ?? [
            "unknown",
          ],
        startAt: workspace?.trip.startAt ?? new Date().toISOString(),
        endAt: workspace?.trip.endAt ?? new Date().toISOString(),
        destinationLatitude:
          orderedSelected.reduce(
            (sum, place) => sum + place.latitude,
            0,
          ) / orderedSelected.length,
        forecasts: weather?.forecasts ?? [],
        sharedBicycle: mobility.sharedBicycle,
        sharedEBike: mobility.sharedEBike,
      });
      setCyclingAssessment(assessment);
      const legDistances = orderedSelected.slice(0, -1).map((origin, index) => {
          const destination = orderedSelected[index + 1];
          return straightLineDistanceKm(origin, destination);
        });
      setHasWalkingRuleLeg(
        legDistances.some((distance) => distance <= 1),
      );
      setHasCyclingRuleLeg(
        legDistances.some(
          (distance) => distance > 1 && distance <= 2.5,
        ),
      );
      const results = await mapWithConcurrency(
        legs,
        ROUTE_CONCURRENCY,
        async (origin, index) => {
          const destination = orderedSelected[index + 1];
          const city = origin.city || region.trim() || undefined;
          const requestRoute = (mode: RouteTravelMode) =>
            request<RouteSearchResult>("/api/maps/routes", actor(), {
              method: "POST",
              timeoutMs: 30000,
              body: JSON.stringify({
                tripId,
                mode,
                city,
                origin: {
                  name: origin.name,
                  latitude: origin.latitude,
                  longitude: origin.longitude,
                },
                destination: {
                  name: destination.name,
                  latitude: destination.latitude,
                  longitude: destination.longitude,
                },
              }),
            });
          const candidateModes = candidateModesForLeg({
            origin,
            destination,
            override: routeMode,
            transitAvailable: Boolean(city),
            cycling: assessment,
          });
          const fetchAttempts = (modes: RouteTravelMode[]) =>
            Promise.all(
              modes.map(async (mode) => {
              try {
                const value = await requestRoute(mode);
                const route = selectBestBaiduRoute(
                  value.routes,
                  mode,
                );
                return route
                  ? {
                      mode,
                      route,
                      cached: value.cached,
                      metadata: value.metadata,
                      taxiEstimate: value.taxiEstimate,
                    }
                  : {
                      mode,
                      error: new Error(
                        `${origin.name} 到 ${destination.name} 没有${routeModeLabels[mode]}路线`,
                      ),
                    };
              } catch (error) {
                return {
                  mode,
                  error:
                    error instanceof Error
                      ? error
                      : new Error("路线查询失败"),
                };
              }
              }),
            );
          const attempts = await fetchAttempts(candidateModes);
          const successfulAttempts = (
            items: typeof attempts,
          ): Array<{
            mode: RouteTravelMode;
            route: RouteResult;
            cached: boolean;
            metadata: { source: string; fetchedAt: string };
            taxiEstimate?: RouteSearchResult["taxiEstimate"];
          }> =>
            items.filter(
              (
                item,
              ): item is {
                mode: RouteTravelMode;
                route: RouteResult;
                cached: boolean;
                metadata: { source: string; fetchedAt: string };
                taxiEstimate?: RouteSearchResult["taxiEstimate"];
              } => "route" in item,
            );
          const allowedByActualDistance = <
            T extends { mode: RouteTravelMode; route: RouteResult },
          >(
            items: T[],
          ) =>
            routeMode === "auto"
              ? items.filter((item) =>
                  isRouteModeAllowedForActualDistance({
                    mode: item.mode,
                    distanceMeters: item.route.distanceMeters,
                    cycling: assessment,
                  }),
                )
              : items;
          let available = allowedByActualDistance(
            successfulAttempts(attempts),
          );
          let allAttempts: typeof attempts = attempts;
          if (available.length === 0 && routeMode === "auto") {
            const fallbackModes: RouteTravelMode[] = [];
            if (
              candidateModes.includes("walking") &&
              assessment.recommendedVehicle &&
              !candidateModes.includes("riding")
            ) {
              fallbackModes.push("riding");
            }
            if (city && !candidateModes.includes("transit")) {
              fallbackModes.push("transit");
            }
            if (!candidateModes.includes("driving")) {
              fallbackModes.push("driving");
            }
            if (fallbackModes.length > 0) {
              const fallbackAttempts =
                await fetchAttempts(fallbackModes);
              allAttempts = [...attempts, ...fallbackAttempts];
              available = allowedByActualDistance(
                successfulAttempts(fallbackAttempts),
              );
            }
          }
          if (available.length === 0) {
            const firstError = allAttempts.find(
              (item): item is { mode: RouteTravelMode; error: Error } =>
                "error" in item,
            )?.error;
            throw (
              firstError ??
              new Error(
                `${origin.name} 到 ${destination.name} 没有可用路线`,
              )
            );
          }
          const chosen = chooseBestRouteMode(
            available.map((item) => ({
              mode: item.mode,
              route: {
                ...item.route,
                taxiFareCents:
                  item.taxiEstimate?.totalPriceCents ||
                  estimateTaxiFareCents(item.route.distanceMeters),
                taxiDurationMinutes: item.taxiEstimate?.durationMinutes,
              },
            })),
          );
          if (!chosen) {
            throw new Error("路线方案比较失败");
          }
          const chosenAttempt = available.find(
            (item) => item.mode === chosen.mode,
          )!;
          const taxiEstimate = available.find(
            (item) => item.taxiEstimate,
          )?.taxiEstimate;
          const baseRecommendation = recommendRouteMode({
            origin,
            destination,
            override: chosen.mode,
            transitAvailable: Boolean(city),
            cycling: assessment,
          });
          const actualRecommendation = {
            ...baseRecommendation,
            source: routeMode === "auto"
              ? ("recommended" as const)
              : ("manual" as const),
            reason:
              routeMode === "auto"
                ? "综合百度地图实际用时、换乘、步行和费用后择优"
                : baseRecommendation.reason,
            ...(chosen.mode === "riding" && assessment.recommendedVehicle
              ? {
                  label:
                    assessment.recommendedVehicle === "shared_e_bike"
                      ? "骑行（共享电瓶车）"
                      : "骑行（共享单车）",
                  vehicle: assessment.recommendedVehicle,
                }
              : {}),
          };
          const fareInfo = routeFareInfo({
            mode: chosen.mode,
            route: chosenAttempt.route,
            recommendation: actualRecommendation,
            taxiEstimate,
          });
          const estimatedWaitMinutes =
            chosen.mode === "transit"
              ? estimateTransitWaitMinutes(
                  chosenAttempt.route.transitSegments ?? [],
                )
              : 0;
          return {
            ...chosenAttempt.route,
            mode: chosen.mode,
            durationMinutes:
              chosenAttempt.route.durationMinutes + estimatedWaitMinutes,
            cached: chosenAttempt.cached,
            metadata: chosenAttempt.metadata,
            from: {
              name: origin.name,
              latitude: origin.latitude,
              longitude: origin.longitude,
            },
            to: {
              name: destination.name,
              latitude: destination.latitude,
              longitude: destination.longitude,
            },
            recommendation: actualRecommendation,
            fareInfo,
          };
        },
      );
      setRoutes(results);
      void loadRouteImage(results);
    } catch (e) {
      setRouteError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function recommendCities() {
    if (recommendationBusy) return;
    setShowRecommendations(true);
    setRecommendationBusy(true);
    setRecommendationError("");
    setRecommendationSummary("");
    setRecommendationNotice("");
    try {
      const session = await request<{ member: MemberSession }>(
        `/api/session?tripId=${encodeURIComponent(tripId)}`,
        actor(),
      );
      const workspace = await request<TripWorkspaceV04>(
        `/api/trips/${encodeURIComponent(tripId)}/workspace`,
        actor(),
      );
      let budgetCents: number | undefined;
      try {
        const ledger = await request<{
          memberBudgets: Array<{
            memberId: string;
            maxBudgetCents: number | null;
          }>;
        }>(
          `/api/trips/${encodeURIComponent(tripId)}/costs`,
          actor(),
        );
        budgetCents =
          ledger.memberBudgets.find(
            (item) => item.memberId === session.member.memberId,
          )?.maxBudgetCents ?? undefined;
      } catch {
        budgetCents = undefined;
      }
      const result = await request<{
        summary: string;
        destinations: DestinationRecommendation[];
      }>("/api/destination-recommendations", "", {
        method: "POST",
        timeoutMs: LONG_REQUEST_TIMEOUT_MS.plans,
        body: JSON.stringify({
          origin: workspace.trip.origin,
          startAt: workspace.trip.startAt,
          endAt: workspace.trip.endAt,
          expectedMemberCount: workspace.trip.expectedMemberCount,
          ...(budgetCents !== undefined
            ? { perPersonBudgetCents: budgetCents }
            : {}),
          preferences: workspace.consensus.agreed,
          hardConstraint: workspace.signals
            .filter(
              (signal) =>
                signal.status === "confirmed" &&
                signal.kind === "hard_constraint",
            )
            .map((signal) => signal.content)
            .join("；"),
        }),
      });
      setRecommendations(result.destinations);
      setRecommendationSummary(result.summary);
    } catch (recommendationFailure) {
      setRecommendationError(
        (recommendationFailure as Error).message,
      );
    } finally {
      setRecommendationBusy(false);
    }
  }
  function selectRecommendedCity(city: string) {
    setRegion(city);
    setShowRecommendations(false);
    sessionStorage.setItem(regionDraftKey(tripId), city);
    if (queryInputRef.current && !queryInputRef.current.value.trim()) {
      queryInputRef.current.value = "景点";
    }
    setRecommendationNotice(
      `已选择${city}，可直接搜索景点，也可以修改地点关键词。`,
    );
    requestAnimationFrame(() => {
      recommendationFormRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
      queryInputRef.current?.focus();
    });
    void runSearch(city, "景点");
  }
  async function refreshPlaces() {
    if (!lastSearch || busy) return;
    if (lastSearch.page >= 20) {
      setRefreshNotice("已经到达可加载的最后一页，请更换地点关键词。");
      return;
    }
    await runSearch(lastSearch.region, lastSearch.query, {
      page: lastSearch.page + 1,
      append: true,
      includeWeather: false,
    });
  }
  function save(next: Place[]) {
    setSelected(next);
    sessionStorage.setItem(placeDraftKey(tripId), JSON.stringify(next));
  }
  const mapCenter = useMemo<[number, number]>(
    () =>
      selected[0]
        ? [selected[0].longitude, selected[0].latitude]
        : places[0]
          ? [places[0].longitude, places[0].latitude]
          : inferCityProfile(region || "青岛").center,
    [selected, places, region],
  );

  const orderedPlacesForMap = useMemo(
    () => (routes.length > 0 ? sortPlacesForVisitPreview(selected) : selected),
    [routes.length, selected],
  );

  const previewDays = useMemo(
    () => [
      {
        dayIndex: 1,
        date: "已选地点路线",
        summary: "来自百度地图真实搜索点位",
        items: recalculateDayTransits(
          orderedPlacesForMap.map((p, idx) => ({
            id: p.id ?? `sel-${idx}`,
            name: p.name,
            category: "sight" as const,
            coordinates: [p.longitude, p.latitude] as [number, number],
            coordSystem: "bd09" as const,
            coverUrl: "",
            durationMin: 0,
            tags: ["已选点位"],
            address: p.address || undefined,
            aiNote: p.address ?? undefined,
          })),
        ),
      },
    ],
    [orderedPlacesForMap],
  );

  const externalRouteLegs = useMemo<ResolvedDayRouteLeg[] | undefined>(
    () =>
      routes.length > 0
        ? routes.map((route, idx) => {
            const mode = route.recommendation.mode;
            const transitMode =
              mode === "walking"
                ? "walk"
                : mode === "transit"
                  ? "metro"
                  : mode === "riding"
                    ? "ride"
                    : "drive";
            const poly: [number, number][] =
              route.polyline && route.polyline.length >= 2
                ? route.polyline.map((pt) => [pt.longitude, pt.latitude])
                : [
                    [route.from.longitude, route.from.latitude],
                    [route.to.longitude, route.to.latitude],
                  ];
            return {
              id: route.id || `route-leg-${idx}`,
              ok: true,
              source: "baidu" as const,
              baiduMode: mode,
              transitMode,
              distanceMeters: route.distanceMeters,
              durationMinutes: route.durationMinutes,
              summary: route.summary,
              polyline: poly,
              cached: route.cached,
            };
          })
        : undefined,
    [routes],
  );

  const nearbyMapPois = useMemo(
    () =>
      places
        .filter(
          (p) =>
            !selected.some(
              (s) => s.latitude === p.latitude && s.longitude === p.longitude,
            ),
        )
        .slice(0, 8)
        .map((p, idx) => ({
          id: p.id ?? `place-${idx}`,
          name: p.name,
          category: "sight" as const,
          coordinates: [p.longitude, p.latitude] as [number, number],
          coordSystem: "bd09" as const,
          coverUrl: "",
          durationMin: 0,
          tags: ["百度搜索结果"],
          aiNote: p.address ?? "百度地图搜索结果",
          openHours: "以现场营业时间为准",
          tips: ["点击下方卡片「加入行程草稿」即可连线"],
          address: p.address ?? undefined,
        })),
    [places, selected],
  );

  return (
    <AppShell
      title="挑好想去的地点，顺手看天气"
      subtitle="勾选想去的景点或餐厅，系统会按开放时间和顺路原则帮你们排进路线里。"
      tripId={tripId}
      activeTripTab="map"
      navItems={[
        {
          id: "collaborate",
          label: "整理共识",
          href: `/trips/${tripId}/collaborate`,
          icon: <IconUsers size={15} />,
          stepIndex: 1,
        },
        {
          id: "plans",
          label: "比较方案",
          href: `/trips/${tripId}/plans`,
          icon: <IconLayers size={15} />,
          stepIndex: 2,
        },
        {
          id: "plan",
          label: "共享行程",
          href: `/trips/${tripId}/plan`,
          icon: <IconCalendar size={15} />,
          stepIndex: 3,
        },
      ]}
      secondaryItems={[
        {
          id: "map",
          label: "地点与天气",
          href: `/trips/${tripId}/map`,
          icon: <IconMapPin size={15} />,
          active: true,
        },
        {
          id: "materials",
          label: "群聊导入",
          href: `/trips/${tripId}/materials`,
          icon: <IconFileText size={15} />,
        },
        {
          id: "transport",
          label: "车次截图",
          href: `/trips/${tripId}/transport`,
          icon: <IconRoute size={15} />,
        },
      ]}
      sidebarFooter={
        <div className="identity-bar-meta">
          <p className="muted">
            已选地点草稿自动保存在当前浏览器标签页，最多支持 12 个地点。
          </p>
        </div>
      }
      headerActions={
        <Link className="glass-pill-btn" href={`/trips/${tripId}/plans`}>
          返回比较方案
        </Link>
      }
      footerText="漫游志 · 地点与天气参考"
      footerNote="地点开放时间与门票以现场及官方通知为准"
    >
      <form
        ref={recommendationFormRef}
        className="panel"
        onSubmit={search}
      >
        <div className="form-grid">
          <label>
            城市 / 地区
            <input
              required
              name="region"
              placeholder="青岛"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
            />
          </label>
          <label>
            地点关键词
            <input
              ref={queryInputRef}
              required
              name="query"
              placeholder="博物馆 / 酒店 / 景点"
            />
          </label>
        </div>
        <div className="actions">
          <button className="primary" disabled={busy}>
            <IconMapPin size={15} />
            {busy ? "搜索中…" : "搜索地点"}
          </button>
          <button
            type="button"
            disabled={recommendationBusy || busy}
            onClick={() => void recommendCities()}
          >
            {recommendationBusy
              ? "正在分析预算与距离…"
              : "目的地没想好，推荐城市"}
          </button>
        </div>
        {recommendationError && (
          <p className="feedback error" role="alert">
            {recommendationError}
          </p>
        )}
        {recommendationNotice && (
          <p className="feedback" role="status">
            {recommendationNotice}
          </p>
        )}
        {recommendations.length > 0 && showRecommendations && (
          <div
            id="destination-recommendations"
            className="recommendation-results"
          >
            <div className="section-title">
              <h3>推荐城市</h3>
              <button
                type="button"
                className="ghost-btn"
                aria-label="关闭推荐城市"
                onClick={() => setShowRecommendations(false)}
              >
                <IconX size={15} />
                关闭
              </button>
            </div>
            <div className="signal-grid">
              {recommendations.map((item) => (
                <article className="signal" key={`${item.city}-${item.region}`}>
                  <div className="section-title">
                    <h3>
                      {item.city} · {item.theme}
                    </h3>
                    <span className="pill">
                      {item.withinBudget === null
                        ? "预算待填写"
                        : item.withinBudget
                          ? "预算内"
                          : "可能超预算"}
                    </span>
                  </div>
                  <p>{item.whyFit}</p>
                  <p className="hint">
                    参考总费用 ¥
                    {(item.estimatedTotalPerPersonCents / 100).toFixed(0)}
                    /人
                    {item.distanceKm === null
                      ? ""
                      : ` · 距出发地约 ${item.distanceKm} 公里（直线）`}
                  </p>
                  {item.knowledgeCitations && item.knowledgeCitations.length > 0 && (
                    <p className="hint">
                      知识参考：
                      {item.knowledgeCitations
                        .map((citation) => citation.sourceTitle)
                        .join("、")}
                    </p>
                  )}
                  <button
                    type="button"
                    className="primary"
                    onClick={() => selectRecommendedCity(item.city)}
                  >
                    用 {item.city} 搜索景点
                  </button>
                </article>
              ))}
            </div>
          </div>
        )}
        {recommendationSummary && showRecommendations && (
          <p className="hint">
            {recommendationSummary}
            。费用为 AI 估算，距离为百度坐标之间的直线距离。
          </p>
        )}
      </form>
      {error && (
        <p className="feedback error" role="alert">
          {error}。输入已保留，请重试；未配置地图服务时不会返回假坐标。
        </p>
      )}
      {updated && (
        <p className="hint">
          百度地图实时接口 · 查询时间 {dateTime(updated)} ·
          地点信息不代表门票或住宿库存。
        </p>
      )}
      {weather && (
        <section className="panel">
          <div className="section-title">
            <h2 className="inline-icon-heading">
              <IconCloudSun size={18} />
              {weather.location.name}真实天气
            </h2>
            <span>{weather.cached ? "缓存结果" : "刚刚更新"}</span>
          </div>
          {weather.now && (
            <p>
              当前：{weather.now.text ?? "未知"} ·{" "}
              {weather.now.temperatureC ?? "?"}℃ ·{" "}
              {weather.now.windDirection ?? ""} {weather.now.windClass ?? ""}
            </p>
          )}
          {weather.forecasts.slice(0, 5).length > 0 && (
            <div className="weather-strip">
              {weather.forecasts.slice(0, 5).map((day) => (
                <div className="weather-day-card" key={day.date}>
                  <span>{day.date}</span>
                  <strong>
                    {day.lowC}~{day.highC}℃
                  </strong>
                  <span>
                    {day.dayText ?? "未知"} / {day.nightText ?? "未知"}
                  </span>
                </div>
              ))}
            </div>
          )}
          <p className="hint">
            来源：{weather.metadata.sourceKind} · 预报置信度：
            {weather.metadata.confidence} ·{" "}
            {weather.cached ? "缓存结果" : "刚刚更新"}
          </p>
        </section>
      )}
      {weatherError && (
        <p className="feedback error" role="alert">
          天气暂不可用：{weatherError}
        </p>
      )}
      <section className="panel map-places-preview-panel">
        <div className="section-title">
          <h2 className="inline-icon-heading">
            <IconMapPin size={18} />
            空间点位与路线预览
          </h2>
          <span>{selected.length} 个已选点位 · {places.length} 个搜索结果</span>
        </div>
        <div className="map-places-viewport">
          <EditorialMap
            center={mapCenter}
            centerCoordSystem={selected[0] || places[0] ? "bd09" : "gcj02"}
            destinationName={region}
            tripId={tripId}
            days={previewDays}
            nearbyPois={nearbyMapPois}
            externalRouteLegs={externalRouteLegs}
            isCoastal={false}
            readOnly
            showDegradeToggle={false}
          />
        </div>
      </section>
      <div className="bento-grid-12">
        <div className="span-7">
          {lastSearch && (
            <div className="places-results-toolbar">
              <div className="places-results-heading">
                <strong>
                  {lastSearch.query || "景点"} · 第 {lastSearch.page + 1} 批
                </strong>
                <span>
                  {places.length} 个可选地点 · 已选 {selected.length} 个
                </span>
              </div>
              <button
                type="button"
                className="ghost-btn"
                disabled={busy}
                onClick={() => void refreshPlaces()}
              >
                <IconRefresh size={15} />
                {busy ? "正在刷新…" : "刷新地点（下一批）"}
              </button>
            </div>
          )}
          {refreshNotice && (
            <p className="feedback places-refresh-notice" role="status">
              {refreshNotice}
            </p>
          )}
          <div className="signal-grid">
            {places.map((p, i) => (
              <article className="panel" key={p.id ?? i}>
                <h2>{p.name}</h2>
                <p>{p.address}</p>
                {(p.openingHours || p.ticketPriceCents != null) && (
                  <div className="metric-chips">
                    {p.openingHours && (
                      <span className="metric-chip">
                        <span>开放：{p.openingHours}</span>
                      </span>
                    )}
                    {p.ticketPriceCents != null && (
                      <span className="metric-chip">
                        <span>参考票价：{money(p.ticketPriceCents)}</span>
                      </span>
                    )}
                  </div>
                )}
                <p className="hint">
                  {p.latitude}, {p.longitude}（百度坐标）
                </p>
                <button
                  disabled={
                    busy ||
                    selected.length >= 12 ||
                    selected.some(
                      (s) =>
                        s.latitude === p.latitude && s.longitude === p.longitude,
                    )
                  }
                  onClick={() =>
                    save([...selected, { ...p, address: p.address ?? "" }])
                  }
                >
                  加入想去清单
                </button>
              </article>
            ))}
          </div>
          {updated && !places.length && (
            <section className="panel">
              <p>没有找到匹配地点，请换一个关键词。</p>
            </section>
          )}
        </div>
        <section className="panel span-5">
          <div className="section-title">
            <h2 className="inline-icon-heading">
              <IconRoute size={18} />
              想去的地点
            </h2>
            <span>{selected.length}/12</span>
          </div>
          {selected.map((p, i) => (
            <div className="cost-row" key={i}>
              <span>
                {p.name} · {p.address}
              </span>
              <button
                disabled={busy}
                onClick={() => save(selected.filter((_, j) => i !== j))}
              >
                移除
              </button>
            </div>
          ))}
          <p className="hint">
            这里只保存心愿清单，不把点击顺序当成最终顺序。路线预览会先给出建议顺序，正式顺序由 AI
            结合所选方案、开放时段和完整行程重新编排。
          </p>
          <div className="form-grid">
            <label className="full">
              路线方式（可手动覆盖智能推荐）
              <select
                value={routeMode}
                onChange={(event) =>
                  setRouteMode(
                    event.target.value as RouteTravelMode | "auto",
                  )
                }
              >
                <option value="auto">智能推荐（每段可不同）</option>
                <option value="driving">驾车</option>
                <option value="walking">步行</option>
                <option value="riding">骑行</option>
                <option value="transit">公共交通</option>
              </select>
            </label>
          </div>
          <div className="actions">
            <button
              className="primary"
              disabled={busy || selected.length < 2}
              onClick={() => void calculateRoute()}
            >
              {busy
                ? "查询中…"
                : `查询建议路线（${Math.max(0, selected.length - 1)}段）`}
            </button>
          </div>
          {routes.length > 0 && (
            <div className="feedback" role="status" style={{ marginTop: "1rem" }}>
              <strong>
                AI 建议路线预览 · {routes.length} 段 ·{" "}
                {(
                  routes.reduce((sum, route) => sum + route.distanceMeters, 0) /
                  1000
                ).toFixed(1)}{" "}
                公里 ·{" "}
                {routes.reduce(
                  (sum, route) => sum + route.durationMinutes,
                  0,
                )}{" "}
                分钟
              </strong>
              {cyclingAssessment &&
                (() => {
                  const advice = cyclingConclusion(
                      cyclingAssessment,
                      hasWalkingRuleLeg,
                      hasCyclingRuleLeg,
                  );
                  return advice ? (
                    <div className="cycling-condition-card">
                      <p className="warning-text">{advice}</p>
                    </div>
                  ) : null;
                })()}
              {routeImageUrl ? (
                <figure className="route-map-image-frame">
                  <div className="route-map-canvas">
                    <Image
                      src={routeImageUrl}
                      alt="路线底图"
                      width={720}
                      height={360}
                      unoptimized
                    />
                    <RouteMapPreview
                      variant="overlay"
                      legs={routes.map((route) => ({
                        id: route.id,
                        mode: route.recommendation.mode,
                        fromName: route.from.name,
                        toName: route.to.name,
                        from: route.from,
                        to: route.to,
                        polyline: route.polyline,
                      }))}
                    />
                  </div>
                  <figcaption>路线图</figcaption>
                </figure>
              ) : routeImageLoading ? (
                <div className="route-image-loading" role="status">
                  正在生成百度地图路线截图…
                </div>
              ) : (
                <>
                  <RouteMapPreview
                    legs={routes.map((route) => ({
                      id: route.id,
                      mode: route.recommendation.mode,
                      fromName: route.from.name,
                      toName: route.to.name,
                      from: route.from,
                      to: route.to,
                      polyline: route.polyline,
                    }))}
                  />
                  {routeImageError && (
                    <p className="hint">
                      百度地图静态截图暂不可用（{routeImageError}
                      ），当前显示根据百度轨迹坐标生成的路线示意图。
                    </p>
                  )}
                </>
              )}
              {routes.map((route, index) => (
                <article
                  className="route-leg-card"
                  key={`${route.id}-${index}`}
                >
                  <div className="section-title">
                    <h3>
                      {index + 1}. {route.from.name} → {route.to.name}
                    </h3>
                    <span className="pill">
                      {route.recommendation.source === "recommended"
                        ? "推荐"
                        : "手动"}{" "}
                      · {routeHeadlineLabel(route)}
                    </span>
                  </div>
                  <p className="route-leg-meta">
                    {(route.distanceMeters / 1000).toFixed(1)} 公里 ·{" "}
                    {route.durationMinutes} 分钟
                  </p>
                  <p className="route-fare-line">
                    <strong>
                      {route.fareInfo.cents == null
                        ? "费用：待核对"
                        : route.fareInfo.maxCents != null &&
                            route.fareInfo.maxCents >
                              route.fareInfo.cents
                          ? `参考费用：${money(route.fareInfo.cents)}–${money(route.fareInfo.maxCents)}`
                          : `参考费用：${money(route.fareInfo.cents)}`}
                    </strong>
                  </p>
                  {route.mode === "transit" &&
                    route.transitSegments &&
                    route.transitSegments.length > 0 && (
                      <div className="transit-plan">
                        <div className="section-title">
                          <strong>百度地图乘车方案</strong>
                          <span>
                            {(route.transferCount ?? 0) > 0
                              ? `换乘 ${route.transferCount} 次`
                              : "无需换乘"}
                          </span>
                        </div>
                        <ol>
                          {route.transitSegments.map((segment, segmentIndex) => (
                            <li
                              className={`transit-segment ${segment.kind}`}
                              key={`${segmentIndex}-${segment.instruction}`}
                            >
                              <span className="transit-segment-number">
                                {segmentIndex + 1}
                              </span>
                              <div>
                                <strong>{segment.label}</strong>
                                {segment.kind === "walking" ? (
                                  <p>
                                    步行{" "}
                                    {segment.distanceMeters >= 1000
                                      ? `${(segment.distanceMeters / 1000).toFixed(1)} 公里`
                                      : `${Math.round(segment.distanceMeters)} 米`}
                                  </p>
                                ) : (
                                  <p>
                                    {segment.fromName && segment.toName
                                      ? `${segment.fromName} 上车 → ${segment.toName} 下车`
                                      : segment.instruction}
                                    {segment.stopCount != null
                                      ? ` · 坐 ${segment.stopCount} 站`
                                      : ""}
                                  </p>
                                )}
                              </div>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                </article>
              ))}
            </div>
          )}
          {routeError && (
            <p className="feedback error" role="alert">
              {routeError}
            </p>
          )}
        </section>
      </div>
    </AppShell>
  );
}
