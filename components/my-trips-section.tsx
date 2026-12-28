"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  IconArrowRight,
  IconCalendar,
  IconMapPin,
  IconPlus,
  IconUsers,
} from "@/components/ui-icons";
import {
  deleteLocalTripDraft,
  loadAllLocalTripDrafts,
} from "@/lib/editorial-trips";
import { dateTime, request } from "@/lib/web-client";
import type { TripPlan } from "@/types/editorial-trip";
import type { MyTripListItem, MyTripListResponse, TripStatus } from "@/types/trip";

const STATUS_LABEL: Record<TripStatus, string> = {
  draft: "筹备中",
  collecting: "收集想法",
  planning: "比选方案",
  confirmed: "已定方案",
  traveling: "出行中",
  completed: "已完成",
};

export function MyTripsSection({ databaseMode = false }: { databaseMode?: boolean }) {
  const [trips, setTrips] = useState<MyTripListItem[]>([]);
  const [localDrafts, setLocalDrafts] = useState<TripPlan[]>([]);
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState("");

  async function removeDatabaseTrip(trip: MyTripListItem) {
    const isOrganizer = trip.myRole === "organizer";
    const confirmed = window.confirm(
      isOrganizer
        ? `确定移除“${trip.title}”吗？\n\n你是发起人，这会删除整趟多人计划及所有成员数据，且无法恢复。`
        : `确定从列表中移除“${trip.title}”吗？\n\n你将以普通成员身份退出该计划，其他成员仍可继续协作。`,
    );
    if (!confirmed) return;

    const key = `trip-${trip.tripId}`;
    setRemovingKey(key);
    setRemoveError("");
    try {
      if (isOrganizer) {
        await request<{ deletedTripId: string }>(
          `/api/trips/${encodeURIComponent(trip.tripId)}`,
          "",
          { method: "DELETE" },
        );
      } else {
        await request<{ removedMemberId: string; selfLeft: boolean }>(
          `/api/trips/${encodeURIComponent(trip.tripId)}/members/${encodeURIComponent(trip.myMemberId)}`,
          "",
          { method: "DELETE" },
        );
      }
      setTrips((current) =>
        current.filter((item) => item.tripId !== trip.tripId),
      );
    } catch (error) {
      setRemoveError(
        error instanceof Error ? error.message : "移除计划失败，请重试",
      );
    } finally {
      setRemovingKey(null);
    }
  }

  function removeLocalDraft(draft: TripPlan) {
    if (
      !window.confirm(
        `确定移除本地草稿“${draft.title}”吗？\n\n该草稿会从当前浏览器中删除，且无法恢复。`,
      )
    ) {
      return;
    }
    deleteLocalTripDraft(draft.id);
    setLocalDrafts((current) =>
      current.filter((item) => item.id !== draft.id),
    );
  }

  useEffect(() => {
    let active = true;
    const drafts = loadAllLocalTripDrafts();
    const rafId = requestAnimationFrame(() => {
      if (active) setLocalDrafts(drafts);
    });

    if (databaseMode) {
      request<MyTripListResponse>("/api/trips", "")
        .then((res) => {
          if (active && !res.isDemo && Array.isArray(res.trips)) {
            setTrips(res.trips);
          }
        })
        .catch(() => {
          // 首页静默降级，不阻断游客首屏体验
        });
    }

    return () => {
      active = false;
      cancelAnimationFrame(rafId);
    };
  }, [databaseMode]);

  const hasAny = trips.length > 0 || localDrafts.length > 0 || !databaseMode;

  return (
    <section id="my-trips" className="my-trips-section" aria-label="我的行程">
      <div className="my-trips-head">
        <div>
          <h2>我的行程</h2>
          <p>你新建的多人行程和刚编辑过的路线草稿都会保存在这里，随时回来接着改。</p>
        </div>
        <Link className="button" href="/trips/new">
          <IconPlus size={14} />
          <span>新建旅行</span>
        </Link>
      </div>

      {removeError && (
        <p className="feedback error" role="alert">
          {removeError}
        </p>
      )}

      {!hasAny ? (
        <div className="my-trips-empty">
          <div>
            <strong>还没有保存的行程</strong>
            <p>点上方任意精选路线即可直接开始调整，或新建一趟多人同行计划。</p>
          </div>
          <Link className="button primary" href="/trips/new">
            开始新建旅行
          </Link>
        </div>
      ) : (
        <div className="my-trips-grid">
          {trips.map((trip) => (
            <article key={trip.tripId} className="trip-card">
              <Link href={trip.nextPage} className="trip-card-main">
                <div className="trip-card-top">
                  <span className="trip-status-badge">
                    <i className="trip-status-dot" aria-hidden="true" />
                    {STATUS_LABEL[trip.status] ?? trip.status}
                  </span>
                  <span className="trip-card-role">
                    {trip.myMemberName} · {trip.myRole === "organizer" ? "发起人" : "同伴"}
                  </span>
                </div>
                <h3>{trip.title}</h3>
                <p className="trip-card-meta">
                  <IconMapPin size={14} />
                  <span>
                    {trip.origin}出发
                    {trip.destinationPreference ? ` → ${trip.destinationPreference}` : ""}
                  </span>
                </p>
                <p className="trip-card-meta tabular-nums">
                  <IconCalendar size={14} />
                  <span>
                    {dateTime(trip.startAt)} — {dateTime(trip.endAt)}
                  </span>
                </p>
              </Link>
              <div className="trip-card-foot">
                <span className="trip-card-meta tabular-nums">
                  <IconUsers size={14} />
                  <span>
                    {trip.memberCount} 人
                    {trip.currentVersion > 0 ? ` · v${trip.currentVersion}` : " · 筹备中"}
                  </span>
                </span>
                <div className="trip-card-actions">
                  <button
                    type="button"
                    className="trip-card-remove"
                    disabled={removingKey === `trip-${trip.tripId}`}
                    onClick={() => void removeDatabaseTrip(trip)}
                  >
                    {removingKey === `trip-${trip.tripId}` ? "移除中…" : "移除"}
                  </button>
                  <Link href={trip.nextPage} className="trip-card-enter">
                    继续规划
                    <IconArrowRight size={13} />
                  </Link>
                </div>
              </div>
            </article>
          ))}

          {localDrafts.map((draft) => (
            <article key={`draft-${draft.id}`} className="trip-card">
              <Link
                href={`/trip/${encodeURIComponent(draft.id)}`}
                className="trip-card-main"
              >
                <div className="trip-card-top">
                  <span className="trip-status-badge is-draft">
                    <i className="trip-status-dot" aria-hidden="true" />
                    本地草稿
                  </span>
                  <span className="trip-card-role">{draft.destination.name}</span>
                </div>
                <h3>{draft.title}</h3>
                <p className="trip-card-meta tabular-nums">
                  <IconMapPin size={14} />
                  <span>
                    {draft.days.length} 天 ·{" "}
                    {draft.days.reduce((sum, d) => sum + d.items.length, 0)} 个地点
                  </span>
                </p>
                <p className="trip-card-meta tabular-nums">
                  <IconCalendar size={14} />
                  <span>
                    {draft.dateRange.start} — {draft.dateRange.end}
                  </span>
                </p>
              </Link>
              <div className="trip-card-foot">
                <span className="trip-card-meta tabular-nums">
                  {draft.estimatedBudgetYuan ? `约 ¥${draft.estimatedBudgetYuan}/人` : "随时可改"}
                </span>
                <div className="trip-card-actions">
                  <button
                    type="button"
                    className="trip-card-remove"
                    onClick={() => removeLocalDraft(draft)}
                  >
                    移除
                  </button>
                  <Link
                    href={`/trip/${encodeURIComponent(draft.id)}`}
                    className="trip-card-enter"
                  >
                    打开行程
                    <IconArrowRight size={13} />
                  </Link>
                </div>
              </div>
            </article>
          ))}

          {!databaseMode && (
            <article className="trip-card">
              <Link href="/trip/demo-five-person" className="trip-card-main">
                <div className="trip-card-top">
                  <span className="trip-status-badge is-demo">
                    <i className="trip-status-dot" aria-hidden="true" />
                    示例行程
                  </span>
                  <span className="trip-card-role">5 人协作 · 青岛</span>
                </div>
                <h3>五人青岛周末两日行</h3>
                <p className="trip-card-meta">
                  <IconMapPin size={14} />
                  <span>北京出发 → 青岛 · 含早晚班分轨返程</span>
                </p>
                <p className="trip-card-meta tabular-nums">
                  <IconCalendar size={14} />
                  <span>周六 14:35 — 周日 21:20</span>
                </p>
              </Link>
              <div className="trip-card-foot">
                <span className="trip-card-meta tabular-nums">
                  <IconUsers size={14} />
                  <span>5 位同伴</span>
                </span>
                <Link href="/trip/demo-five-person" className="trip-card-enter">
                  打开查看
                  <IconArrowRight size={13} />
                </Link>
              </div>
            </article>
          )}
        </div>
      )}
    </section>
  );
}
