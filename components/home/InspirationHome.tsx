"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { BrandMark } from "@/components/brand-mark";
import { MyTripsSection } from "@/components/my-trips-section";
import { useTheme } from "@/components/theme-provider";
import { AccentSwatches, ThemeToggle } from "@/components/ui/ThemeControls";
import {
  IconArrowRight,
  IconClock,
  IconCompass,
  IconEye,
  IconGitBranch,
  IconMap,
  IconMapPin,
  IconPlus,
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
import { ACCENT_PALETTES, resolveDestinationAccent, type AccentKey } from "@/lib/theme-accents";
import type { TripPlan } from "@/types/editorial-trip";

export function InspirationHome({ databaseMode }: { databaseMode: boolean }) {
  const router = useRouter();
  const { setAccent } = useTheme();
  const [query, setQuery] = useState("");
  const [filterAccent, setFilterAccent] = useState<AccentKey | "all">("all");
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const filteredTrips = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CURATED_TRIP_PLANS.filter((item) => {
      const matchesAccent =
        filterAccent === "all" || item.accentKey === filterAccent;
      const matchesQuery =
        !q ||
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
        );
      return matchesAccent && matchesQuery;
    });
  }, [query, filterAccent]);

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
      title: `${raw}周末灵感漫游`,
      subtitle: `由空间画布即时生成的 ${raw} 两日初稿`,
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
        summary: idx === 0 ? `${raw}城市初探与慢游主线` : `${raw}地道风味与弹性收尾`,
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
    <main className="editorial-home-root">
      {/* 悬浮毛玻璃导航栏 */}
      <header className="editorial-nav glass-panel">
        <div className="editorial-nav-inner">
          <Link href="/" className="brand">
            <BrandMark />
            <span>
              漫游志 · 周末共创
              <small>空间感知旅行画布 & 多人协作</small>
            </span>
          </Link>

          <nav className="editorial-nav-links" aria-label="主导航">
            <a href="#inspiration-bento" className="nav-text-link">
              灵感精选
            </a>
            <Link
              href={`/trip/${CURATED_TRIP_PLANS[0].id}`}
              className="nav-text-link"
            >
              规划工作台
            </Link>
            <Link
              href={`/share/${CURATED_TRIP_PLANS[0].id}`}
              className="nav-text-link"
            >
              游记杂志
            </Link>
          </nav>

          <div className="editorial-nav-actions">
            <ThemeToggle compact />
            {!databaseMode && (
              <Link
                href="/trip/demo-five-person"
                className="glass-pill-btn hide-sm"
              >
                <IconUsers size={15} />
                <span>五人演示画布</span>
              </Link>
            )}
            <Link className="button primary" href="/trips/new">
              <IconPlus size={15} />
              <span>发起多人协作</span>
            </Link>
          </div>
        </div>
      </header>

      {/* 杂志封面主视觉与交互检索入口 */}
      <section className="home-hero-band">
        <div className="home-hero-copy">
          <h1>
            把风景、地图与同伴期待，
            <br />
            编排在同一张画布里。
          </h1>
          <p className="home-hero-lead">
            告别纯文本聊天框与来回切地图的割裂体验。在杂志级实拍、60fps 地理联动与流式 AI 编排之间，轻松决定下一次出发。
          </p>

          <form className="home-search-dock glass-panel" onSubmit={handleQuickCreate}>
            <IconSearch size={18} className="search-icon" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜城市或氛围（如：青岛、西湖、避雨室内、古城），回车即开画布…"
              aria-label="搜索目的地或输入新城市"
            />
            <button type="submit" className="primary">
              <span>进入工作台</span>
              <IconArrowRight size={15} />
            </button>
          </form>

          <div className="home-mood-row">
            <span className="home-mood-label">目的地情绪色：</span>
            <AccentSwatches
              showAllOption
              allActive={filterAccent === "all"}
              onSelectAll={() => setFilterAccent("all")}
              onChange={(key) => {
                setFilterAccent(key);
                setAccent(key);
              }}
            />
          </div>
        </div>

        {/* 右侧动态预览微视窗 */}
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
                2 Days · {CURATED_TRIP_PLANS[0].days.reduce((s, d) => s + d.items.length, 0)} 站
              </span>
            </div>
            <div className="hero-featured-bottom">
              <h2>{CURATED_TRIP_PLANS[0].title}</h2>
              <p>{CURATED_TRIP_PLANS[0].subtitle}</p>
              <div className="hero-featured-cta">
                <span>打开空间工作台</span>
                <IconArrowRight size={15} />
              </div>
            </div>
          </Link>
        </div>
      </section>

      {/* 杂志风 Bento Grid 目的地画廊 */}
      <section id="inspiration-bento" className="home-bento-section">
        <div className="section-head-row">
          <div>
            <h2>精选周末灵感路线</h2>
            <p>
              点击卡片即刻载入双栏空间规划画布；支持卡片悬停地图联动、跨天拖拽重排与流式 AI 微调。
            </p>
          </div>
          <span className="bento-count tabular-nums">
            共 {filteredTrips.length} 条策展路线
          </span>
        </div>

        {filteredTrips.length === 0 ? (
          <div className="home-empty-search">
            <p>未找到直接匹配的策展模板，你可以直接为「{query}」生成专属空间工作台。</p>
            <button
              type="button"
              className="primary"
              onClick={() => {
                const form = { preventDefault() {} } as FormEvent;
                handleQuickCreate(form);
              }}
            >
              立即创建「{query}」工作台
            </button>
          </div>
        ) : (
          <div className="editorial-bento-grid">
            {filteredTrips.map((trip, index) => {
              const isLead = index === 0;
              const isTall = index === 3 || index === 6;
              const stopCount = trip.days.reduce(
                (acc, d) => acc + d.items.length,
                0,
              );
              const isHover = hoveredId === trip.id;

              return (
                <article
                  key={trip.id}
                  className={`bento-dest-card ${isLead ? "is-lead" : ""} ${isTall ? "is-tall" : ""} ${isHover ? "is-hovered" : ""}`}
                  onMouseEnter={() => {
                    setHoveredId(trip.id);
                    if (trip.accentKey) setAccent(trip.accentKey, false);
                  }}
                  onMouseLeave={() => setHoveredId(null)}
                >
                  <Link
                    href={`/trip/${encodeURIComponent(trip.id)}`}
                    className="bento-dest-media-link"
                    aria-label={`进入 ${trip.destination.name} 行程工作台：${trip.title}`}
                  >
                    <Image
                      src={trip.coverUrl ?? "/images/china/qingdao-zhanqiao.jpg"}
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

                    <div className="bento-dest-top">
                      <span className="glass-badge">
                        <span
                          className="accent-dot"
                          style={{ backgroundColor: trip.destination.themeAccent }}
                          aria-hidden="true"
                        />
                        {trip.destination.name}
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
                              : "高效探索"}
                        </span>
                      </div>
                    </div>
                  </Link>

                  {/* 卡片悬浮微操作：直达杂志分享页或工作台 */}
                  <div className="bento-dest-actions">
                    <Link
                      href={`/trip/${encodeURIComponent(trip.id)}`}
                      className="bento-action-pill primary"
                    >
                      <IconMap size={13} />
                      <span>工作台</span>
                    </Link>
                    <Link
                      href={`/share/${encodeURIComponent(trip.id)}`}
                      className="bento-action-pill"
                    >
                      <IconEye size={13} />
                      <span>杂志预览</span>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 多人共创与透明分轨协作入口 */}
      <section className="home-collab-showcase">
        <div className="collab-showcase-card">
          <div className="collab-showcase-copy">
            <h2>一个人逛灵感，一群人也能无痛达成共识</h2>
            <p>
              保留每位同伴的返程时间底线与预算隐私，支持群聊截图提取、三套方案表态、早晚分轨独立成线以及真实消费 AA 结算。
            </p>
            <div className="collab-feature-pills">
              <span>
                <IconGitBranch size={14} />
                共同主干 + 个人分轨
              </span>
              <span>
                <IconShield size={14} />
                零自动扣款 · 显式确认
              </span>
              <span>
                <IconSparkles size={14} />
                行中突发变更局部重排
              </span>
            </div>
            <div className="actions">
              <Link className="button primary" href="/trips/new">
                <IconCompass size={15} />
                创建多人协作旅行
              </Link>
              {!databaseMode && (
                <>
                  <Link
                    className="button"
                    href="/trips/demo-five-person/collaborate"
                  >
                    <IconUsers size={15} />
                    体验五人青岛共识板
                  </Link>
                  <Link className="button" href="/share/demo-five-person">
                    <IconShare size={15} />
                    查看五人杂志游记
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

      {databaseMode && <MyTripsSection />}

      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <span>漫游志 · 周末共创</span>
          <span>杂志级视觉编排 · 空间实时同步 · 多人安心出发</span>
        </div>
      </footer>
    </main>
  );
}
