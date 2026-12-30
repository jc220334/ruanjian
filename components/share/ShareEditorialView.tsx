"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CollabInviteModal } from "@/components/canvas/CollabInviteModal";
import { TransitConnector } from "@/components/canvas/TransitConnector";
import { BudgetDonutChart } from "@/components/journal/TravelWidgets";
import { EditorialMap } from "@/components/map/DynamicEditorialMap";
import type { ResolvedDayRouteLeg } from "@/lib/maps/day-route-types";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import {
  IconCalendar,
  IconCheck,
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
import { copyText } from "@/lib/web-client";
import {
  tripCanvasActions,
  useTripCanvasStore,
} from "@/stores/useTripCanvasStore";
import type { TripPlan } from "@/types/editorial-trip";

export function ShareEditorialView({ trip }: { trip: TripPlan }) {
  const router = useRouter();
  const storeTripId = useTripCanvasStore((s) => s.activeTripId);
  const activeDayIndex = useTripCanvasStore((s) => s.activeDayIndex);

  const [resolvedByDay, setResolvedByDay] = useState<
    Record<number, ResolvedDayRouteLeg[]>
  >({});
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(trip.likes ?? 96);
  const [copyNotice, setCopyNotice] = useState("");
  const [collabModalOpen, setCollabModalOpen] = useState(false);

  useEffect(() => {
    tripCanvasActions.reset(1, trip.id);
    return () => {
      tripCanvasActions.reset(1, null);
    };
  }, [trip.id]);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem(`weekend:share-like:${trip.id}`);
        if (saved === "1") {
          setLiked(true);
          setLikeCount((trip.likes ?? 96) + 1);
        }
      } catch {
        // ignore storage errors
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [trip.id, trip.likes]);

  const handleDayRoutesResolved = useCallback(
    (dayIndex: number, legs: ResolvedDayRouteLeg[]) => {
      if (legs.length === 0) return;
      setResolvedByDay((prev) => ({
        ...prev,
        [dayIndex]: legs,
      }));
    },
    [],
  );

  const displayTrip = useMemo(() => {
    if (Object.keys(resolvedByDay).length === 0) return trip;
    return {
      ...trip,
      days: trip.days.map((day) => {
        const legs = resolvedByDay[day.dayIndex];
        if (!legs || day.items.length < 2) return day;
        const legById = new Map(legs.map((l) => [l.id, l]));
        return {
          ...day,
          items: day.items.map((item, idx) => {
            const next = day.items[idx + 1];
            if (!next) return item;
            const leg = legById.get(`${item.id}__${next.id}`) ?? legs[idx];
            if (!leg || leg.source !== "baidu") return item;
            return {
              ...item,
              transitToNext: {
                mode: leg.transitMode,
                durationMin: leg.durationMinutes,
                distanceKm: Number((leg.distanceMeters / 1000).toFixed(2)),
                summary: leg.summary,
                routeSource: "baidu" as const,
                baiduMode: leg.baiduMode,
              },
            };
          }),
        };
      }),
    };
  }, [trip, resolvedByDay]);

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
    const nextLiked = !liked;
    setLiked(nextLiked);
    setLikeCount((c) => (nextLiked ? c + 1 : Math.max(0, c - 1)));
    try {
      window.localStorage.setItem(
        `weekend:share-like:${trip.id}`,
        nextLiked ? "1" : "0",
      );
    } catch {
      // ignore storage errors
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

  const collaborativeTripId =
    trip.sourceTripId ??
    (trip.collaborativeUrl
      ? trip.collaborativeUrl.split("/")[2]
      : undefined);

  return (
    <div className="share-editorial-root">
      <SiteHeader
        tripNav={{
          tripId: trip.id,
          tripTitle: trip.title,
          destinationName: trip.destination.name,
          collaborativeTripId,
          activeTab: "share",
          actions: (
            <>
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
                className="glass-pill-btn"
                onClick={handleForkToWorkbench}
              >
                <IconSparkles size={15} />
                <span>复刻路线</span>
              </button>

              <button
                type="button"
                className="glass-pill-btn accent"
                onClick={() => setCollabModalOpen(true)}
              >
                <IconUsers size={15} />
                <span>拉朋友共创</span>
              </button>
            </>
          ),
        }}
      />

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
                  }}
                >
                  Day {d.dayIndex}
                </button>
              ))}
            </div>
          </div>

          <div className="share-map-overview-grid">
            <div className="share-map-viewport">
              {storeTripId === trip.id ? (
                <EditorialMap
                  key={trip.id}
                  center={displayTrip.destination.center}
                  centerCoordSystem={displayTrip.destination.coordSystem}
                  destinationName={displayTrip.destination.name}
                  days={displayTrip.days}
                  isCoastal={displayTrip.isCoastal}
                  onDayRoutesResolved={handleDayRoutesResolved}
                  readOnly
                  showDegradeToggle={false}
                />
              ) : (
                <div
                  className="workbench-skeleton-map"
                  style={{ minHeight: 360 }}
                  role="status"
                  aria-label="地图加载中"
                />
              )}
            </div>
            <div id="budget-overview" className="share-donut-aside">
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
          {displayTrip.days.map((day) => (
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
                        {item.participants && item.participants.length > 0 && (
                          <p className="share-spot-people">
                            <IconUsers size={13} />
                            <span>{item.participants.join("、")}</span>
                          </p>
                        )}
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
                        summary={item.transitToNext.summary}
                        routeSource={item.transitToNext.routeSource}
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
              <span>复制到我的行程</span>
            </button>
            <Link
              href={`/trip/${encodeURIComponent(trip.id)}`}
              className="button"
            >
              <IconMap size={15} />
              <span>继续调整路线</span>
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
                {trip.collaborativeUrl ? "打开同伴与共识" : "邀请同伴一起改"}
              </span>
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter />

      <CollabInviteModal
        trip={trip}
        open={collabModalOpen}
        onClose={() => setCollabModalOpen(false)}
      />
    </div>
  );
}
