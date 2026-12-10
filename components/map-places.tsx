"use client";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { dateTime, request } from "@/lib/web-client";
type Place = {
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
  id?: string;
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
export const placeDraftKey = (tripId: string) => `weekend:places:${tripId}`;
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
    [routeError, setRouteError] = useState("");
  useEffect(() => {
    try {
      const value = JSON.parse(
        sessionStorage.getItem(placeDraftKey(tripId)) ?? "[]",
      );
      if (Array.isArray(value)) queueMicrotask(() => setSelected(value));
    } catch {}
  }, [tripId]);
  async function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const nextRegion = String(f.get("region"));
    setBusy(true);
    setError("");
    setWeatherError("");
    try {
      const r = await request<{
        places: Place[];
        metadata: { fetchedAt: string };
      }>(
        `/api/maps/places?tripId=${encodeURIComponent(tripId)}&query=${encodeURIComponent(String(f.get("query")))}&region=${encodeURIComponent(nextRegion)}`,
        "",
      );
      setPlaces(r.places);
      setUpdated(r.metadata.fetchedAt);
      setRegion(nextRegion);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
    try {
      const value = await request<Weather>(
        `/api/weather?tripId=${encodeURIComponent(tripId)}&location=${encodeURIComponent(nextRegion)}`,
        "",
      );
      setWeather(value);
    } catch (e) {
      setWeather(null);
      setWeatherError((e as Error).message);
    }
  }
  async function calculateRoute() {
    if (selected.length < 2) {
      setRouteError("请至少选择两个地点后再查询路线。");
      return;
    }
    setBusy(true);
    setRouteError("");
    setRoutes([]);
    try {
      const legs = selected.slice(0, -1);
      const results = await Promise.all(
        legs.map(async (origin, index) => {
          const destination = selected[index + 1];
          const value = await request<RouteSearchResult>(
            "/api/maps/routes",
            "",
            {
              method: "POST",
              timeoutMs: 30000,
              body: JSON.stringify({
                tripId,
                mode: routeMode,
                city: region || undefined,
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
        }),
      );
      setRoutes(results);
    } catch (e) {
      setRouteError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function save(next: Place[]) {
    setSelected(next);
    sessionStorage.setItem(placeDraftKey(tripId), JSON.stringify(next));
  }
  return (
    <main className="travel-shell">
      <header className="travel-header">
        <Link className="brand" href={`/trips/${tripId}/collaborate`}>
          周末共创
        </Link>
        <Link className="button" href={`/trips/${tripId}/plans`}>
          返回候选方案
        </Link>
      </header>
      <section className="intro">
        <h1>把想去的地方，放进计划。</h1>
        <p>
          地点来自百度地图。选择仅保存到此标签页的行程草稿，生成最终行程时随请求提交。
        </p>
      </section>
      <form className="panel" onSubmit={search}>
        <div className="form-grid">
          <label>
            城市 / 地区
            <input required name="region" placeholder="青岛" />
          </label>
          <label>
            地点关键词
            <input required name="query" placeholder="博物馆 / 酒店 / 景点" />
          </label>
        </div>
        <button className="primary" disabled={busy}>
          {busy ? "搜索中…" : "搜索地点"}
        </button>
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
          <h2>{weather.location.name}真实天气</h2>
          {weather.now && (
            <p>
              当前：{weather.now.text ?? "未知"} ·{" "}
              {weather.now.temperatureC ?? "?"}℃ ·{" "}
              {weather.now.windDirection ?? ""} {weather.now.windClass ?? ""}
            </p>
          )}
          {weather.forecasts.slice(0, 5).map((day) => (
            <p key={day.date}>
              {day.date}：{day.dayText ?? "未知"} /{" "}
              {day.nightText ?? "未知"} · {day.lowC}~{day.highC}℃
            </p>
          ))}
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
      <div className="signal-grid">
        {places.map((p, i) => (
          <article className="panel" key={p.id ?? i}>
            <h2>{p.name}</h2>
            <p>{p.address}</p>
            <p>
              {p.latitude}, {p.longitude}（百度坐标）
            </p>
            <button
              disabled={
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
              加入行程草稿
            </button>
          </article>
        ))}
      </div>
      {updated && !places.length && <p>没有找到匹配地点，请换一个关键词。</p>}
      <section className="panel">
        <h2>已选地点 · {selected.length}/12</h2>
        {selected.map((p, i) => (
          <div className="cost-row" key={i}>
            <span>
              {p.name} · {p.address}
            </span>
            <button onClick={() => save(selected.filter((_, j) => i !== j))}>
              移除
            </button>
          </div>
        ))}
        <p className="hint">
          路线使用百度地图真实驾车、步行、骑行或公交结果。
        </p>
        <div className="form-grid">
          <label>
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
        <button
          className="primary"
          disabled={busy || selected.length < 2}
          onClick={() => void calculateRoute()}
        >
          {busy
            ? "查询中…"
            : `查询完整路线（${Math.max(0, selected.length - 1)}段）`}
        </button>
        {routes.length > 0 && (
          <div className="feedback" role="status">
            <strong>
              完整路线 · {routes.length} 段 ·{" "}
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
    </main>
  );
}
