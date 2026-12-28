"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  PostcardHeroBanner,
  PrivacyBudgetSlider,
  ProgressRingPill,
} from "@/components/journal/TravelWidgets";
import { QuickDecisionBoard } from "@/components/workspace/QuickDecisionBoard";
import {
  IconCheck,
  IconEdit,
  IconShield,
  IconSparkles,
  IconWallet,
} from "@/components/ui-icons";
import { notifyGuideRefresh } from "@/lib/assistant/spotlight";
import { resolveConcreteDestination } from "@/lib/destination-intent";
import { dateTime, money, request } from "@/lib/web-client";
import type {
  ConstraintHardness,
  MemberSession,
  MemberSignal,
  TripLodging,
  TripWorkspaceV04,
} from "@/types/trip";

const SIGNAL_STATUS_LABELS: Record<MemberSignal["status"], string> = {
  pending: "待本人确认",
  confirmed: "已确认",
  rejected: "已否定",
};

function LodgingEditor({
  tripId,
  destination,
  organizer,
  initialLodging,
}: {
  tripId: string;
  destination: string | null;
  organizer: boolean;
  initialLodging: TripLodging | null;
}) {
  const [lodging, setLodging] = useState<TripLodging | null>(initialLodging);
  const [name, setName] = useState(initialLodging?.name ?? "");
  const [address, setAddress] = useState(initialLodging?.address ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !name.trim() || address.trim().length < 2) return;
    setSaving(true);
    setError("");
    try {
      const city = resolveConcreteDestination(destination);
      const query = new URLSearchParams({
        tripId,
        address: address.trim(),
        ...(city ? { city } : {}),
      });
      const geo = await request<{
        latitude: number;
        longitude: number;
      }>(`/api/maps/geocode?${query.toString()}`, "");
      const updated = await request<TripLodging>(
        `/api/trips/${encodeURIComponent(tripId)}/lodging`,
        "",
        {
          method: "PUT",
          body: JSON.stringify({
            name: name.trim(),
            address: address.trim(),
            latitude: geo.latitude,
            longitude: geo.longitude,
          }),
        },
      );
      setLodging(updated);
      notifyGuideRefresh();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "住宿地点保存失败",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="panel span-6 lodging-panel"
      data-guide-target="lodging-panel"
      data-focus-hide="participant"
    >
      <div className="section-title">
        <h2>共同住宿地点</h2>
        <span>{lodging ? "已设为每日路线锚点" : "尚未设置"}</span>
      </div>
      <p className="hint">
        设置后，系统会把酒店作为每天行程的出发点和返回点，减少来回折返。
      </p>
      {lodging ? (
        <div className="lodging-current">
          <strong>{lodging.name}</strong>
          <span>{lodging.address}</span>
          <small>
            已保存 · {dateTime(lodging.updatedAt)}
          </small>
        </div>
      ) : (
        <p className="muted">尚未设置共同住宿地点。</p>
      )}
      {organizer ? (
        <form className="lodging-form" onSubmit={(event) => void save(event)}>
          <div className="form-grid">
            <label>
              酒店或民宿名称
              <input
                value={name}
                disabled={saving}
                maxLength={100}
                placeholder="例如：春熙路亚朵酒店"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label>
              住宿地址
              <input
                value={address}
                disabled={saving}
                maxLength={300}
                placeholder="例如：成都市锦江区春熙路…"
                onChange={(event) => setAddress(event.target.value)}
              />
            </label>
          </div>
          {error && (
            <p className="feedback error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button
              className="primary"
              disabled={saving || !name.trim() || address.trim().length < 2}
            >
              {saving ? "正在定位并保存…" : lodging ? "更新住宿地点" : "保存住宿地点"}
            </button>
          </div>
        </form>
      ) : (
        <p className="hint">当前仅发起人可以设置共同住宿地点。</p>
      )}
    </section>
  );
}

export function TripCollaborateView({
  root,
  workspace,
  member,
  organizer,
  busy,
  myBudgetCents,
  budgetDraft,
  onBudgetDraftChange,
  onUpdateOwnBudget,
  newConstraint,
  onNewConstraintChange,
  newConstraintHardness,
  onNewConstraintHardnessChange,
  onAddOwnConstraint,
  pendingOwnSignals,
  pendingOwnConflicts,
  onConfirmAllPendingSignals,
  onConfirmConflict,
  onUpdateSignal,
  editing,
  draft,
  editingHardness,
  onStartEditSignal,
  onCancelEditSignal,
  onDraftChange,
  onEditingHardnessChange,
  memberActionConfirm,
  onSetMemberActionConfirm,
  onExecuteMemberAction,
  onReloadWorkspace,
  name,
  names,
}: {
  root: string;
  workspace: TripWorkspaceV04;
  member: MemberSession;
  organizer: boolean;
  busy: boolean;
  myBudgetCents: number | null | undefined;
  budgetDraft: string;
  onBudgetDraftChange: (v: string) => void;
  onUpdateOwnBudget: (e: FormEvent<HTMLFormElement>) => Promise<void>;
  newConstraint: string;
  onNewConstraintChange: (v: string) => void;
  newConstraintHardness: ConstraintHardness;
  onNewConstraintHardnessChange: (v: ConstraintHardness) => void;
  onAddOwnConstraint: (e: FormEvent<HTMLFormElement>) => Promise<void>;
  pendingOwnSignals: MemberSignal[];
  pendingOwnConflicts: TripWorkspaceV04["consensus"]["conflicts"];
  onConfirmAllPendingSignals: (signals: MemberSignal[]) => Promise<void>;
  onConfirmConflict: (conflictId: string, decision: "accept" | "decline") => Promise<void>;
  onUpdateSignal: (signal: MemberSignal, action: "confirm" | "edit" | "reject") => Promise<void>;
  editing: MemberSignal | null;
  draft: string;
  editingHardness: ConstraintHardness;
  onStartEditSignal: (signal: MemberSignal) => void;
  onCancelEditSignal: () => void;
  onDraftChange: (v: string) => void;
  onEditingHardnessChange: (h: ConstraintHardness) => void;
  memberActionConfirm: {
    type: "remove" | "transfer" | "leave";
    memberId: string;
    memberName: string;
  } | null;
  onSetMemberActionConfirm: (
    next: {
      type: "remove" | "transfer" | "leave";
      memberId: string;
      memberName: string;
    } | null,
  ) => void;
  onExecuteMemberAction: () => Promise<void>;
  onReloadWorkspace: () => Promise<void>;
  name: (id: string | null) => string;
  names: (ids: string[]) => string;
}) {
  const [editingDates, setEditingDates] = useState(false);
  const [startDateDraft, setStartDateDraft] = useState("");
  const [endDateDraft, setEndDateDraft] = useState("");
  const [dateSaving, setDateSaving] = useState(false);
  const [dateError, setDateError] = useState("");
  const [dateNotice, setDateNotice] = useState("");
  const canEditDates =
    organizer &&
    !workspace.trip.isDemo &&
    workspace.sharedState.currentVersion === 0;

  function toBeijingDateTimeInput(iso: string) {
    return new Date(Date.parse(iso) + 8 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 16);
  }

  function openDateEditor() {
    setStartDateDraft(toBeijingDateTimeInput(workspace.trip.startAt));
    setEndDateDraft(toBeijingDateTimeInput(workspace.trip.endAt));
    setDateError("");
    setDateNotice("");
    setEditingDates(true);
  }

  async function saveDates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dateSaving) return;
    if (!startDateDraft || !endDateDraft || endDateDraft <= startDateDraft) {
      setDateError("返程时间必须晚于出发时间");
      return;
    }
    setDateSaving(true);
    setDateError("");
    setDateNotice("");
    try {
      await request(
        `/api/trips/${encodeURIComponent(workspace.trip.id)}`,
        "",
        {
          method: "PATCH",
          body: JSON.stringify({
            startAt: `${startDateDraft}:00+08:00`,
            endAt: `${endDateDraft}:00+08:00`,
          }),
        },
      );
      await onReloadWorkspace();
      setEditingDates(false);
      setDateNotice("旅行日期已更新，请重新生成候选方案。");
    } catch (caught) {
      setDateError(
        caught instanceof Error ? caught.message : "旅行日期修改失败",
      );
    } finally {
      setDateSaving(false);
    }
  }

  return (
    <div className="bento-grid-12">
      <div className="span-12">
        <PostcardHeroBanner
          statusBadge={
            workspace.sharedState.currentVersion
              ? `第 ${workspace.sharedState.currentVersion} 版已定稿 · 可继续调整`
              : "收集中 · 大家一起定"
          }
          title={workspace.trip.title}
          subtitle={`${workspace.trip.origin}出发 · 每位同伴都可以补充自己的时间底线和偏好。`}
          destinationName={
            resolveConcreteDestination(
              workspace.trip.destinationPreference,
            ) ?? "目的地待确认"
          }
          stampTitle="TEAM"
          stampSubtitle={`${workspace.members.length}人同行`}
          members={workspace.members}
          currentMemberId={member.memberId}
          weatherText={`${dateTime(workspace.trip.startAt)} — ${dateTime(workspace.trip.endAt)}`}
          onWeatherClick={canEditDates ? openDateEditor : undefined}
          weatherActive={editingDates}
          actions={
            <>
              {editingDates && (
                <form className="postcard-date-editor" onSubmit={saveDates}>
                  <label>
                    出发时间
                    <input
                      type="datetime-local"
                      value={startDateDraft}
                      max={endDateDraft || undefined}
                      disabled={dateSaving}
                      onChange={(event) => {
                        setStartDateDraft(event.target.value);
                        setDateError("");
                      }}
                    />
                  </label>
                  <span aria-hidden="true">→</span>
                  <label>
                    返程时间
                    <input
                      type="datetime-local"
                      value={endDateDraft}
                      min={startDateDraft || undefined}
                      disabled={dateSaving}
                      onChange={(event) => {
                        setEndDateDraft(event.target.value);
                        setDateError("");
                      }}
                    />
                  </label>
                  <div className="postcard-date-editor-actions">
                    <button
                      type="submit"
                      className="primary"
                      disabled={
                        dateSaving ||
                        !startDateDraft ||
                        !endDateDraft ||
                        endDateDraft <= startDateDraft
                      }
                    >
                      {dateSaving ? "正在保存…" : "保存日期"}
                    </button>
                    <button
                      type="button"
                      disabled={dateSaving}
                      onClick={() => setEditingDates(false)}
                    >
                      取消
                    </button>
                  </div>
                  {dateError && (
                    <p className="feedback error" role="alert">
                      {dateError}
                    </p>
                  )}
                </form>
              )}
              {dateNotice && (
                <p className="postcard-date-notice" role="status">
                  <IconEdit size={14} />
                  {dateNotice}
                </p>
              )}
              <Link className="button primary" href={`${root}/plans`}>
                比较三套方案
              </Link>
            </>
          }
        />

        <div className="progress-rings-row" data-focus-hide="participant">
          <ProgressRingPill
            percent={Math.min(
              100,
              Math.round(
                (workspace.members.length /
                  Math.max(1, workspace.trip.expectedMemberCount)) *
                  100,
              ),
            )}
            title={`${workspace.members.length}/${workspace.trip.expectedMemberCount} 位同伴已加入`}
            subtitle="每人预算和偏好分开保存"
          />
          <ProgressRingPill
            percent={
              workspace.sharedState.unresolvedBlockingConflictIds.length === 0
                ? 100
                : 45
            }
            title={
              workspace.sharedState.unresolvedBlockingConflictIds.length === 0
                ? "大家的时间与预算暂无冲突"
                : `${workspace.sharedState.unresolvedBlockingConflictIds.length} 项时间/预算冲突待协商`
            }
            subtitle="确认后就能发布行程"
            tone={
              workspace.sharedState.unresolvedBlockingConflictIds.length === 0
                ? "accent"
                : "branch"
            }
          />
        </div>
      </div>

      {(pendingOwnSignals.length > 0 || pendingOwnConflicts.length > 0) && (
        <section
          className="panel span-12 quick-confirm-card"
          data-guide-target="quick-confirm"
        >
          <div className="section-title">
            <h2 className="inline-icon-heading">
              <IconSparkles size={18} />
              需要你确认的事项
            </h2>
            {pendingOwnSignals.length > 0 && (
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => void onConfirmAllPendingSignals(pendingOwnSignals)}
              >
                全部确认（{pendingOwnSignals.length} 条）
              </button>
            )}
          </div>
          <p className="hint" style={{ padding: 0 }}>
            以下内容涉及你的时间或预算要求，核对没问题点「全部确认」即可纳入排程。
          </p>
          {pendingOwnSignals.map((s) => (
            <article className="signal" key={`quick-${s.id}`}>
              <div className="section-title">
                <strong>{s.content}</strong>
                <span className="pill">
                  {s.hardness === "hard"
                    ? "硬约束"
                    : s.hardness === "soft"
                      ? "偏好"
                      : "待澄清"}
                </span>
              </div>
              <p className="hint" style={{ padding: 0 }}>
                来源：{s.source.quote ?? s.source.label}
              </p>
              <div className="actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onUpdateSignal(s, "confirm")}
                >
                  确认
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onStartEditSignal(s)}
                >
                  修改
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onUpdateSignal(s, "reject")}
                >
                  这条不对
                </button>
              </div>
            </article>
          ))}
          {pendingOwnConflicts.map((c) => (
            <article
              className={`conflict ${c.severity}`}
              key={`quick-conflict-${c.id}`}
            >
              <div className="section-title">
                <strong>待协调冲突：{c.title}</strong>
                <span className="pill">{c.resolutionStatus}</span>
              </div>
              <p>{c.description}</p>
              <div className="actions">
                {(["accept", "decline"] as const).map((decision) => (
                  <button
                    key={decision}
                    type="button"
                    disabled={busy}
                    onClick={() => void onConfirmConflict(c.id, decision)}
                  >
                    {decision === "accept" ? "我接受这个安排" : "我暂不接受"}
                  </button>
                ))}
              </div>
            </article>
          ))}
          {myBudgetCents === null && (
            <form
              className="actions"
              style={{ alignItems: "flex-end", flexWrap: "wrap" }}
              onSubmit={(event) => void onUpdateOwnBudget(event)}
            >
              <label style={{ flex: "1 1 220px" }}>
                顺便设置个人预算上限（元，选填，仅自己可见）
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="例如：500"
                  value={budgetDraft}
                  disabled={busy}
                  onChange={(event) => onBudgetDraftChange(event.target.value)}
                />
              </label>
              <button
                type="submit"
                disabled={busy || !budgetDraft.trim()}
              >
                保存我的预算
              </button>
            </form>
          )}
        </section>
      )}

      {/* 个人预算参考 */}
      <section
        className="panel span-12 whisper-budget-card"
        data-guide-target="whisper-budget"
      >
        <div className="section-title">
          <h2 className="inline-icon-heading">
            <IconWallet size={18} />
            个人预算参考
          </h2>
          <span className="composer-privacy-pill">
            <IconShield size={12} />
            仅自己可见
          </span>
        </div>
        <div className="whisper-budget-grid">
          <form
            className="whisper-budget-form"
            onSubmit={(event) => void onUpdateOwnBudget(event)}
          >
            <PrivacyBudgetSlider
              value={budgetDraft}
              onChange={onBudgetDraftChange}
              label="期望人均预算上限"
              privacyBadge="仅用于筛选方案，不向同伴展示具体金额"
              placeholder="留空不设限"
            />
            <div className="whisper-preset-row">
              {["500", "800", "1200", "2000"].map((val) => (
                <button
                  key={val}
                  type="button"
                  disabled={busy}
                  className={
                    budgetDraft === val ? "template-chip is-active" : "template-chip"
                  }
                  onClick={() => onBudgetDraftChange(val)}
                >
                  ¥{val}
                </button>
              ))}
              <button
                type="button"
                disabled={busy}
                className={
                  budgetDraft === "" ? "template-chip is-active" : "template-chip"
                }
                onClick={() => onBudgetDraftChange("")}
              >
                不设限
              </button>
              <button
                type="submit"
                className="primary"
                style={{ marginLeft: "auto" }}
                disabled={busy}
              >
                {busy ? "正在保存…" : "保存预算"}
              </button>
            </div>
          </form>

          <div className="whisper-contrast-box" aria-label="预算展示说明">
            <div className="whisper-view-tile is-private">
              <small>仅自己可见</small>
              <strong>
                {budgetDraft.trim()
                  ? `¥${budgetDraft.trim()}`
                  : myBudgetCents === undefined
                    ? "待设置"
                    : myBudgetCents === null
                      ? "不设上限"
                      : money(myBudgetCents)}
              </strong>
              <span>生成和推荐方案时会优先贴合你的预算</span>
            </div>
            <div className="whisper-view-tile is-public">
              <small>同伴看到的提示</small>
              <strong className="whisper-safe-badge">
                {myBudgetCents === null && !budgetDraft.trim()
                  ? "未设上限"
                  : "预算适配"}
              </strong>
              <span>只展示是否契合预算，不显示具体金额</span>
            </div>
          </div>
        </div>
      </section>

      <QuickDecisionBoard
        tripId={workspace.trip.id}
        workspace={workspace}
        member={member}
        onChanged={onReloadWorkspace}
      />

      <section
        className="panel span-6 consensus-planning-panel"
        data-guide-target="consensus-panel"
        data-focus-hide="participant"
      >
        <div className="section-title">
          <h2 className="inline-icon-heading">
            <IconCheck size={18} />
            大家的共识
          </h2>
          <span>{workspace.members.length} 位同行伙伴</span>
        </div>
        <div className="avatars" style={{ marginBottom: "1rem" }}>
          {workspace.members.map((m) => (
            <span
              key={m.id}
              title={m.name}
              className={m.id === member.memberId ? "avatar current" : "avatar"}
            >
              {m.name.slice(-1)}
            </span>
          ))}
        </div>
        <details style={{ marginBottom: "1rem" }}>
          <summary>同伴管理（{workspace.members.length} 人）</summary>
          {workspace.members.map((m) => (
            <div className="member-manage-row" key={m.id}>
              <span>
                <strong>{m.name}</strong> ·{" "}
                {m.role === "organizer" ? "发起人" : "同伴"}
                {m.id === member.memberId ? "（我）" : ""}
              </span>
              <div className="actions" style={{ marginTop: 0 }}>
                {organizer && m.id !== member.memberId && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onSetMemberActionConfirm({
                          type: "transfer",
                          memberId: m.id,
                          memberName: m.name,
                        })
                      }
                    >
                      设为发起人
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onSetMemberActionConfirm({
                          type: "remove",
                          memberId: m.id,
                          memberName: m.name,
                        })
                      }
                    >
                      移除
                    </button>
                  </>
                )}
                {!organizer && m.id === member.memberId && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      onSetMemberActionConfirm({
                        type: "leave",
                        memberId: m.id,
                        memberName: m.name,
                      })
                    }
                  >
                    退出本次旅行
                  </button>
                )}
              </div>
            </div>
          ))}
          {memberActionConfirm && (
            <div className="feedback" style={{ marginTop: "0.75rem" }}>
              <p style={{ margin: 0 }}>
                {memberActionConfirm.type === "transfer"
                  ? `确认把发起人权限转给「${memberActionConfirm.memberName}」？`
                  : memberActionConfirm.type === "remove"
                    ? `确认移除「${memberActionConfirm.memberName}」？已有记账记录时无法直接移除。`
                    : "确认退出本次旅行？退出后需要新邀请或恢复码才能再进入。"}
              </p>
              <div className="actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSetMemberActionConfirm(null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => void onExecuteMemberAction()}
                >
                  确认
                </button>
              </div>
            </div>
          )}
        </details>

        {workspace.consensus.agreed.length ? (
          <ul className="check-list">
            {workspace.consensus.agreed.map((v) => (
              <li key={v}>{v}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">还没有达成一致的条目。</p>
        )}

        <h3>待沟通确认</h3>
        {workspace.consensus.unknowns.length ? (
          workspace.consensus.unknowns.map((v) => <p key={v.id}>{v.question}</p>)
        ) : (
          <p className="muted">暂无待沟通事项。</p>
        )}
        <div className="actions">
          <Link className="button" href={`${root}/negotiation`}>
            私密需求与分组协商
          </Link>
          <Link className="button" href={`${root}/map`}>
            去地图选景点
          </Link>
          <Link className="button" href={`${root}/materials`}>
            导入群聊记录
          </Link>
        </div>
      </section>

      <LodgingEditor
        key={workspace.lodging?.updatedAt ?? "no-lodging"}
        tripId={workspace.trip.id}
        destination={workspace.trip.destinationPreference}
        organizer={organizer}
        initialLodging={workspace.lodging ?? null}
      />

      <details
        className="panel span-12 collapsible-panel"
        data-guide-target="conflicts-panel"
      >
        <summary className="collapsible-summary">
          <span className="collapsible-heading">
            <span className="collapsible-title inline-icon-heading">
              <IconShield size={18} />
              需要协调的冲突
            </span>
            <span className="collapsible-description">
              {workspace.consensus.conflicts.length
                ? `共 ${workspace.consensus.conflicts.length} 项，展开后可查看原因并确认是否接受。`
                : "大家的时间与偏好暂未发生冲突。"}
            </span>
          </span>
          <span className="collapsible-toggle" aria-hidden="true">
            <span className="collapsible-when-closed">展开</span>
            <span className="collapsible-when-open">收起</span>
            <span className="collapsible-chevron" />
          </span>
        </summary>
        <div className="collapsible-body">
          {!workspace.consensus.conflicts.length && (
            <p className="muted">大家的时间与偏好暂未发生冲突。</p>
          )}
          {workspace.consensus.conflicts.map((c) => (
            <article className={`conflict ${c.severity}`} key={c.id}>
              <div className="section-title">
                <h3>{c.title}</h3>
                <span className="pill">{c.resolutionStatus}</span>
              </div>
              <p>{c.description}</p>
              <p className="muted">
                已接受：{names(c.confirmedByMemberIds) || "暂无"}；暂不接受：
                {names(c.declinedByMemberIds) || "暂无"}
              </p>
              {c.memberIds.includes(member.memberId) && (
                <div className="actions">
                  {(["accept", "decline"] as const).map((decision) => (
                    <button
                      key={decision}
                      disabled={busy}
                      onClick={() => void onConfirmConflict(c.id, decision)}
                    >
                      {decision === "accept" ? "我接受这个安排" : "我暂不接受"}
                    </button>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      </details>

      <details
        className="panel span-12 collapsible-panel"
        data-guide-target="add-constraint-panel"
      >
        <summary className="collapsible-summary">
          <span className="collapsible-heading">
            <span className="collapsible-title">补充我的要求</span>
            <span className="collapsible-description">
              有返程时间限制、住宿偏好或想去的地方时，可以在这里补充给 AI。
            </span>
          </span>
          <span className="collapsible-toggle" aria-hidden="true">
            <span className="collapsible-when-closed">展开</span>
            <span className="collapsible-when-open">收起</span>
            <span className="collapsible-chevron" />
          </span>
        </summary>
        <div className="collapsible-body">
          <form onSubmit={(event) => void onAddOwnConstraint(event)}>
            <label>
              我的要求
              <textarea
                value={newConstraint}
                disabled={busy}
                maxLength={1000}
                required
                placeholder="例如：周日晚八点前必须回到北京、不想太早起床"
                onChange={(event) => onNewConstraintChange(event.target.value)}
              />
            </label>
            <label className="field-spacer">
              重要程度
              <select
                value={newConstraintHardness}
                disabled={busy}
                onChange={(event) =>
                  onNewConstraintHardnessChange(
                    event.target.value as ConstraintHardness,
                  )
                }
              >
                <option value="hard">必须满足（硬底线）</option>
                <option value="soft">尽量满足（偏好）</option>
                <option value="unknown">待商量</option>
              </select>
            </label>
            <div className="actions">
              <button
                className="primary"
                disabled={busy || !newConstraint.trim()}
              >
                {busy ? "正在保存…" : "添加我的要求"}
              </button>
            </div>
          </form>
        </div>
      </details>

      <details
        className="panel span-12 collapsible-panel"
        data-guide-target="signals-panel"
        data-focus-hide="participant"
      >
        <summary className="collapsible-summary">
          <span className="collapsible-heading">
            <span className="collapsible-title inline-icon-heading">
              <IconSparkles size={18} />
              大家的需求记录
            </span>
            <span className="collapsible-description">
              {workspace.signals.length
                ? `共 ${workspace.signals.length} 条，展开后可确认、修改或查看来源。`
                : "还没有人提交具体需求，展开后可查看说明。"}
            </span>
          </span>
          <span className="collapsible-toggle" aria-hidden="true">
            <span className="collapsible-when-closed">展开</span>
            <span className="collapsible-when-open">收起</span>
            <span className="collapsible-chevron" />
          </span>
        </summary>
        <div className="collapsible-body">
          {!workspace.signals.length && (
            <p>还没有人提交具体需求，可以从上方补充或导入群聊记录。</p>
          )}
          <div className="signal-grid">
            {workspace.signals.map((s) => (
              <article className="signal" key={s.id}>
                <div className="section-title">
                  <strong>{name(s.memberId)}</strong>
                  <span className="pill">
                    {s.hardness === "hard"
                      ? "必须满足"
                      : s.hardness === "soft"
                        ? "偏好"
                        : "待商量"}{" "}
                    · {SIGNAL_STATUS_LABELS[s.status] ?? s.status}
                  </span>
                </div>
                <p>{s.content}</p>
                <details>
                  <summary>查看原文出处</summary>
                  <blockquote>{s.source.quote ?? s.source.label}</blockquote>
                </details>
                {s.memberId === member.memberId ? (
                  <div className="actions">
                    <button
                      disabled={busy}
                      onClick={() => void onUpdateSignal(s, "confirm")}
                    >
                      确认
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => onStartEditSignal(s)}
                    >
                      修改
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => void onUpdateSignal(s, "reject")}
                    >
                      这条不对
                    </button>
                  </div>
                ) : (
                  <p className="hint">这条要求属于 {name(s.memberId)}，只能由本人修改。</p>
                )}
                {editing?.id === s.id && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void onUpdateSignal(s, "edit");
                    }}
                  >
                    <label>
                      修改内容
                      <textarea
                        value={draft}
                        onChange={(e) => onDraftChange(e.target.value)}
                        required
                        maxLength={1000}
                      />
                    </label>
                    <label className="field-spacer">
                      重要程度
                      <select
                        value={editingHardness}
                        disabled={busy}
                        onChange={(event) =>
                          onEditingHardnessChange(
                            event.target.value as ConstraintHardness,
                          )
                        }
                      >
                        <option value="hard">必须满足</option>
                        <option value="soft">偏好</option>
                        <option value="unknown">待商量</option>
                      </select>
                    </label>
                    <div className="actions">
                      <button
                        className="primary"
                        disabled={busy || !draft.trim()}
                      >
                        保存修改
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={onCancelEditSignal}
                      >
                        取消
                      </button>
                    </div>
                  </form>
                )}
              </article>
            ))}
          </div>
        </div>
      </details>
    </div>
  );
}
