"use client";

import { useState, type FormEvent } from "react";
import { IconCheck, IconShield, IconSparkles } from "@/components/ui-icons";
import {
  canActAsProxy,
  evaluateDecisionOutcome,
  resolveDecisionDomain,
} from "@/lib/decision-policy";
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
  emoji: string;
  label: string;
  hint: string;
}> = [
  {
    mode: "active",
    emoji: "🙋",
    label: "亲自参与",
    hint: "大小决定我都愿意看一眼并表态。",
  },
  {
    mode: "follow_group",
    emoji: "🛋️",
    label: "你们定，钱和隐私问我",
    hint: "选餐厅、选座位我沉默就是随大流；涉及加钱或隐私必须问我。",
  },
  {
    mode: "delegated",
    emoji: "🤝",
    label: "授权同伴代理日常决定",
    hint: "允许指定同伴代我确认日常非敏感项；涉及钱和隐私仍不可代理。",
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
    chip: "🍜 选餐厅（沉默=你们定）",
    title: "晚餐餐厅推荐",
    proposal: "发起人先定一家人均适中、口碑好的餐厅，有忌口或想换随时否决。",
  },
  {
    category: "seating",
    chip: "💺 选座位/分车（沉默=你们定）",
    title: "高铁连座与打车分组",
    proposal: "默认按报名顺序安排相邻座位和出发车辆，想调整直接说。",
  },
  {
    category: "money",
    chip: "💰 费用/加预算（沉默≠同意）",
    title: "住宿升级（需额外付费）",
    proposal: "将基础房型升级为体验更好的房型，需确认大家是否接受加价。",
    deltaYuan: "150",
  },
  {
    category: "privacy",
    chip: "🔒 隐私授权（沉默≠同意）",
    title: "代购票实名信息确认",
    proposal: "仅限发起人用于本次统一买票/预约，行程结束后删除，需本人同意。",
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
        return `已授权「${memberName(proxyMemberId)}」代理你的日常非敏感决定；涉及钱和隐私仍会问你本人。`;
      }
      if (mode === "follow_group") {
        return "已设为「你们定，钱和隐私问我」，可以放心潜水，重要花费一定会等你本人确认。";
      }
      return "已切换为「亲自参与」模式。";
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
      return "已发出默认提议，并自动记入你本人的采纳。同伴可一键采纳、否决或随时撤销。";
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
        return `已代「${memberName(options.onBehalfOfMemberId)}」采纳日常提议（本人可随时反悔撤销）。`;
      }
      return stance === "adopt" ? "已采纳该提议，可随时撤销反悔。" : "已否决该提议，大家会看到你的理由。";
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
      return targetMemberId ? "已撤销代理表态。" : "已撤销你的表态，可以重新选择。";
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
        ? "已确认落地该决定！"
        : status === "canceled"
          ? "已取消该提议。"
          : "已重新打开讨论。";
    });
  }

  const activeMode: ParticipationMode = myPref?.participationMode ?? "active";

  return (
    <section className="panel span-12 governance-board">
      <div className="section-title">
        <h2 className="inline-icon-heading">
          <IconSparkles size={18} />
          省心拍板 · 沉默规则与代理
        </h2>
        <button
          type="button"
          className="ghost-btn"
          onClick={() => setShowCreator((v) => !v)}
        >
          {showCreator ? "收起新建" : member.role === "organizer" ? "+ 发起一个默认提议" : "+ 我也提个小决定"}
        </button>
      </div>

      <p className="hint" style={{ padding: 0, margin: 0 }}>
        默认由发起人先给方案，大家只需<strong>一键采纳 / 否决 / 随时反悔</strong>。系统严格区分两种沉默：
        <strong className="rule-inline-casual">选餐厅/选座位时沉默 =「你们定」</strong>；
        <strong className="rule-inline-sensitive">涉及钱和隐私时沉默 ≠ 同意，且不可代理</strong>。
      </p>

      {/* 我的参与姿势条 */}
      <div className="participation-strip">
        <div className="participation-strip-head">
          <strong>我的参与姿势</strong>
          {delegatorsToMe.length > 0 && (
            <span className="proxy-badge">
              你已被 {delegatorsToMe.map((m) => m.name).join("、")} 授权代理日常非敏感决定（钱/隐私不可代签）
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
                        text: "当前还没有其他同伴可设为代理人，等朋友加入后再选即可。",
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
                <span aria-hidden="true">{opt.emoji}</span>
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
        {activeMode === "delegated" && otherMembers.length > 0 && (
          <div className="proxy-select-row">
            <label>
              指定日常代理人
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
              随时可改回自己决定；代理人代签后你也能一键撤销。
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
                <option value="dining">选餐厅（日常 · 沉默=你们定）</option>
                <option value="seating">选座位/分车（日常 · 沉默=你们定）</option>
                <option value="spot_order">景点微调（日常 · 沉默=你们定）</option>
                <option value="money">涉及费用/加预算（敏感 · 沉默≠同意）</option>
                <option value="privacy">涉及隐私/证件（敏感 · 沉默≠同意）</option>
              </select>
            </label>
            <label>
              人均额外费用（元，选填；填大于 0 会自动升为敏感项）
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
            你的默认方案（发出后默认记你本人已采纳）
            <textarea
              required
              maxLength={300}
              rows={2}
              value={proposal}
              disabled={busy}
              placeholder="直接写一个推荐选项，让大家只需点「采纳」或「否决」"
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
                ? "🛡️ 敏感项 · 沉默 ≠ 同意 · 不可代理"
                : "🕊️ 日常项 · 沉默 =「你们定」· 可代理"}
            </span>
            <button
              type="submit"
              className="primary"
              disabled={busy || !title.trim() || !proposal.trim()}
            >
              发出默认提议
            </button>
          </div>
        </form>
      )}

      {/* 决议列表 */}
      {governance.quickDecisions.length === 0 ? (
        <div className="decision-empty">
          <p className="muted" style={{ margin: 0 }}>
            还没有发起小决定。点击右上角「+ 发起一个默认提议」，体验“选餐厅沉默算你们定，加预算沉默不算同意”。
          </p>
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
                        <>🕊️ {outcome.silenceRuleLabel}</>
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
                        {decision.status === "adopted" ? "已落地" : "已取消"}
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
                            ? `（${memberName(resp.actedByMemberId)}代）`
                            : " 采纳"}
                        </span>
                      );
                    })}
                    {outcome.vetoedMemberIds.map((id) => {
                      const resp = decision.responses.find(
                        (r) => r.memberId === id,
                      );
                      return (
                        <span key={`v-${id}`} className="pill is-veto">
                          {memberName(id)} 否决
                          {resp?.reason ? `：${resp.reason}` : ""}
                        </span>
                      );
                    })}
                    {outcome.silentFollowMemberIds.map((id) => (
                      <span key={`sf-${id}`} className="pill is-silent-follow">
                        {memberName(id)}（沉默=你们定）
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
                      ✓ 一键采纳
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
                      ✕ 否决
                    </button>
                    {myResponse && (
                      <button
                        type="button"
                        disabled={busy}
                        className="ghost-btn"
                        onClick={() => void revoke(decision.id)}
                      >
                        ↩ 撤销我的表态（反悔）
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
                        🤝 代 {m.name} 采纳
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
                        撤销代 {memberName(r.memberId)} 表态
                      </button>
                    ))}
                    {proxyBlockedSilent.length > 0 && (
                      <span className="proxy-locked-hint">
                        🔒 涉及钱/隐私，不可代{" "}
                        {proxyBlockedSilent.map((m) => m.name).join("、")} 表态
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
                        {outcome.canProceed ? "确认落地" : "等待本人确认 / 协商"}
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
                      ↩ 重新打开（反悔重议）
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
                      提交否决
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
