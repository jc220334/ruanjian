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
export const placeDraftKey = (tripId: string) => `weekend:places:${tripId}`;
export function MapPlaces({ tripId }: { tripId: string }) {
  const [places, setPlaces] = useState<Place[]>([]),
    [selected, setSelected] = useState<Place[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [updated, setUpdated] = useState("");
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
    setBusy(true);
    setError("");
    try {
      const r = await request<{
        places: Place[];
        metadata: { fetchedAt: string };
      }>(
        `/api/maps/places?query=${encodeURIComponent(String(f.get("query")))}&region=${encodeURIComponent(String(f.get("region")))}`,
        "",
      );
      setPlaces(r.places);
      setUpdated(r.metadata.fetchedAt);
    } catch (e) {
      setError((e as Error).message);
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
          当前路线距离、驾车/公交/步行耗时尚未接入。不会将直线距离或模型估算冒充地图路线。
        </p>
      </section>
    </main>
  );
}
