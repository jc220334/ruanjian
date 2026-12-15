"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  IconArrowRight,
  IconCalendar,
  IconMapPin,
  IconUsers,
} from "@/components/ui-icons";
import { dateTime, request } from "@/lib/web-client";
import type { MyTripListItem, MyTripListResponse, TripStatus } from "@/types/trip";

const STATUS_LABEL: Record<TripStatus, string> = {
  draft: "筹备中",
  collecting: "收集想法",
  planning: "比选方案",
  confirmed: "已定方案",
  traveling: "出行中",
  completed: "已完成",
};

export function MyTripsSection() {
  const [trips, setTrips] = useState<MyTripListItem[]>([]);

  useEffect(() => {
    let active = true;
    request<MyTripListResponse>("/api/trips", "")
      .then((res) => {
        if (active && !res.isDemo && Array.isArray(res.trips)) {
          setTrips(res.trips);
        }
      })
      .catch(() => {
        // 首页静默降级，不阻断游客首屏体验
      });
    return () => {
      active = false;
    };
  }, []);

  if (!trips.length) {
    return null;
  }

  return (
    <section className="my-trips-section" aria-label="我参与的旅行">
      <div className="my-trips-head">
        <div>
          <h2>我参与的旅行</h2>
          <p className="hint" style={{ padding: 0, margin: "0.25rem 0 0" }}>
            多场旅行身份会自动分别保存，点击即可回到上次进度。
          </p>
        </div>
        <Link className="button" href="/trips/new">
          + 再建一个旅行
        </Link>
      </div>
      <div className="my-trips-grid">
        {trips.map((trip) => (
          <Link key={trip.tripId} href={trip.nextPage} className="trip-card">
            <div className="trip-card-top">
              <span className="pill">{STATUS_LABEL[trip.status] ?? trip.status}</span>
              <span className="trip-card-role">
                {trip.myMemberName} ·{" "}
                {trip.myRole === "organizer" ? "发起人" : "成员"}
              </span>
            </div>
            <h3>{trip.title}</h3>
            <p className="trip-card-meta">
              <IconMapPin size={14} />
              <span>
                {trip.origin}出发
                {trip.destinationPreference
                  ? ` → ${trip.destinationPreference}`
                  : ""}
              </span>
            </p>
            <p className="trip-card-meta">
              <IconCalendar size={14} />
              <span>
                {dateTime(trip.startAt)} — {dateTime(trip.endAt)}
              </span>
            </p>
            <div className="trip-card-foot">
              <span className="trip-card-meta">
                <IconUsers size={14} />
                <span>
                  {trip.memberCount} 人
                  {trip.currentVersion > 0
                    ? ` · v${trip.currentVersion}`
                    : " · 未发布"}
                </span>
              </span>
              <span className="trip-card-enter">
                继续协作
                <IconArrowRight size={14} />
              </span>
            </div>
          </Link>
        ))}
      </div>
      <div className="my-trips-canvas-links">
        {trips.slice(0, 3).map((trip) => (
          <Link
            key={`canvas-${trip.tripId}`}
            href={`/trip/${encodeURIComponent(trip.tripId)}`}
            className="glass-pill-btn"
          >
            打开「{trip.title}」空间画布
            <IconArrowRight size={13} />
          </Link>
        ))}
      </div>
    </section>
  );
}
