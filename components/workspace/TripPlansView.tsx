"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FinalizePlanResult } from "@/ai";
import { FinalDraftEditor } from "@/components/final-draft-editor";
import {
  JournalBranchTimeline,
  resolveOriginCode,
  resolveScenicCityStamp,
} from "@/components/journal/TravelWidgets";
import {
  formatRejectionCommentFromTag,
  REJECTION_REASON_TAGS,
} from "@/lib/fair-ranking";
import { inferCityProfile } from "@/lib/editorial-trips";
import {
  canProxyPlanVote,
  evaluatePlanSilenceSummary,
} from "@/lib/decision-policy";
import { resolveConcreteDestination } from "@/lib/destination-intent";
import { dateTime, money } from "@/lib/web-client";
import type {
  DataConfidence,
  PlanList,
  PlanType,
  PlanVoteStance,
  TripWorkspaceV04,
} from "@/types/trip";

export type FinalPreviewData = Extract<FinalizePlanResult, { ok: true }> & {
  previewNotice: string;
  finalizationId: string;
};

const VOTE_STANCE_LABELS: Record<PlanVoteStance, string> = {
  love: "👍 喜欢",
  acceptable: "👌 都行",
  reluctant: "勉强接受",
  reject: "🙅 不行",
};

const PLAN_TIER_LABELS: Record<PlanType, string> = {
  safe: "推荐折中",
  experience: "深度体验",
  budget: "省钱轻装",
};

const CONFIDENCE_LABELS: Record<DataConfidence, string> = {
  live: "实时价格",
  cached: "缓存快照",
  estimated: "参考估算",
  mock: "演示数据",
  user_confirmed_screenshot: "截图确认",
  baidu_reference: "百度参考",
};

const CITY_PLAN_PHOTOS: Array<{ match: RegExp; photos: [string, string, string] }> = [
  {
    match: /青岛/,
    photos: [
      "/images/china/qingdao-badaguan.jpg",
      "/images/china/qingdao-xiaoyushan.jpg",
      "/images/china/qingdao-xiaomaidao.jpg",
    ],
  },
  {
    match: /杭州|西湖/,
    photos: [
      "/images/china/hangzhou-westlake-hd.jpg",
      "/images/china/hangzhou-longjing-tea.jpg",
      "/images/china/hangzhou-west-lake.jpg",
    ],
  },
  {
    match: /西安|长安/,
    photos: [
      "/images/china/xian-city-wall.jpg",
      "/images/china/xian-ancient-city.jpg",
      "/images/china/luoyang-longmen.jpg",
    ],
  },
  {
    match: /桂林|阳朔/,
    photos: [
      "/images/china/guilin-li-river.jpg",
      "/images/china/guilin-yulong-bamboo.jpg",
      "/images/china/suzhou-water-town.jpg",
    ],
  },
  {
    match: /厦门|鼓浪屿/,
    photos: [
      "/images/china/xiamen-gulangyu.jpg",
      "/images/china/xiamen-shapowei.jpg",
      "/images/china/qingdao-xiaomaidao.jpg",
    ],
  },
  {
    match: /苏州/,
    photos: [
      "/images/china/suzhou-garden.jpg",
      "/images/china/suzhou-water-town.jpg",
      "/images/china/hangzhou-west-lake.jpg",
    ],
  },
  {
    match: /古镇|水乡/,
    photos: [
      "/images/china/suzhou-water-town.jpg",
      "/images/china/suzhou-garden.jpg",
      "/images/china/hangzhou-longjing-tea.jpg",
    ],
  },
  {
    match: /秦皇岛|北戴河/,
    photos: [
      "/images/china/qinhuangdao-beidaihe.jpg",
      "/images/china/qingdao-xiaomaidao.jpg",
      "/images/china/qingdao-xiaoyushan.jpg",
    ],
  },
  {
    match: /南京/,
    photos: [
      "/images/china/nanjing-qinhuai.jpg",
      "/images/china/suzhou-garden.jpg",
      "/images/china/hangzhou-west-lake.jpg",
    ],
  },
  {
    match: /重庆/,
    photos: [
      "/images/china/chongqing-hongyadong.jpg",
      "/images/china/guilin-li-river.jpg",
      "/images/china/xian-ancient-city.jpg",
    ],
  },
];

function resolvePlanCoverUrl(
  destination: string,
  planType: PlanType,
  index: number,
): string {
  const slot =
    planType === "safe" ? 0 : planType === "experience" ? 1 : planType === "budget" ? 2 : index % 3;
  const matched = CITY_PLAN_PHOTOS.find((entry) => entry.match.test(destination));
  if (matched) return matched.photos[slot];
  return inferCityProfile(destination).coverUrl;
}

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
  onRevokeVotePlan,
  onProxyVotePlan,
  onSetRecommendedPlan,
  viewerMemberId,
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
  onRevokeVotePlan: (planId: string, targetMemberId?: string) => Promise<void>;
  onProxyVotePlan: (
    planId: string,
    targetMemberId: string,
    stance: PlanVoteStance,
  ) => Promise<void>;
  onSetRecommendedPlan: (planId: string) => Promise<void>;
  viewerMemberId: string;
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
  const receiptRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!finalPreview?.finalizationId) return;
    receiptRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [finalPreview?.finalizationId]);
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
  const unscheduledWarnings = (finalPreview?.finalPlan.risks ?? []).filter(
    (risk) => risk.description.includes("暂未排入"),
  );
  const hasConcretePlan = (plans?.plans ?? []).some((plan) =>
    Boolean(resolveConcreteDestination(plan.destination)),
  );
  const destinationReady = Boolean(
    workspaceDestination || mapDestination || hasConcretePlan,
  );

  const receiptDestination =
    workspaceDestination ??
    mapDestination ??
    workspace.trip.destinationPreference ??
    "青岛";
  const receiptOriginCode = resolveOriginCode(workspace.trip.origin);
  const receiptDestStamp = resolveScenicCityStamp(receiptDestination);
  const memberPreferences = workspace.governance?.memberPreferences ?? {};
  const explicitRecommendedId = workspace.governance?.recommendedPlanId ?? null;
  const recommendedPlan =
    plans?.plans.find((p) => p.id === explicitRecommendedId) ??
    plans?.plans.find((p) => p.recommendationRank === 1) ??
    plans?.plans[0] ??
    null;
  const delegatorsToMe = workspace.members.filter((m) => {
    if (m.id === viewerMemberId) return false;
    const pref = memberPreferences[m.id];
    return (
      pref?.participationMode === "delegated" &&
      pref.proxyMemberId === viewerMemberId
    );
  });

  return (
    <>
      {plans && (
        <>
          {destinationReady ? (
            <>
              {organizer && (
                <section className="panel" data-guide-target="generate-plans">
                  <div className="section-title">
                    <h2>AI 生成三套备选方案</h2>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onGeneratePlans()}
                    >
                      {busy ? "正在结合天气和路程生成方案…" : "生成三套方案"}
                    </button>
                  </div>
                  <p className="hint" style={{ margin: 0 }}>
                    根据大家的返程时间、预算和偏好，对比省钱、平衡和宽松体验三种路线再一起投票。
                  </p>
                  {generationNotes.map((v, i) => (
                    <p className="hint" key={i}>
                      {v}
                    </p>
                  ))}
                </section>
              )}

              {recommendedPlan && (() => {
                const recVoteSummary = plans.votesByPlanId?.[recommendedPlan.id];
                const recMyStance = recVoteSummary?.myVote?.stance;
                const recSilence = evaluatePlanSilenceSummary({
                  plan: recommendedPlan,
                  voteSummary: recVoteSummary,
                  members: workspace.members,
                  memberPreferences,
                });
                const isExplicitRec = explicitRecommendedId === recommendedPlan.id;
                return (
                  <section
                    className="panel recommended-quick-bar"
                    data-guide-target="recommended-plan"
                  >
                    <div className="recommended-quick-head">
                      <div>
                        <span className="recommended-kicker">
                          {isExplicitRec ? "发起人主推方案" : "系统首推方案"} · 3 秒快决
                        </span>
                        <h3>
                          {recommendedPlan.title}（{money(recommendedPlan.estimatedTotalCostCents)} ·{" "}
                          {PLAN_TIER_LABELS[recommendedPlan.type] ?? recommendedPlan.type}）
                        </h3>
                        <p className="hint" style={{ padding: 0, margin: "0.2rem 0 0" }}>
                          {recommendedPlan.summary}
                        </p>
                      </div>
                      <div className="recommended-quick-actions">
                        <button
                          type="button"
                          className={
                            recMyStance === "acceptable" || recMyStance === "love"
                              ? "primary"
                              : "vote-btn active"
                          }
                          disabled={busy}
                          onClick={() =>
                            void onVotePlan(recommendedPlan.id, "acceptable")
                          }
                        >
                          赞成主推方案
                        </button>
                        <button
                          type="button"
                          className={
                            recMyStance === "reject"
                              ? "vote-btn is-veto-active"
                              : "vote-btn"
                          }
                          disabled={busy}
                          onClick={() =>
                            onStartReject(
                              recommendedPlan.id,
                              recVoteSummary?.myVote?.stance === "reject"
                                ? (recVoteSummary.myVote.comment ?? "")
                                : "",
                            )
                          }
                        >
                          想换个方案
                        </button>
                        {recMyStance && (
                          <button
                            type="button"
                            className="ghost-btn"
                            disabled={busy}
                            onClick={() =>
                              void onRevokeVotePlan(recommendedPlan.id)
                            }
                          >
                            撤回表态
                          </button>
                        )}
                        {organizer &&
                          recommendedPlan.hardConstraintStatus !== "failed" && (
                            <button
                              type="button"
                              className="primary"
                              disabled={busy}
                              onClick={() =>
                                void onFinalizePlan(recommendedPlan.id)
                              }
                            >
                              {busy ? "正在整理定稿…" : "选定主推并预览定稿"}
                            </button>
                          )}
                      </div>
                    </div>
                    <div className="recommended-silence-strip">
                      <span>
                        已表态 {recSilence.votedCount}/{workspace.members.length} 人
                        {recSilence.proxyCount > 0 ? `（含代确认 ${recSilence.proxyCount} 人）` : ""}
                      </span>
                      {recSilence.awaitingSensitiveConsentMemberIds.length > 0 ? (
                        <span className="silence-pill is-sensitive">
                          {names(recSilence.awaitingSensitiveConsentMemberIds)}{" "}
                          尚未表态，涉及预算或行程冲突，需本人确认
                        </span>
                      ) : recSilence.silentFollowMemberIds.length > 0 ? (
                        <span className="silence-pill is-casual">
                          {names(recSilence.silentFollowMemberIds)}{" "}
                          无预算冲突，暂按大家意见推进
                        </span>
                      ) : (
                        <span className="silence-pill is-casual">
                          全员已表达态度，可直接定稿预览
                        </span>
                      )}
                    </div>
                  </section>
                );
              })()}

              {plans.fairRanking && (
                <section className="panel" aria-label="公平排序推荐">
                  <div className="section-title">
                    <strong>{plans.fairRanking.recommendedOrderText}</strong>
                    <span className="pill">
                      {plans.fairRanking.viewMode === "duo_direct"
                        ? "双人直商视图 · 保护精确预算上限"
                        : "团队匿名公平排序 · 仅展示位次"}
                    </span>
                  </div>
                  {plans.fairRanking.anonymizedIssueSummary.length > 0 && (
                    <p className="hint" style={{ margin: "0.3rem 0 0" }}>
                      匿名顾虑摘要：{plans.fairRanking.anonymizedIssueSummary.join("；")}
                    </p>
                  )}
                  {plans.fairRanking.needsCompromiseRegeneration && (
                    <p className="feedback error" style={{ marginTop: "0.45rem" }}>
                      当前全部候选方案均收到“不行”反馈，建议结合上方匿名顾虑重新生成折中方案或拆分个人分支。
                    </p>
                  )}
                </section>
              )}

              <div className="plans-grid">
                {plans.plans.map((p, index) => {
                  const maxMemberCost = Math.max(
                    1,
                    ...p.memberCosts.map((c) => c.estimatedCostCents),
                  );
                  const tierLabel = PLAN_TIER_LABELS[p.type] ?? p.type;
                  const perPersonMin = Math.round(
                    p.estimatedPerPersonRangeCents.min / 100,
                  );
                  const perPersonMax = Math.round(
                    p.estimatedPerPersonRangeCents.max / 100,
                  );
                  const constraintLabel =
                    p.hardConstraintStatus === "passed"
                      ? "全部满足"
                      : p.hardConstraintStatus === "needs_confirmation"
                        ? "待确认"
                        : "有冲突";
                  const constraintClass =
                    p.hardConstraintStatus === "passed"
                      ? "is-ok"
                      : p.hardConstraintStatus === "needs_confirmation"
                        ? "is-warn"
                        : "is-risk";

                  return (
                    <article className={`panel plan-card ${p.type}`} key={p.id}>
                      <div className="plan-card-photo">
                        <Image
                          src={resolvePlanCoverUrl(p.destination, p.type, index)}
                          alt={`${p.title} - ${p.destination}`}
                          fill
                          sizes="(max-width: 1080px) 100vw, 380px"
                          className="object-cover"
                        />
                        <div className="plan-card-photo-scrim" />
                        <span className={`plan-tier-badge tier-${p.type}`}>
                          {p.destination} · {tierLabel}
                        </span>
                      </div>

                      <div className="plan-card-head">
                        <div className="plan-card-title-row">
                          <div>
                            <div className="plan-card-kicker-row">
                              <p className="plan-card-kicker">{p.destination}</p>
                              {explicitRecommendedId === p.id ? (
                                <span className="recommended-chip">发起人主推</span>
                              ) : organizer ? (
                                <button
                                  type="button"
                                  className="set-recommended-btn"
                                  disabled={busy}
                                  onClick={() => void onSetRecommendedPlan(p.id)}
                                >
                                  设为主推
                                </button>
                              ) : null}
                            </div>
                            <h2>{p.title}</h2>
                          </div>
                          <p className="price">
                            {money(p.estimatedTotalCostCents)}
                            <small>团队预计总计</small>
                          </p>
                        </div>

                        <div className="plan-metrics-grid tabular-nums">
                          <div className="plan-metric-cell">
                            <span>节奏时长</span>
                            <strong>{p.durationText}</strong>
                          </div>
                          <div className="plan-metric-cell">
                            <span>人均区间</span>
                            <strong>
                              ¥{perPersonMin}–{perPersonMax}
                            </strong>
                          </div>
                          <div className="plan-metric-cell">
                            <span>硬约束</span>
                            <strong className={constraintClass}>
                              {constraintLabel}
                            </strong>
                          </div>
                          <div className="plan-metric-cell">
                            <span>风险提示</span>
                            <strong>{p.risks.length} 项留意</strong>
                          </div>
                        </div>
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
                          const isMe = c.memberId === viewerMemberId;
                          const budgetBadge =
                            c.budgetStatus === "over"
                              ? "超底线"
                              : c.budgetStatus === "at_risk"
                                ? "略紧"
                                : c.budgetStatus === "within"
                                  ? "预算内"
                                  : "";
                          return (
                            <div
                              className={isMe ? "cost-bar-row is-me-budget" : "cost-bar-row"}
                              key={c.memberId}
                            >
                              <div className="cost-bar-meta">
                                <span>
                                  {name(c.memberId)}
                                  {isMe && budgetBadge
                                    ? ` · 🔒 你的底线护航：${budgetBadge}`
                                    : budgetBadge
                                      ? ` · ${budgetBadge}`
                                      : ""}
                                </span>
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
                          <summary>留意事项（{p.risks.length + p.unknowns.length}）</summary>
                          {[...p.risks, ...p.unknowns].map((v) => (
                            <p key={v}>{v}</p>
                          ))}
                        </details>

                        <div className="plan-card-footer">
                          {(() => {
                            const voteSummary = plans.votesByPlanId?.[p.id];
                            const myStance = voteSummary?.myVote?.stance;
                            const rejectVotes = (
                              voteSummary?.votes ?? []
                            ).filter((v) => v.stance === "reject");
                            const silenceInfo = evaluatePlanSilenceSummary({
                              plan: p,
                              voteSummary,
                              members: workspace.members,
                              memberPreferences,
                            });
                            const silentDelegators = delegatorsToMe.filter((m) =>
                              silenceInfo.silentMemberIds.includes(m.id),
                            );
                            const myProxiedVotes = (
                              voteSummary?.votes ?? []
                            ).filter(
                              (v) =>
                                v.isProxy && v.actedByMemberId === viewerMemberId,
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
                                            voteSummary?.myVote?.stance ===
                                              "reject"
                                              ? (voteSummary.myVote.comment ??
                                                  "")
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
                                {(myStance ||
                                  silentDelegators.length > 0 ||
                                  myProxiedVotes.length > 0) && (
                                  <div className="vote-utility-row">
                                    {myStance && (
                                      <button
                                        type="button"
                                        className="ghost-btn"
                                        disabled={busy}
                                        onClick={() =>
                                          void onRevokeVotePlan(p.id)
                                        }
                                      >
                                        撤回表态
                                      </button>
                                    )}
                                    {silentDelegators.map((m) => {
                                      const check = canProxyPlanVote({
                                        plan: p,
                                        actorMemberId: viewerMemberId,
                                        targetMemberId: m.id,
                                        memberPreferences,
                                      });
                                      if (check.allowed) {
                                        return (
                                          <button
                                            key={`proxy-vote-${m.id}`}
                                            type="button"
                                            className="proxy-action-btn"
                                            disabled={busy}
                                            onClick={() =>
                                              void onProxyVotePlan(
                                                p.id,
                                                m.id,
                                                "acceptable",
                                              )
                                            }
                                          >
                                            代 {m.name} 确认
                                          </button>
                                        );
                                      }
                                      return (
                                        <span
                                          key={`proxy-lock-${m.id}`}
                                          className="proxy-locked-hint"
                                        >
                                          涉及预算或行程冲突，需等待 {m.name} 本人确认
                                        </span>
                                      );
                                    })}
                                    {myProxiedVotes.map((v) => (
                                      <button
                                        key={`revoke-proxy-${v.memberId}`}
                                        type="button"
                                        className="ghost-btn"
                                        disabled={busy}
                                        onClick={() =>
                                          void onRevokeVotePlan(p.id, v.memberId)
                                        }
                                      >
                                        撤回代 {name(v.memberId)} 确认
                                      </button>
                                    ))}
                                  </div>
                                )}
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
                                    <div className="actions" style={{ flexWrap: "wrap", marginBottom: "0.45rem" }}>
                                      {REJECTION_REASON_TAGS.map((tag) => (
                                        <button
                                          key={tag.code}
                                          type="button"
                                          className="vote-btn"
                                          disabled={busy}
                                          onClick={() =>
                                            void onVotePlan(
                                              p.id,
                                              "reject",
                                              formatRejectionCommentFromTag(tag),
                                            )
                                          }
                                        >
                                          {tag.track === "hard" ? "硬底线" : "体验"}：{tag.label}
                                        </button>
                                      ))}
                                    </div>
                                    <label>
                                      填写原因（或直接点选上方标签）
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
                                        disabled={
                                          busy || !rejectReasonDraft.trim()
                                        }
                                      >
                                        提交原因
                                      </button>
                                    </div>
                                  </form>
                                )}
                                {voteSummary &&
                                  voteSummary.votes.length > 0 && (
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
                                          {v.isProxy && v.actedByMemberId
                                            ? `（由${name(v.actedByMemberId)}代理）`
                                            : ""}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                {(silenceInfo.awaitingSensitiveConsentMemberIds
                                  .length > 0 ||
                                  silenceInfo.silentFollowMemberIds.length >
                                    0) && (
                                  <p
                                    className="hint"
                                    style={{ padding: 0, margin: 0 }}
                                  >
                                    {silenceInfo
                                      .awaitingSensitiveConsentMemberIds.length >
                                    0
                                      ? `${names(silenceInfo.awaitingSensitiveConsentMemberIds)} 尚未表态，涉及预算或行程冲突，需本人确认`
                                      : `${names(silenceInfo.silentFollowMemberIds)} 无预算冲突，暂按大家意见推进`}
                                  </p>
                                )}
                                {rejectVotes.map((v) => (
                                  <p
                                    className="hint"
                                    style={{
                                      padding: 0,
                                      color: "var(--status-danger-ink)",
                                    }}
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
                            style={{ width: "100%" }}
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
        <section
          ref={receiptRef}
          data-guide-target="final-receipt"
          className="panel final-receipt-shell"
        >
          {finalPreview ? (
            <>
              <header className="receipt-header">
                <div>
                  <span className="receipt-route-code tabular-nums">
                    {receiptOriginCode} → {receiptDestStamp.code} ·{" "}
                    {receiptDestination}
                  </span>
                  <h2>行程定稿确认单</h2>
                  <p className="hint" style={{ margin: "0.2rem 0 0" }}>
                    {finalPreview.previewNotice}
                  </p>
                </div>
                <span
                  className={
                    finalPreview.publishable
                      ? "receipt-status-pill is-ready"
                      : "receipt-status-pill is-blocked"
                  }
                >
                  {finalPreview.publishable ? "可正式发布" : "存在待处理项"}
                </span>
              </header>

              <div className="receipt-kpi-grid tabular-nums">
                <div className="receipt-kpi-card">
                  <span>团队预计总计</span>
                  <strong>
                    {money(finalPreview.confirmationSummary.teamTotalCents)}
                  </strong>
                </div>
                <div className="receipt-kpi-card">
                  <span>本人预计费用</span>
                  <strong>
                    {money(
                      finalPreview.confirmationSummary.viewerMemberCostCents ??
                        0,
                    )}
                  </strong>
                </div>
                <div className="receipt-kpi-card">
                  <span>数据口径</span>
                  <strong>
                    {finalPreview.finalPlan.dataConfidence
                      ? (CONFIDENCE_LABELS[
                          finalPreview.finalPlan.dataConfidence
                        ] ?? finalPreview.finalPlan.dataConfidence)
                      : "参考估算"}
                  </strong>
                </div>
              </div>

              {unscheduledWarnings.length > 0 && (
                <div className="unscheduled-stop-alert" role="alert">
                  <strong>时间不足，以下景点未排入最终行程：</strong>
                  <ul>
                    {unscheduledWarnings.map((risk) => (
                      <li key={risk.id}>{readable(risk.description)}</li>
                    ))}
                  </ul>
                  <p>
                    可以延长旅行天数、增加当天可用时间、减少景点，或调整返程时间后重新生成最终行程。
                  </p>
                </div>
              )}

              {finalPreview.confirmationSummary.blockingReasons.length > 0 && (
                <div className="feedback error" role="alert">
                  <strong>发布前请先解决以下事项：</strong>
                  <ul className="receipt-alert-list">
                    {finalPreview.confirmationSummary.blockingReasons.map(
                      (reason) => (
                        <li key={reason}>{readable(reason)}</li>
                      ),
                    )}
                  </ul>
                  {!finalPreview.publishable && (
                    <div className="actions">
                      <Link className="button" href={`${root}/collaborate`}>
                        返回共识板处理阻塞项
                      </Link>
                    </div>
                  )}
                </div>
              )}

              <div className="receipt-section">
                <h3>主线与分轨时间轴</h3>
                <JournalBranchTimeline
                  sharedSegments={finalPreview.finalPlan.sharedSegments}
                  branches={finalPreview.finalPlan.branches}
                  memberName={(id) => name(id)}
                  destinationName={receiptDestination}
                  personal={false}
                />
              </div>

              <div className="receipt-section">
                <h3>费用明细收据</h3>
                <div className="receipt-cost-table">
                  {finalPreview.finalPlan.costItems.map((item) => (
                    <div className="receipt-cost-row" key={item.id}>
                      <div className="receipt-cost-main">
                        <strong>{item.title}</strong>
                        <span className="hint">
                          参与：{names(item.participantIds)}
                        </span>
                      </div>
                      <span className="pill">
                        {CONFIDENCE_LABELS[item.source] ?? item.source}
                      </span>
                      <strong className="receipt-cost-amount tabular-nums">
                        {money(item.amountCents)}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>

              {(finalPreview.finalPlan.risks.length > 0 ||
                finalPreview.finalPlan.tasks.length > 0) && (
                <details className="receipt-details">
                  <summary>
                    核对留意事项（{finalPreview.finalPlan.risks.length}）与分工任务（
                    {finalPreview.finalPlan.tasks.length}）
                  </summary>
                  <div className="receipt-details-grid">
                    {finalPreview.finalPlan.risks.map((r) => (
                      <div className="receipt-detail-card" key={r.id}>
                        <strong>{r.title}</strong>
                        <p>{r.description}</p>
                      </div>
                    ))}
                    {finalPreview.finalPlan.tasks.map((t) => (
                      <div className="receipt-detail-card" key={t.id}>
                        <strong>{t.title}</strong>
                        <p className="tabular-nums">
                          负责人：{name(t.ownerMemberId)} · 截止{" "}
                          {dateTime(t.dueAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                </details>
              )}

              <FinalDraftEditor
                key={finalPreview.finalizationId}
                preview={finalPreview}
                workspace={workspace}
                baseVersion={selected.version}
                onDirty={onDirtyPreview}
                onSaved={onSavedPreview}
              />
              {previewDirty && (
                <p role="status" className="feedback">
                  有未保存的修改，请先保存后再发布。
                </p>
              )}
            </>
          ) : (
            <h2>核对最终行程，确认后分享给同伴</h2>
          )}

          <div className="actions receipt-actions">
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
