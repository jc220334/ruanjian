"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type {
  AppNotification,
  ChangeRecordView,
  FinalTripPlan,
  MemberSession,
  TripWorkspaceV04,
} from "@/types/trip";
import {
  request,
  money,
  dateTime,
  LONG_REQUEST_TIMEOUT_MS,
} from "@/lib/web-client";

const statusLabel: Record<ChangeRecordView["status"], string> = {
  pending: "等待确认",
  partially_confirmed: "部分确认",
  confirmed: "已全员确认",
  declined: "有成员拒绝",
  published: "已发布",
};
const urgencyLabel: Record<string, string> = {
  hours_away: "数小时后",
  within_2h: "2 小时内",
  within_15m: "15 分钟内",
  safety_critical: "安全紧急",
};

export function LiveChanges({
  tripId,
  member,
  workspace,
  plan,
  onPublished,
  prefill,
}: {
  tripId: string;
  member: MemberSession;
  workspace: TripWorkspaceV04;
  plan: FinalTripPlan;
  onPublished: () => Promise<void>;
  prefill?: {
    type: string;
    urgency: string;
    segmentId: string;
    title: string;
    description: string;
  } | null;
}) {
  const searchParams = useSearchParams();
  const prefix = `/api/trips/${encodeURIComponent(tripId)}`;
  const [changes, setChanges] = useState<ChangeRecordView[]>([]),
    [notifications, setNotifications] = useState<AppNotification[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState<{
      change: ChangeRecordView;
      optionId: string;
    } | null>(null);

  const initialType = prefill?.type ?? searchParams.get("prefillType");
  const initialUrgency =
    prefill?.urgency ?? searchParams.get("prefillUrgency");
  const initialSeg = prefill?.segmentId ?? searchParams.get("prefillSegment");
  const initialTitle = prefill?.title ?? searchParams.get("prefillTitle");
  const initialDesc = prefill?.description ?? searchParams.get("prefillDesc");

  const [formType, setFormType] = useState(initialType || "weather_rain");
  const [formUrgency, setFormUrgency] = useState(
    initialUrgency || "hours_away",
  );
  const [formSegmentId, setFormSegmentId] = useState(
    initialSeg || plan.sharedSegments[0]?.id || plan.branches[0]?.id || "",
  );
  const [formTitle, setFormTitle] = useState(initialTitle || "");
  const [formDescription, setFormDescription] = useState(initialDesc || "");
  const [prefillBanner, setPrefillBanner] = useState(
    initialType || initialTitle || initialDesc
      ? "已根据目的地天气风险自动预填避雨提案，请核对受影响行程段后发起。"
      : "",
  );

  useEffect(() => {
    if (!prefill) return;
    const rafId = requestAnimationFrame(() => {
      if (prefill.type) setFormType(prefill.type);
      if (prefill.urgency) setFormUrgency(prefill.urgency);
      if (prefill.segmentId) setFormSegmentId(prefill.segmentId);
      if (prefill.title) setFormTitle(prefill.title);
      if (prefill.description) setFormDescription(prefill.description);
      setPrefillBanner("已根据目的地天气风险自动预填避雨提案，请核对受影响行程段后发起。");
    });
    return () => cancelAnimationFrame(rafId);
  }, [prefill]);
  const refresh = useCallback(async () => {
    try {
      const [c, n] = await Promise.all([
        request<{ changes: ChangeRecordView[] }>(`${prefix}/changes`, ""),
        request<{ notifications: AppNotification[] }>(
          `${prefix}/notifications`,
          "",
        ),
      ]);
      setChanges(c.changes);
      setNotifications(n.notifications);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [prefix]);
  useEffect(() => {
    // Synchronize the displayed list with the authenticated server state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);
  const names = (ids: string[]) =>
    ids
      .map((id) => workspace.members.find((m) => m.id === id)?.name ?? id)
      .join("、");
  async function act(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await act(async () => {
      const id =
        formSegmentId ||
        plan.sharedSegments[0]?.id ||
        plan.branches[0]?.id ||
        "";
      const s = plan.sharedSegments.find((seg) => seg.id === id);
      const b = plan.branches.find((br) => br.id === id);
      await request(`${prefix}/changes`, "", {
        method: "POST",
        timeoutMs: LONG_REQUEST_TIMEOUT_MS.changes,
        body: JSON.stringify({
          type: formType,
          urgency: formUrgency || "hours_away",
          title: formTitle,
          description: formDescription,
          occurredAt: new Date().toISOString(),
          impactedSegmentIds: s ? [s.id] : [],
          impactedBranchIds: b ? [b.id] : [],
          impactedMemberIds: s?.participantIds ?? b?.participantIds ?? [],
        }),
      });
      setFormTitle("");
      setFormDescription("");
      setPrefillBanner("");
    });
  }
  return (
    <section className="panel">
      <div className="section-title">
        <h2>行中变化与成员通知</h2>
        <button disabled={busy} onClick={() => void refresh()}>
          刷新确认进度
        </button>
      </div>
      <p className="hint">
        本页将变化保存到实际旅行并由相关成员确认。当前事件是成员手动报告，替代方案与交通估价以来源标签为准，不声称已接入自动天气监控或真实派车。
      </p>
      {error && (
        <p role="alert" className="feedback error">
          {error}。表单已保留，请同步最新版本后重试。
        </p>
      )}
      {prefillBanner && (
        <p role="status" className="feedback">
          {prefillBanner}
        </p>
      )}
      {member.role === "organizer" && (
        <form onSubmit={create}>
          <div className="form-grid">
            <label>
              事件类型
              <select
                name="type"
                value={formType}
                onChange={(e) => setFormType(e.target.value)}
              >
                <option value="weather_rain">降雨</option>
                <option value="transport_delay">交通延误</option>
                <option value="booking_canceled">预约取消</option>
                <option value="attraction_closed">景点关闭</option>
                <option value="member_delay">成员迟到</option>
                <option value="safety_alert">安全预警</option>
              </select>
            </label>
            <label>
              紧急程度
              <select
                name="urgency"
                value={formUrgency}
                onChange={(e) => setFormUrgency(e.target.value)}
              >
                <option value="hours_away">数小时后发生</option>
                <option value="within_2h">2 小时内</option>
                <option value="within_15m">15 分钟内</option>
                <option value="safety_critical">安全紧急</option>
              </select>
            </label>
            <label>
              受影响行程或个人分支
              <select
                name="segment"
                required
                value={formSegmentId}
                onChange={(e) => setFormSegmentId(e.target.value)}
              >
                {plan.sharedSegments.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.title}
                  </option>
                ))}
                {plan.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    个人分支：{b.title}（{names(b.participantIds)}）
                  </option>
                ))}
              </select>
            </label>
            <label>
              事件标题
              <input
                name="title"
                required
                maxLength={80}
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
              />
            </label>
            <label>
              事件描述
              <input
                name="description"
                required
                maxLength={500}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
              />
            </label>
          </div>
          <div className="actions">
            <button
              className="primary"
              disabled={busy || !plan.sharedSegments.length}
            >
              报告变化并生成替代方案
            </button>
          </div>
        </form>
      )}
      {changes.map((c) => (
        <article className="signal" key={c.id}>
          <h3>
            {c.event.title} · {statusLabel[c.status] ?? c.status} ·{" "}
            {urgencyLabel[c.event.urgency] ?? c.event.urgency}
          </h3>
          {c.proposal.safetyNotice && (
            <p role="alert" className="feedback error">
              安全提示：{c.proposal.safetyNotice}
            </p>
          )}
          <p>{c.event.description}</p>
          <p>
            基于 v{c.baseVersion} · 受影响成员：
            {names(c.event.impactedMemberIds)} · {dateTime(c.createdAt)}
          </p>
          <p>
            确认进度：
            {c.confirmations
              .map(
                (v) =>
                  `${names([v.memberId])} ${v.decision === "accept" ? "接受" : "拒绝"}`,
              )
              .join("；") || "等待相关成员确认"}
          </p>
          {c.proposal.options.some((o) =>
            o.incrementalCostItems.some((item) => item.amountCents > 0),
          ) && (
            <p className="hint" style={{ padding: 0, margin: "0.25rem 0 0.75rem" }}>
              🛡️ 涉及额外费用：<strong>沉默 ≠ 同意</strong>，须受影响成员本人亲自确认（发布前可随时反悔改选）。
            </p>
          )}
          <div className="plans-grid">
            {c.proposal.options.map((o) => (
              <article className="panel" key={o.id}>
                <h3>{o.title}</h3>
                <p>{o.summary}</p>
                <p>
                  来源：{o.confidence} · 通知范围：{names(o.notifyMemberIds)}
                </p>
                <p>
                  费用变化：
                  {o.incrementalCostItems
                    .map(
                      (i) => `${i.title} ${money(i.amountCents)} (${i.source})`,
                    )
                    .join("；") || "无新增费用"}
                </p>
                <details>
                  <summary>查看受影响片段与用车比较</summary>
                  {o.updatedSegments.map((s) => (
                    <p key={s.id}>
                      {s.title} · {dateTime(s.startAt)}—{dateTime(s.endAt)}
                    </p>
                  ))}
                  {o.updatedBranches.map((b) => (
                    <p key={b.id}>
                      {b.title} · {names(b.participantIds)} ·{" "}
                      {dateTime(b.startAt)}—{dateTime(b.endAt)}
                    </p>
                  ))}
                  {o.rideComparisons.map((r) => (
                    <p key={r.optionId}>
                      {r.title} · {money(r.totalEstimatedPriceCents)} ·{" "}
                      {r.passengerCount} 人 · {r.confidence}
                    </p>
                  ))}
                </details>
                {c.status !== "published" &&
                  c.event.impactedMemberIds.includes(member.memberId) && (
                    <div className="actions">
                      {(["accept", "decline"] as const).map((decision) => (
                        <button
                          disabled={busy}
                          key={decision}
                          onClick={() =>
                            void act(async () => {
                              await request(
                                `${prefix}/changes/${c.id}/confirm`,
                                "",
                                {
                                  method: "POST",
                                  body: JSON.stringify({
                                    optionId: o.id,
                                    decision,
                                  }),
                                },
                              );
                            })
                          }
                        >
                          {decision === "accept"
                            ? "我接受此变更"
                            : "我拒绝此变更"}
                        </button>
                      ))}
                    </div>
                  )}
                {member.role === "organizer" && c.status !== "published" && (
                  <>
                    <button
                      disabled={
                        busy ||
                        c.baseVersion !== workspace.sharedState.currentVersion ||
                        c.status !== "confirmed" ||
                        c.selectedOptionId !== o.id
                      }
                      onClick={() => setConfirm({ change: c, optionId: o.id })}
                    >
                      准备发布变更
                    </button>
                    {c.baseVersion !== workspace.sharedState.currentVersion ? (
                      <p className="hint">
                        该变更基于旧版本 v{c.baseVersion}，请重新报告变化。
                      </p>
                    ) : c.status !== "confirmed" ? (
                      <p className="hint">
                        需所有受影响成员接受此方案后才可发布。
                      </p>
                    ) : c.selectedOptionId !== o.id ? (
                      <p className="hint">成员确认的是另一个方案。</p>
                    ) : null}
                  </>
                )}
              </article>
            ))}
          </div>
        </article>
      ))}
      {confirm && (
        <section className="feedback">
          <h3>确认发布变化？</h3>
          <p>
            请核对受影响成员、费用与片段。发布会生成新版本，不会替用户退订、支付或派车。
          </p>
          <div className="actions">
            <button disabled={busy} onClick={() => setConfirm(null)}>
              取消
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await request(
                    `${prefix}/changes/${confirm.change.id}/publish`,
                    "",
                    {
                      method: "POST",
                      body: JSON.stringify({
                        optionId: confirm.optionId,
                        baseVersion: confirm.change.baseVersion,
                        userConfirmed: true,
                      }),
                    },
                  );
                  setConfirm(null);
                  await onPublished();
                })
              }
            >
              确认发布变更
            </button>
          </div>
        </section>
      )}
      <h3>发给我的通知</h3>
      {notifications.map((n) => (
        <article className="task" key={n.id}>
          <strong>{n.title}</strong>
          <p>{n.message}</p>
          <span>
            {dateTime(n.createdAt)} · {n.readAt ? "已读" : "未读"}
          </span>
          {!n.readAt && (
            <button
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await request(`${prefix}/notifications/${n.id}/read`, "", {
                    method: "POST",
                  });
                })
              }
            >
              标记已读
            </button>
          )}
        </article>
      ))}
      {!notifications.length && <p>暂无通知。</p>}
      <Link className="button" href={`/trips/${tripId}/plan`}>
        查看当前行程版本
      </Link>
    </section>
  );
}
