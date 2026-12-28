"use client";

import Link from "next/link";
import Image from "next/image";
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
  DateRangePicker,
  getDefaultWeekendRange,
} from "@/components/journal/DateRangePicker";
import {
  BudgetDonutChart,
  JournalBranchTimeline,
  JourneyComposerPreview,
  PostcardHeroBanner,
  PRESET_PREFERENCES,
  PrivacyBudgetSlider,
  ProgressRingPill,
  RouteBoardingTicket,
  TravelerAvatarStepper,
} from "@/components/journal/TravelWidgets";
import { EditorialMap } from "@/components/map/DynamicEditorialMap";
import {
  convertFinalPlanToEditorialTrip,
  inferCityProfile,
} from "@/lib/editorial-trips";
import {
  IconArrowRight,
  IconCalendar,
  IconCheck,
  IconClock,
  IconCompass,
  IconCopy,
  IconDownload,
  IconEdit,
  IconFileText,
  IconLayers,
  IconLogOut,
  IconShield,
  IconUsers,
  IconWallet,
  IconZap,
} from "@/components/ui-icons";
import { notifyGuideRefresh } from "@/lib/assistant/spotlight";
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
  const [demoOrigin, setDemoOrigin] = useState("北京");
  const [demoDestination, setDemoDestination] = useState("青岛");
  const [demoCount, setDemoCount] = useState(5);
  const [demoBudget, setDemoBudget] = useState("400");
  const [demoPreferences, setDemoPreferences] = useState("看海、拍照、少爬山");
  const [demoTitle, setDemoTitle] = useState("五个人周末去青岛");
  const [demoOrganizer, setDemoOrganizer] = useState("小张");
  const [demoDateRange, setDemoDateRange] = useState(() =>
    getDefaultWeekendRange(),
  );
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
    const fallbackIdentity =
      tripId === "demo-five-person" ? "member-a" : "";
    const resolvedIdentity = members.some((m) => m.id === stored)
      ? (stored as string)
      : fallbackIdentity;
    if (resolvedIdentity && !stored) {
      try {
        sessionStorage.setItem(identityKey(tripId), resolvedIdentity);
      } catch {
        // ignore storage errors
      }
    }
    // Synchronize browser-only session storage after hydration; demo trip defaults to member-a for zero-barrier preview.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIdentity(resolvedIdentity);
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
      if (view === "plans") {
        const [w, p] = await Promise.all([
          request<TripWorkspace>(
            `/api/trips/${encodeURIComponent(tripId)}/workspace`,
            identity,
          ),
          request<PlanList>(
            `/api/trips/${encodeURIComponent(tripId)}/plans`,
            identity,
          ),
        ]);
        if (current !== generation.current) return;
        setWorkspace(w);
        setPlans(p);
      } else if (view === "plan" || view === "live") {
        const [w, p] = await Promise.all([
          request<TripWorkspace>(
            `/api/trips/${encodeURIComponent(tripId)}/workspace`,
            identity,
          ),
          request<FinalTripPlan>(
            `/api/trips/${encodeURIComponent(tripId)}/final`,
            identity,
          ),
        ]);
        if (current !== generation.current) return;
        setWorkspace(w);
        setFinal(p);
      } else {
        const w = await request<TripWorkspace>(
          `/api/trips/${encodeURIComponent(tripId)}/workspace`,
          identity,
        );
        if (current !== generation.current) return;
        setWorkspace(w);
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
    notifyGuideRefresh();
  }
  async function act(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      await task();
      notifyGuideRefresh();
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
  const hideTripTabs = view === "new" || view === "join" || !identity;
  const steps = hideTripTabs
    ? []
    : [
        {
          name: "整理共识",
          href: `${root}/collaborate`,
          v: "collaborate",
          icon: <IconUsers size={15} />,
        },
        {
          name: "比较方案",
          href: `${root}/plans`,
          v: "plans",
          icon: <IconLayers size={15} />,
        },
        {
          name: "共享行程",
          href: `${root}/plan`,
          v: "plan",
          icon: <IconCalendar size={15} />,
        },
      ];
  const viewTitle = {
    new: "发起五人青岛周末示例",
    collaborate: "先对齐彼此底线，再决定怎么玩",
    plans: "同一个周末，三种好选择",
    plan: "各有安排，一起出发",
    join: "加入这次周末计划",
    live: "行程有变化，一起调整",
  }[view];
  const viewSubtitle =
    view === "new"
      ? "填好路线与偏好就能体验五人协作流程。"
      : "五人周末旅行 · 北京出发";

  const errorHeading = error
    ? error.status === 403
      ? "当前成员无权执行此操作"
      : error.status === 401
        ? "成员身份已失效"
        : error.status === 404
          ? "旅行或方案不存在"
          : error.code === "VERSION_CONFLICT"
            ? "方案已有新版本"
            : error.code === "PLAN_NOT_SELECTED"
              ? "尚未发布最终方案"
              : "操作未完成"
    : "";

  return (
    <AppShell
      title={viewTitle}
      subtitle={viewSubtitle}
      tripId={view !== "new" && view !== "join" ? tripId : undefined}
      tripTitle={workspace?.trip.title ?? "五人周末去青岛"}
      destinationName={workspace?.trip.destinationPreference ?? "青岛"}
      activeTripTab="collab"
      hideTripTabs={hideTripTabs}
      navItems={steps.map((s, i) => ({
        id: s.v,
        label: s.name,
        href: s.href,
        icon: s.icon,
        active: view === s.v,
        stepIndex: i + 1,
      }))}
      secondaryItems={
        !hideTripTabs
          ? [
              {
                id: "materials",
                label: "群聊导入",
                href: `${root}/materials`,
                icon: <IconFileText size={15} />,
              },
              {
                id: "live",
                label: "雨天现场调整",
                href: `${root}/live`,
                icon: <IconZap size={15} />,
                active: view === "live",
              },
            ]
          : undefined
      }
      sidebarFooter={
        !hideTripTabs ? (
          <>
            <div className="identity-bar-meta">
              <label>
                切换体验身份{" "}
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
                可在五位同行成员间切换，对比各自的预算与返程安排。
              </p>
            </div>
            {identity && (
              <div className="identity-bar-actions">
                <button
                  disabled={busy}
                  onClick={() => switchIdentity("")}
                >
                  <IconLogOut size={14} />
                  退出当前视角
                </button>
              </div>
            )}
          </>
        ) : undefined
      }
      headerActions={
        final && (view === "plan" || view === "live") ? (
          <>
            <button
              type="button"
              className="glass-pill-btn"
              onClick={() => setPersonal(!personal)}
            >
              {personal ? "查看共享行程" : "只看我的行程"}
            </button>
            <button
              type="button"
              className="glass-pill-btn"
              onClick={exportPlan}
            >
              <IconDownload size={14} />
              导出行程
            </button>
          </>
        ) : undefined
      }
      footerText="漫游志 · 五人周末示例"
      footerNote="示例行程仅供体验多人协作流程"
    >
        {error && (
          <section role="alert" className="feedback error">
            <strong>{errorHeading}</strong>
            {error.message && error.message.trim() !== errorHeading.trim() && (
              <p>{error.message}</p>
            )}
            <div className="actions">
              <button disabled={busy} onClick={() => void load()}>
                重新加载
              </button>
              {error.status === 401 && (
                <button onClick={() => switchIdentity("")}>重新选择身份</button>
              )}
              {error.code === "UNRESOLVED_HARD_CONSTRAINT" && (
                <Link className="button" href={`${root}/collaborate`}>
                  返回同伴与共识
                </Link>
              )}
              {error.code === "PLAN_NOT_SELECTED" && (
                <Link className="button" href={`${root}/plans`}>
                  去选方案
                </Link>
              )}
              <button onClick={() => setError(null)}>关闭提示</button>
            </div>
          </section>
        )}
        {notice && (
          <p className="feedback" role="status">
            {notice}
          </p>
        )}
        {view === "new" ? (
          <section className="composer-editorial-shell">
            <div className="composer-editorial-grid">
              <form className="composer-open-form" onSubmit={create}>
                <header className="composer-open-head">
                  <div className="composer-head-title-row">
                    <span className="composer-compass-badge" aria-hidden="true">
                      <IconCompass size={20} />
                    </span>
                    <div>
                      <span className="composer-kicker-stamp">约 1 分钟 · 演示模式</span>
                      <h2>这次想怎么出发？</h2>
                    </div>
                  </div>
                  <p className="composer-head-lead">
                    点选右侧景区实景邮票或下方贴纸快速体验；当前后端使用固定五人演示数据，不会创建真实行程。
                  </p>
                </header>

                <div className="composer-step-block">
                  <div className="composer-step-head">
                    <span className="composer-step-circle" aria-hidden="true">01</span>
                    <span className="composer-step-title">路线与时间票面</span>
                    <svg
                      className="composer-wave-divider"
                      viewBox="0 0 240 12"
                      fill="none"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M 0 6 Q 15 1 30 6 T 60 6 T 90 6 T 120 6 T 150 6 T 180 6 T 210 6 T 240 6"
                        stroke="currentColor"
                        strokeWidth="1.4"
                      />
                    </svg>
                  </div>

                  <label className="composer-underline-field">
                    <span className="composer-field-caption">旅行名称</span>
                    <span className="composer-underline-input-wrap">
                      <input
                        name="title"
                        required
                        maxLength={80}
                        className="composer-underline-input is-title"
                        value={demoTitle}
                        onChange={(e) => setDemoTitle(e.target.value)}
                      />
                      <IconEdit size={15} className="composer-input-trailing" />
                    </span>
                  </label>

                  <RouteBoardingTicket
                    origin={demoOrigin}
                    onOriginChange={setDemoOrigin}
                    destination={demoDestination}
                    onDestinationChange={setDemoDestination}
                  />

                  <DateRangePicker
                    startValue={demoDateRange.start}
                    endValue={demoDateRange.end}
                    onChange={setDemoDateRange}
                  />
                </div>

                <div className="composer-tear-divider" aria-hidden="true" />

                <div className="composer-step-block">
                  <div className="composer-step-head">
                    <span className="composer-step-circle is-coral" aria-hidden="true">02</span>
                    <span className="composer-step-title">同行成员与偏好</span>
                    <svg
                      className="composer-wave-divider"
                      viewBox="0 0 240 12"
                      fill="none"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M 0 6 Q 15 1 30 6 T 60 6 T 90 6 T 120 6 T 150 6 T 180 6 T 210 6 T 240 6"
                        stroke="currentColor"
                        strokeWidth="1.4"
                      />
                    </svg>
                  </div>

                  <div className="composer-people-nick-row">
                    <TravelerAvatarStepper
                      label="预计人数"
                      count={demoCount}
                      onChange={setDemoCount}
                    />

                    <label className="composer-underline-field">
                      <span className="composer-field-caption">你的称呼</span>
                      <input
                        name="name"
                        required
                        maxLength={30}
                        className="composer-underline-input"
                        value={demoOrganizer}
                        onChange={(e) => setDemoOrganizer(e.target.value)}
                      />
                    </label>
                  </div>

                  <PrivacyBudgetSlider
                    label="个人预算"
                    privacyBadge="可留空"
                    value={demoBudget}
                    onChange={setDemoBudget}
                    placeholder="400"
                  />

                  <div className="composer-sticker-section">
                    <label className="composer-underline-field">
                      <span className="composer-field-caption">喜欢什么</span>
                      <input
                        name="preferences"
                        value={demoPreferences}
                        className="composer-underline-input"
                        onChange={(e) => setDemoPreferences(e.target.value)}
                      />
                    </label>
                    <div className="composer-sticker-pool" aria-label="快捷共同偏好贴纸">
                      {PRESET_PREFERENCES.map((pref, idx) => {
                        const tokens = demoPreferences
                          .split(/[，,、]/)
                          .map((s) => s.trim())
                          .filter(Boolean);
                        const isPicked = tokens.includes(pref);
                        return (
                          <button
                            key={pref}
                            type="button"
                            className={`composer-sticker ${isPicked ? "is-picked" : ""} ${idx % 2 === 1 ? "is-stamp-shape" : ""}`}
                            onClick={() => {
                              const nextTokens = isPicked
                                ? tokens.filter((t) => t !== pref)
                                : [...tokens, pref];
                              setDemoPreferences(nextTokens.join("、"));
                            }}
                          >
                            {isPicked ? "✓ " : "+ "}
                            {pref}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label className="composer-together-pill">
                    <input type="checkbox" name="together" />
                    <span>必须全程同行</span>
                  </label>
                </div>

                <div className="composer-open-actions">
                  <button className="composer-submit-pill" disabled={busy}>
                    <span>{busy ? "正在准备演示…" : "进入五人演示"}</span>
                    <IconArrowRight size={16} />
                  </button>
                </div>
              </form>

              <JourneyComposerPreview
                origin={demoOrigin}
                destination={demoDestination}
                memberCount={demoCount}
                onPickDestination={(city) => setDemoDestination(city)}
                title={demoTitle}
                organizerName={demoOrganizer}
                startAt={demoDateRange.start}
                endAt={demoDateRange.end}
                budget={demoBudget}
                preferences={demoPreferences}
              />
            </div>
          </section>
        ) : view === "join" ? (
          <section className="panel narrow">
            <h2>五个人周末去青岛</h2>
            <p>12 月 5—6 日 · 发起人小张</p>
            {inviteValid && tripId === "demo-five-person" ? (
              <>
                <p className="hint">
                  这是五人协作演示邀请，选一位同伴视角即可进入体验。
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
          <section className="member-empty-state" aria-label="选择同行成员视角">
            <div className="member-empty-head">
              <span className="member-empty-icon" aria-hidden="true">
                <IconUsers size={22} />
              </span>
              <div>
                <h2>先选一位成员视角进入五人青岛示例</h2>
                <p>
                  你可以随时在发起人小张和 4 位同伴之间切换，查看各自的预算和早晚班返程安排，或直接新建自己的旅行。
                </p>
              </div>
            </div>
            <div className="member-empty-actions">
              <button
                type="button"
                className="primary"
                onClick={() => switchIdentity("member-a")}
              >
                以发起人小张查看
              </button>
              <button
                type="button"
                onClick={() => switchIdentity("member-b")}
              >
                以同伴小王查看
              </button>
              <Link className="button" href="/trips/new">
                新建旅行
              </Link>
            </div>
          </section>
        ) : loading ? (
          <section className="panel loading" role="status">
            正在整理这次旅行，请稍候…
          </section>
        ) : (
          <>
            {workspace && view === "collaborate" && (
              <>
                <PostcardHeroBanner
                  statusBadge="五人演示 · 需求共识中"
                  title={workspace.trip.title}
                  subtitle={`${workspace.trip.origin}出发 · 保留每个人的返程与预算底线，把群聊想法排进同一本周末手账。`}
                  destinationName={workspace.trip.destinationPreference ?? "青岛"}
                  stampTitle="WEEKEND"
                  stampSubtitle={`${workspace.members.length}人共创`}
                  members={workspace.members}
                  currentMemberId={identity}
                  weatherText="12月5—6日 · 周末档期"
                  actions={
                    <>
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
                      <Link className="button primary" href={`${root}/plans`}>
                        前往三方案对比
                      </Link>
                    </>
                  }
                />
                <div className="progress-rings-row" data-focus-hide="participant">
                  <ProgressRingPill
                    percent={Math.min(100, Math.round((workspace.consensus.agreed.length / Math.max(1, workspace.signals.length)) * 100))}
                    title={`${workspace.consensus.agreed.length} 项共识已对齐`}
                    subtitle={`共收集 ${workspace.signals.length} 条原始想法`}
                  />
                  <ProgressRingPill
                    percent={Math.round(((workspace.consensus.conflicts.filter((c) => c.resolutionStatus === "resolved").length) / Math.max(1, workspace.consensus.conflicts.length)) * 100)}
                    title={`${workspace.consensus.conflicts.length} 项分歧待协商`}
                    subtitle="支持早晚返程独立分轨"
                    tone="branch"
                  />
                </div>
                <div className="bento-grid-12">
                  <section
                    className="panel span-5"
                    data-guide-target="consensus-panel"
                    data-focus-hide="participant"
                  >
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
                  <section
                    className="panel span-7"
                    data-guide-target="conflicts-panel"
                  >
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
                  <section
                    className="panel span-12"
                    data-guide-target="signals-panel"
                    data-focus-hide="participant"
                  >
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
                              ? `${p.title} · 推荐共识`
                              : p.title}
                          </span>
                        </div>
                        <div className="plan-card-head">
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
            {final && (view === "plan" || view === "live") && (() => {
              const editorialMapTrip = convertFinalPlanToEditorialTrip(
                final,
                workspace,
              );
              const sharedCostCents = final.costItems
                .filter((c) => c.scope === "shared")
                .reduce((s, c) => s + c.amountCents, 0);
              const branchCostCents = final.costItems
                .filter((c) => c.scope === "branch")
                .reduce((s, c) => s + c.amountCents, 0);
              const personalCostCents = final.costItems
                .filter((c) => c.scope === "personal")
                .reduce((s, c) => s + c.amountCents, 0);

              return (
              <>
                <PostcardHeroBanner
                  statusBadge={`v${final.version} 已定稿 · 共识与分轨同步`}
                  title={final.title}
                  subtitle="共创主干与个人返程分轨 — 把共同相聚与各自出发排进同一张轻盈周末手账。"
                  destinationName={editorialMapTrip.destination.name}
                  stampTitle="JOURNAL"
                  stampSubtitle={`v${final.version} · ${workspace?.members.length ?? 5}人`}
                  members={workspace?.members ?? members}
                  currentMemberId={identity}
                  weatherText="12月5—6日 · 北京出发"
                  actions={
                    <>
                      <button onClick={() => setPersonal(!personal)}>
                        {personal ? "查看共享行程" : "只看我的行程"}
                      </button>
                      <button onClick={exportPlan}>
                        <IconDownload size={15} />
                        导出行程
                      </button>
                      <Link className="button primary" href={`${root}/live`}>
                        模拟现场变更
                      </Link>
                    </>
                  }
                />
                <div className="bento-grid-12">
                  <section
                    className="panel span-7"
                    data-guide-target="conflicts-panel"
                  >
                    <div className="section-title">
                      <h2 className="inline-icon-heading">
                        <IconClock size={18} />
                        {personal
                          ? `${memberName(identity)}的个人行程线`
                          : "共享主干与个人分轨时间轴"}
                      </h2>
                      <span>含高铁票根与返程分支</span>
                    </div>
                    <JournalBranchTimeline
                      sharedSegments={final.sharedSegments}
                      branches={final.branches}
                      memberName={(id) => memberName(id)}
                      destinationName={editorialMapTrip.destination.name}
                      personal={personal}
                      viewerMemberId={identity}
                    />
                    {personal &&
                      !final.branches.some((s) =>
                        s.participantIds.includes(identity),
                      ) && <p className="muted">当前成员没有独立返程分支。</p>}
                  </section>
                  <aside className="span-5 journal-right-stack">
                    <div className="panel journal-map-frame-card">
                      <div className="section-title">
                        <h2 className="inline-icon-heading">
                          <IconCompass size={18} />
                          路线与分轨地图
                        </h2>
                        <Link
                          href={`/trip/${encodeURIComponent(tripId)}`}
                          className="link-button"
                        >
                          全屏编辑 →
                        </Link>
                      </div>
                      <div className="journal-arch-map">
                        <EditorialMap
                          center={editorialMapTrip.destination.center}
                          destinationName={editorialMapTrip.destination.name}
                          days={editorialMapTrip.days}
                          isCoastal={editorialMapTrip.isCoastal}
                          readOnly
                          showDegradeToggle={false}
                        />
                      </div>
                    </div>

                    <div id="cost-ledger" className="panel" style={{ scrollMarginTop: "120px" }}>
                      <BudgetDonutChart
                        title="团队预算与分摊结构"
                        totalCents={final.totals.teamTotalCents}
                        memberCount={workspace?.members.length ?? 5}
                        segments={[
                          {
                            label: "共同支出",
                            cents: sharedCostCents,
                            color: "var(--accent-destination)",
                          },
                          {
                            label: "分轨交通",
                            cents: branchCostCents,
                            color: "var(--branch-accent)",
                          },
                          {
                            label: "个人预算",
                            cents: personalCostCents,
                            color: "#7aaec2",
                          },
                        ]}
                      />
                    </div>

                    <div className="panel">
                      <h2 className="inline-icon-heading">
                        <IconWallet size={18} />
                        此刻待办与风险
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
                    </div>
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
              );
            })()}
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
