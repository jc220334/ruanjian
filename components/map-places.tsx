"use client";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import {
  IconCalendar,
  IconCloudSun,
  IconFileText,
  IconLayers,
  IconMapPin,
  IconRefresh,
  IconRoute,
  IconUsers,
} from "@/components/ui-icons";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  dateTime,
  identityKey,
  LONG_REQUEST_TIMEOUT_MS,
  money,
  request,
} from "@/lib/web-client";
import { sortPlacesForVisitPreview } from "@/lib/ai/itinerary-planning";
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
  summary: string;
};
type RouteSearchResult = {
  routes: RouteResult[];
  cached: boolean;
  metadata: { source: string; fetchedAt: string };
};
type DisplayRoute = RouteResult & {
  cached: boolean;
  metadata: { source: string; fetchedAt: string };
};
type DestinationRecommendation = {
  city: string;
  region: string;
  theme: string;
  whyFit: string;
  estimatedTotalPerPersonCents: number;
  distanceKm: number | null;
  withinBudget: boolean | null;
};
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
    [routeMode, setRouteMode] = useState("driving"),
    [routes, setRoutes] = useState<
      Array<DisplayRoute & { fromName: string; toName: string }>
    >([]),
    [routeError, setRouteError] = useState(""),
    [recommendationBusy, setRecommendationBusy] = useState(false),
    [recommendationError, setRecommendationError] = useState(""),
    [recommendationSummary, setRecommendationSummary] = useState(""),
    [recommendations, setRecommendations] = useState<
      DestinationRecommendation[]
    >([]),
    [recommendationNotice, setRecommendationNotice] = useState(""),
    [lastSearch, setLastSearch] = useState<{
      region: string;
      query: string;
      page: number;
    } | null>(null),
    [refreshNotice, setRefreshNotice] = useState("");
  const recommendationFormRef = useRef<HTMLFormElement | null>(null);
  const queryInputRef = useRef<HTMLInputElement | null>(null);
  const seenPlacesRef = useRef<Place[]>([]);
  // 演示旅行需要携带演示身份头；正式旅行由 Cookie 识别，此值为空。
  const actor = () => {
    try {
      return sessionStorage.getItem(identityKey(tripId)) ?? "";
    } catch {
      return "";
    }
  };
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
    try {
      const orderedSelected = sortPlacesForVisitPreview(selected);
      const legs = orderedSelected.slice(0, -1);
      const results = await mapWithConcurrency(
        legs,
        ROUTE_CONCURRENCY,
        async (origin, index) => {
          const destination = orderedSelected[index + 1];
          const value = await request<RouteSearchResult>(
            "/api/maps/routes",
            actor(),
            {
              method: "POST",
              timeoutMs: 30000,
              body: JSON.stringify({
                tripId,
                mode: routeMode,
                city: origin.city || region.trim() || undefined,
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
            },
          );
          const firstRoute = value.routes[0];
          if (!firstRoute) {
            throw new Error(
              `${origin.name} 到 ${destination.name} 没有可用路线`,
            );
          }
          return {
            ...firstRoute,
            cached: value.cached,
            metadata: value.metadata,
            fromName: origin.name,
            toName: destination.name,
          };
        },
      );
      setRoutes(results);
    } catch (e) {
      setRouteError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function recommendCities() {
    if (recommendationBusy) return;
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
  return (
    <AppShell
      modeBadge="百度地图 & 天气实况"
      title="把想去的地方，放进计划。"
      subtitle="你只需挑选想去的地点；AI 会根据开放时间、路程、票价和方案类型重新决定游览顺序。"
      navItems={[
        {
          id: "collaborate",
          label: "整理共识",
          href: `/trips/${tripId}/collaborate`,
          icon: <IconUsers size={16} />,
          stepIndex: 1,
        },
        {
          id: "plans",
          label: "比较方案",
          href: `/trips/${tripId}/plans`,
          icon: <IconLayers size={16} />,
          stepIndex: 2,
        },
        {
          id: "plan",
          label: "共享行程",
          href: `/trips/${tripId}/plan`,
          icon: <IconCalendar size={16} />,
          stepIndex: 3,
        },
      ]}
      secondaryItems={[
        {
          id: "map",
          label: "地点与天气",
          href: `/trips/${tripId}/map`,
          icon: <IconMapPin size={16} />,
          active: true,
        },
        {
          id: "materials",
          label: "群聊与截图",
          href: `/trips/${tripId}/materials`,
          icon: <IconFileText size={16} />,
        },
        {
          id: "transport",
          label: "交通截图",
          href: `/trips/${tripId}/transport`,
          icon: <IconRoute size={16} />,
        },
      ]}
      sidebarFooter={
        <div className="identity-bar-meta">
          <p className="muted">
            已选地点草稿自动保存在当前标签页，最多支持 12 个地点。
          </p>
        </div>
      }
      headerActions={
        <Link className="button" href={`/trips/${tripId}/plans`}>
          返回候选方案
        </Link>
      }
      footerText="周末共创 · 地点与路线参考"
      footerNote="地点与路线信息不代表门票或交通余票库存"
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
            disabled={busy || !lastSearch}
            onClick={() => void refreshPlaces()}
          >
            <IconRefresh size={15} />
            刷新景点（下一批）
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
        {refreshNotice && (
          <p className="feedback" role="status">
            {refreshNotice}
          </p>
        )}
        {recommendationNotice && (
          <p className="feedback" role="status">
            {recommendationNotice}
          </p>
        )}
        {recommendations.length > 0 && (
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
        )}
        {recommendationSummary && (
          <p className="hint">
            {recommendationSummary}
            。费用为 AI 估算，距离为百度坐标之间的直线距离。
          </p>
        )}
        {lastSearch && places.length > 0 && (
          <p className="hint">
            当前为第 {lastSearch.page + 1} 批搜索结果；刷新会用下一批替换当前卡片。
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
      <div className="bento-grid-12">
        <div className="span-7">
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
              路线方式
              <select
                value={routeMode}
                onChange={(e) => setRouteMode(e.target.value)}
              >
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
              {routes.map((route, index) => (
                <article key={`${route.id}-${index}`}>
                  <h3>
                    {index + 1}. {route.fromName} → {route.toName}
                  </h3>
                  <p>
                    {(route.distanceMeters / 1000).toFixed(1)} 公里 ·{" "}
                    {route.durationMinutes} 分钟
                  </p>
                  <p>{route.summary}</p>
                  <p className="hint">
                    来源：{route.metadata.source} ·{" "}
                    {dateTime(route.metadata.fetchedAt)}
                    {route.cached ? " · 缓存结果" : ""}
                  </p>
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
