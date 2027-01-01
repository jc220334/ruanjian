"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CostLedger } from "@/components/cost-ledger";
import {
  JournalBranchTimeline,
  PostcardHeroBanner,
} from "@/components/journal/TravelWidgets";
import { LiveChanges } from "@/components/live-changes";
import { EditorialMap } from "@/components/map/DynamicEditorialMap";
import {
  IconAlert,
  IconClock,
  IconCloudSun,
  IconCompass,
  IconWallet,
} from "@/components/ui-icons";
import { RideComparisonPanel } from "@/components/workspace/RideComparisonPanel";
import { TripExportBar } from "@/components/workspace/TripExportBar";
import { TripTaskBoard } from "@/components/workspace/TripTaskBoard";
import { VersionDiffDrawer } from "@/components/workspace/VersionDiffDrawer";
import { convertFinalPlanToEditorialTrip } from "@/lib/editorial-trips";
import type { WeatherResult } from "@/lib/providers";
import { syncActiveTripToNativeWidget } from "@/lib/android/bridge";
import { savePublishedTripSnapshot } from "@/lib/offline/trip-snapshot-db";
import { analyzeWeatherRisks } from "@/lib/weather-risk";
import { dateTime, money } from "@/lib/web-client";
import type {
  CostLedgerResponse,
  FinalTripPlan,
  MemberSession,
  PlanVersionWithSnapshot,
  TripTaskItem,
  TripWorkspaceV04,
} from "@/types/trip";

export function TripFinalView({
  view,
  tripId,
  root,
  final,
  workspace,
  member,
  versions,
  mine,
  onToggleMine,
  onReload,
  name,
  names,
}: {
  view: "plan" | "live";
  tripId: string;
  root: string;
  final: FinalTripPlan;
  workspace: TripWorkspaceV04 | null;
  member: MemberSession;
  versions: PlanVersionWithSnapshot[];
  mine: boolean;
  onToggleMine: () => void;
  onReload: () => Promise<void>;
  name: (id: string | null) => string;
  names: (ids: string[]) => string;
}) {
  const editorialMapTrip = convertFinalPlanToEditorialTrip(final, workspace);
  const destName = editorialMapTrip.destination.name;
  const startDate = workspace?.trip.startAt.slice(0, 10);
  const endDate = workspace?.trip.endAt.slice(0, 10);

  const [weather, setWeather] = useState<WeatherResult | null>(null);
  const [weatherError, setWeatherError] = useState("");
  const [simulatedRain, setSimulatedRain] = useState(false);
  const [liveTasks, setLiveTasks] = useState<TripTaskItem[]>([]);
  const [liveLedger, setLiveLedger] = useState<CostLedgerResponse | null>(null);
  const [offlineSaved, setOfflineSaved] = useState(false);

  const fallbackTasks = useMemo<TripTaskItem[]>(
    () =>
      final.tasks
        .filter(
          (
            t,
          ): t is FinalTripPlan["tasks"][number] & {
            status: TripTaskItem["status"];
          } => t.status !== "canceled",
        )
        .map((t) => ({
          id: t.id,
          title: t.title,
          ownerMemberId: t.ownerMemberId,
          dueAt: t.dueAt,
          status: t.status,
          updatedAt: t.dueAt,
        })),
    [final.tasks],
  );

  useEffect(() => {
    let active = true;
    void savePublishedTripSnapshot(tripId, {
      final,
      workspace,
      tasks: liveTasks.length > 0 ? liveTasks : fallbackTasks,
      member,
      versions,
      savedAt: new Date().toISOString(),
    }).then((ok) => {
      if (active && ok) setOfflineSaved(true);
    });
    return () => {
      active = false;
    };
  }, [tripId, final, workspace, liveTasks, fallbackTasks, member, versions]);

  useEffect(() => {
    let active = true;
    void fetch(`/api/trips/${encodeURIComponent(tripId)}/calendar-token`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!active) return;
        const calendarToken =
          typeof payload?.data?.token === "string"
            ? payload.data.token
            : typeof payload?.data?.mineWebcalUrl === "string"
              ? (() => {
                  try {
                    const normalized = payload.data.mineWebcalUrl.replace(
                      /^webcal:\/\//i,
                      "https://",
                    );
                    return new URL(normalized).searchParams.get("token") ?? "";
                  } catch {
                    return "";
                  }
                })()
              : "";
        syncActiveTripToNativeWidget({
          tripId,
          title: final.title,
          calendarToken,
        });
      })
      .catch(() => {
        syncActiveTripToNativeWidget({
          tripId,
          title: final.title,
        });
      });
    return () => {
      active = false;
    };
  }, [tripId, final.title]);
  const [livePrefill, setLivePrefill] = useState<{
    type: string;
    urgency: string;
    segmentId: string;
    title: string;
    description: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      tripId,
      location: destName,
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
    });
    fetch(`/api/weather?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!active) return;
        if (payload?.data) {
          setWeather(payload.data as WeatherResult);
          setWeatherError("");
        } else {
          setWeather(null);
          setWeatherError("实时天气暂未启用或未查询到预报");
        }
      })
      .catch(() => {
        if (!active) return;
        setWeather(null);
        setWeatherError("天气服务暂时不可用");
      });
    return () => {
      active = false;
    };
  }, [tripId, destName, startDate, endDate]);

  const weatherRisk = useMemo(
    () =>
      analyzeWeatherRisks({
        weather,
        simulatedRain,
        stops: final.sharedSegments.map((s) => ({
          id: s.id,
          title: s.title,
          location: s.location,
          date: s.startAt.slice(0, 10),
        })),
      }),
    [weather, simulatedRain, final.sharedSegments],
  );

  const weatherSummaryText = useMemo(() => {
    if (simulatedRain) {
      return `${destName} 降雨预演模式（降水概率 75%）`;
    }
    if (!weather) return null;
    const providerLabel =
      weather.metadata.provider === "qweather" ? "和风天气" : "百度天气";
    const nowPart = weather.now
      ? `${weather.now.text ?? ""} ${weather.now.temperatureC ?? ""}℃`
      : "";
    const firstDay = weather.forecasts[0];
    const dayPart = firstDay
      ? `${firstDay.date} ${firstDay.dayText ?? ""} ${firstDay.lowC}~${firstDay.highC}℃`
      : "";
    return `${providerLabel} · ${[nowPart, dayPart].filter(Boolean).join(" / ")}`;
  }, [weather, simulatedRain, destName]);

  const heroWeatherText =
    weatherSummaryText ??
    (workspace
      ? `${dateTime(workspace.trip.startAt)} — ${dateTime(workspace.trip.endAt)}`
      : undefined);

  const firstImpactedSegmentId =
    weatherRisk.impactedStopIds[0] ?? final.sharedSegments[0]?.id ?? "";
  const rescueHref =
    `${root}/live?prefillType=weather_rain&prefillUrgency=within_2h` +
    `&prefillSegment=${encodeURIComponent(firstImpactedSegmentId)}` +
    `&prefillTitle=${encodeURIComponent(weatherRisk.suggestedChangeTitle)}` +
    `&prefillDesc=${encodeURIComponent(weatherRisk.suggestedChangeDescription)}`;
  const unscheduledWarnings = final.risks.filter((risk) =>
    risk.description.includes("暂未排入"),
  );

  return (
    <>
      <PostcardHeroBanner
        statusBadge={`第 ${final.version} 版 · 大家共同的周末行程`}
        title={final.title}
        subtitle={`${workspace?.trip.origin ?? "出发地"}出发 · 共同行程与个人返程分轨都在同一页里。`}
        destinationName={destName}
        stampTitle="TRIP"
        stampSubtitle={`v${final.version} · ${workspace?.members.length ?? 1}人`}
        members={workspace?.members ?? []}
        currentMemberId={member.memberId}
        weatherText={heroWeatherText}
        actions={
          <>
            <button onClick={onToggleMine}>
              {mine ? "查看全部行程" : "只看我的行程"}
            </button>
            <Link className="button primary" href={`${root}/live`}>
              行中变更与通知
            </Link>
          </>
        }
      />

      {offlineSaved && (
        <p className="hint" style={{ marginTop: "0.45rem" }}>
          已写入本地离线快照（IndexedDB）· 高铁隧道或弱网环境仍可查看当前已发布行程。
        </p>
      )}

      {unscheduledWarnings.length > 0 && (
        <div
          className="unscheduled-stop-alert"
          role="alert"
          style={{ marginTop: "1rem" }}
        >
          <strong>时间不足，以下景点未排入最终行程：</strong>
          <ul>
            {unscheduledWarnings.map((risk) => (
              <li key={risk.id}>{risk.description}</li>
            ))}
          </ul>
          <p>
            可以延长旅行天数、增加当天可用时间、减少景点，或调整返程时间后重新生成行程。
          </p>
        </div>
      )}

      {/* 天气感知与风险主动驱动 */}
      <section className={`panel weather-risk-panel ${weatherRisk.hasRisk ? `risk-${weatherRisk.severity}` : ""}`}>
        <div className="section-title">
          <h2 className="inline-icon-heading">
            {weatherRisk.hasRisk ? <IconAlert size={18} /> : <IconCloudSun size={18} />}
            目的地天气与户外风险监测
          </h2>
          <div className="actions">
            {weather && (
              <span className="pill-badge">
                来源：{weather.metadata.provider === "qweather" ? "和风天气" : "百度天气"}（estimated）
              </span>
            )}
            <button
              type="button"
              className="mini-action-btn"
              onClick={() => setSimulatedRain((v) => !v)}
            >
              {simulatedRain ? "关闭降雨预演" : "模拟降雨预演"}
            </button>
          </div>
        </div>

        {weather?.forecasts && weather.forecasts.length > 0 ? (
          <div className="weather-forecast-strip">
            {weather.forecasts.slice(0, 4).map((day) => {
              const isRiskyDay = weatherRisk.riskyDates.includes(day.date);
              return (
                <div
                  key={day.date}
                  className={`weather-day-chip ${isRiskyDay ? "is-risky" : ""}`}
                >
                  <strong>{day.date.slice(5)} {day.week ?? ""}</strong>
                  <span>{day.dayText ?? "多云"} / {day.nightText ?? ""}</span>
                  <small className="tabular-nums">
                    {day.lowC}℃ ~ {day.highC}℃
                    {day.precipitationProbability !== null
                      ? ` · 降水 ${day.precipitationProbability}%`
                      : ""}
                  </small>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="muted" style={{ marginBottom: "0.5rem" }}>
            {weatherError || "暂无对应出行日期的预报数据，可点击「模拟降雨预演」体验天气风险联动。"}
          </p>
        )}

        <p className={weatherRisk.hasRisk ? "weather-risk-text" : "muted"}>
          {weatherRisk.summary}
        </p>

        {weatherRisk.hasRisk && (
          <div className="weather-risk-actions">
            {weatherRisk.impactedStops.length > 0 && (
              <div className="weather-impact-tags">
                {weatherRisk.impactedStops.map((s) => (
                  <span key={s.id} className="weather-impact-tag">
                    受影响：{s.title}
                  </span>
                ))}
              </div>
            )}
            {view === "plan" ? (
              <Link className="button primary" href={rescueHref}>
                一键生成避雨替代提案 →
              </Link>
            ) : (
              <button
                type="button"
                className="primary"
                onClick={() =>
                  setLivePrefill({
                    type: "weather_rain",
                    urgency: "within_2h",
                    segmentId: firstImpactedSegmentId,
                    title: weatherRisk.suggestedChangeTitle,
                    description: weatherRisk.suggestedChangeDescription,
                  })
                }
              >
                预填到下方避雨提案
              </button>
            )}
          </div>
        )}
      </section>

      <div
        className="no-print"
        style={{ marginTop: "1.1rem" }}
        data-focus-hide="participant"
      >
        <TripExportBar
          final={final}
          workspace={workspace}
          viewerMemberId={member.memberId}
          tasks={liveTasks}
          ledger={liveLedger}
          weatherSummary={weatherSummaryText}
        />
      </div>

      <div className="bento-grid-12" style={{ marginTop: "1.1rem" }}>
        <section className="panel span-7" data-guide-target="final-itinerary">
          <div className="section-title">
            <h2 className="inline-icon-heading">
              <IconClock size={18} />
              {mine ? `${member.name}的行程` : "行程时间轴（含个人分轨）"}
            </h2>
            <span>车次票根与返程安排</span>
          </div>
          <JournalBranchTimeline
            sharedSegments={final.sharedSegments}
            branches={final.branches}
            memberName={(id) => name(id)}
            destinationName={destName}
            personal={mine}
            viewerMemberId={member.memberId}
            lodging={workspace?.lodging ?? null}
            onTogglePersonal={onToggleMine}
            totalBranchCount={final.branches.length}
          />
        </section>

        <aside className="span-5 journal-right-stack">
          <div className="panel journal-map-frame-card">
            <div className="section-title">
              <h2 className="inline-icon-heading">
                <IconCompass size={18} />
                路线地图
              </h2>
              <Link
                href={`/trip/${encodeURIComponent(tripId)}`}
                className="link-button"
              >
                去行程工作台 →
              </Link>
            </div>
            <div className="journal-arch-map">
              <EditorialMap
                center={editorialMapTrip.destination.center}
                centerCoordSystem={editorialMapTrip.destination.coordSystem}
                destinationName={destName}
                tripId={tripId}
                days={editorialMapTrip.days}
                isCoastal={editorialMapTrip.isCoastal}
                readOnly
                showDegradeToggle={false}
              />
            </div>
          </div>

          <div className="panel">
            <h2 className="inline-icon-heading">
              <IconWallet size={18} />
              分工、预算与提醒
            </h2>
            <h3>每人预计花费</h3>
            {final.totals.memberTotals
              .filter((c) => !mine || c.memberId === member.memberId)
              .map((c) => (
                <div className="cost-row" key={c.memberId}>
                  <span>{name(c.memberId)}</span>
                  <strong>{money(c.costCents)}</strong>
                </div>
              ))}

            <TripTaskBoard
              tripId={tripId}
              member={member}
              workspace={workspace}
              mine={mine}
              initialTasks={fallbackTasks}
              onTasksChange={setLiveTasks}
            />

            {final.risks.length > 0 && (
              <>
                <h3>留意事项</h3>
                {final.risks.map((r) => (
                  <p key={r.id}>
                    {r.title}：{r.description}
                  </p>
                ))}
              </>
            )}
          </div>
        </aside>
      </div>

      {/* 多人打车与接驳比选卡片 */}
      <div style={{ marginTop: "1.25rem" }}>
        <RideComparisonPanel
          tripId={tripId}
          workspace={workspace}
          final={final}
          member={member}
        />
      </div>

      <section id="cost-ledger" className="panel" style={{ marginTop: "1.25rem", scrollMarginTop: "120px" }}>
        <h2>预计花销明细</h2>
        {final.costItems
          .filter((c) => !mine || c.participantIds.includes(member.memberId))
          .map((c) => (
            <div className="cost-row" key={c.id}>
              <span>
                {c.title} · {c.source} · {names(c.participantIds)}
                {c.quotedAt && <> · {dateTime(c.quotedAt)}</>}
              </span>
              <strong>{money(c.amountCents)}</strong>
            </div>
          ))}
      </section>

      {view === "plan" && workspace && (
        <CostLedger
          tripId={tripId}
          member={member}
          workspace={workspace}
          mine={mine}
          onLedgerChange={setLiveLedger}
        />
      )}

      <section className="panel no-print">
        <h2>查票与地图入口</h2>
        <p className="hint">
          余票与实时路况请以官方平台为准，本站不会自动下单或扣费。
        </p>
        <div className="actions">
          <a
            className="button"
            href="https://www.12306.cn/"
            target="_blank"
            rel="noopener noreferrer"
          >
            铁路 12306 官网
          </a>
          <a
            className="button"
            href="https://map.baidu.com/"
            target="_blank"
            rel="noopener noreferrer"
          >
            百度地图查路线
          </a>
        </div>
      </section>

      {view === "live" && workspace && (
        <div data-guide-target="live-changes">
          <LiveChanges
            tripId={tripId}
            member={member}
            workspace={workspace}
            plan={final}
            onPublished={onReload}
            prefill={livePrefill}
          />
        </div>
      )}

      <div style={{ marginTop: "1.25rem" }} data-focus-hide="participant">
        <VersionDiffDrawer
          versions={versions}
          currentFinal={final}
          name={name}
        />
      </div>
    </>
  );
}
