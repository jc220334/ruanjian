"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import {
  IconSparkles,
  IconShield,
  IconUsers,
  IconCheck,
  IconCheckCircle,
  IconArrowRight,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconLayers,
  IconGitBranch,
  IconWallet,
  IconCompass,
  IconEdit,
  IconCamera,
  IconWalk,
  IconMapPin,
  IconX,
} from "@/components/ui-icons";
import s from "./negotiation.module.css";
import { notifyGuideRefresh } from "@/lib/assistant/spotlight";
import { request, dateTime, money } from "@/lib/web-client";
import {
  activities,
  profileSchema,
  rankPlans,
  prioritizeQuestions,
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
  const [identifying, setIdentifying] = useState(false);
  const [saving, setSaving] = useState(false);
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
    setNotice("");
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
      notifyGuideRefresh();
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
    setSaving(true);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(endpoint, "", {
        method: "PUT",
        body: JSON.stringify(profile),
      });
      await load();
      setNotice("私密设置已保存");
      notifyGuideRefresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
      setBusy(false);
    }
  }
  const patch = (p: Partial<PrivateProfile>) => {
    setNotice("");
    setProfile((old) => ({ ...old, ...p }));
  };
  async function identify() {
    setIdentifying(true);
    setNotice("");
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
      setIdentifying(false);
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
    setNotice(
      "已准备分组草稿，预览时将优先使用分组安排。请到候选方案页重新校验。",
    );
  }

  const root = `/trips/${encodeURIComponent(tripId)}`;
  const rated =
    view?.plans.filter((p) => profile.ratings[p.id] != null).length ?? 0;
  const total = view?.plans.length ?? 0;
  const dirty = view && JSON.stringify(view.own) !== JSON.stringify(profile);
  const steps = [
    {
      id: "preferences",
      label: "私密需求",
      detail:
        profile.text.trim() ||
        profile.budgetCents != null ||
        profile.availableUntil
          ? "已填写"
          : "待填写",
    },
    {
      id: "ratings",
      label: "方案评分",
      detail: total ? `${rated} / ${total} 项` : "暂无方案",
    },
    {
      id: "groups",
      label: "分组偏好",
      detail: profile.activities.length
        ? `已选 ${profile.activities.length} 项`
        : "待选择",
    },
    {
      id: "impact",
      label: "行程影响",
      detail: view?.affected.length
        ? `${view.affected.length} 项待核对`
        : "暂无冲突",
    },
  ];
  const modes = [
    ["overall", "整体最优", "按所有成员的平均分排序。"],
    ["fair", "公平优先", "优先选择最低分更高的方案。"],
    ["balanced", "综合平衡", "加权平均分与最低分各占一半。"],
  ] as const;
  const pending =
    view && dirty
      ? prioritizeQuestions(
          view.plans.map((p) => p.id),
          profile,
          view.plans.flatMap((p) =>
            p.ownEstimate === null ? [] : [p.ownEstimate],
          ),
        )
      : (view?.questions ?? []);
  const saveButton = (
    <div className={s.save}>
      <button type="submit" className="primary" disabled={busy}>
        <IconCheck size={18} />
        {saving ? "正在保存…" : "保存私密设置"}
      </button>
      {error ? (
        <p role="alert" className={s.error}>
          {error}
        </p>
      ) : (
        <p role="status">
          {notice || (dirty ? "有未保存的修改" : "可随时回来修改")}
        </p>
      )}
    </div>
  );

  return (
    <AppShell
      tripId={tripId}
      hideTripTabs
      hideStageHeader
      title="私密协商与决策"
      subtitle=""
      navItems={[]}
      footerText="漫游志 · 周末和朋友一起出发"
      footerNote="费用为个人估算，实际支出以预订为准"
    >
      <div className={s.page}>
        <header className={s.hero}>
          <Link href={`${root}/collaborate`}>
            <IconChevronLeft size={16} />
            返回共识板
          </Link>
          <h1>私密协商与决策</h1>
          <p>把不方便在群里说的想法，先写在这里。</p>
          {view && (
            <span className={s.people}>
              <IconUsers size={16} />
              {view.memberCount} 人同行
            </span>
          )}
        </header>
        {!view ? (
          <section className={s.card} role={error ? "alert" : "status"}>
            <p>{error || "正在加载你的私密设置…"}</p>
            {error && <button onClick={() => void load()}>重新加载</button>}
          </section>
        ) : (
          <form
            className={s.layout}
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void save();
            }}
          >
            <fieldset disabled={saving} className={s.content}>
              <section className={s.card} id="preferences">
                <div className={s.heading}>
                  <h2>
                    <IconEdit />
                    我的私密需求
                  </h2>
                  <span className={s.tag}>
                    <IconShield size={14} />
                    仅自己可见
                  </span>
                </div>
                <div className={s.note}>
                  <textarea
                    aria-label="私下描述需求"
                    readOnly={identifying}
                    placeholder="比如，想晚一点出发，每天少走些路，住宿尽量控制在每晚 300 元以内…"
                    value={profile.text}
                    maxLength={2000}
                    onChange={(e) => {
                      patch({ text: e.target.value });
                      setSuggestions([]);
                      setSuggestionMode("");
                      setConfirmed("");
                    }}
                  />
                  <small>{profile.text.length} / 2000</small>
                </div>
                <div className={s.ai}>
                  <label className={s.check}>
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                    />
                    同意将这段文字发送给 AI 模型
                  </label>
                  <button
                    type="button"
                    disabled={busy || !consent || !profile.text.trim()}
                    onClick={() => void identify()}
                  >
                    <IconSparkles size={16} />
                    {identifying ? "识别中…" : "AI 识别需求"}
                  </button>
                </div>
                {consent && (
                  <p className={s.muted}>
                    发送前会遮盖常见证件号、手机号和邮箱，请自行复核。识别结果需你确认。
                  </p>
                )}
                {suggestionMode && (
                  <p className={s.muted}>
                    {suggestionMode}
                    {!suggestions?.length && " · 暂未发现需要确认的需求"}
                  </p>
                )}
                {(suggestions ?? view.suggestions).map((item, i) => (
                  <div className={s.inset} key={i}>
                    <strong>{item.question}</strong>
                    <p>
                      根据「{item.quote}」推测 · 置信度{item.confidence}
                    </p>
                    {confirmed === item.question ? (
                      <input
                        aria-label={confirmed}
                        placeholder="填写你的答案"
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
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmed(item.question)}
                      >
                        {profile.confirmedNeeds.some((n) =>
                          n.startsWith(item.question + " "),
                        )
                          ? "修改答案"
                          : "填写确认答案"}
                      </button>
                    )}
                  </div>
                ))}
                {profile.confirmedNeeds
                  .filter((n) => !confirmed || !n.startsWith(confirmed + " "))
                  .map((n) => (
                    <div className={s.row} key={n}>
                      <p>{n}</p>
                      <button
                        type="button"
                        aria-label={`移除 ${n}`}
                        onClick={() =>
                          patch({
                            confirmedNeeds: profile.confirmedNeeds.filter(
                              (v) => v !== n,
                            ),
                          })
                        }
                      >
                        <IconX size={14} />
                      </button>
                    </div>
                  ))}
                <div className={s.fields}>
                  <label>
                    <span>
                      <IconWallet size={16} />
                      个人预算上限
                    </span>
                    <span className={s.currency}>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="暂不设置"
                        value={
                          profile.budgetCents === null
                            ? ""
                            : profile.budgetCents / 100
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
                      <span>元</span>
                    </span>
                  </label>
                  <label>
                    <span>
                      <IconClock size={16} />
                      最晚参与时间<small>北京时间</small>
                    </span>
                    <input
                      type="datetime-local"
                      value={
                        profile.availableUntil
                          ? new Date(
                              Date.parse(profile.availableUntil) + 28800000,
                            )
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
                </div>
              </section>
              <section id="ratings" className={s.card}>
                <div className={s.heading}>
                  <h2>
                    <IconLayers />
                    候选方案评分
                  </h2>
                  <Link href={`${root}/plans`}>
                    查看方案
                    <IconChevronRight size={15} />
                  </Link>
                </div>
                {total ? (
                  <>
                    <p className={s.mobileHint}>
                      按个人喜好打 0 至 100 分，费用为个人估算。
                    </p>
                    <div className={s.table}>
                      <div className={s.columns}>
                        <span>候选方案</span>
                        <span>我的预计费用</span>
                        <span>评分（0–100）</span>
                      </div>
                      {view.plans.map((p, i) => {
                        const over =
                          p.ownEstimate !== null &&
                          profile.budgetCents !== null &&
                          p.ownEstimate > profile.budgetCents;
                        return (
                          <div className={s.plan} key={p.id}>
                            <div className={s.planTitle}>
                              <b>{String.fromCharCode(65 + i)}</b>
                              {p.title}
                            </div>
                            <div className={s.price}>
                              {p.ownEstimate === null
                                ? "暂未估价"
                                : money(p.ownEstimate)}
                              {p.ownEstimate !== null &&
                                profile.budgetCents !== null && (
                                  <small className={over ? s.over : s.within}>
                                    {over ? "超出预算" : "预算内"}
                                  </small>
                                )}
                            </div>
                            <input
                              type="number"
                              aria-label={`${p.title}评分（0 至 100 分）`}
                              min={0}
                              max={100}
                              step="any"
                              placeholder="打分"
                              value={profile.ratings[p.id] ?? ""}
                              onChange={(e) => {
                                const ratings = { ...profile.ratings };
                                if (e.target.value === "") delete ratings[p.id];
                                else ratings[p.id] = Number(e.target.value);
                                patch({ ratings });
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                    <div className={s.row}>
                      <label className={s.check}>
                        <input
                          type="checkbox"
                          checked={profile.shareAggregate}
                          onChange={(e) =>
                            patch({ shareAggregate: e.target.checked })
                          }
                        />
                        同意将我的评分计入匿名汇总
                      </label>
                      <label className={s.weight}>
                        我的权重
                        <input
                          type="number"
                          min={0.1}
                          max={5}
                          step={0.1}
                          value={profile.weight || ""}
                          required
                          onChange={(e) =>
                            patch({ weight: Number(e.target.value) })
                          }
                        />
                      </label>
                    </div>
                    <div className={s.inset}>
                      <div className={s.heading}>
                        <h3>团队决策</h3>
                        <div
                          className={s.modes}
                          role="group"
                          aria-label="决策模式"
                        >
                          {modes.map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              aria-pressed={mode === key}
                              onClick={() => setMode(key)}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <p>
                        {modes.find(([key]) => key === mode)?.[2]}{" "}
                        权重仅用于综合平衡，范围为 0.1 至 5。
                      </p>
                      {view.aggregateReady ? (
                        rankPlans(view.scores, mode).map((score, i) => (
                          <div key={score.id} className={s.result}>
                            <strong>
                              {i + 1}.{" "}
                              {view.plans.find((p) => p.id === score.id)?.title}
                            </strong>
                            <p>
                              平均 {score.average} · 最低 {score.minimum} · 综合{" "}
                              {score.balanced}
                              {paretoPlanIds(view.scores).includes(score.id) &&
                                " · 帕累托非支配"}
                            </p>
                          </div>
                        ))
                      ) : (
                        <strong>
                          {view.memberCount < 3
                            ? "至少 3 人同行才能查看汇总。"
                            : "等待所有成员评分并授权汇总。"}
                        </strong>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <p>生成候选方案后，就可以在这里比较费用、为方案打分。</p>
                    <label className={s.check}>
                      <input
                        type="checkbox"
                        checked={profile.shareAggregate}
                        onChange={(e) =>
                          patch({ shareAggregate: e.target.checked })
                        }
                      />
                      同意将我的评分计入匿名汇总
                    </label>
                  </>
                )}
              </section>
              <section id="groups" className={s.card}>
                <div className={s.heading}>
                  <h2>
                    <IconGitBranch />
                    分组偏好
                  </h2>
                </div>
                <p>先选最想参加的活动，系统会按选择顺序匹配同伴。</p>
                <div className={s.activities}>
                  {activities.map((a) => {
                    const index = profile.activities.indexOf(a.id);
                    const Icon =
                      a.id === "photo"
                        ? IconCamera
                        : a.id === "museum"
                          ? IconMapPin
                          : IconWalk;
                    return (
                      <button
                        type="button"
                        key={a.id}
                        aria-pressed={index >= 0}
                        onClick={() =>
                          patch({
                            activities:
                              index >= 0
                                ? profile.activities.filter((v) => v !== a.id)
                                : [...profile.activities, a.id],
                          })
                        }
                      >
                        <Icon size={17} />
                        {a.title}
                        {index >= 0 && <b>{index + 1}</b>}
                      </button>
                    );
                  })}
                </div>
                <label className={s.check}>
                  <input
                    type="checkbox"
                    checked={profile.allowSolo}
                    onChange={(e) => patch({ allowSolo: e.target.checked })}
                  />
                  我愿意单独参加活动
                </label>
                <label className={s.check}>
                  <input
                    type="checkbox"
                    checked={profile.shareGroups}
                    onChange={(e) => patch({ shareGroups: e.target.checked })}
                  />
                  允许向团队展示我的分组及姓名
                </label>
                <div className={s.inset}>
                  {view.groups.map((g) => (
                    <div className={s.row} key={g.id}>
                      <strong>
                        {g.title} · {g.minutes} 分钟
                      </strong>
                      <p>
                        {g.memberNames.join("、")}
                        {g.needsSoloConfirmation && "（单独行动待确认）"}
                      </p>
                    </div>
                  ))}
                  {view.groupWindow && (
                    <p>
                      {dateTime(view.groupWindow.startAt)} 出发，
                      {dateTime(view.groupWindow.meetAt)}{" "}
                      集合。交通和费用待核对。
                    </p>
                  )}
                  {view.groupPending && <p>等待同伴确认分组偏好。</p>}
                  {view.version > 0 && (
                    <p>行程已发布，请通过行中调整核对受影响的活动。</p>
                  )}
                  {!view.groupWindow && !view.groupPending && (
                    <p>活动时间不足，请核对每位同伴的最晚参与时间。</p>
                  )}
                  <div className={s.actions}>
                    {view.organizer &&
                      !view.groupPending &&
                      view.groupWindow &&
                      view.version === 0 && (
                        <button
                          type="button"
                          disabled={busy || !!dirty}
                          onClick={prepareGroups}
                        >
                          准备分组行程草稿
                        </button>
                      )}
                    {view.organizer && (
                      <button
                        type="button"
                        onClick={() => {
                          sessionStorage.removeItem("weekend:groups:" + tripId);
                          sessionStorage.removeItem(
                            "weekend:final-preview:" + tripId,
                          );
                          setNotice("已清除本标签页的分组草稿。");
                        }}
                      >
                        清除分组草稿
                      </button>
                    )}
                    <Link href={`${root}/plans`}>
                      前往候选方案
                      <IconArrowRight size={15} />
                    </Link>
                  </div>
                </div>
              </section>
              <section id="impact" className={s.card}>
                <div className={s.heading}>
                  <h2>
                    <IconClock />
                    行程影响
                  </h2>
                  <Link href={`${root}/live`}>
                    行中调整
                    <IconChevronRight size={15} />
                  </Link>
                </div>
                {view.version > 0 && <strong>第 {view.version} 版行程</strong>}
                {view.affected.length ? (
                  view.affected.map((item) => (
                    <div className={s.row} key={item.id}>
                      <strong>{item.title}</strong>
                      <p>
                        {dateTime(item.startAt)} — {dateTime(item.endAt)}
                      </p>
                    </div>
                  ))
                ) : (
                  <p>
                    <IconCheckCircle size={16} /> 暂无已知时间冲突。
                  </p>
                )}
                {view.impactOptions.map((o) => (
                  <p key={o.title}>
                    <strong>{o.title}</strong> · {o.detail}
                  </p>
                ))}
                {view.departureScope &&
                  (view.departureScope.segmentIds.length > 0 ||
                    view.departureScope.branchIds.length > 0) && (
                    <>
                      <p>
                        可申请退出最晚参与时间之后的活动。共同活动需要其他参与者确认，跨越截止时间的活动请单独核对。
                      </p>
                      <label className={s.check}>
                        <input
                          type="checkbox"
                          checked={departureConsent}
                          onChange={(e) =>
                            setDepartureConsent(e.target.checked)
                          }
                        />
                        同意向受影响的成员公开本人退出后续活动的请求
                      </label>
                      <button
                        type="button"
                        disabled={busy || !departureConsent || !!dirty}
                        onClick={() => void reportDeparture()}
                      >
                        提交后续活动变更
                      </button>
                    </>
                  )}
              </section>
            </fieldset>
            <aside className={s.sidebar}>
              <section className={s.card}>
                <div className={s.heading}>
                  <h2>
                    <IconCompass />
                    我的协商进度
                  </h2>
                </div>
                <nav aria-label="协商内容" className={s.index}>
                  {steps.map((step) => (
                    <a key={step.id} href={`#${step.id}`}>
                      <span>{step.label}</span>
                      <small>{step.detail}</small>
                      <IconChevronRight size={15} />
                    </a>
                  ))}
                </nav>
                {saveButton}
              </section>
              {pending.length > 0 && (
                <section className={s.reminders}>
                  <h3>
                    <IconSparkles size={17} />
                    优先确认
                  </h3>
                  {pending.map((q) => (
                    <details key={q.question}>
                      <summary>
                        {q.question}
                        <IconChevronRight size={15} />
                      </summary>
                      <p>{q.reason}</p>
                    </details>
                  ))}
                </section>
              )}
              <div className={s.privacy}>
                <h3>
                  <IconShield size={16} />
                  隐私说明
                </h3>
                <p>
                  原始需求仅本人可见。至少 3
                  人同行，且全员评分并同意后，才会展示汇总。小团队仍可能从上下文推测出个人身份。
                </p>
              </div>
            </aside>
          </form>
        )}
      </div>
    </AppShell>
  );
}
