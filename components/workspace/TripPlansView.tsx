"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { FinalizePlanResult } from "@/ai";
import { FinalDraftEditor } from "@/components/final-draft-editor";
import { inferCityProfile } from "@/lib/editorial-trips";
import { resolveConcreteDestination } from "@/lib/destination-intent";
import { dateTime, money } from "@/lib/web-client";
import type {
  PlanList,
  PlanVoteStance,
  TripWorkspaceV04,
} from "@/types/trip";

export type FinalPreviewData = Extract<FinalizePlanResult, { ok: true }> & {
  previewNotice: string;
  finalizationId: string;
};

const VOTE_STANCE_LABELS: Record<PlanVoteStance, string> = {
  love: "很想体验",
  acceptable: "可以接受",
  reluctant: "勉强接受",
  reject: "无法接受",
};

export function TripPlansView({
  root,
  workspace,
  plans,
  organizer,
  busy,
  generationNotes,
  onGeneratePlans,
  rejectPlanId,
  rejectReasonDraft,
  onStartReject,
  onCancelReject,
  onRejectReasonChange,
  onVotePlan,
  selected,
  finalPreview,
  previewDirty,
  versionConflict,
  onFinalizePlan,
  onDirtyPreview,
  onSavedPreview,
  onCancelPreview,
  onPublish,
  name,
  names,
  readable,
}: {
  root: string;
  workspace: TripWorkspaceV04;
  plans: PlanList | null;
  organizer: boolean;
  busy: boolean;
  generationNotes: string[];
  onGeneratePlans: () => Promise<void>;
  rejectPlanId: string | null;
  rejectReasonDraft: string;
  onStartReject: (planId: string, existingReason: string) => void;
  onCancelReject: () => void;
  onRejectReasonChange: (v: string) => void;
  onVotePlan: (planId: string, stance: PlanVoteStance, comment?: string) => Promise<void>;
  selected: { id: string; version: number } | null;
  finalPreview: FinalPreviewData | null;
  previewDirty: boolean;
  versionConflict: boolean;
  onFinalizePlan: (planId: string) => Promise<void>;
  onDirtyPreview: () => void;
  onSavedPreview: (value: FinalPreviewData) => void;
  onCancelPreview: () => void;
  onPublish: () => Promise<void>;
  name: (id: string | null) => string;
  names: (ids: string[]) => string;
  readable: (text: string) => string;
}) {
  const [mapDestination, setMapDestination] = useState<string | null>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        setMapDestination(
          resolveConcreteDestination(
            sessionStorage.getItem(
              `weekend:places-region:${workspace.trip.id}`,
            ),
          ),
        );
      } catch {
        setMapDestination(null);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [workspace.trip.id]);

  const workspaceDestination = resolveConcreteDestination(
    workspace.trip.destinationPreference,
  );
  const hasConcretePlan = (plans?.plans ?? []).some((plan) =>
    Boolean(resolveConcreteDestination(plan.destination)),
  );
  const destinationReady = Boolean(
    workspaceDestination || mapDestination || hasConcretePlan,
  );

  return (
    <>
      {plans && (
        <>
          {destinationReady ? (
            <>
          {organizer && (
            <section className="panel">
              <h2>AI 生成三套备选方案</h2>
              <p>
                根据大家的返程时间、预算和偏好，先对比省钱、平衡和宽松体验三种路线再一起投票。
              </p>
              <button disabled={busy} onClick={() => void onGeneratePlans()}>
                {busy ? "正在结合天气和路程生成方案…" : "生成三套方案"}
              </button>
              {generationNotes.map((v, i) => (
                <p className="hint" key={i}>
                  {v}
                </p>
              ))}
            </section>
          )}

          <div className="plans-grid">
            {plans.plans.map((p) => {
              const maxMemberCost = Math.max(
                1,
                ...p.memberCosts.map((c) => c.estimatedCostCents),
              );
              return (
                <article className={`panel plan-card ${p.type}`} key={p.id}>
                  <div className="plan-card-photo">
                    <Image
                      src={inferCityProfile(p.destination).coverUrl}
                      alt={p.destination}
                      fill
                      sizes="(max-width: 1080px) 100vw, 380px"
                      className="object-cover"
                    />
                    <div className="plan-card-photo-scrim" />
                    <span className="plan-tier-badge">
                      {p.type === "safe"
                        ? `${p.title} · 推荐折中`
                        : p.title}
                    </span>
                  </div>
                  <div className="plan-card-head">
                    <h2>{p.destination}</h2>
                    <p className="price">
                      {money(p.estimatedTotalCostCents)}
                      <small>团队预计总花费</small>
                    </p>
                    <p className="plan-meta">
                      参考估算 · {p.durationText}
                    </p>
                  </div>
                  <div className="plan-card-body">
                    <p className="muted">{p.summary}</p>
                    {p.visitOrder && p.visitOrder.length > 0 && (
                      <div className="route-order">
                        <strong>推荐游览顺序</strong>
                        <span>{p.visitOrder.join(" → ")}</span>
                      </div>
                    )}
                    {p.tradeoffs.map((v) => (
                      <p key={v}>{v}</p>
                    ))}
                    {p.memberCosts.map((c) => {
                      const widthPct = Math.max(
                        12,
                        Math.round(
                          (c.estimatedCostCents / maxMemberCost) * 100,
                        ),
                      );
                      return (
                        <div className="cost-bar-row" key={c.memberId}>
                          <div className="cost-bar-meta">
                            <span>{name(c.memberId)}</span>
                            <strong>{money(c.estimatedCostCents)}</strong>
                          </div>
                          <div className="cost-bar-track">
                            <div
                              className={
                                c.budgetStatus === "at_risk" ||
                                c.budgetStatus === "over"
                                  ? "cost-bar-fill at-risk"
                                  : "cost-bar-fill"
                              }
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                    <details>
                      <summary>留意事项</summary>
                      {[...p.risks, ...p.unknowns].map((v) => (
                        <p key={v}>{v}</p>
                      ))}
                    </details>
                    {(() => {
                      const voteSummary = plans.votesByPlanId?.[p.id];
                      const myStance = voteSummary?.myVote?.stance;
                      const rejectVotes = (voteSummary?.votes ?? []).filter(
                        (v) => v.stance === "reject",
                      );
                      return (
                        <div className="vote-panel">
                          <div className="section-title">
                            <strong>同伴表态</strong>
                            <span className="hint" style={{ padding: 0 }}>
                              想去 {voteSummary?.counts.love ?? 0} · 可接受{" "}
                              {voteSummary?.counts.acceptable ?? 0} · 勉强{" "}
                              {voteSummary?.counts.reluctant ?? 0} · 不接受{" "}
                              {voteSummary?.counts.reject ?? 0}
                            </span>
                          </div>
                          <div className="vote-buttons">
                            {(
                              [
                                "love",
                                "acceptable",
                                "reluctant",
                                "reject",
                              ] as const
                            ).map((stance) => (
                              <button
                                key={stance}
                                type="button"
                                disabled={busy}
                                className={
                                  myStance === stance
                                    ? "vote-btn active"
                                    : "vote-btn"
                                }
                                onClick={() => {
                                  if (stance === "reject") {
                                    onStartReject(
                                      p.id,
                                      voteSummary?.myVote?.stance === "reject"
                                        ? (voteSummary.myVote.comment ?? "")
                                        : "",
                                    );
                                    return;
                                  }
                                  void onVotePlan(p.id, stance);
                                }}
                              >
                                {VOTE_STANCE_LABELS[stance]}
                              </button>
                            ))}
                          </div>
                          {rejectPlanId === p.id && (
                            <form
                              style={{ marginTop: "0.65rem" }}
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (!rejectReasonDraft.trim()) return;
                                void onVotePlan(
                                  p.id,
                                  "reject",
                                  rejectReasonDraft,
                                );
                              }}
                            >
                              <label>
                                填写原因（方便大家调整）
                                <input
                                  required
                                  maxLength={200}
                                  disabled={busy}
                                  value={rejectReasonDraft}
                                  placeholder="例如：太赶了 / 超出个人预算"
                                  onChange={(e) =>
                                    onRejectReasonChange(e.target.value)
                                  }
                                />
                              </label>
                              <div className="actions">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={onCancelReject}
                                >
                                  取消
                                </button>
                                <button
                                  type="submit"
                                  className="primary"
                                  disabled={busy || !rejectReasonDraft.trim()}
                                >
                                  提交原因
                                </button>
                              </div>
                            </form>
                          )}
                          {voteSummary && voteSummary.votes.length > 0 && (
                            <div className="vote-list">
                              {voteSummary.votes.map((v) => (
                                <span
                                  className={
                                    v.stance === "reject"
                                      ? "pill vote-reject-pill"
                                      : "pill"
                                  }
                                  key={v.memberId}
                                >
                                  {name(v.memberId)}：
                                  {VOTE_STANCE_LABELS[v.stance]}
                                </span>
                              ))}
                            </div>
                          )}
                          {rejectVotes.map((v) => (
                            <p
                              className="hint"
                              style={{ padding: 0, color: "var(--status-danger-ink)" }}
                              key={`reason-${v.memberId}`}
                            >
                              {name(v.memberId)} 无法接受原因：{v.comment}
                            </p>
                          ))}
                        </div>
                      );
                    })()}
                    <button
                      className="primary"
                      disabled={
                        busy ||
                        !organizer ||
                        p.hardConstraintStatus === "failed"
                      }
                      onClick={() => void onFinalizePlan(p.id)}
                    >
                      选定这套方案并预览
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {!plans.plans.length && (
            <section className="panel">
              <h2>还没有生成的候选方案</h2>
              <p>点击上方「生成三套方案」，系统会先给出三种路线对比。</p>
            </section>
          )}
            </>
          ) : (
            <section className="panel destination-required-card">
              <h2>尚未建立具体目的地</h2>
              <p>
                {workspace.trip.destinationPreference
                  ? `“${workspace.trip.destinationPreference}”只是旅行偏好，不是明确地点。`
                  : "当前旅行还没有填写目的地。"}
                请先确定要去的城市，再生成可比较的路线方案。
              </p>
              <div className="actions">
                <Link
                  className="button primary"
                  href={`${root}/collaborate`}
                >
                  返回共识板设置目的地
                </Link>
                <Link className="button" href={`${root}/map`}>
                  去地图选择城市和地点
                </Link>
              </div>
            </section>
          )}
        </>
      )}

      {selected && (
        <section className="panel" style={{ marginTop: "1.25rem" }}>
          <h2>核对最终行程，确认后分享给同伴</h2>
          {finalPreview && (
            <>
              <p className="hint">{finalPreview.previewNotice}</p>
              <p>
                预计总费用：
                {money(finalPreview.confirmationSummary.teamTotalCents)} ·
                本人费用：
                {money(
                  finalPreview.confirmationSummary.viewerMemberCostCents ?? 0,
                )}
              </p>
              {finalPreview.finalPlan.sharedSegments.map((v) => (
                <p key={v.id}>
                  {v.title} · {dateTime(v.startAt)} — {dateTime(v.endAt)}
                </p>
              ))}
              {finalPreview.finalPlan.branches.map((v) => (
                <p key={v.id}>
                  个人分支：{v.title} · {names(v.participantIds)}
                </p>
              ))}
              {finalPreview.finalPlan.costItems.map((v) => (
                <p key={v.id}>
                  {v.title} · {money(v.amountCents)} · {v.source} ·{" "}
                  {names(v.participantIds)}
                </p>
              ))}
              {finalPreview.confirmationSummary.blockingReasons.map((v) => (
                <p role="alert" key={v}>
                  {readable(v)}
                </p>
              ))}
              {!finalPreview.publishable && (
                <Link className="button" href={`${root}/collaborate`}>
                  返回同伴与共识处理阻塞项
                </Link>
              )}
              <details>
                <summary>核对任务和价格来源</summary>
                {finalPreview.finalPlan.risks.map((r) => (
                  <p key={r.id}>
                    {r.title}：{r.description}
                  </p>
                ))}
                {finalPreview.finalPlan.tasks.map((t) => (
                  <p key={t.id}>
                    {t.title} · {name(t.ownerMemberId)} · {dateTime(t.dueAt)}
                  </p>
                ))}
              </details>
              <FinalDraftEditor
                key={finalPreview.finalizationId}
                preview={finalPreview}
                workspace={workspace}
                baseVersion={selected.version}
                onDirty={onDirtyPreview}
                onSaved={onSavedPreview}
              />
              {previewDirty && (
                <p role="status">有未保存的修改，请先保存后再发布。</p>
              )}
            </>
          )}

          <div className="actions">
            <button disabled={busy} onClick={onCancelPreview}>
              取消
            </button>
            <button
              className="primary"
              disabled={
                busy ||
                previewDirty ||
                !finalPreview?.publishable ||
                versionConflict
              }
              onClick={() => void onPublish()}
            >
              确认定稿发布
            </button>
          </div>
        </section>
      )}
    </>
  );
}
