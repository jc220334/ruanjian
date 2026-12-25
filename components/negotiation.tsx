"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { request, dateTime } from "@/lib/web-client";
import {
  activities,
  profileSchema,
  rankPlans,
  paretoPlanIds,
  type PrivateProfile,
  type Suggestion,
} from "@/lib/negotiation";

type View = {
  viewerId: string;
  departureScope: { segmentIds: string[]; branchIds: string[] } | null;
  own: PrivateProfile;
  suggestions: Suggestion[];
  plans: {
    id: string;
    title: string;
    ownEstimate: number | null;
    budgetFit: boolean | null;
  }[];
  scores: Parameters<typeof rankPlans>[0];
  aggregateReady: boolean;
  memberCount: number;
  questions: { question: string; impact: number; reason: string }[];
  affected: { id: string; title: string; startAt: string; endAt: string }[];
  organizer: boolean;
  memberIds: string[];
  groups: {
    id: string;
    title: string;
    minutes: number;
    memberIds: string[];
    memberNames: string[];
    needsSoloConfirmation: boolean;
  }[];
  groupPending: boolean;
  groupWindow: { startAt: string; meetAt: string } | null;
  impactOptions: { title: string; detail: string }[];
  version: number;
};
export function Negotiation({ tripId }: { tripId: string }) {
  const [view, setView] = useState<View | null>(null);
  const [profile, setProfile] = useState<PrivateProfile>(() =>
    profileSchema.parse({}),
  );
  const [mode, setMode] = useState<"overall" | "fair" | "balanced">("balanced");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState("");
  const [consent, setConsent] = useState(false),
    [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [suggestionMode, setSuggestionMode] = useState("");
  const [departureConsent, setDepartureConsent] = useState(false);
  async function reportDeparture() {
    if (!view?.departureScope || !departureConsent) return;
    setBusy(true);
    setError("");
    try {
      await request(`/api/trips/${tripId}/changes`, "", {
        method: "POST",
        body: JSON.stringify({
          type: "member_delay",
          urgency: "hours_away",
          title: "成员提前结束参与",
          description: "申请调整本人后续参与安排，费用和预订待核对",
          occurredAt: new Date().toISOString(),
          departingMemberId: view.viewerId,
          impactedSegmentIds: view.departureScope.segmentIds,
          impactedBranchIds: view.departureScope.branchIds,
        }),
      });
      setDepartureConsent(false);
      setNotice("已提交变更，请到行中变更页由受影响成员确认。");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const endpoint = `/api/trips/${encodeURIComponent(tripId)}/negotiation`;
  const load = useCallback(async () => {
    try {
      const v = await request<View>(endpoint, "");
      setView(v);
      setProfile(v.own);
      setConfirmed("");
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [endpoint]);
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);
  async function save() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(endpoint, "", {
        method: "PUT",
        body: JSON.stringify(profile),
      });
      await load();
      setNotice("已保存本人私密需求。");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const patch = (p: Partial<PrivateProfile>) =>
    setProfile((old) => ({ ...old, ...p }));
  async function identify() {
    setBusy(true);
    setError("");
    try {
      const r = await request<{ suggestions: Suggestion[]; mode: string }>(
        endpoint + "/suggest",
        "",
        {
          method: "POST",
          body: JSON.stringify({ text: profile.text, consent }),
        },
      );
      setSuggestions(r.suggestions);
      setSuggestionMode(r.mode);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function prepareGroups() {
    if (!view?.groupWindow || view.groupPending) return;
    const { startAt, meetAt } = view.groupWindow;
    const endAt = new Date(Date.parse(meetAt) + 30 * 60000).toISOString();
    const branches = view.groups.map((g) => ({
      id: "group-" + g.id,
      kind: "activity",
      title: g.title,
      participantIds: g.memberIds,
      startAt,
      endAt: new Date(Date.parse(startAt) + g.minutes * 60000).toISOString(),
      detail: "分组活动草稿，交通和费用待核对",
      status: "planned",
    }));
    // Keep the shared meeting inside the trip window.
    sessionStorage.setItem(
      "weekend:groups:" + tripId,
      JSON.stringify({
        version: view.version,
        branches,
        sharedSegments: [
          {
            id: "group-meeting",
            title: "各组集合",
            location: "集合点待确认",
            participantIds: view.memberIds,
            startAt: meetAt,
            endAt,
            status: "planned",
          },
        ],
      }),
    );
    sessionStorage.removeItem("weekend:final-preview:" + tripId);
    setNotice("已准备分组草稿，预览时将优先使用分组安排。请到候选方案页重新校验。");
  }
  return (
    <main className="travel-shell">
      <header className="travel-header">
        <Link className="brand" href="/">
          周末共创
        </Link>
        <Link className="button" href={`/trips/${tripId}/collaborate`}>
          返回共识板
        </Link>
      </header>
      <section className="intro">
        <h1>私密协商与决策</h1>
        <p>
          仅本人可读取原始需求。团队汇总需所有成员授权，少于三人时不展示评分汇总。小团队仍可能从上下文推测身份。
        </p>
      </section>
      {error && (
        <p role="alert" className="feedback error">
          {error}。输入已保留。
        </p>
      )}
      {notice && (
        <p role="status" className="feedback">
          {notice}
        </p>
      )}
      {!view && !error && <p role="status">正在加载成员协商空间…</p>}
      {view && (
        <>
          <section className="panel">
            <h2>我的私密需求</h2>
            <label>
              私下描述需求
              <textarea
                value={profile.text}
                maxLength={2000}
                onChange={(e) => {
                  patch({ text: e.target.value });
                  setSuggestions([]);
                  setSuggestionMode("");
                }}
              />
            </label>
            <p className="hint">
              识别结果可能有误。发送前会遮盖常见证件号、手机号和邮箱，请自行检查文字。
            </p>
            <label className="check">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              同意将本人文字发送给配置的模型服务
            </label>
            <button
              disabled={busy || !consent || !profile.text.trim()}
              onClick={() => void identify()}
            >
              识别待确认需求
            </button>
            <button disabled={busy} onClick={() => void save()}>
              保存本人需求
            </button>
            {suggestionMode && <p className="hint">{suggestionMode}</p>}
            {(suggestions ?? view.suggestions).map((s, i) => (
              <article className="signal" key={i}>
                <p>
                  依据：{s.quote} · 置信程度 {s.confidence}
                </p>
                <p>{s.question}</p>
                <button
                  disabled={busy}
                  onClick={() => setConfirmed(s.question)}
                >
                  填写确认答案
                </button>
              </article>
            ))}
            {confirmed && (
              <div className="actions">
                <label>
                  {confirmed}
                  <input
                    value={
                      profile.confirmedNeeds
                        .find((n) => n.startsWith(confirmed + " "))
                        ?.slice(confirmed.length + 1) ?? ""
                    }
                    onChange={(e) =>
                      patch({
                        confirmedNeeds: [
                          ...profile.confirmedNeeds.filter(
                            (n) => !n.startsWith(confirmed + " "),
                          ),
                          ...(e.target.value
                            ? [confirmed + " " + e.target.value]
                            : []),
                        ],
                      })
                    }
                  />
                </label>
              </div>
            )}
            {profile.confirmedNeeds.map((n) => (
              <p key={n}>
                {n}{" "}
                <button
                  onClick={() =>
                    patch({
                      confirmedNeeds: profile.confirmedNeeds.filter(
                        (v) => v !== n,
                      ),
                    })
                  }
                >
                  移除
                </button>
              </p>
            ))}
            <label>
              个人预算上限（元）
              <input
                type="number"
                min={0}
                step="0.01"
                value={
                  profile.budgetCents === null ? "" : profile.budgetCents / 100
                }
                onChange={(e) =>
                  patch({
                    budgetCents:
                      e.target.value === ""
                        ? null
                        : Math.round(Number(e.target.value) * 100),
                  })
                }
              />
            </label>
            <label>
              最晚参与时间（北京时间）
              <input
                type="datetime-local"
                value={
                  profile.availableUntil
                    ? new Date(Date.parse(profile.availableUntil) + 28800000)
                        .toISOString()
                        .slice(0, 16)
                    : ""
                }
                onChange={(e) =>
                  patch({
                    availableUntil: e.target.value
                      ? e.target.value + ":00+08:00"
                      : null,
                  })
                }
              />
            </label>
          </section>
          <section className="panel">
            <h2>候选方案公平比较</h2>
            <p>
              按本人感受给每个候选打 0—100 分。权重仅用于综合平衡，范围 0.1—5。
            </p>
            {view.plans.map((p) => (
              <label key={p.id}>
                {p.title}
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={profile.ratings[p.id] ?? ""}
                  onChange={(e) => {
                    const ratings = { ...profile.ratings };
                    if (e.target.value === "") delete ratings[p.id];
                    else ratings[p.id] = Number(e.target.value);
                    patch({ ratings });
                  }}
                />
              </label>
            ))}
            {!view.plans.length && <p>请先生成候选方案。</p>}
            {view.plans.map((p) => (
              <p key={p.id}>
                {p.title} · 本人估算{" "}
                {p.ownEstimate === null
                  ? "未知"
                  : (p.ownEstimate / 100).toFixed(2) + "元"}{" "}
                ·{" "}
                {p.budgetFit === null
                  ? "预算待确认"
                  : p.budgetFit
                    ? "符合本人预算"
                    : "超出本人预算"}
              </p>
            ))}
            <label>
              本人权重
              <input
                type="number"
                min={0.1}
                max={5}
                step={0.1}
                value={profile.weight}
                onChange={(e) => patch({ weight: Number(e.target.value) })}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={profile.shareAggregate}
                onChange={(e) => patch({ shareAggregate: e.target.checked })}
              />
              同意公开匿名汇总评分
            </label>
            <label>
              决策模式
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
              >
                <option value="overall">整体最优</option>
                <option value="fair">公平优先</option>
                <option value="balanced">综合平衡</option>
              </select>
            </label>
            <p className="hint">
              整体按算术平均排序，公平按最低分排序，综合按加权平均与最低分各占一半排序。
            </p>
            {view.aggregateReady ? (
              rankPlans(view.scores, mode).map((s) => (
                <p key={s.id}>
                  {view.plans.find((p) => p.id === s.id)?.title} · 平均{" "}
                  {s.average} · 最低 {s.minimum} · 综合 {s.balanced}
                  {paretoPlanIds(view.scores).includes(s.id) &&
                    " · 帕累托非支配"}
                </p>
              ))
            ) : (
              <p>等待所有成员评分并授权汇总。</p>
            )}
          </section>
          <section className="panel">
            <h2>分组偏好</h2>
            <p>按勾选顺序优先匹配活动。分组建议需成员核对集合时间与交通。</p>
            {activities.map((a) => (
              <label className="check" key={a.id}>
                <input
                  type="checkbox"
                  checked={profile.activities.includes(a.id)}
                  onChange={(e) =>
                    patch({
                      activities: e.target.checked
                        ? [...profile.activities, a.id]
                        : profile.activities.filter((v) => v !== a.id),
                    })
                  }
                />
                {a.title}
              </label>
            ))}
            <label className="check">
              <input
                type="checkbox"
                checked={profile.allowSolo}
                onChange={(e) => patch({ allowSolo: e.target.checked })}
              />
              我愿意单独参加活动
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={profile.shareGroups}
                onChange={(e) => patch({ shareGroups: e.target.checked })}
              />
              允许向团队展示我的分组及姓名
            </label>
            {view.groups.map((g) => (
              <p key={g.id}>
                {g.title} · {g.memberNames.join("、")} · {g.minutes}分钟{" "}
                {g.needsSoloConfirmation && "（单独行动待确认）"}
              </p>
            ))}
            {view.groupWindow && (
              <p>
                建议从 {dateTime(view.groupWindow.startAt)} 活动，
                {dateTime(view.groupWindow.meetAt)} 集合。交通耗时与费用待核对。
              </p>
            )}
            {view.groupPending && <p>分组尚待成员确认。</p>}
            {view.organizer &&
              !view.groupPending &&
              view.groupWindow &&
              view.version === 0 && (
                <button onClick={prepareGroups}>准备分组行程草稿</button>
              )}
            {view.version > 0 && (
              <p>已发布旅行请通过行中变更流程核对受影响片段。</p>
            )}
            {view.organizer && (
              <button
                onClick={() => {
                  sessionStorage.removeItem("weekend:groups:" + tripId);
                  sessionStorage.removeItem("weekend:final-preview:" + tripId);
                  setNotice("已清除本标签页的分组草稿。");
                }}
              >
                清除分组草稿
              </button>
            )}
            <Link className="button" href={`/trips/${tripId}/plans`}>
              前往候选方案
            </Link>
          </section>
          <section className="panel">
            <h2>优先确认的问题</h2>
            {view.questions.map((q) => (
              <p key={q.question}>
                {q.question} · {q.reason}
              </p>
            ))}
            <h3>本人行程影响 · v{view.version}</h3>
            {view.affected.length ? (
              view.affected.map((s) => (
                <p key={s.id}>
                  {s.title} · {dateTime(s.startAt)}—{dateTime(s.endAt)}
                </p>
              ))
            ) : (
              <p>暂无已知时间冲突。</p>
            )}
            {view.impactOptions.map((o) => (
              <p key={o.title}>
                {o.title} · {o.detail}
              </p>
            ))}
            {view.departureScope &&
              (view.departureScope.segmentIds.length > 0 ||
                view.departureScope.branchIds.length > 0) && (
                <>
                  <p>
                    可申请移除最晚参与时间之后的本人安排。共同片段的其他参与者也需确认，当前跨越截止时间的片段需人工核对。
                  </p>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={departureConsent}
                      onChange={(e) => setDepartureConsent(e.target.checked)}
                    />
                    同意向受影响成员公开本人退出这些后续片段的请求
                  </label>
                  <button
                    disabled={busy || !departureConsent}
                    onClick={() => void reportDeparture()}
                  >
                    提交后续片段变更
                  </button>
                </>
              )}
            <Link className="button" href={`/trips/${tripId}/live`}>
              查看行中变更与确认
            </Link>
          </section>
          <button
            className="primary"
            disabled={busy}
            onClick={() => void save()}
          >
            保存私密设置
          </button>
        </>
      )}
    </main>
  );
}
