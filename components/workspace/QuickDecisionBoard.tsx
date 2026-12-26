"use client";

import Image from "next/image";
import { useState, type FormEvent } from "react";
import { IconCheck, IconShield, IconSparkles } from "@/components/ui-icons";
import {
  canActAsProxy,
  evaluateDecisionOutcome,
  resolveDecisionDomain,
} from "@/lib/decision-policy";
import { notifyGuideRefresh } from "@/lib/assistant/spotlight";
import { money, request } from "@/lib/web-client";
import type {
  DecisionCategory,
  DecisionResponseStance,
  MemberSession,
  ParticipationMode,
  QuickDecisionItem,
  TripGovernanceState,
  TripWorkspaceV04,
} from "@/types/trip";

const PARTICIPATION_OPTIONS: Array<{
  mode: ParticipationMode;
  label: string;
  hint: string;
}> = [
  {
    mode: "active",
    label: "每项都看",
    hint: "每条提议都会亲自看看再表态。",
  },
  {
    mode: "follow_group",
    label: "日常随大家",
    hint: "选餐厅、排座位随大家安排，涉及额外费用或个人信息时会提醒我确认。",
  },
  {
    mode: "delegated",
    label: "请同伴帮忙定",
    hint: "常规行程可由指定同伴代为确认，涉及费用或个人信息的事项仍需本人确认。",
  },
];

const DECISION_TEMPLATES: Array<{
  category: DecisionCategory;
  chip: string;
  title: string;
  proposal: string;
  deltaYuan?: string;
}> = [
  {
    category: "dining",
    chip: "晚餐选餐厅",
    title: "晚餐餐厅推荐",
    proposal: "先定一家人均适中、口碑好的餐厅，有忌口或想换随时提议。",
  },
  {
    category: "seating",
    chip: "座位与拼车",
    title: "高铁连座与打车分组",
    proposal: "按报名顺序安排相邻座位和出发车辆，想调整随时沟通。",
  },
  {
    category: "money",
    chip: "住宿升级（需加费）",
    title: "住宿升级（需额外付费）",
    proposal: "将基础房型升级为体验更好的房型，需大家本人确认是否接受加价。",
    deltaYuan: "150",
  },
  {
    category: "privacy",
    chip: "代订实名信息",
    title: "代购票实名信息确认",
    proposal: "仅用于本次统一订票与预约，行程结束后清理，需本人确认同意。",
  },
];

export function QuickDecisionBoard({
  tripId,
  workspace,
  member,
  onChanged,
}: {
  tripId: string;
  workspace: TripWorkspaceV04;
  member: MemberSession;
  onChanged: () => Promise<void>;
}) {
  const governance: TripGovernanceState = workspace.governance ?? {
    recommendedPlanId: null,
    memberPreferences: {},
    quickDecisions: [],
    planVoteProxies: {},
  };
  const prefix = `/api/trips/${encodeURIComponent(tripId)}/governance`;
  const requestMemberId = workspace.trip.isDemo ? member.memberId : "";
  const otherMembers = workspace.members.filter(
    (m) => m.id !== member.memberId,
  );
  const defaultOrganizer =
    otherMembers.find((m) => m.role === "organizer") ?? otherMembers[0];

  const myPref = governance.memberPreferences[member.memberId];
  const [proxyDraft, setProxyDraft] = useState<string>(
    myPref?.proxyMemberId ?? defaultOrganizer?.id ?? "",
  );
  const effectiveProxyId = otherMembers.some((m) => m.id === proxyDraft)
    ? proxyDraft
    : myPref?.proxyMemberId &&
        otherMembers.some((m) => m.id === myPref.proxyMemberId)
      ? myPref.proxyMemberId
      : (defaultOrganizer?.id ?? "");
  const [showCreator, setShowCreator] = useState(false);
  const [category, setCategory] = useState<DecisionCategory>("dining");
  const [title, setTitle] = useState("");
  const [proposal, setProposal] = useState("");
  const [deltaYuan, setDeltaYuan] = useState("");
  const [vetoDraftId, setVetoDraftId] = useState<string | null>(null);
  const [vetoReason, setVetoReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const delegatorsToMe = workspace.members.filter((m) => {
    if (m.id === member.memberId) return false;
    const pref = governance.memberPreferences[m.id];
    return (
      pref?.participationMode === "delegated" &&
      pref.proxyMemberId === member.memberId
    );
  });

  const memberName = (id: string) =>
    workspace.members.find((m) => m.id === id)?.name ?? "同伴";

  const previewDomain = resolveDecisionDomain({
    category,
    estimatedDeltaCents:
      Number(deltaYuan) > 0 ? Math.round(Number(deltaYuan) * 100) : null,
    involvesPrivacy: category === "privacy",
  });

  async function runAction(
    fn: () => Promise<string | void>,
  ) {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const msg = await fn();
      await onChanged();
      notifyGuideRefresh();
      if (msg) setFeedback({ kind: "ok", text: msg });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "操作失败，请稍后重试",
      });
    } finally {
      setBusy(false);
    }
  }

  async function savePreference(
    mode: ParticipationMode,
    proxyMemberId?: string | null,
  ) {
    await runAction(async () => {
      await request(`${prefix}/preferences`, requestMemberId, {
        method: "PUT",
        body: JSON.stringify({
          participationMode: mode,
          proxyMemberId: mode === "delegated" ? proxyMemberId || null : null,
        }),
      });
      if (mode === "delegated" && proxyMemberId) {
        return `已委托「${memberName(proxyMemberId)}」帮忙确认常规行程安排；涉及费用或个人信息仍会提醒你本人确认。`;
      }
      if (mode === "follow_group") {
        return "已设为「日常随大家」，选餐厅和排座位会按大家意见推进，涉及费用或个人信息时会等你本人确认。";
      }
      return "已切换为「每项都看」。";
    });
  }

  async function createDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || !proposal.trim()) return;
    const parsedYuan = deltaYuan.trim() ? Number(deltaYuan) : 0;
    await runAction(async () => {
      await request(`${prefix}/decisions`, requestMemberId, {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          proposal: proposal.trim(),
          category,
          estimatedDeltaCents:
            Number.isFinite(parsedYuan) && parsedYuan > 0
              ? Math.round(parsedYuan * 100)
              : null,
          involvesPrivacy: category === "privacy",
        }),
      });
      setTitle("");
      setProposal("");
      setDeltaYuan("");
      setShowCreator(false);
      return "已发布小决定，并记录你本人赞成。同伴可随时表态或调整。";
    });
  }

  async function respond(
    decision: QuickDecisionItem,
    stance: DecisionResponseStance,
    options?: { reason?: string; onBehalfOfMemberId?: string },
  ) {
    await runAction(async () => {
      await request(
        `${prefix}/decisions/${encodeURIComponent(decision.id)}/respond`,
        requestMemberId,
        {
          method: "POST",
          body: JSON.stringify({
            stance,
            ...(options?.reason?.trim() ? { reason: options.reason.trim() } : {}),
            ...(options?.onBehalfOfMemberId
              ? { onBehalfOfMemberId: options.onBehalfOfMemberId }
              : {}),
          }),
        },
      );
      setVetoDraftId(null);
      setVetoReason("");
      if (options?.onBehalfOfMemberId) {
        return `已代「${memberName(options.onBehalfOfMemberId)}」确认常规安排（本人可随时调整）。`;
      }
      return stance === "adopt" ? "已记录你的赞成，可随时调整。" : "已提交你的调整建议，大家会一起参考。";
    });
  }

  async function revoke(decisionId: string, targetMemberId?: string) {
    await runAction(async () => {
      const query = targetMemberId
        ? `?memberId=${encodeURIComponent(targetMemberId)}`
        : "";
      await request(
        `${prefix}/decisions/${encodeURIComponent(decisionId)}/respond${query}`,
        requestMemberId,
        { method: "DELETE" },
      );
      return targetMemberId ? "已撤回代为确认的表态。" : "已撤回你的表态，可以重新选择。";
    });
  }

  async function setStatus(
    decisionId: string,
    status: "open" | "adopted" | "canceled",
  ) {
    await runAction(async () => {
      await request(
        `${prefix}/decisions/${encodeURIComponent(decisionId)}`,
        requestMemberId,
        {
          method: "PATCH",
          body: JSON.stringify({ status }),
        },
      );
      return status === "adopted"
        ? "已确认采用该决定！"
        : status === "canceled"
          ? "已取消该提议。"
          : "已重新打开讨论。";
    });
  }

  const activeMode: ParticipationMode = myPref?.participationMode ?? "active";

  return (
    <section
      className="panel span-12 governance-board"
      data-guide-target="quick-decisions"
    >
      <div className="section-title">
        <h2 className="inline-icon-heading">
          <IconSparkles size={18} />
          同行小决定
        </h2>
        <button
          type="button"
          className="ghost-btn"
          onClick={() => setShowCreator((v) => !v)}
        >
          {showCreator ? "收起" : "+ 发起小决定"}
        </button>
      </div>

      <p className="hint" style={{ padding: 0, margin: 0 }}>
        选餐厅、分座位或升级房型等细节都可以在这里快速定下来；日常安排随心表态，涉及额外费用或个人信息时会等大家各自确认。
      </p>

      {/* 我的参与方式 */}
      <div className="participation-strip">
        <div className="participation-strip-head">
          <strong>我的参与方式</strong>
          {delegatorsToMe.length > 0 && (
            <span className="proxy-badge">
              已接受 {delegatorsToMe.map((m) => m.name).join("、")} 的委托，可代为确认常规行程安排
            </span>
          )}
        </div>
        <div className="participation-pills">
          {PARTICIPATION_OPTIONS.map((opt) => {
            const active = activeMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                disabled={busy}
                className={
                  active ? "participation-pill is-active" : "participation-pill"
                }
                title={opt.hint}
                onClick={() => {
                  if (opt.mode === "delegated") {
                    const target = effectiveProxyId;
                    if (!target) {
                      setFeedback({
                        kind: "error",
                        text: "当前还没有其他同伴可设为委托对象，等朋友加入后再选即可。",
                      });
                      return;
                    }
                    setProxyDraft(target);
                    void savePreference("delegated", target);
                    return;
                  }
                  void savePreference(opt.mode, null);
                }}
              >
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
        {activeMode === "delegated" && otherMembers.length > 0 && (
          <div className="proxy-select-row">
            <label>
              委托同伴
              <select
                value={effectiveProxyId}
                disabled={busy}
                onChange={(e) => {
                  const nextProxy = e.target.value;
                  setProxyDraft(nextProxy);
                  void savePreference("delegated", nextProxy);
                }}
              >
                {otherMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}（{m.role === "organizer" ? "发起人" : "同伴"}）
                  </option>
                ))}
              </select>
            </label>
            <span className="hint" style={{ padding: 0 }}>
              随时可改回自己确认；同伴帮忙确认后你也可以调整。
            </span>
          </div>
        )}
      </div>

      {feedback && (
        <p
          role={feedback.kind === "error" ? "alert" : "status"}
          className={
            feedback.kind === "error" ? "feedback error" : "feedback ok"
          }
          style={{ margin: 0 }}
        >
          {feedback.text}
        </p>
      )}

      {/* 发起提议抽屉 */}
      {showCreator && (
        <form
          className="decision-creator"
          onSubmit={(e) => void createDecision(e)}
        >
          <div className="decision-template-chips">
            {DECISION_TEMPLATES.map((tpl) => (
              <button
                key={tpl.category}
                type="button"
                className={
                  category === tpl.category
                    ? "template-chip is-active"
                    : "template-chip"
                }
                onClick={() => {
                  setCategory(tpl.category);
                  setTitle(tpl.title);
                  setProposal(tpl.proposal);
                  setDeltaYuan(tpl.deltaYuan ?? "");
                }}
              >
                {tpl.chip}
              </button>
            ))}
          </div>
          <div className="form-grid">
            <label>
              事项标题
              <input
                required
                maxLength={80}
                value={title}
                disabled={busy}
                placeholder="例如：周六晚餐选餐厅"
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              类型
              <select
                value={category}
                disabled={busy}
                onChange={(e) =>
                  setCategory(e.target.value as DecisionCategory)
                }
              >
                <option value="dining">选餐厅（常规安排）</option>
                <option value="seating">选座位 / 拼车（常规安排）</option>
                <option value="spot_order">景点顺序微调（常规安排）</option>
                <option value="money">费用或预算调整（需本人确认）</option>
                <option value="privacy">实名 / 订票信息（需本人确认）</option>
              </select>
            </label>
            <label>
              人均额外费用（元，选填；大于 0 将自动提醒大家本人确认）
              <input
                type="number"
                min={0}
                step="0.01"
                value={deltaYuan}
                disabled={busy}
                placeholder="0"
                onChange={(e) => setDeltaYuan(e.target.value)}
              />
            </label>
          </div>
          <label>
            推荐方案（发布后默认记录你本人赞成）
            <textarea
              required
              maxLength={300}
              rows={2}
              value={proposal}
              disabled={busy}
              placeholder="写一个推荐方案，方便同伴快速确认或提出调整"
              onChange={(e) => setProposal(e.target.value)}
            />
          </label>
          <div className="decision-domain-preview">
            <span
              className={
                previewDomain === "sensitive"
                  ? "domain-badge is-sensitive"
                  : "domain-badge is-casual"
              }
            >
              {previewDomain === "sensitive"
                ? "需本人确认 · 涉及费用或个人信息"
                : "常规安排 · 大家没异议即可推进"}
            </span>
            <button
              type="submit"
              className="primary"
              disabled={busy || !title.trim() || !proposal.trim()}
            >
              发布小决定
            </button>
          </div>
        </form>
      )}

      {/* 决议列表 */}
      {governance.quickDecisions.length === 0 ? (
        <div className="decision-empty">
          <Image
            src="/images/bg/decision-empty-vignette.jpg"
            alt=""
            width={160}
            height={120}
            className="decision-empty-art"
          />
          <div className="decision-empty-copy">
            <strong>
              {member.role === "organizer"
                ? "还没有待定的小事"
                : "暂时还没有待确认的小决定"}
            </strong>
            <p>
              {member.role === "organizer"
                ? "需要定餐厅、分座位或升级房型时，点右上角「+ 发起小决定」，同伴就能轻松确认。"
                : "发起人或同伴提出选餐厅、拼车等安排时，会自动出现在这里等你查看。"}
            </p>
          </div>
        </div>
      ) : (
        <div className="decision-list">
          {governance.quickDecisions.map((decision) => {
            const outcome = evaluateDecisionOutcome({
              decision,
              members: workspace.members.map((m) => ({ id: m.id, name: m.name })),
              memberPreferences: governance.memberPreferences,
            });
            const myResponse = decision.responses.find(
              (r) => r.memberId === member.memberId,
            );
            const isSensitive = outcome.domain === "sensitive";
            const canManage =
              member.role === "organizer" ||
              decision.createdByMemberId === member.memberId;

            const proxyEligibleSilent = delegatorsToMe.filter(
              (m) =>
                outcome.silentMemberIds.includes(m.id) &&
                canActAsProxy({
                  domain: outcome.domain,
                  actorMemberId: member.memberId,
                  targetMemberId: m.id,
                  memberPreferences: governance.memberPreferences,
                }).allowed,
            );
            const proxyBlockedSilent = delegatorsToMe.filter(
              (m) => outcome.silentMemberIds.includes(m.id) && isSensitive,
            );
            const myProxiedResponses = decision.responses.filter(
              (r) => r.isProxy && r.actedByMemberId === member.memberId,
            );

            return (
              <article
                key={decision.id}
                className={`decision-card ${isSensitive ? "is-sensitive" : "is-casual"} status-${decision.status}`}
              >
                <div className="decision-card-head">
                  <div className="decision-card-badges">
                    <span
                      className={
                        isSensitive
                          ? "domain-badge is-sensitive"
                          : "domain-badge is-casual"
                      }
                    >
                      {isSensitive ? (
                        <>
                          <IconShield size={12} />
                          {outcome.silenceRuleLabel}
                        </>
                      ) : (
                        outcome.silenceRuleLabel
                      )}
                    </span>
                    {decision.estimatedDeltaCents ? (
                      <span className="pill tabular-nums">
                        人均 +{money(decision.estimatedDeltaCents)}
                      </span>
                    ) : null}
                    {decision.status !== "open" && (
                      <span
                        className={
                          decision.status === "adopted"
                            ? "pill status-adopted-pill"
                            : "pill"
                        }
                      >
                        {decision.status === "adopted" ? "已采用" : "已取消"}
                      </span>
                    )}
                  </div>
                  <h3>{decision.title}</h3>
                  <p className="decision-proposal">{decision.proposal}</p>
                </div>

                <div className="decision-outcome-line">
                  <span className="decision-summary-text">
                    {outcome.summaryText}
                  </span>
                  <div className="decision-member-chips">
                    {outcome.adoptedMemberIds.map((id) => {
                      const resp = decision.responses.find(
                        (r) => r.memberId === id,
                      );
                      return (
                        <span key={`a-${id}`} className="pill is-adopt">
                          <IconCheck size={11} />
                          {memberName(id)}
                          {resp?.isProxy
                            ? `（${memberName(resp.actedByMemberId)}代确认）`
                            : " 赞成"}
                        </span>
                      );
                    })}
                    {outcome.vetoedMemberIds.map((id) => {
                      const resp = decision.responses.find(
                        (r) => r.memberId === id,
                      );
                      return (
                        <span key={`v-${id}`} className="pill is-veto">
                          {memberName(id)} 建议调整
                          {resp?.reason ? `：${resp.reason}` : ""}
                        </span>
                      );
                    })}
                    {outcome.silentFollowMemberIds.map((id) => (
                      <span key={`sf-${id}`} className="pill is-silent-follow">
                        {memberName(id)}（随大家）
                      </span>
                    ))}
                    {outcome.awaitingExplicitMemberIds.map((id) => (
                      <span key={`sw-${id}`} className="pill is-silent-wait">
                        {memberName(id)}（待本人确认）
                      </span>
                    ))}
                  </div>
                </div>

                {decision.status === "open" && (
                  <div className="decision-actions">
                    <button
                      type="button"
                      disabled={busy}
                      className={
                        myResponse?.stance === "adopt" ? "vote-btn active" : "vote-btn"
                      }
                      onClick={() => void respond(decision, "adopt")}
                    >
                      赞成
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className={
                        myResponse?.stance === "veto" ? "vote-btn is-veto-active" : "vote-btn"
                      }
                      onClick={() => {
                        setVetoDraftId(decision.id);
                        setVetoReason(
                          myResponse?.stance === "veto"
                            ? (myResponse.reason ?? "")
                            : "",
                        );
                      }}
                    >
                      想换个方案
                    </button>
                    {myResponse && (
                      <button
                        type="button"
                        disabled={busy}
                        className="ghost-btn"
                        onClick={() => void revoke(decision.id)}
                      >
                        撤回表态
                      </button>
                    )}

                    {proxyEligibleSilent.map((m) => (
                      <button
                        key={`proxy-${m.id}`}
                        type="button"
                        disabled={busy}
                        className="proxy-action-btn"
                        onClick={() =>
                          void respond(decision, "adopt", {
                            onBehalfOfMemberId: m.id,
                          })
                        }
                      >
                        代 {m.name} 确认
                      </button>
                    ))}
                    {myProxiedResponses.map((r) => (
                      <button
                        key={`revoke-proxy-${r.memberId}`}
                        type="button"
                        disabled={busy}
                        className="ghost-btn"
                        onClick={() => void revoke(decision.id, r.memberId)}
                      >
                        撤回代 {memberName(r.memberId)} 确认
                      </button>
                    ))}
                    {proxyBlockedSilent.length > 0 && (
                      <span className="proxy-locked-hint">
                        涉及费用或个人信息，需等待{" "}
                        {proxyBlockedSilent.map((m) => m.name).join("、")} 本人确认
                      </span>
                    )}

                    {canManage && (
                      <button
                        type="button"
                        className="primary"
                        style={{ marginLeft: "auto" }}
                        disabled={busy || !outcome.canProceed}
                        title={
                          outcome.canProceed
                            ? "确认按当前提议执行"
                            : outcome.summaryText
                        }
                        onClick={() => void setStatus(decision.id, "adopted")}
                      >
                        {outcome.canProceed ? "确认采用" : "等待本人确认"}
                      </button>
                    )}
                  </div>
                )}

                {decision.status !== "open" && canManage && (
                  <div className="decision-actions">
                    <button
                      type="button"
                      disabled={busy}
                      className="ghost-btn"
                      onClick={() => void setStatus(decision.id, "open")}
                    >
                      重新讨论
                    </button>
                  </div>
                )}

                {vetoDraftId === decision.id && (
                  <form
                    className="veto-inline-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void respond(decision, "veto", { reason: vetoReason });
                    }}
                  >
                    <input
                      value={vetoReason}
                      maxLength={200}
                      disabled={busy}
                      placeholder="可选：写一句话方便大家换方案（比如：吃不了海鲜 / 超预算了）"
                      onChange={(e) => setVetoReason(e.target.value)}
                    />
                    <button type="submit" className="primary" disabled={busy}>
                      提交建议
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setVetoDraftId(null)}
                    >
                      取消
                    </button>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
