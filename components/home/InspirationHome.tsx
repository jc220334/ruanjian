"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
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
import {
  CURATED_TRIP_PLANS,
  inferCityProfile,
  saveLocalTripDraft,
} from "@/lib/editorial-trips";
import { ACCENT_PALETTES, resolveDestinationAccent } from "@/lib/theme-accents";
import type { TripPlan, TripThemeKey } from "@/types/editorial-trip";

type DaysFilter = "all" | "2" | "3";
type BudgetFilter = "all" | "low" | "mid" | "high";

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
  { key: "low", label: "¥700 以内" },
  { key: "mid", label: "¥700–850" },
  { key: "high", label: "¥850 以上" },
];

const ORIGIN_OPTIONS = [
  "all",
  "北京",
  "上海",
  "广州·深圳",
  "成都·重庆",
  "武汉·郑州",
];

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
      const budget = item.estimatedBudgetYuan ?? 700;
      if (budgetFilter === "low" && budget > 700) return false;
      if (budgetFilter === "mid" && (budget < 700 || budget > 850)) return false;
      if (budgetFilter === "high" && budget <= 850) return false;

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
      router.push(`/trip/${CURATED_TRIP_PLANS[0].id}`);
      return;
    }
    const existing = CURATED_TRIP_PLANS.find(
      (t) =>
        t.destination.name.includes(raw) || raw.includes(t.destination.name),
    );
    if (existing) {
      router.push(`/trip/${existing.id}`);
      return;
    }

    const accentKey = resolveDestinationAccent(raw);
    const profile = inferCityProfile(raw);
    const customId = `custom-${Date.now().toString(36).slice(-6)}`;
    const base = CURATED_TRIP_PLANS[0];
    const draft: TripPlan = {
      ...base,
      id: customId,
      title: `${raw}周末慢游计划`,
      subtitle: `为你初拟的 ${raw} 两日出发草稿，可随时增删改`,
      region: raw,
      coverUrl: profile.coverUrl,
      accentKey,
      destination: {
        name: raw,
        themeAccent: ACCENT_PALETTES[accentKey].hex,
        center: profile.center,
      },
      isCoastal: profile.isCoastal,
      days: base.days.map((d, idx) => ({
        ...d,
        summary: idx === 0 ? `${raw}城市初探与主线漫步` : `${raw}地道风味与轻松收尾`,
        items: d.items.map((spot, sIdx) => ({
          ...spot,
          id: `${customId}-${idx}-${sIdx}`,
          coverUrl: profile.coverUrl,
          coordinates: [
            Number((profile.center[0] + (sIdx - 1) * 0.012).toFixed(4)),
            Number((profile.center[1] + (idx === 0 ? 0.006 : -0.006)).toFixed(4)),
          ],
        })),
      })),
    };
    saveLocalTripDraft(draft);
    router.push(`/trip/${customId}`);
  };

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
                placeholder="搜城市或玩法，如青岛、西湖、看海…"
                aria-label="搜索目的地或输入想去的城市"
              />
              <button type="submit" className="primary">
                <span>开始规划</span>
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
              <Link href="/trips/demo-five-person/collaborate" className="home-quick-chip">
                <IconUsers size={12} />
                <span>五人青岛示例</span>
              </Link>
            </div>
          </div>

          <div className="home-hero-preview">
            <Link
              href={`/trip/${CURATED_TRIP_PLANS[0].id}`}
              className="hero-featured-card"
            >
              <Image
                src={CURATED_TRIP_PLANS[0].coverUrl!}
                alt={CURATED_TRIP_PLANS[0].title}
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 520px"
                className="object-cover"
              />
              <div className="hero-featured-scrim" />
              <div className="hero-featured-top">
                <span className="glass-badge">
                  <IconMapPin size={13} />
                  {CURATED_TRIP_PLANS[0].region}
                </span>
                <span className="glass-badge tabular-nums">
                  {CURATED_TRIP_PLANS[0].days.length} 天 ·{" "}
                  {CURATED_TRIP_PLANS[0].days.reduce((s, d) => s + d.items.length, 0)} 站
                </span>
              </div>
              <div className="hero-featured-bottom">
                <h2>{CURATED_TRIP_PLANS[0].title}</h2>
                <p>{CURATED_TRIP_PLANS[0].subtitle}</p>
                <div className="hero-featured-cta">
                  <span>开始规划路线</span>
                  <IconArrowRight size={15} />
                </div>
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
              共 {filteredTrips.length} 条精选路线
            </span>
          </div>

          <div className="home-filter-bar" role="region" aria-label="路线筛选条件">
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
              <label className="home-filter-label" htmlFor="home-origin-select">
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

          {filteredTrips.length === 0 ? (
            <div className="home-empty-search">
              <p>
                {query.trim()
                  ? `暂无完全匹配的精选路线，可以直接为「${query.trim()}」新建一份周末路线草稿。`
                  : "当前筛选条件下没有完全匹配的路线，可以放宽天数或预算试试。"}
              </p>
              <div className="actions" style={{ marginTop: 0 }}>
                {query.trim() && (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      const form = { preventDefault() {} } as FormEvent;
                      handleQuickCreate(form);
                    }}
                  >
                    立即创建「{query.trim()}」路线
                  </button>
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
              {filteredTrips.map((trip, index) => {
                const useBentoSpan = !hasActiveFilters;
                const isLead = useBentoSpan && index === 0;
                const isTall = useBentoSpan && (index === 3 || index === 6);
                const isWide =
                  useBentoSpan && index === filteredTrips.length - 1 && filteredTrips.length === 10;
                const stopCount = trip.days.reduce(
                  (acc, d) => acc + d.items.length,
                  0,
                );
                const originHint =
                  originFilter !== "all"
                    ? trip.recommendedOrigins?.find((o) => o.city === originFilter)
                        ?.travelHint
                    : null;

                return (
                  <article
                    key={trip.id}
                    className={`bento-dest-card ${isLead ? "is-lead" : ""} ${isTall ? "is-tall" : ""} ${isWide ? "is-wide" : ""}`}
                  >
                    <Link
                      href={`/trip/${encodeURIComponent(trip.id)}`}
                      className="bento-dest-media-link"
                      aria-label={`进入 ${trip.destination.name} 行程规划：${trip.title}`}
                    >
                      <Image
                        src={trip.coverUrl ?? "/images/china/qingdao-zhanqiao.jpg"}
                        alt={trip.title}
                        fill
                        sizes={
                          isLead || isWide
                            ? "(max-width: 768px) 100vw, 50vw"
                            : "(max-width: 768px) 100vw, 25vw"
                        }
                        className="object-cover bento-dest-img"
                      />
                      <div className="bento-dest-scrim" />

                      <div className="bento-dest-top">
                        <span className="glass-badge">
                          <span
                            className="accent-dot"
                            style={{ backgroundColor: trip.destination.themeAccent }}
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
                        <div className="bento-dest-meta tabular-nums">
                          <span>
                            <IconClock size={12} />
                            {trip.days.length} 天 · {stopCount} 站
                          </span>
                          <span>
                            {trip.pace === "relaxed"
                              ? "松弛慢游"
                              : trip.pace === "balanced"
                                ? "节奏平衡"
                                : "高效打卡"}
                          </span>
                        </div>
                      </div>
                    </Link>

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
                各自保留返程时间与预算底线，群聊记录直接整理成偏好，对三套方案投票后自动拆分早晚班车次，花销账本透明 AA。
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
                {!databaseMode && (
                  <>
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
                  </>
                )}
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
