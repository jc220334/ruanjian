"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BrandMark } from "@/components/brand-mark";
import { TransitConnector } from "@/components/canvas/TransitConnector";
import { BudgetDonutChart } from "@/components/journal/TravelWidgets";
import { EditorialMap } from "@/components/map/EditorialMap";
import { useTheme } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/ui/ThemeControls";
import {
  IconCalendar,
  IconCheck,
  IconChevronLeft,
  IconClock,
  IconCopy,
  IconGitBranch,
  IconHeart,
  IconMap,
  IconMapPin,
  IconSparkles,
  IconUsers,
} from "@/components/ui-icons";
import { cloneTripToLocal } from "@/lib/editorial-trips";
import { resolveDestinationAccent } from "@/lib/theme-accents";
import { copyText } from "@/lib/web-client";
import {
  tripCanvasActions,
  useTripCanvasStore,
} from "@/stores/useTripCanvasStore";
import type { TripPlan } from "@/types/editorial-trip";

export function ShareEditorialView({ trip }: { trip: TripPlan }) {
  const router = useRouter();
  const { setAccent } = useTheme();
  const activeDayIndex = useTripCanvasStore((s) => s.activeDayIndex);

  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(trip.likes ?? 96);
  const [copyNotice, setCopyNotice] = useState("");

  useEffect(() => {
    const key = trip.accentKey ?? resolveDestinationAccent(trip.destination.name);
    setAccent(key, false);
    tripCanvasActions.reset(1);
  }, [trip.accentKey, trip.destination.name, setAccent]);

  const totalStops = trip.days.reduce((sum, d) => sum + d.items.length, 0);
  const sightCost = trip.days
    .flatMap((d) => d.items)
    .filter((i) => i.category === "sight")
    .reduce((s, i) => s + (i.estimatedCostYuan ?? 0) * 100, 0);
  const foodCost = trip.days
    .flatMap((d) => d.items)
    .filter((i) => i.category === "food" || i.category === "cafe")
    .reduce((s, i) => s + (i.estimatedCostYuan ?? 0) * 100, 0);
  const otherCost = Math.max(
    0,
    (trip.estimatedBudgetYuan ?? 680) * 100 - sightCost - foodCost,
  );

  const handleLike = () => {
    if (liked) {
      setLiked(false);
      setLikeCount((c) => Math.max(0, c - 1));
    } else {
      setLiked(true);
      setLikeCount((c) => c + 1);
    }
  };

  const handleForkToWorkbench = () => {
    const cloned = cloneTripToLocal(trip);
    router.push(`/trip/${encodeURIComponent(cloned.id)}`);
  };

  const handleCopyShareLink = async () => {
    const shareUrl =
      typeof window !== "undefined" ? window.location.href : `/share/${trip.id}`;
    const ok = await copyText(shareUrl);
    setCopyNotice(
      ok
        ? "杂志分享链接已复制，发给同行伙伴即可打开阅读与复刻。"
        : `请手动复制分享链接：${shareUrl}`,
    );
  };

  return (
    <div className="share-editorial-root">
      {/* 悬浮毛玻璃顶栏 */}
      <header className="share-floating-header glass-panel">
        <div className="share-head-left">
          <Link href="/" className="wb-back-link" aria-label="返回灵感探索首页">
            <IconChevronLeft size={16} />
            <BrandMark />
          </Link>
          <span className="share-edition-label">电子行程杂志 · 只读分享</span>
        </div>

        <div className="share-head-actions">
          <button
            type="button"
            className={`glass-pill-btn ${liked ? "is-liked" : ""}`}
            onClick={handleLike}
            aria-pressed={liked}
          >
            <IconHeart
              size={15}
              fill={liked ? "currentColor" : "none"}
            />
            <span className="tabular-nums">{likeCount}</span>
          </button>

          <button
            type="button"
            className="glass-pill-btn"
            onClick={() => void handleCopyShareLink()}
          >
            <IconCopy size={15} />
            <span className="hide-sm">复制链接</span>
          </button>

          <button
            type="button"
            className="glass-pill-btn accent"
            onClick={handleForkToWorkbench}
          >
            <IconSparkles size={15} />
            <span>一键复刻路线</span>
          </button>

          <ThemeToggle compact />
        </div>
      </header>

      {copyNotice && (
        <div className="share-toast glass-panel" role="status">
          <IconCheck size={15} />
          <span>{copyNotice}</span>
        </div>
      )}

      {/* 杂志风封面 Hero */}
      <section className="share-cover-hero">
        <Image
          src={trip.coverUrl ?? "/images/china/qingdao-zhanqiao.jpg"}
          alt={trip.title}
          fill
          priority
          sizes="100vw"
          className="object-cover"
        />
        <div className="share-cover-scrim" />
        <div className="share-cover-inner">
          <div className="share-cover-badges">
            <span className="glass-badge">
              <IconMapPin size={13} />
              {trip.region ?? trip.destination.name}
            </span>
            <span className="glass-badge tabular-nums">
              <IconCalendar size={13} />
              {trip.dateRange.start} — {trip.dateRange.end}
            </span>
          </div>

          <h1>{trip.title}</h1>
          {trip.subtitle && <p className="share-cover-sub">{trip.subtitle}</p>}

          <dl className="share-fact-grid tabular-nums">
            <div>
              <dt>天数节奏</dt>
              <dd>
                {trip.days.length} 天 ·{" "}
                {trip.pace === "relaxed"
                  ? "松弛慢游"
                  : trip.pace === "balanced"
                    ? "张弛平衡"
                    : "充实打卡"}
              </dd>
            </div>
            <div>
              <dt>精选站点数</dt>
              <dd>{totalStops} 个地点</dd>
            </div>
            <div>
              <dt>参考预算</dt>
              <dd>
                {trip.estimatedBudgetYuan
                  ? `约 ¥${trip.estimatedBudgetYuan}/人`
                  : "按需自选"}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* 杂志主体：全览地图 + 分日游记 */}
      <main className="share-main-container">
        <section className="share-map-card" aria-label="完整路线空间图">
          <div className="share-map-head">
            <div>
              <h2>路线空间总览</h2>
              <p>点击天数胶囊或地图点位，查看每日动线与站点详情</p>
            </div>
            <div className="wb-day-tabs" role="group" aria-label="筛选地图天数">
              {trip.days.map((d) => (
                <button
                  key={d.dayIndex}
                  type="button"
                  className={
                    activeDayIndex === d.dayIndex
                      ? "wb-day-tab active"
                      : "wb-day-tab"
                  }
                  onClick={() => {
                    tripCanvasActions.setActiveDay(d.dayIndex);
                    if (d.items.length > 0) {
                      tripCanvasActions.fitBounds(
                        d.items.map((i) => i.coordinates),
                      );
                    }
                  }}
                >
                  Day {d.dayIndex}
                </button>
              ))}
            </div>
          </div>

          <div className="share-map-overview-grid">
            <div className="share-map-viewport">
              <EditorialMap
                center={trip.destination.center}
                days={trip.days}
                isCoastal={trip.isCoastal}
                readOnly
                showDegradeToggle={false}
              />
            </div>
            <div className="share-donut-aside">
              <BudgetDonutChart
                title="预估行程预算构成"
                totalCents={(trip.estimatedBudgetYuan ?? 680) * 100}
                memberCount={1}
                segments={[
                  {
                    label: "交通与住宿",
                    cents: otherCost,
                    color: "var(--accent-destination)",
                  },
                  {
                    label: "餐饮咖啡",
                    cents: foodCost,
                    color: "var(--branch-accent)",
                  },
                  {
                    label: "门票体验",
                    cents: sightCost,
                    color: "#7aaec2",
                  },
                ]}
              />
            </div>
          </div>
        </section>

        {/* 分日杂志排版 */}
        <div className="share-days-editorial">
          {trip.days.map((day) => (
            <section
              key={day.dayIndex}
              className="share-day-chapter"
              aria-label={`Day ${day.dayIndex}`}
            >
              <div className="share-chapter-head">
                <span className="day-pill">Day {day.dayIndex}</span>
                <h2>{day.date}</h2>
                <p>{day.summary}</p>
              </div>

              <div className="share-chapter-items">
                {day.items.map((item, idx) => (
                  <div key={item.id} className="share-item-block">
                    <article
                      className={`share-spot-card ${item.isBranch ? "is-branch" : ""}`}
                      onMouseEnter={() => {
                        tripCanvasActions.setActiveDay(day.dayIndex);
                        tripCanvasActions.setHoveredItem(item.id);
                        tripCanvasActions.flyTo(item.coordinates);
                      }}
                      onMouseLeave={() => tripCanvasActions.setHoveredItem(null)}
                    >
                      <div className="share-spot-media">
                        <Image
                          src={item.coverUrl}
                          alt={item.name}
                          fill
                          sizes="(max-width: 768px) 100vw, 340px"
                          className="object-cover"
                        />
                        <span className="share-spot-num tabular-nums">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                      </div>

                      <div className="share-spot-body">
                        <div className="share-spot-meta tabular-nums">
                          <span>
                            <IconClock size={13} />
                            {item.startTime ?? "全天"} · 停留 {item.durationMin} 分钟
                          </span>
                          {item.isBranch && (
                            <span className="card-branch-pill">
                              <IconGitBranch size={12} />
                              个人分支
                            </span>
                          )}
                          {typeof item.estimatedCostYuan === "number" && (
                            <span className="card-cost-tag">
                              {item.estimatedCostYuan === 0
                                ? "免费"
                                : `¥${item.estimatedCostYuan}`}
                            </span>
                          )}
                        </div>

                        <h3>{item.name}</h3>
                        {item.aiNote && (
                          <p className="share-spot-note">{item.aiNote}</p>
                        )}

                        {item.openHours && (
                          <p className="share-spot-hours tabular-nums">
                            开放参考：{item.openHours}
                            {item.address ? ` · ${item.address}` : ""}
                          </p>
                        )}

                        {item.tips && item.tips.length > 0 && (
                          <ul className="share-spot-tips">
                            {item.tips.map((tip) => (
                              <li key={tip}>{tip}</li>
                            ))}
                          </ul>
                        )}

                        <div className="share-spot-tags">
                          {item.tags.map((tag) => (
                            <span className="card-mini-tag" key={tag}>
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    </article>

                    {item.transitToNext && (
                      <TransitConnector
                        mode={item.transitToNext.mode}
                        durationMin={item.transitToNext.durationMin}
                        distanceKm={item.transitToNext.distanceKm}
                      />
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        {/* 底部同行者互动与复刻闭环 */}
        <section className="share-bottom-cta">
          <div>
            <h2>喜欢这份行程的节奏？</h2>
            <p>
              一键复刻到你的个人规划画布自由拖拽调整，或以此为起点邀请朋友共同投票定稿。
            </p>
          </div>
          <div className="actions" style={{ marginTop: 0 }}>
            <button
              type="button"
              className="button primary"
              onClick={handleForkToWorkbench}
            >
              <IconSparkles size={15} />
              <span>复刻到我的工作台</span>
            </button>
            <Link
              href={`/trip/${encodeURIComponent(trip.id)}`}
              className="button"
            >
              <IconMap size={15} />
              <span>打开交互编辑</span>
            </Link>
            <Link
              href={
                trip.collaborativeUrl ??
                `/trips/new?template=${encodeURIComponent(trip.id)}&destination=${encodeURIComponent(trip.destination.name)}`
              }
              className="button"
            >
              <IconUsers size={15} />
              <span>
                {trip.collaborativeUrl ? "进入多人协作板" : "发起多人共创"}
              </span>
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
