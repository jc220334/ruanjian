"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import {
  AmbientAura,
  MotionReveal,
  SlidingTabs,
  SpotlightCard,
} from "@/components/motion/MotionPrimitives";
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
import type { TripThemeKey } from "@/types/editorial-trip";

type DaysFilter = "all" | "2" | "3";
type BudgetFilter = "all" | "low" | "mid" | "high";

const HERO_FEATURED_TRIP = CURATED_TRIP_PLANS[1] ?? CURATED_TRIP_PLANS[0];

const THEME_OPTIONS: Array<{ key: TripThemeKey | "all"; label: string }> = [
  { key: "all", label: "全部" },
  { key: "coastal", label: "看海" },
  { key: "ancient", label: "古城" },
  { key: "food", label: "美食" },
  { key: "indoor", label: "避雨" },
];

const BUDGET_OPTIONS: Array<{ key: BudgetFilter; label: string }> = [
  { key: "all", label: "不限预算" },
  { key: "low", label: "¥800 内" },
  { key: "mid", label: "¥800–1500" },
  { key: "high", label: "¥1500+" },
];

const ORIGIN_OPTIONS = [
  "all",
  "北京",
  "上海",
  "广州·深圳",
  "成都·重庆",
  "武汉·郑州",
];

function shortStop(name: string): string {
  return name.replace(/（.*?）|\(.*?\)/g, "").trim();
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
    query.trim() && filteredTrips.length === 0 ? "新建行程" : "探索路线";

  return (
    <div className="editorial-home-root">
      <SiteHeader />

      <main>
        {/* 氛围感旗舰首屏：AmbientAura + 分层悬浮视觉舞台 */}
        <section className="home-hero-surface">
          <AmbientAura />

          <div className="home-hero-band">
            <div className="home-hero-copy">
              <MotionReveal>
                <div className="home-hero-kicker">
                  <span className="hero-kicker-dot" aria-hidden="true" />
                  <span>漫游志 · 周末多人协作旅行指南</span>
                </div>
                <h1>
                  <span className="hero-title-line">挑个好地方</span>
                  <span className="hero-title-line">
                    和朋友
                    <span className="hero-title-emphasis">
                      <span className="hero-title-emphasis-text">轻松出发</span>
                    </span>
                  </span>
                </h1>
              </MotionReveal>
              <MotionReveal delay={70}>
                <p className="home-hero-lead">
                  实景地图直觉排线、AI 一键避雨顺路重排，让每个人的返程时间与预算底线都能被妥善照顾。
                </p>
              </MotionReveal>

              <MotionReveal delay={130}>
                <form
                  className="home-search-dock"
                  onSubmit={handleQuickCreate}
                  role="search"
                  aria-label="筛选目的地与出发信息"
                >
                  <div className="search-segment search-segment-query">
                    <span className="search-seg-label">目的地</span>
                    <div className="search-input-row">
                      <IconSearch size={15} className="search-icon" />
                      <input
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="杭州、西安、看海…"
                        aria-label="搜索精选目的地或玩法"
                      />
                    </div>
                  </div>

                  <span className="search-divider" aria-hidden="true" />

                  <div className="search-segment search-segment-select">
                    <span className="search-seg-label">天数</span>
                    <select
                      aria-label="出行天数"
                      value={daysFilter}
                      onChange={(e) => setDaysFilter(e.target.value as DaysFilter)}
                    >
                      <option value="all">不限</option>
                      <option value="2">2 天周末</option>
                      <option value="3">3 天小假</option>
                    </select>
                  </div>

                  <span className="search-divider" aria-hidden="true" />

                  <div className="search-segment search-segment-select">
                    <span className="search-seg-label">出发地</span>
                    <select
                      aria-label="出发城市"
                      value={originFilter}
                      onChange={(e) => setOriginFilter(e.target.value)}
                    >
                      <option value="all">不限</option>
                      {ORIGIN_OPTIONS.filter((c) => c !== "all").map((city) => (
                        <option key={city} value={city}>
                          {city}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button type="submit" className="primary search-submit-btn">
                    <span>{submitLabel}</span>
                    <IconArrowRight size={14} />
                  </button>
                </form>
              </MotionReveal>

              <MotionReveal delay={190}>
                <div className="home-quick-links">
                  <span className="home-quick-links-label">快捷直达</span>
                  <button
                    type="button"
                    className={
                      themeFilter === "coastal"
                        ? "home-quick-chip active"
                        : "home-quick-chip"
                    }
                    onClick={() =>
                      setThemeFilter(themeFilter === "coastal" ? "all" : "coastal")
                    }
                  >
                    去海边吹风
                  </button>
                  <button
                    type="button"
                    className={
                      themeFilter === "indoor"
                        ? "home-quick-chip active"
                        : "home-quick-chip"
                    }
                    onClick={() =>
                      setThemeFilter(themeFilter === "indoor" ? "all" : "indoor")
                    }
                  >
                    避雨室内游
                  </button>
                  <Link
                    href="/trip/demo-five-person"
                    className="home-quick-chip"
                  >
                    <IconUsers size={13} />
                    <span>五人青岛完整示例</span>
                  </Link>
                </div>
              </MotionReveal>
            </div>

            <div className="home-hero-stage">
              <MotionReveal delay={120} className="hero-stage-motion">
                <Link
                  href={`/trip/${HERO_FEATURED_TRIP.id}`}
                  className="hero-featured-card"
                >
                  <Image
                    src={HERO_FEATURED_TRIP.coverUrl!}
                    alt={HERO_FEATURED_TRIP.title}
                    fill
                    priority
                    sizes="(max-width: 1024px) 100vw, 540px"
                    className="object-cover hero-photo-animated"
                  />
                  <div className="hero-featured-scrim" />
                  <div className="hero-featured-top">
                    <span className="glass-badge">
                      <IconMapPin size={12} />
                      {HERO_FEATURED_TRIP.region}
                    </span>
                    <span className="glass-badge tabular-nums">
                      {HERO_FEATURED_TRIP.days.length} 天 · {heroStopCount} 站
                    </span>
                  </div>
                  <div className="hero-featured-bottom">
                    <h2>{HERO_FEATURED_TRIP.title}</h2>
                    <p>{HERO_FEATURED_TRIP.subtitle}</p>
                    <span className="hero-featured-link">
                      打开交互地图
                      <IconArrowRight size={14} />
                    </span>
                  </div>
                </Link>

                {/* 悬浮产品机制卡片栏（位于主推实景下方，零遮挡四角信息） */}
                <div className="hero-float-strip" aria-hidden="true">
                  <div className="hero-float-card float-card-a">
                    <span className="live-pulse-dot" />
                    <div>
                      <strong>AI 顺路优化</strong>
                      <span className="tabular-nums">单日少走 4.2 km</span>
                    </div>
                  </div>

                  <div className="hero-float-card float-card-b">
                    <div className="hero-mini-avatars">
                      <span>张</span>
                      <span>王</span>
                      <span>李</span>
                      <span>+2</span>
                    </div>
                    <div>
                      <strong>早晚班分轨已同步</strong>
                      <span>个人预算各自保密</span>
                    </div>
                  </div>
                </div>
              </MotionReveal>
            </div>
          </div>
        </section>

        {/* 精选路线画廊：物理弹簧 SlidingTabs + Pointer SpotlightCard */}
        <section id="inspiration-bento" className="home-bento-section">
          <div className="section-head-row">
            <div>
              <h2>精选周末灵感路线</h2>
              <p>点开任意目的地进入分屏地图工作台，和同伴实时改天数、换餐厅。</p>
            </div>
            <span className="bento-count tabular-nums">
              {hasActiveFilters
                ? `匹配 ${filteredTrips.length} 条`
                : `共 ${CURATED_TRIP_PLANS.length} 条精选`}
            </span>
          </div>

          <div
            className="home-filter-bar"
            role="region"
            aria-label="路线筛选条件"
          >
            <SlidingTabs
              items={THEME_OPTIONS}
              value={themeFilter}
              onChange={(next) => setThemeFilter(next)}
              ariaLabel="路线主题"
            />

            <div className="home-filter-budget">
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
          </div>

          {displayTrips.length === 0 ? (
            <div className="home-empty-search">
              <h3>
                {query.trim()
                  ? `暂未收录「${query.trim()}」的现成模板`
                  : "当前筛选条件下没有完全匹配的路线"}
              </h3>
              <p>
                {query.trim()
                  ? "你可以带着该目的地直接发起规划，系统会自动为你匹配路线与住宿参考。"
                  : "放宽预算、天数或出发城市限制试试看。"}
              </p>
              <div className="actions">
                {query.trim() && (
                  <Link
                    className="button primary"
                    href={`/trips/new?destination=${encodeURIComponent(query.trim())}`}
                  >
                    带「{query.trim()}」去新建行程
                  </Link>
                )}
                <button type="button" onClick={resetFilters}>
                  重置筛选
                </button>
              </div>
            </div>
          ) : (
            <div className="dest-card-grid">
              {displayTrips.map((trip, index) => {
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
                const previewRoute = trip.days
                  .flatMap((d) => d.items)
                  .slice(0, 3)
                  .map((s) => shortStop(s.name))
                  .join(" → ");

                return (
                  <MotionReveal key={trip.id} delay={Math.min(index * 55, 360)}>
                    <SpotlightCard className="dest-card">
                      <Link
                        href={`/trip/${encodeURIComponent(trip.id)}`}
                        className="dest-card-media"
                        aria-label={`进入 ${trip.destination.name} 行程规划：${trip.title}`}
                      >
                        <Image
                          src={
                            trip.coverUrl ?? "/images/china/qingdao-xiaoyushan.jpg"
                          }
                          alt={trip.title}
                          fill
                          sizes="(max-width: 720px) 100vw, (max-width: 1120px) 50vw, 33vw"
                          className="object-cover dest-card-img"
                        />
                        <div className="dest-card-media-scrim" />
                        <div className="dest-card-badges">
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
                            {trip.days.length} 天 · {stopCount} 站
                          </span>
                        </div>
                      </Link>

                      <div className="dest-card-body">
                        <Link
                          href={`/trip/${encodeURIComponent(trip.id)}`}
                          className="dest-card-copy"
                        >
                          <h3>{trip.title}</h3>
                          <p>{trip.subtitle}</p>
                        </Link>

                        {previewRoute && (
                          <div className="dest-card-route" title={previewRoute}>
                            <IconMapPin size={12} />
                            <span>{previewRoute}</span>
                          </div>
                        )}

                        <div className="dest-card-tags tabular-nums">
                          <span className="card-mini-tag">
                            <IconClock size={11} />
                            {paceLabel}
                          </span>
                          {trip.region && (
                            <span className="card-mini-tag">{trip.region}</span>
                          )}
                        </div>

                        <div className="dest-card-footer">
                          <div className="dest-card-price tabular-nums">
                            <strong>¥{trip.estimatedBudgetYuan ?? 680}</strong>
                            <span>/人起</span>
                          </div>
                          <div className="dest-card-actions">
                            <Link
                              href={`/share/${encodeURIComponent(trip.id)}`}
                              className="dest-action-btn"
                            >
                              <IconEye size={13} />
                              <span>游记</span>
                            </Link>
                            <Link
                              href={`/trip/${encodeURIComponent(trip.id)}`}
                              className="dest-action-btn primary"
                            >
                              <IconMap size={13} />
                              <span>排路线</span>
                            </Link>
                          </div>
                        </div>
                      </div>
                    </SpotlightCard>
                  </MotionReveal>
                );
              })}
            </div>
          )}
        </section>

        {/* 多人协作能力介绍：带流动光轨 SVG 分支演示 */}
        <section className="home-collab-showcase">
          <MotionReveal>
            <SpotlightCard className="collab-showcase-card">
              <div className="collab-showcase-copy">
                <h2>一个人逛灵感，一群人也能无痛定行程</h2>
                <p>
                  各自保留返程时间与预算底线，群聊记录自动整理成偏好与约束；投票选定后自动拆分早晚班分轨车次，花销账本透明 AA。
                </p>
                <div className="collab-feature-pills">
                  <span>
                    <IconGitBranch size={14} />
                    共同主干与个人分轨
                  </span>
                  <span>
                    <IconShield size={14} />
                    不绑卡不代扣 · 预算隐私保护
                  </span>
                  <span>
                    <IconSparkles size={14} />
                    降雨或临时改期局部重排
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
                    体验五人青岛协作示例
                  </Link>
                  <Link className="button ghost-btn" href="/share/demo-five-person">
                    <IconShare size={15} />
                    查看五人游记
                  </Link>
                </div>
              </div>

              <div className="collab-mini-preview" aria-label="主干与个人分轨示例">
                <div className="mini-rail-card">
                  <div className="mini-rail-head">
                    <strong>五人青岛 · 分轨返程示例</strong>
                    <span className="pill tabular-nums">5 位同伴</span>
                  </div>

                  <div className="rail-flow-diagram">
                    <svg
                      className="rail-flow-svg"
                      viewBox="0 0 26 116"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M 10 18 L 10 98"
                        stroke="var(--border-strong)"
                        strokeWidth="2"
                      />
                      <path
                        d="M 10 18 C 10 42, 22 44, 22 60"
                        stroke="var(--branch-accent)"
                        strokeWidth="2"
                        strokeDasharray="4 4"
                        className="route-flow-anim"
                      />
                      <path
                        d="M 10 18 C 10 64, 22 72, 22 98"
                        stroke="var(--branch-accent)"
                        strokeWidth="2"
                        strokeDasharray="4 4"
                        className="route-flow-anim"
                      />
                      <circle cx="10" cy="18" r="5" fill="var(--accent-destination)" />
                      <circle cx="22" cy="60" r="4" fill="var(--branch-accent)" />
                      <circle cx="22" cy="98" r="4" fill="var(--branch-accent)" />
                    </svg>

                    <div className="rail-preview-list">
                      <div className="rail-preview-row">
                        <span className="rail-row-label">
                          周六 14:35 共同高铁集结出发
                        </span>
                        <span className="row-meta tabular-nums">全员 5 人</span>
                      </div>
                      <div className="rail-preview-row branch">
                        <span className="rail-row-label">
                          周日 18:10 早班提前返程
                        </span>
                        <span className="row-meta branch-tag">小王</span>
                      </div>
                      <div className="rail-preview-row branch">
                        <span className="rail-row-label">
                          周日 21:20 晚班自由返程
                        </span>
                        <span className="row-meta branch-tag">小李</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </SpotlightCard>
          </MotionReveal>
        </section>

        <MyTripsSection databaseMode={databaseMode} />
      </main>

      <SiteFooter />
    </div>
  );
}
