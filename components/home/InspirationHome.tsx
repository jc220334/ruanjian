"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { resolveScenicCityStamp } from "@/components/journal/TravelWidgets";
import { MyTripsSection } from "@/components/my-trips-section";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import {
  IconArrowRight,
  IconClock,
  IconCompass,
  IconEye,
  IconGitBranch,
  IconMap,
  IconMapPin,
  IconSearch,
  IconShare,
  IconShield,
  IconSparkles,
  IconUsers,
} from "@/components/ui-icons";
import { CURATED_TRIP_PLANS } from "@/lib/editorial-trips";
import type { TripPlan, TripThemeKey } from "@/types/editorial-trip";

type DaysFilter = "all" | "2" | "3";
type BudgetFilter = "all" | "low" | "mid" | "high";
type CardVariant = "photo" | "poster" | "route-map" | "ticket";

const HERO_FEATURED_TRIP = CURATED_TRIP_PLANS[1] ?? CURATED_TRIP_PLANS[0];

const CARD_VARIANTS: Record<string, CardVariant> = {
  "suzhou-canal": "poster",
  "guilin-karst": "route-map",
  "nanjing-qinhuai": "ticket",
};

const THEME_OPTIONS: Array<{ key: TripThemeKey | "all"; label: string }> = [
  { key: "all", label: "全部" },
  { key: "coastal", label: "看海" },
  { key: "ancient", label: "古城" },
  { key: "food", label: "美食" },
  { key: "indoor", label: "避雨" },
];

const DAYS_OPTIONS: Array<{ key: DaysFilter; label: string }> = [
  { key: "all", label: "不限天数" },
  { key: "2", label: "2 天周末" },
  { key: "3", label: "3 天小长假" },
];

const BUDGET_OPTIONS: Array<{ key: BudgetFilter; label: string }> = [
  { key: "all", label: "不限预算" },
  { key: "low", label: "¥800 以内" },
  { key: "mid", label: "¥800–1500" },
  { key: "high", label: "¥1500 以上" },
];

const ORIGIN_OPTIONS = [
  "all",
  "北京",
  "上海",
  "广州·深圳",
  "成都·重庆",
  "武汉·郑州",
];

function shortStopName(name: string): string {
  const cleaned = name.replace(/（.*?）|\(.*?\)/g, "").trim();
  return cleaned.length > 7 ? `${cleaned.slice(0, 6)}…` : cleaned;
}

function renderCardActions(trip: TripPlan) {
  return (
    <div className="bento-dest-actions">
      <Link
        href={`/trip/${encodeURIComponent(trip.id)}`}
        className="bento-action-pill primary"
      >
        <IconMap size={13} />
        <span>行程地图</span>
      </Link>
      <Link
        href={`/share/${encodeURIComponent(trip.id)}`}
        className="bento-action-pill"
      >
        <IconEye size={13} />
        <span>看游记</span>
      </Link>
    </div>
  );
}

export function InspirationHome({ databaseMode }: { databaseMode: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [themeFilter, setThemeFilter] = useState<TripThemeKey | "all">("all");
  const [daysFilter, setDaysFilter] = useState<DaysFilter>("all");
  const [budgetFilter, setBudgetFilter] = useState<BudgetFilter>("all");
  const [originFilter, setOriginFilter] = useState<string>("all");

  const hasActiveFilters =
    Boolean(query.trim()) ||
    themeFilter !== "all" ||
    daysFilter !== "all" ||
    budgetFilter !== "all" ||
    originFilter !== "all";

  const filteredTrips = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CURATED_TRIP_PLANS.filter((item) => {
      if (themeFilter !== "all" && !(item.themes ?? []).includes(themeFilter)) {
        return false;
      }
      if (daysFilter === "2" && item.days.length !== 2) {
        return false;
      }
      if (daysFilter === "3" && item.days.length < 3) {
        return false;
      }
      const budget = item.estimatedBudgetYuan ?? 800;
      if (budgetFilter === "low" && budget > 800) return false;
      if (budgetFilter === "mid" && (budget <= 800 || budget > 1500)) {
        return false;
      }
      if (budgetFilter === "high" && budget <= 1500) return false;

      if (
        originFilter !== "all" &&
        !(item.recommendedOrigins ?? []).some((o) => o.city === originFilter)
      ) {
        return false;
      }

      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.destination.name.toLowerCase().includes(q) ||
        (item.region ?? "").toLowerCase().includes(q) ||
        (item.subtitle ?? "").toLowerCase().includes(q) ||
        item.days.some((d) =>
          d.items.some(
            (spot) =>
              spot.name.toLowerCase().includes(q) ||
              spot.tags.some((t) => t.toLowerCase().includes(q)),
          ),
        )
      );
    });
  }, [query, themeFilter, daysFilter, budgetFilter, originFilter]);

  // 默认画廊剔除首屏主推路线，剩余 9 条恰成 4×3（首卡 2×2 + 8 张常规卡）无重复无空洞
  const displayTrips = useMemo(() => {
    if (hasActiveFilters) return filteredTrips;
    return CURATED_TRIP_PLANS.filter((t) => t.id !== HERO_FEATURED_TRIP.id);
  }, [filteredTrips, hasActiveFilters]);

  const resetFilters = () => {
    setQuery("");
    setThemeFilter("all");
    setDaysFilter("all");
    setBudgetFilter("all");
    setOriginFilter("all");
  };

  const handleQuickCreate = (e: FormEvent) => {
    e.preventDefault();
    const raw = query.trim();
    if (!raw) {
      document
        .getElementById("inspiration-bento")
        ?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    if (filteredTrips.length > 0) {
      router.push(`/trip/${encodeURIComponent(filteredTrips[0].id)}`);
      return;
    }
    router.push(`/trips/new?destination=${encodeURIComponent(raw)}`);
  };

  const heroStopCount = HERO_FEATURED_TRIP.days.reduce(
    (s, d) => s + d.items.length,
    0,
  );
  const submitLabel =
    query.trim() && filteredTrips.length === 0 ? "去新建行程" : "查看灵感";

  return (
    <div className="editorial-home-root">
      <SiteHeader />

      <main>
        {/* 旅行明信片首屏与快速规划入口 */}
        <div className="home-hero-surface">
          <section className="home-hero-band">
            <div className="home-hero-copy">
              <h1>
                挑个好地方，
                <br />
                和朋友轻松出发。
              </h1>
              <p className="home-hero-lead">
                看实景、看地图、问 AI 随手调路线，和同伴把周末的吃住行一次定好。
              </p>

              <form className="home-search-dock" onSubmit={handleQuickCreate}>
                <IconSearch size={18} className="search-icon" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜精选城市或玩法（如杭州、西湖、西安、看海…）"
                  aria-label="搜索精选目的地或玩法"
                />
                <button type="submit" className="primary">
                  <span>{submitLabel}</span>
                  <IconArrowRight size={15} />
                </button>
              </form>

              <div className="home-quick-links">
                <span className="home-quick-links-label">常逛：</span>
                <button
                  type="button"
                  className="home-quick-chip"
                  onClick={() => setThemeFilter("coastal")}
                >
                  去海边吹风
                </button>
                <button
                  type="button"
                  className="home-quick-chip"
                  onClick={() => setThemeFilter("indoor")}
                >
                  下雨不愁室内游
                </button>
                <Link
                  href="/trips/demo-five-person/collaborate"
                  className="home-quick-chip"
                >
                  <IconUsers size={12} />
                  <span>五人青岛示例</span>
                </Link>
              </div>
            </div>

            <div className="home-hero-preview">
              <Link
                href={`/trip/${HERO_FEATURED_TRIP.id}`}
                className="hero-featured-card"
              >
                <Image
                  src={HERO_FEATURED_TRIP.coverUrl!}
                  alt={HERO_FEATURED_TRIP.title}
                  fill
                  priority
                  sizes="(max-width: 1024px) 100vw, 520px"
                  className="object-cover"
                />
                <div className="hero-featured-scrim" />
                <div className="hero-featured-top">
                  <span className="glass-badge">
                    <IconMapPin size={13} />
                    {HERO_FEATURED_TRIP.region}
                  </span>
                  <span className="glass-badge tabular-nums">
                    {HERO_FEATURED_TRIP.days.length} 天 · {heroStopCount} 站
                  </span>
                </div>
                <div className="hero-featured-bottom">
                  <span className="hero-featured-kicker">本周主推</span>
                  <h2>{HERO_FEATURED_TRIP.title}</h2>
                  <p>{HERO_FEATURED_TRIP.subtitle}</p>
                  <span className="hero-featured-link">
                    查看完整路线
                    <IconArrowRight size={14} />
                  </span>
                </div>
              </Link>
            </div>
          </section>
        </div>

        {/* 精选路线画廊与四维旅行筛选 */}
        <section id="inspiration-bento" className="home-bento-section">
          <div className="section-head-row">
            <div>
              <h2>精选周末灵感路线</h2>
              <p>
                点开任意目的地即可在地图上排路线，和同伴一起改天数、换餐厅。
              </p>
            </div>
            <span className="bento-count tabular-nums">
              {hasActiveFilters
                ? `匹配 ${filteredTrips.length} 条路线`
                : `共 ${CURATED_TRIP_PLANS.length} 条精选路线`}
            </span>
          </div>

          <div
            className="home-filter-bar"
            role="region"
            aria-label="路线筛选条件"
          >
            <div className="home-filter-group">
              <span className="home-filter-label">主题</span>
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className={
                    themeFilter === opt.key
                      ? "home-filter-chip active"
                      : "home-filter-chip"
                  }
                  onClick={() => setThemeFilter(opt.key)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="home-filter-group">
              <span className="home-filter-label">天数</span>
              {DAYS_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className={
                    daysFilter === opt.key
                      ? "home-filter-chip active"
                      : "home-filter-chip"
                  }
                  onClick={() => setDaysFilter(opt.key)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="home-filter-group">
              <span className="home-filter-label">人均</span>
              {BUDGET_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className={
                    budgetFilter === opt.key
                      ? "home-filter-chip active"
                      : "home-filter-chip"
                  }
                  onClick={() => setBudgetFilter(opt.key)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="home-filter-group">
              <label
                className="home-filter-label"
                htmlFor="home-origin-select"
              >
                出发城市
              </label>
              <select
                id="home-origin-select"
                className="home-filter-select"
                value={originFilter}
                onChange={(e) => setOriginFilter(e.target.value)}
              >
                <option value="all">不限出发地</option>
                {ORIGIN_OPTIONS.filter((c) => c !== "all").map((city) => (
                  <option key={city} value={city}>
                    {city}出发
                  </option>
                ))}
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                className="home-filter-reset"
                onClick={resetFilters}
              >
                清空筛选
              </button>
            )}
          </div>

          {displayTrips.length === 0 ? (
            <div className="home-empty-search">
              <p>
                {query.trim()
                  ? `精选库暂未收录「${query.trim()}」的现成模板，点击下方可带着该目的地直接发起真实规划。`
                  : "当前筛选条件下没有完全匹配的路线，可以放宽天数或预算试试。"}
              </p>
              <div className="actions" style={{ marginTop: 0 }}>
                {query.trim() && (
                  <Link
                    className="button primary"
                    href={`/trips/new?destination=${encodeURIComponent(query.trim())}`}
                  >
                    带「{query.trim()}」去新建行程
                  </Link>
                )}
                <button type="button" onClick={resetFilters}>
                  重置筛选条件
                </button>
              </div>
            </div>
          ) : (
            <div
              className={`editorial-bento-grid ${hasActiveFilters ? "is-filtered" : ""}`}
            >
              {displayTrips.map((trip, index) => {
                const useBentoSpan = !hasActiveFilters;
                const isLead = useBentoSpan && index === 0;
                const variant: CardVariant = hasActiveFilters
                  ? "photo"
                  : (CARD_VARIANTS[trip.id] ?? "photo");
                const stopCount = trip.days.reduce(
                  (acc, d) => acc + d.items.length,
                  0,
                );
                const paceLabel =
                  trip.pace === "relaxed"
                    ? "松弛慢游"
                    : trip.pace === "balanced"
                      ? "节奏平衡"
                      : "高效打卡";
                const originHint =
                  originFilter !== "all"
                    ? trip.recommendedOrigins?.find(
                        (o) => o.city === originFilter,
                      )?.travelHint
                    : null;
                const flatStops = trip.days.flatMap((d) => d.items).slice(0, 4);

                if (variant === "poster") {
                  const stamp = resolveScenicCityStamp(trip.destination.name);
                  return (
                    <article
                      key={trip.id}
                      className="bento-dest-card variant-poster"
                    >
                      <div className="bento-variant-inner">
                        <div className="bento-variant-top">
                          <span className="bento-poster-kicker">
                            {trip.destination.name} · 手账摘录
                          </span>
                          <span className="bento-poster-stamp tabular-nums">
                            {stamp.code}
                          </span>
                        </div>
                        <Link
                          href={`/trip/${encodeURIComponent(trip.id)}`}
                          className="bento-variant-link"
                        >
                          <h3>{trip.title}</h3>
                          <ul className="bento-poster-stops">
                            {flatStops.slice(0, 3).map((spot, sIdx) => (
                              <li key={spot.id}>
                                <span className="tabular-nums">
                                  0{sIdx + 1}
                                </span>
                                {spot.name}
                              </li>
                            ))}
                          </ul>
                        </Link>
                        <div className="bento-dest-footer is-light">
                          <div className="bento-dest-meta tabular-nums">
                            <span>
                              ¥{trip.estimatedBudgetYuan ?? 680} 起 ·{" "}
                              {trip.days.length}天{stopCount}站
                            </span>
                          </div>
                          {renderCardActions(trip)}
                        </div>
                      </div>
                    </article>
                  );
                }

                if (variant === "route-map") {
                  return (
                    <article
                      key={trip.id}
                      className="bento-dest-card variant-route-map"
                    >
                      <div className="bento-variant-inner">
                        <div className="bento-variant-top">
                          <span className="bento-map-badge">
                            <IconMapPin size={12} />
                            {trip.destination.name} · 路线速览
                          </span>
                          <span className="bento-map-price tabular-nums">
                            ¥{trip.estimatedBudgetYuan ?? 680} 起
                          </span>
                        </div>
                        <Link
                          href={`/trip/${encodeURIComponent(trip.id)}`}
                          className="bento-variant-link"
                        >
                          <h3>{trip.title}</h3>
                          <svg
                            className="bento-route-sketch"
                            viewBox="0 0 260 64"
                            fill="none"
                            aria-hidden="true"
                          >
                            <path
                              d="M 24 44 C 72 8, 118 56, 166 24 C 194 6, 214 38, 236 28"
                              stroke="currentColor"
                              strokeWidth="2.4"
                              strokeDasharray="5 5"
                              strokeLinecap="round"
                            />
                            {[
                              { x: 24, y: 44 },
                              { x: 96, y: 31 },
                              { x: 166, y: 24 },
                              { x: 236, y: 28 },
                            ].map((pt, i) => (
                              <g key={i}>
                                <circle
                                  cx={pt.x}
                                  cy={pt.y}
                                  r="8"
                                  fill="var(--bg-surface)"
                                  stroke="currentColor"
                                  strokeWidth="2.2"
                                />
                                <text
                                  x={pt.x}
                                  y={pt.y + 3.5}
                                  textAnchor="middle"
                                  fontSize="9"
                                  fontWeight="700"
                                  fill="currentColor"
                                >
                                  {i + 1}
                                </text>
                              </g>
                            ))}
                          </svg>
                          <p className="bento-route-names">
                            {flatStops
                              .slice(0, 3)
                              .map((s) => shortStopName(s.name))
                              .join(" → ")}
                          </p>
                        </Link>
                        <div className="bento-dest-footer is-light">
                          <div className="bento-dest-meta tabular-nums">
                            <span>
                              {trip.days.length} 天 · {paceLabel}
                            </span>
                          </div>
                          {renderCardActions(trip)}
                        </div>
                      </div>
                    </article>
                  );
                }

                if (variant === "ticket") {
                  const stamp = resolveScenicCityStamp(trip.destination.name);
                  const hint =
                    trip.recommendedOrigins?.[0]?.travelHint ?? "高铁直达周末游";
                  return (
                    <article
                      key={trip.id}
                      className="bento-dest-card variant-ticket"
                    >
                      <div className="bento-ticket-shell">
                        <div className="bento-ticket-head">
                          <div>
                            <span className="bento-ticket-code tabular-nums">
                              {stamp.code}
                            </span>
                            <span className="bento-ticket-city">
                              {trip.destination.name} · {hint}
                            </span>
                          </div>
                          <div className="bento-ticket-thumb">
                            <Image
                              src={
                                trip.coverUrl ??
                                "/images/china/nanjing-qinhuai.jpg"
                              }
                              alt={trip.title}
                              fill
                              sizes="84px"
                              className="object-cover"
                            />
                          </div>
                        </div>
                        <div className="bento-ticket-perforation" />
                        <Link
                          href={`/trip/${encodeURIComponent(trip.id)}`}
                          className="bento-variant-link bento-ticket-body"
                        >
                          <h3>{trip.title}</h3>
                          <p>{trip.subtitle}</p>
                        </Link>
                        <div className="bento-dest-footer is-light bento-ticket-foot">
                          <div className="bento-dest-meta tabular-nums">
                            <span>
                              ¥{trip.estimatedBudgetYuan ?? 680} ·{" "}
                              {trip.days.length}天{stopCount}站
                            </span>
                          </div>
                          {renderCardActions(trip)}
                        </div>
                      </div>
                    </article>
                  );
                }

                return (
                  <article
                    key={trip.id}
                    className={`bento-dest-card ${isLead ? "is-lead" : ""}`}
                  >
                    <Image
                      src={
                        trip.coverUrl ?? "/images/china/qingdao-xiaoyushan.jpg"
                      }
                      alt={trip.title}
                      fill
                      sizes={
                        isLead
                          ? "(max-width: 768px) 100vw, 50vw"
                          : "(max-width: 768px) 100vw, 25vw"
                      }
                      className="object-cover bento-dest-img"
                    />
                    <div className="bento-dest-scrim" />

                    <div className="bento-dest-overlay">
                      <Link
                        href={`/trip/${encodeURIComponent(trip.id)}`}
                        className="bento-dest-media-link"
                        aria-label={`进入 ${trip.destination.name} 行程规划：${trip.title}`}
                      >
                        <div className="bento-dest-top">
                          <span className="glass-badge">
                            <span
                              className="accent-dot"
                              style={{
                                backgroundColor: trip.destination.themeAccent,
                              }}
                              aria-hidden="true"
                            />
                            {trip.destination.name}
                            {originHint ? ` · ${originHint}` : ""}
                          </span>
                          <span className="glass-badge tabular-nums">
                            ¥{trip.estimatedBudgetYuan ?? 680} 起
                          </span>
                        </div>

                        <div className="bento-dest-content">
                          <h3>{trip.title}</h3>
                          <p>{trip.subtitle}</p>
                        </div>
                      </Link>

                      <div className="bento-dest-footer">
                        <div className="bento-dest-meta tabular-nums">
                          <span>
                            <IconClock size={12} />
                            {trip.days.length} 天 · {stopCount} 站
                          </span>
                          <span>{paceLabel}</span>
                        </div>
                        {renderCardActions(trip)}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* 多人共创介绍 */}
        <section className="home-collab-showcase">
          <div className="collab-showcase-card">
            <div className="collab-showcase-copy">
              <h2>一个人逛灵感，一群人也能无痛定行程</h2>
              <p>
                各自保留返程时间与预算底线，群聊记录直接整理成偏好，对三套方案投票后自动拆分早晚班车次，花销账本透明
                AA。
              </p>
              <div className="collab-feature-pills">
                <span>
                  <IconGitBranch size={14} />
                  共同主线 + 个人分轨
                </span>
                <span>
                  <IconShield size={14} />
                  不绑卡不代扣 · 费用透明分摊
                </span>
                <span>
                  <IconSparkles size={14} />
                  雨天或临时改期局部重排
                </span>
              </div>
              <div className="actions">
                <Link className="button primary" href="/trips/new">
                  <IconCompass size={15} />
                  新建多人旅行
                </Link>
                <Link
                  className="button"
                  href="/trips/demo-five-person/collaborate"
                >
                  <IconUsers size={15} />
                  看看五人青岛协作示例
                </Link>
                <Link className="button" href="/share/demo-five-person">
                  <IconShare size={15} />
                  看五人游记
                </Link>
              </div>
            </div>

            <div className="collab-mini-preview">
              <div className="mini-rail-card">
                <div className="mini-rail-head">
                  <strong>五人青岛 · 分轨返程示例</strong>
                  <span>5 位同伴</span>
                </div>
                <div className="rail-preview-row">
                  <span>
                    <i className="dot-accent" aria-hidden="true" />
                    周六 14:35 共同高铁集结出发
                  </span>
                  <span className="row-meta tabular-nums">5 人</span>
                </div>
                <div className="rail-preview-row branch">
                  <span>
                    <i className="dot-branch" aria-hidden="true" />
                    周日 18:10 早班提前返程分支
                  </span>
                  <span className="row-meta">小王</span>
                </div>
                <div className="rail-preview-row branch">
                  <span>
                    <i className="dot-branch" aria-hidden="true" />
                    周日 21:20 晚班自由返程分支
                  </span>
                  <span className="row-meta">小李</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <MyTripsSection databaseMode={databaseMode} />
      </main>

      <SiteFooter />
    </div>
  );
}
