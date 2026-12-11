"use client";

import Link from "next/link";
import {
  useEffect,
  useState,
  useCallback,
  useRef,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import {
  IconCalendar,
  IconCheck,
  IconClock,
  IconCompass,
  IconCopy,
  IconDownload,
  IconFileText,
  IconLayers,
  IconLogOut,
  IconPlus,
  IconShield,
  IconSparkles,
  IconUsers,
  IconWallet,
  IconZap,
} from "@/components/ui-icons";
import {
  request,
  RequestError,
  identityKey,
  money,
  dateTime,
  copyText,
} from "@/lib/web-client";
import type {
  TripWorkspace,
  PlanList,
  FinalTripPlan,
  MemberSignal,
} from "@/types/trip";

type View = "new" | "collaborate" | "plans" | "plan" | "join" | "live";
const members = [
  { id: "member-a", name: "小张 · 发起人" },
  { id: "member-b", name: "小王" },
  { id: "member-c", name: "小李" },
  { id: "member-d", name: "小陈" },
  { id: "member-e", name: "小周" },
];
const labels: Record<string, string> = {
  pending: "待确认",
  confirmed: "已确认",
  rejected: "已否定",
  hard: "硬约束",
  soft: "偏好",
  unknown: "待澄清",
  unresolved: "待协商",
  partially_resolved: "部分确认",
  resolved: "已解决",
  declined: "有人拒绝",
  within: "预算内",
  at_risk: "预算有风险",
  over: "超出预算",
  not_shared: "预算未共享",
  passed: "约束检查通过",
  needs_confirmation: "需要成员确认",
  failed: "约束不满足",
  shared: "共同费用",
  branch: "分支费用",
  personal: "个人费用",
};
const text = (v: string) => labels[v] ?? v;

export function TravelApp({
  view,
  tripId = "demo-five-person",
}: {
  view: View;
  tripId?: string;
}) {
  const router = useRouter();
  const root = `/trips/${encodeURIComponent(tripId)}`;
  const [identity, setIdentity] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<TripWorkspace | null>(null);
  const [plans, setPlans] = useState<PlanList | null>(null);
  const [final, setFinal] = useState<FinalTripPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RequestError | null>(null);
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<MemberSignal | null>(null);
  const [draft, setDraft] = useState("");
  const [publication, setPublication] = useState<string | null>(null);
  const [personal, setPersonal] = useState(false);
  const [rain, setRain] = useState(false);
  const [repair, setRepair] = useState<string | null>(null);
  const [inviteValid, setInviteValid] = useState(false);
  const [joinAs, setJoinAs] = useState("member-b");
  const generation = useRef(0);

  useEffect(() => {
    if (!editing && !publication) return;
    const modal = document.querySelector<HTMLElement>('[role="dialog"]');
    const previous = document.activeElement as HTMLElement | null;
    const focusable = () =>
      Array.from(
        modal?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), textarea, input, select, a[href]",
        ) ?? [],
      );
    focusable()[0]?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        setEditing(null);
        setPublication(null);
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [editing, publication, busy]);

  useEffect(() => {
    const stored = sessionStorage.getItem(identityKey(tripId));
    // Synchronize browser-only session storage after hydration; no server identity is inferred.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIdentity(members.some((m) => m.id === stored) ? stored : "");
    setInviteValid(
      new URLSearchParams(window.location.search).get("invite") ===
        "demo-five-person",
    );
  }, [tripId]);

  const load = useCallback(async () => {
    if (identity === null) return;
    const current = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      if (view === "new" || view === "join" || !identity) return;
      const w = await request<TripWorkspace>(
        `/api/trips/${encodeURIComponent(tripId)}/workspace`,
        identity,
      );
      if (current !== generation.current) return;
      setWorkspace(w);
      if (view === "plans") {
        const p = await request<PlanList>(
          `/api/trips/${encodeURIComponent(tripId)}/plans`,
          identity,
        );
        if (current === generation.current) setPlans(p);
      }
      if (view === "plan" || view === "live") {
        const p = await request<FinalTripPlan>(
          `/api/trips/${encodeURIComponent(tripId)}/final`,
          identity,
        );
        if (current === generation.current) setFinal(p);
      }
    } catch (e) {
      if (current === generation.current) setError(e as RequestError);
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [identity, tripId, view]);
  // Fetch external API state when the current member or page changes.
  useEffect(() => {
    const sequence = generation;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => {
      ++sequence.current;
    };
  }, [load]);

  function switchIdentity(value: string) {
    if (value === identity) return;
    generation.current++;
    sessionStorage.removeItem(identityKey(tripId));
    if (value) sessionStorage.setItem(identityKey(tripId), value);
    setWorkspace(null);
    setPlans(null);
    setFinal(null);
    setEditing(null);
    setDraft("");
    setPublication(null);
    setNotice("");
    setRain(false);
    setRepair(null);
    setIdentity(value);
  }
  async function act(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      await task();
    } catch (e) {
      setError(e as RequestError);
    } finally {
      setBusy(false);
    }
  }
  const memberName = (id: string | null) =>
    (id
      ? (workspace?.members.find((m) => m.id === id)?.name ??
        members.find((m) => m.id === id)?.name)
      : null) ?? "团队成员";
  const names = (ids: string[]) => ids.map(memberName).join("、");
  const organizer =
    workspace?.members.find((m) => m.id === identity)?.role === "organizer";
  const prefix = `/api/trips/${encodeURIComponent(tripId)}`;
  const patchSignal = (
    s: MemberSignal,
    action: "confirm" | "edit" | "reject",
  ) =>
    act(async () => {
      await request(
        `${prefix}/signals/${encodeURIComponent(s.id)}`,
        identity!,
        {
          method: "PATCH",
          body: JSON.stringify({
            action,
            ...(action === "edit"
              ? { content: draft, hardness: s.hardness }
              : {}),
            ...(action === "reject" ? { reason: "用户指出该理解不准确" } : {}),
          }),
        },
      );
      setEditing(null);
      await load();
      setNotice("已保存，页面已同步服务器结果。");
    });
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await act(async () => {
      const start = String(f.get("start"));
      const end = String(f.get("end"));
      if (end <= start)
        throw new RequestError(
          400,
          "INVALID_DATE_RANGE",
          "常规返程上限必须晚于出发时间。",
        );
      const budget = String(f.get("budget"));
      if (budget && !/^\d+(\.\d{1,2})?$/.test(budget))
        throw new RequestError(400, "INVALID_BUDGET", "预算最多保留两位小数。");
      const result = await request<{ nextPage: string }>(
        "/api/trips",
        "member-a",
        {
          method: "POST",
          body: JSON.stringify({
            title: f.get("title"),
            origin: f.get("origin"),
            destinationPreference: f.get("destination"),
            expectedMemberCount: Number(f.get("count")),
            startAt: `${start}:00+08:00`,
            endAt: `${end}:00+08:00`,
            organizer: {
              name: f.get("name"),
              ...(budget
                ? { maxBudgetCents: Math.round(Number(budget) * 100) }
                : {}),
            },
            sharedPreferences: String(f.get("preferences"))
              .split(/[，,、]/)
              .filter(Boolean),
            mustTravelTogether: f.get("together") === "on",
          }),
        },
      );
      sessionStorage.setItem(identityKey("demo-five-person"), "member-a");
      router.push(result.nextPage);
    });
  }
  function exportPlan() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(final, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `旅行行程-v${final?.version}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
  const steps = [
    { name: "填写需求", href: "/trips/new", v: "new", icon: <IconPlus size={16} /> },
    {
      name: "整理共识",
      href: `${root}/collaborate`,
      v: "collaborate",
      icon: <IconUsers size={16} />,
    },
    { name: "比较方案", href: `${root}/plans`, v: "plans", icon: <IconLayers size={16} /> },
    { name: "共享行程", href: `${root}/plan`, v: "plan", icon: <IconCalendar size={16} /> },
  ];
  const viewTitle = {
    new: "把周末，留给一起出发的人。",
    collaborate: "先理解彼此，再决定去哪。",
    plans: "同一个周末，三种好选择。",
    plan: "各有安排，一起出发。",
    join: "加入这次周末计划。",
    live: "计划有变化，我们一起调整。",
  }[view];
  const viewSubtitle =
    view === "new"
      ? "从几个简单的问题开始，把不同想法整理成共同期待。"
      : "五人周末旅行 · 12 月 5—6 日 · 北京出发";

  return (
    <AppShell
      modeBadge="演示空间 · 非实时数据"
      title={viewTitle}
      subtitle={viewSubtitle}
      navItems={steps.map((s, i) => ({
        id: s.v,
        label: s.name,
        href: s.href,
        icon: s.icon,
        active: view === s.v,
        stepIndex: i + 1,
      }))}
      secondaryItems={
        view !== "new"
          ? [
              {
                id: "materials",
                label: "群聊与截图导入",
                href: `${root}/materials`,
                icon: <IconFileText size={16} />,
              },
              {
                id: "live",
                label: "雨天现场演练",
                href: `${root}/live`,
                icon: <IconZap size={16} />,
                active: view === "live",
              },
            ]
          : undefined
      }
      sidebarFooter={
        view !== "new" ? (
          <>
            <div className="identity-bar-meta">
              <label>
                演示身份{" "}
                <select
                  value={identity ?? ""}
                  disabled={busy}
                  onChange={(e) => switchIdentity(e.target.value)}
                >
                  <option value="">请选择成员</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="muted">
                仅模拟成员视角，刷新后保留；不是正式登录。
              </p>
            </div>
            {identity && (
              <div className="identity-bar-actions">
                <button
                  disabled={busy}
                  onClick={() => switchIdentity("")}
                >
                  <IconLogOut size={14} />
                  退出演示身份
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="identity-bar-meta">
            <p className="muted">当前为五人协作演示场景，填写后可直接体验。</p>
          </div>
        )
      }
      headerActions={
        <>
          <Link href="/trips/new" className="button">
            <IconPlus size={15} />
            新建旅行
          </Link>
          {workspace && view === "collaborate" && (
            <Link className="button primary" href={`${root}/plans`}>
              比较旅行方案
            </Link>
          )}
          {final && (view === "plan" || view === "live") && (
            <>
              <button onClick={() => setPersonal(!personal)}>
                {personal ? "查看共享行程" : "只看我的行程"}
              </button>
              <button onClick={exportPlan}>
                <IconDownload size={15} />
                导出行程
              </button>
            </>
          )}
        </>
      }
      footerText="周末共创 · 让不同期待，走向同一段旅程。"
      footerNote="比赛演示 · 不产生真实预订或支付"
    >
        {error && (
          <section role="alert" className="feedback error">
            <strong>
              {error.status === 403
                ? "当前成员无权执行此操作"
                : error.status === 401
                  ? "成员身份已失效"
                  : error.status === 404
                    ? "旅行或方案不存在"
                    : error.code === "VERSION_CONFLICT"
                      ? "方案已有新版本"
                      : error.code === "PLAN_NOT_SELECTED"
                        ? "尚未发布最终方案"
                        : "操作未完成"}
            </strong>
            <p>{error.message}</p>
            <div className="actions">
              <button disabled={busy} onClick={() => void load()}>
                重新加载
              </button>
              {error.status === 401 && (
                <button onClick={() => switchIdentity("")}>重新选择身份</button>
              )}
              {error.code === "UNRESOLVED_HARD_CONSTRAINT" && (
                <Link className="button" href={`${root}/collaborate`}>
                  返回共识板
                </Link>
              )}
              {error.code === "PLAN_NOT_SELECTED" && (
                <Link className="button" href={`${root}/plans`}>
                  选择方案
                </Link>
              )}
              <button onClick={() => setError(null)}>关闭提示，保留输入</button>
            </div>
          </section>
        )}
        {notice && (
          <p className="feedback" role="status">
            {notice}
          </p>
        )}
        {view === "new" ? (
          <div className="bento-grid-12">
            <form className="panel span-7" onSubmit={create}>
              <div className="section-title">
                <h2 className="inline-icon-heading">
                  <IconCompass size={18} />
                  这次想怎么出发？
                </h2>
                <span>约 1 分钟</span>
              </div>
              <p className="hint">
                当前后端使用固定五人演示数据。提交后进入预设场景，表单不会创建真实旅行。
              </p>
              <div className="form-grid">
                <label className="full">
                  旅行名称
                  <input
                    name="title"
                    required
                    maxLength={80}
                    defaultValue="五个人周末去青岛"
                  />
                </label>
                <label>
                  从哪里出发
                  <input name="origin" required defaultValue="北京" />
                </label>
                <label>
                  目的地偏好
                  <input
                    name="destination"
                    defaultValue="海边"
                    placeholder="不确定也没关系"
                  />
                </label>
                <label>
                  出发时间（北京时间）
                  <input
                    type="datetime-local"
                    name="start"
                    required
                    defaultValue="2026-12-05T14:00"
                  />
                </label>
                <label>
                  常规返程上限（北京时间）
                  <input
                    type="datetime-local"
                    name="end"
                    required
                    defaultValue="2026-12-06T20:00"
                  />
                </label>
                <label>
                  预计人数
                  <input
                    name="count"
                    type="number"
                    min={1}
                    max={50}
                    required
                    defaultValue={5}
                  />
                </label>
                <label>
                  你的称呼
                  <input
                    name="name"
                    required
                    maxLength={30}
                    defaultValue="小张"
                  />
                </label>
                <label>
                  个人预算（元，可留空）
                  <input
                    name="budget"
                    type="number"
                    min={0}
                    step="0.01"
                    defaultValue={400}
                  />
                </label>
                <label>
                  喜欢什么
                  <input name="preferences" defaultValue="看海、拍照、少爬山" />
                </label>
              </div>
              <label className="check">
                <input type="checkbox" name="together" />
                必须全程同行
              </label>
              <div className="actions">
                <button className="primary" disabled={busy}>
                  {busy ? "正在准备演示…" : "进入五人演示"}
                </button>
              </div>
            </form>
            <aside className="panel story span-5">
              <div className="story-media" aria-hidden="true" />
              <div className="story-body">
                <h2>
                  把分歧变成
                  <br />
                  可以一起走的路线。
                </h2>
                <p>
                  小张想控制预算，小李希望住得舒服。小王需要早回家，小李只能晚返程。
                </p>
                <ul>
                  <li>先保留每个人不能妥协的条件</li>
                  <li>共同活动，允许个人返程分支</li>
                  <li>每一笔费用都清楚归属</li>
                </ul>
                <div className="big-symbol">山 海 同 行</div>
              </div>
            </aside>
          </div>
        ) : view === "join" ? (
          <section className="panel narrow">
            <h2>五个人周末去青岛</h2>
            <p>12 月 5—6 日 · 发起人小张</p>
            {inviteValid && tripId === "demo-five-person" ? (
              <>
                <p className="hint">
                  这是演示邀请，只能选择已有模拟成员。正式昵称注册与加入接口尚待
                  B 提供。
                </p>
                <label>
                  以哪个演示成员进入
                  <select
                    value={joinAs}
                    onChange={(e) => setJoinAs(e.target.value)}
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="primary"
                  onClick={() => {
                    switchIdentity(joinAs);
                    router.push(`${root}/collaborate`);
                  }}
                >
                  进入演示共识板
                </button>
              </>
            ) : (
              <>
                <p role="alert">
                  该邀请暂不可用。此版本仅支持演示邀请，请联系发起人获取可用链接。
                </p>
                <Link className="button" href="/">
                  返回首页
                </Link>
              </>
            )}
          </section>
        ) : !identity ? (
          <section className="panel narrow">
            <h2>先选择你的演示身份</h2>
            <p>使用上方选择器切换成员，体验各自的确认权限和行程视图。</p>
            <button
              className="primary"
              onClick={() => switchIdentity("member-a")}
            >
              以发起人小张体验
            </button>
          </section>
        ) : loading ? (
          <section className="panel loading" role="status">
            正在整理这次旅行，请稍候…
          </section>
        ) : (
          <>
            {workspace && view === "collaborate" && (
              <>
                <div className="bento-summary-bar">
                  <div className="avatars">
                    {workspace.members.map((m) => (
                      <span
                        key={m.id}
                        title={m.name}
                        className={
                          m.id === identity ? "avatar current" : "avatar"
                        }
                      >
                        {m.name.slice(-1)}
                      </span>
                    ))}
                  </div>
                  <div className="metric-chips">
                    <div className="metric-chip">
                      <IconCheck size={16} />
                      <strong>{workspace.consensus.agreed.length}</strong>
                      <span>已达成共识</span>
                    </div>
                    <div className="metric-chip">
                      <IconShield size={16} />
                      <strong>{workspace.consensus.conflicts.length}</strong>
                      <span>待协调冲突</span>
                    </div>
                    <div className="metric-chip">
                      <IconSparkles size={16} />
                      <strong>{workspace.signals.length}</strong>
                      <span>原始需求</span>
                    </div>
                  </div>
                  <div className="actions" style={{ marginTop: 0 }}>
                    <button
                      onClick={() =>
                        void act(async () => {
                          const link = `${location.origin}${root}/join?invite=demo-five-person`;
                          const copied = await copyText(link);
                          setNotice(
                            copied
                              ? "演示邀请链接已复制。"
                              : `当前浏览器不支持自动复制，请手动复制：${link}`,
                          );
                        })
                      }
                    >
                      <IconCopy size={15} />
                      复制演示邀请
                    </button>
                    <Link className="button" href={`${root}/materials`}>
                      导入群聊与截图
                    </Link>
                  </div>
                </div>
                <div className="bento-grid-12">
                  <section className="panel span-5">
                    <div className="section-title">
                      <h2 className="inline-icon-heading">
                        <IconCheck size={18} />
                        我们的共识
                      </h2>
                      <span>{workspace.members.length} 位同行伙伴</span>
                    </div>
                    {workspace.consensus.agreed.length ? (
                      <ul className="check-list">
                        {workspace.consensus.agreed.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ul>
                    ) : (
                      <p>还没有达成共识。</p>
                    )}
                    <h3>仍需澄清</h3>
                    {workspace.consensus.unknowns.map((u) => (
                      <p key={u.id}>{u.question}</p>
                    ))}
                  </section>
                  <section className="panel span-7">
                    <div className="section-title">
                      <h2 className="inline-icon-heading">
                        <IconShield size={18} />
                        需要一起决定
                      </h2>
                      <span>{workspace.consensus.conflicts.length} 项决策</span>
                    </div>
                    {workspace.consensus.conflicts.map((c) => (
                      <article className={`conflict ${c.severity}`} key={c.id}>
                        <div className="section-title">
                          <h3>{c.title}</h3>
                          <span className="pill">
                            {text(c.resolutionStatus)}
                          </span>
                        </div>
                        <p>{c.description}</p>
                        <p className="muted">
                          涉及 {names(c.memberIds)} · 已接受：
                          {c.confirmedByMemberIds.length
                            ? names(c.confirmedByMemberIds)
                            : "暂无"}
                        </p>
                        {c.severity === "blocking" && (
                          <p>
                            建议：共同行程结束后，小王提前返程，小李选择晚班。
                          </p>
                        )}
                        {c.declinedByMemberIds.length > 0 && (
                          <p className="warning-text">
                            {names(c.declinedByMemberIds)}{" "}
                            已拒绝，请重新协商或选择其他方案。
                          </p>
                        )}
                        {c.memberIds.includes(identity) && (
                          <div className="actions">
                            {(["accept", "decline"] as const).map(
                              (decision) => (
                                <button
                                  key={decision}
                                  disabled={busy}
                                  onClick={() =>
                                    void act(async () => {
                                      await request(
                                        `${prefix}/conflicts/${c.id}/confirm`,
                                        identity,
                                        {
                                          method: "POST",
                                          body: JSON.stringify({
                                            memberId: identity,
                                            decision,
                                          }),
                                        },
                                      );
                                      await load();
                                      setNotice("已记录当前成员的决定。");
                                    })
                                  }
                                >
                                  {decision === "accept"
                                    ? "我接受这个安排"
                                    : "我暂不接受"}
                                </button>
                              ),
                            )}
                          </div>
                        )}
                      </article>
                    ))}
                  </section>
                  <section className="panel span-12">
                    <div className="section-title">
                      <h2 className="inline-icon-heading">
                        <IconFileText size={18} />
                        每个想法，都有出处
                      </h2>
                      <span>{workspace.signals.length} 条记录</span>
                    </div>
                    <div className="signal-grid">
                      {workspace.signals.map((s) => (
                        <article className="signal" key={s.id}>
                          <div className="section-title">
                            <strong>{memberName(s.memberId)}</strong>
                            <span className="pill">
                              {text(s.hardness)} · {text(s.status)}
                            </span>
                          </div>
                          <p>{s.content}</p>
                          <details>
                            <summary>查看{s.source.label}</summary>
                            <blockquote>
                              {s.source.quote ?? "暂未提供原文"}
                            </blockquote>
                          </details>
                          {s.memberId === identity && (
                            <div className="actions">
                              <button
                                disabled={busy || s.status === "confirmed"}
                                onClick={() => void patchSignal(s, "confirm")}
                              >
                                确认
                              </button>
                              <button
                                disabled={busy}
                                onClick={() => {
                                  setEditing(s);
                                  setDraft(s.content);
                                }}
                              >
                                修改
                              </button>
                              <button
                                disabled={busy || s.status === "rejected"}
                                onClick={() => void patchSignal(s, "reject")}
                              >
                                理解有误
                              </button>
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  </section>
                </div>
                <div className="page-bottom">
                  <span>分歧可以保留，选择需要知情。</span>
                  <Link className="button primary" href={`${root}/plans`}>
                    比较旅行方案
                  </Link>
                </div>
              </>
            )}
            {plans && view === "plans" && (
              <>
                <div className="plans-grid">
                  {plans.plans.map((p) => {
                    const maxMemberCost = Math.max(
                      1,
                      ...p.memberCosts.map((c) => c.estimatedCostCents),
                    );
                    return (
                      <article className={`panel plan-card ${p.type}`} key={p.id}>
                        <div className="plan-card-head">
                          <span className="plan-tier">
                            {p.type === "safe"
                              ? `${p.title} · 推荐共识`
                              : p.title}
                          </span>
                          <h2>{p.destination}</h2>
                          <p className="price">
                            {money(p.estimatedTotalCostCents)}
                            <small>团队预计总费用</small>
                          </p>
                          <p className="plan-meta">{p.durationText}</p>
                        </div>
                        <div className="plan-card-body">
                          <p className="muted">{p.summary}</p>
                          <span className="pill">
                            {text(p.hardConstraintStatus)}
                          </span>
                          <ul className="check-list">
                            {p.highlights.map((h) => (
                              <li key={h}>{h}</li>
                            ))}
                          </ul>
                          <h3>需要的取舍</h3>
                          {p.tradeoffs.map((h) => (
                            <p key={h}>{h}</p>
                          ))}
                          <h3>个人费用 · 演示估价</h3>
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
                                  <span>{memberName(c.memberId)}</span>
                                  <small>{text(c.budgetStatus)}</small>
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
                            <summary>风险和待确认事项</summary>
                            {[...p.risks, ...p.unknowns].map((h) => (
                              <p key={h}>{h}</p>
                            ))}
                          </details>
                          <button
                            className="primary"
                            disabled={
                              busy ||
                              !organizer ||
                              p.hardConstraintStatus === "failed"
                            }
                            onClick={() => setPublication(p.id)}
                          >
                            {organizer ? "选择并发布此方案" : "由发起人发布"}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
                <p className="hint">
                  全部价格、班次和风险为演示数据，不代表真实库存或报价。硬约束由服务端检查；需要分批返程的方案须先由相关成员确认。
                </p>
                {!plans.plans.length && (
                  <section className="panel">
                    暂无候选方案，请返回共识板补充需求。
                  </section>
                )}
              </>
            )}
            {final && (view === "plan" || view === "live") && (
              <>
                <div className="final-overview panel">
                  <div>
                    <span className="version-tag">已发布 · v{final.version}</span>
                    <h2>{final.title}</h2>
                    <p>北京时间 · 共同行程与个人分支</p>
                  </div>
                  <div>
                    <p className="price">
                      {money(final.totals.teamTotalCents)}
                      <small>全团队预计费用 · 演示</small>
                    </p>
                  </div>
                  <div className="actions">
                    <button onClick={() => setPersonal(!personal)}>
                      {personal ? "查看共享行程" : "只看我的行程"}
                    </button>
                    <button onClick={exportPlan}>导出行程</button>
                    <Link className="button" href={`${root}/live`}>
                      模拟现场变更
                    </Link>
                  </div>
                </div>
                <div className="bento-grid-12">
                  <section className="panel span-8">
                    <div className="section-title">
                      <h2 className="inline-icon-heading">
                        <IconClock size={18} />
                        {personal
                          ? `${memberName(identity)}的行程`
                          : "共享时间轴"}
                      </h2>
                      <span>按时间排列 · 含个人分支</span>
                    </div>
                    <div className="timeline">
                      {[
                        ...final.sharedSegments
                          .filter(
                            (s) =>
                              !personal || s.participantIds.includes(identity),
                          )
                          .map((s) => ({
                            ...s,
                            detail: s.location,
                            branch: false,
                          })),
                        ...final.branches
                          .filter(
                            (s) =>
                              !personal || s.participantIds.includes(identity),
                          )
                          .map((s) => ({ ...s, branch: true })),
                      ]
                        .sort((a, b) => a.startAt.localeCompare(b.startAt))
                        .map((s) => (
                          <article
                            key={s.id}
                            className={
                              s.branch
                                ? "timeline-item branch-item"
                                : "timeline-item"
                            }
                          >
                            <time>
                              {dateTime(s.startAt)} — {dateTime(s.endAt)}
                            </time>
                            <h3>{s.title}</h3>
                            <p>{s.detail}</p>
                            <p className="muted">
                              {s.branch ? "个人分支" : "共同安排"} ·{" "}
                              {names(s.participantIds)}
                            </p>
                          </article>
                        ))}
                    </div>
                    {personal &&
                      !final.branches.some((s) =>
                        s.participantIds.includes(identity),
                      ) && <p className="muted">当前成员没有独立返程分支。</p>}
                  </section>
                  <aside className="panel span-4">
                    <h2 className="inline-icon-heading">
                      <IconWallet size={18} />
                      此刻需要处理
                    </h2>
                    {final.tasks.map((t) => (
                      <article className="task" key={t.id}>
                        <h3>{t.title}</h3>
                        <p>
                          {memberName(t.ownerMemberId)}负责 ·{" "}
                          {dateTime(t.dueAt)}
                        </p>
                        <span className="pill">
                          {t.status === "done" ? "已完成" : "待处理"}
                        </span>
                      </article>
                    ))}
                    <h3>风险提醒</h3>
                    {final.risks.map((r) => (
                      <p key={r.id}>
                        {r.title}：{r.description}
                      </p>
                    ))}
                    <h3>成员预计费用</h3>
                    {final.totals.memberTotals
                      .filter((t) => !personal || t.memberId === identity)
                      .map((t) => (
                        <div className="cost-row" key={t.memberId}>
                          <span>{memberName(t.memberId)}</span>
                          <strong>{money(t.costCents)}</strong>
                        </div>
                      ))}
                    <p className="hint">
                      金额由服务器汇总；未展示任何成员预算上限。
                    </p>
                  </aside>
                </div>
                <section className="panel">
                  <h2>费用明细</h2>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>项目</th>
                          <th>归属</th>
                          <th>承担成员</th>
                          <th>预计金额</th>
                        </tr>
                      </thead>
                      <tbody>
                        {final.costItems
                          .filter(
                            (c) =>
                              !personal || c.participantIds.includes(identity),
                          )
                          .map((c) => (
                            <tr key={c.id}>
                              <td>{c.title}</td>
                              <td>{text(c.scope)}</td>
                              <td>{names(c.participantIds)}</td>
                              <td>{money(c.amountCents)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </section>
                {view === "live" && (
                  <section className="panel">
                    <h2>雨天现场演练</h2>
                    <p className="hint">
                      以下为本页面的交互模拟，未修改服务器行程、账本或订单，也不会真实派车。
                    </p>
                    <button
                      onClick={() => {
                        setRain(true);
                        setRepair(null);
                      }}
                    >
                      模拟下雨：五人需要转移
                    </button>
                    {rain && (
                      <>
                        <p className="feedback">
                          户外活动受影响。建议改去室内场馆，保留后续个人返程。
                        </p>
                        <div className="plans-grid">
                          {[
                            {
                              name: "七座车",
                              cost: 6500,
                              note: "单车可容纳五位乘客",
                            },
                            {
                              name: "两辆普通车",
                              cost: 8000,
                              note: "三人一车、两人一车",
                            },
                            {
                              name: "全员公交",
                              cost: 1500,
                              note: "五人同线，步行和等待更长",
                            },
                          ].map((x) => (
                            <article className="signal" key={x.name}>
                              <h3>{x.name}</h3>
                              <p>{money(x.cost)} · 模拟总价</p>
                              <p>{x.note}</p>
                              <button
                                disabled={!!repair}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `确认演练选择${x.name}？不会真实下单或改变服务器账本。`,
                                    )
                                  )
                                    setRepair(x.name);
                                }}
                              >
                                确认演练选择
                              </button>
                            </article>
                          ))}
                        </div>
                        {repair && (
                          <p role="status" className="feedback">
                            演练已选择：{repair}
                            。预期变更：户外活动改室内、增加对应交通费用；其他返程分支保持。服务端变更接口接入后才可保存为新版本。
                          </p>
                        )}
                      </>
                    )}
                  </section>
                )}
                <div className="page-bottom">
                  <p>
                    当前仅展示服务端 v{final.version}；版本历史接口尚未提供。
                  </p>
                  <Link className="button" href={`${root}/plans`}>
                    返回方案对比
                  </Link>
                </div>
              </>
            )}
          </>
        )}
        {editing && (
          <div className="modal-backdrop">
            <section
              className="panel modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="edit-title"
            >
              <h2 id="edit-title">纠正这条理解</h2>
              <label>
                修改内容
                <textarea
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={1000}
                />
              </label>
              <div className="actions">
                <button disabled={busy} onClick={() => setEditing(null)}>
                  取消
                </button>
                <button
                  className="primary"
                  disabled={busy || !draft.trim()}
                  onClick={() => void patchSignal(editing, "edit")}
                >
                  保存并确认
                </button>
              </div>
            </section>
          </div>
        )}
        {publication && (
          <div className="modal-backdrop">
            <section
              className="panel modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="publish-title"
            >
              <h2 id="publish-title">发布这份旅行方案？</h2>
              <p>
                请确认费用与成员安排。此操作仅发布演示行程，不会购票、支付或叫车。
              </p>
              <div className="actions">
                <button disabled={busy} onClick={() => setPublication(null)}>
                  再想想
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      const result = await request<{ nextPage: string }>(
                        `${prefix}/plans/${publication}/select`,
                        identity!,
                        {
                          method: "POST",
                          body: JSON.stringify({
                            selectedByMemberId: identity,
                            userConfirmed: true,
                          }),
                        },
                      );
                      setPublication(null);
                      router.push(result.nextPage);
                    })
                  }
                >
                  {busy ? "正在发布…" : "确认发布"}
                </button>
              </div>
              {error && (
                <p role="alert">
                  {error.message}{" "}
                  <Link href={`${root}/collaborate`}>前往共识板</Link>
                </p>
              )}
            </section>
          </div>
        )}
    </AppShell>
  );
}
