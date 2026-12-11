"use client";

import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import {
  IconCalendar,
  IconCheck,
  IconClock,
  IconCompass,
  IconCopy,
  IconFileText,
  IconLayers,
  IconLogOut,
  IconMapPin,
  IconPlus,
  IconRefresh,
  IconShield,
  IconSparkles,
  IconUsers,
  IconWallet,
  IconZap,
} from "@/components/ui-icons";
import { CostLedger } from "@/components/cost-ledger";
import { LiveChanges } from "@/components/live-changes";
import { FinalDraftEditor } from "@/components/final-draft-editor";
import type { FinalizePlanResult } from "@/ai";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  request,
  RequestError,
  dateTime,
  money,
  copyText,
  LONG_REQUEST_TIMEOUT_MS,
} from "@/lib/web-client";
import { createClientId } from "@/lib/client-id";
import type {
  InvitePreview,
  MemberSession,
  TripWorkspaceV04,
  PlanList,
  FinalTripPlan,
  MemberSignal,
  OrganizerInviteLink,
  ConstraintHardness,
  CostLedgerResponse,
} from "@/types/trip";

type View = "new" | "join" | "collaborate" | "plans" | "plan" | "live";
type Version = {
  id: string;
  planId: string;
  version: number;
  status: string;
  publishedByMemberId: string;
  publishedAt: string;
};
type FinalPreviewData = Extract<FinalizePlanResult, { ok: true }> & {
  previewNotice: string;
  finalizationId: string;
};
// This client never sends the demo identity header. Identity is resolved by the server Cookie.
const api = <T,>(path: string, init?: RequestInit & { timeoutMs?: number }) =>
  request<T>(path, "", init);
const inviteKey = (id: string) => `weekend:invite:${id}`;
const previewDraftKey = (id: string) => `weekend:final-preview:${id}`;

function savePreviewDraft(
  tripId: string,
  selected: { id: string; version: number },
  finalPreview: FinalPreviewData,
) {
  try {
    sessionStorage.setItem(
      previewDraftKey(tripId),
      JSON.stringify({ selected, finalPreview }),
    );
  } catch {
    // ignore storage quota errors
  }
}

function loadPreviewDraft(tripId: string): {
  selected: { id: string; version: number };
  finalPreview: FinalPreviewData;
} | null {
  try {
    const raw = sessionStorage.getItem(previewDraftKey(tripId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      selected?: { id?: unknown; version?: unknown };
      finalPreview?: FinalPreviewData;
    };
    if (
      typeof parsed?.selected?.id === "string" &&
      typeof parsed?.selected?.version === "number" &&
      parsed?.finalPreview?.finalizationId
    ) {
      return {
        selected: { id: parsed.selected.id, version: parsed.selected.version },
        finalPreview: parsed.finalPreview,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function clearPreviewDraft(tripId: string) {
  try {
    sessionStorage.removeItem(previewDraftKey(tripId));
  } catch {
    // ignore storage errors
  }
}

/** 过滤并清洗地图选点草稿，只保留后端 /finalize 接受的字段。 */
function parseSelectedPlacesDraft(tripId: string) {
  try {
    const raw = sessionStorage.getItem(`weekend:places:${tripId}`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as Record<string, unknown>).name === "string" &&
          String((item as Record<string, unknown>).name).trim().length > 0 &&
          typeof (item as Record<string, unknown>).latitude === "number" &&
          Number.isFinite((item as Record<string, unknown>).latitude) &&
          typeof (item as Record<string, unknown>).longitude === "number" &&
          Number.isFinite((item as Record<string, unknown>).longitude),
      )
      .slice(0, 12)
      .map((item) => ({
        name: String(item.name).trim().slice(0, 200),
        address: String(item.address ?? "").slice(0, 500),
        latitude: Number(item.latitude),
        longitude: Number(item.longitude),
      }));
  } catch {
    return [];
  }
}

export function MemberWorkspace({
  view,
  tripId = "",
}: {
  view: View;
  tripId?: string;
}) {
  const router = useRouter();
  const inviteToken = useSearchParams().get("invite") ?? "";
  const root = `/trips/${encodeURIComponent(tripId)}`;
  const prefix = `/api/trips/${encodeURIComponent(tripId)}`;
  const [member, setMember] = useState<MemberSession | null>(null);
  const [workspace, setWorkspace] = useState<TripWorkspaceV04 | null>(null);
  const [plans, setPlans] = useState<PlanList | null>(null);
  const [final, setFinal] = useState<FinalTripPlan | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [invite, setInvite] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<RequestError | null>(null);
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<MemberSignal | null>(null);
  const [draft, setDraft] = useState("");
  const [editingHardness, setEditingHardness] =
    useState<ConstraintHardness>("soft");
  const [newConstraint, setNewConstraint] = useState("");
  const [newConstraintHardness, setNewConstraintHardness] =
    useState<ConstraintHardness>("soft");
  const [budgetDraft, setBudgetDraft] = useState("");
  const [myBudgetCents, setMyBudgetCents] = useState<number | null | undefined>(
    undefined,
  );
  const [selected, setSelected] = useState<{
    id: string;
    version: number;
  } | null>(null);
  const [mine, setMine] = useState(false);
  const [previewDirty, setPreviewDirty] = useState(false);
  const [finalPreview, setFinalPreview] = useState<FinalPreviewData | null>(
    null,
  );
  const [generationNotes, setGenerationNotes] = useState<string[]>([]);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const sequence = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      if (view === "new") return;
      if (view === "join") {
        const token = inviteToken;
        if (!token)
          throw new RequestError(
            410,
            "INVITE_EXPIRED",
            "邀请链接不完整，请向发起人索取新链接。",
          );
        const value = await api<InvitePreview>(
          `${prefix}/invitations/${encodeURIComponent(token)}`,
        );
        if (sequence !== generation.current) return;
        setInvite(token);
        setPreview(value);
        try {
          await api<{ member: MemberSession }>(
            `/api/session?tripId=${encodeURIComponent(tripId)}`,
          );
          if (sequence === generation.current)
            router.replace(`${root}/collaborate`);
        } catch (e) {
          if (!(e instanceof RequestError) || e.status !== 401) throw e;
        }
        return;
      }
      const session = await api<{ member: MemberSession }>(
        `/api/session?tripId=${encodeURIComponent(tripId)}`,
      );
      const w = await api<TripWorkspaceV04>(`${prefix}/workspace`);
      if (sequence !== generation.current) return;
      setMember(session.member);
      setWorkspace(w);
      if (view === "collaborate") {
        try {
          const ledger = await api<CostLedgerResponse>(`${prefix}/costs`);
          if (sequence === generation.current) {
            const mineBudget = ledger.memberBudgets.find(
              (b) => b.memberId === session.member.memberId,
            );
            setMyBudgetCents(mineBudget ? mineBudget.maxBudgetCents : null);
          }
        } catch {
          // 静默降级，不阻断共识板主流程加载
        }
      }
      if (view === "plans") {
        const value = await api<PlanList>(`${prefix}/plans`);
        if (sequence === generation.current) {
          setPlans(value);
          if (session.member.role === "organizer") {
            const cached = loadPreviewDraft(tripId);
            if (
              cached &&
              cached.selected.version === w.sharedState.currentVersion &&
              value.plans.some((p) => p.id === cached.selected.id) &&
              Boolean(cached.finalPreview?.finalizationId)
            ) {
              setSelected(cached.selected);
              setFinalPreview(cached.finalPreview);
              setPreviewDirty(false);
            } else {
              clearPreviewDraft(tripId);
            }
          }
        }
      }
      if (view === "plan" || view === "live") {
        const [value, history] = await Promise.all([
          api<FinalTripPlan>(`${prefix}/final`),
          api<{ versions: Version[] }>(`${prefix}/versions`),
        ]);
        if (sequence === generation.current) {
          setFinal(value);
          setVersions(history.versions);
        }
      }
    } catch (e) {
      if (sequence === generation.current) {
        setError(e as RequestError);
        if ((e as RequestError).status === 401) {
          setMember(null);
          setWorkspace(null);
          setPlans(null);
          setFinal(null);
          setVersions([]);
          setMyBudgetCents(undefined);
        }
      }
    } finally {
      if (sequence === generation.current) setLoading(false);
    }
  }, [view, tripId, root, prefix, router, inviteToken]);
  useEffect(() => {
    const sequence = generation;
    // Synchronize the current route with the authenticated server session.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => {
      sequence.current++;
    };
  }, [load]);
  async function act(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      await task();
    } catch (e) {
      setError(e as RequestError);
      if ((e as RequestError).status === 401) {
        generation.current++;
        clearPreviewDraft(tripId);
        setMember(null);
        setWorkspace(null);
        setPlans(null);
        setFinal(null);
        setVersions([]);
        setSelected(null);
        setFinalPreview(null);
        setEditing(null);
        setMyBudgetCents(undefined);
      }
    } finally {
      setBusy(false);
    }
  }
  const name = (id: string | null) =>
    (id ? workspace?.members.find((m) => m.id === id)?.name : null) ??
    "团队成员";
  const names = (ids: string[]) => ids.map(name).join("、");
  // 后端阻塞原因里可能直接带成员 ID，展示前替换为昵称。
  const readable = (text: string) =>
    (workspace?.members ?? []).reduce(
      (value, m) => value.split(m.id).join(m.name),
      text,
    );
  const organizer = member?.role === "organizer";
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await act(async () => {
      const start = String(f.get("start")),
        end = String(f.get("end"));
      if (end <= start)
        throw new RequestError(
          400,
          "INVALID_DATE_RANGE",
          "返程时间必须晚于出发时间。",
        );
      const organizerName = String(f.get("name") ?? "").trim();
      const constraintText = String(f.get("constraint") ?? "").trim();
      const result = await api<{
        tripId: string;
        shareToken: string;
        nextPage: string;
      }>("/api/trips", {
        method: "POST",
        body: JSON.stringify({
          title: String(f.get("title") ?? "").trim(),
          origin: String(f.get("origin") ?? "").trim(),
          // 留空时不传，避免空字符串进入 AI 工具调用链。
          destinationPreference:
            String(f.get("destination") ?? "").trim() || undefined,
          expectedMemberCount: Number(f.get("count")),
          startAt: `${start}:00+08:00`,
          endAt: `${end}:00+08:00`,
          organizer: {
            name: organizerName,
            ...(String(f.get("budget") ?? "").trim()
              ? { maxBudgetCents: Math.round(Number(f.get("budget")) * 100) }
              : {}),
          },
          sharedPreferences: String(f.get("preferences") ?? "")
            .split(/[，,、]/)
            .map((s) => s.trim())
            .filter(Boolean),
          initialConstraints: constraintText
            ? [
                {
                  memberName: organizerName,
                  content: constraintText,
                  hardness: "hard",
                },
              ]
            : [],
        }),
      });
      // Only the invitation is retained locally; the member credential stays in HttpOnly Cookie.
      sessionStorage.setItem(inviteKey(result.tripId), result.shareToken);
      router.push(result.nextPage);
    });
  }
  async function join(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await act(async () => {
      const result = await api<{ nextPage: string }>(`${prefix}/members`, {
        method: "POST",
        body: JSON.stringify({
          shareToken: invite,
          name: String(f.get("name")).trim(),
        }),
      });
      router.push(result.nextPage);
    });
  }
  async function logout() {
    await act(async () => {
      await api("/api/session", { method: "DELETE" });
      generation.current++;
      sessionStorage.removeItem(inviteKey(tripId));
      clearPreviewDraft(tripId);
      setMember(null);
      setWorkspace(null);
      setPlans(null);
      setFinal(null);
      setVersions([]);
      setSelected(null);
      setFinalPreview(null);
      setEditing(null);
      setDraft("");
      setMyBudgetCents(undefined);
      setNotice("已退出成员身份。请使用邀请链接重新加入。");
    });
  }
  async function updateSignal(
    signal: MemberSignal,
    action: "confirm" | "edit" | "reject",
  ) {
    await act(async () => {
      await api(`${prefix}/signals/${encodeURIComponent(signal.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          action,
          ...(action === "edit"
            ? { content: draft, hardness: editingHardness }
            : {}),
          ...(action === "reject" ? { reason: "本人否定这条理解" } : {}),
        }),
      });
      setEditing(null);
      await load();
    });
  }
  async function addOwnConstraint(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!member || !workspace || !newConstraint.trim()) return;
    await act(async () => {
      const sourceId = `member-input-${createClientId()}`;
      await api(`${prefix}/materials/apply`, {
        method: "POST",
        body: JSON.stringify({
          idempotencyKey: `member-constraint-${createClientId()}`,
          expectedWorkspaceUpdatedAt:
            workspace.sharedState.lastUpdatedAt,
          retainRawMedia: false,
          decisions: [
            {
              candidateId: `candidate-${createClientId()}`,
              action: "confirm",
              targetMemberId: member.memberId,
              kind:
                newConstraintHardness === "hard"
                  ? "hard_constraint"
                  : "preference",
              polarity: "neutral",
              hardness: newConstraintHardness,
              content: newConstraint.trim(),
              confidence: 1,
              source: {
                type: "member_input",
                label: "成员自行填写",
                quote: newConstraint.trim(),
                sourceId,
              },
              evidence: [
                {
                  sourceId,
                  quote: newConstraint.trim(),
                },
              ],
              securityFlags: [],
            },
          ],
        }),
      });
      setNewConstraint("");
      setNotice("已添加本人约束，并重新计算共识与冲突。");
      await load();
    });
  }
  async function updateOwnBudget(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!member || !workspace) return;
    const raw = budgetDraft.trim();
    const yuan = raw ? Number(raw) : null;
    if (yuan !== null && (!Number.isFinite(yuan) || yuan < 0)) {
      setError(
        new RequestError(400, "VALIDATION_ERROR", "预算请填写不小于 0 的金额。"),
      );
      return;
    }
    await act(async () => {
      const sourceId = `member-budget-${createClientId()}`;
      // 共识板和来源原文对全员可见，禁止把个人具体金额写入 content / quote。
      const content =
        yuan === null
          ? "本人暂不设置个人预算上限"
          : "本人已更新个人预算上限（具体金额仅本人可见）";
      const applied = await api<{
        updatedMemberBudgets?: Array<{
          memberId: string;
          maxBudgetCents: number | null;
        }>;
      }>(`${prefix}/materials/apply`, {
        method: "POST",
        body: JSON.stringify({
          idempotencyKey: `member-budget-${createClientId()}`,
          expectedWorkspaceUpdatedAt: workspace.sharedState.lastUpdatedAt,
          retainRawMedia: false,
          decisions: [
            {
              candidateId: `candidate-${createClientId()}`,
              action: "confirm",
              targetMemberId: member.memberId,
              kind: "budget",
              polarity: "neutral",
              hardness: "soft",
              content,
              budgetMaxCents: yuan === null ? null : Math.round(yuan * 100),
              confidence: 1,
              source: {
                type: "member_input",
                label: "成员自行填写",
                quote: content,
                sourceId,
              },
              evidence: [{ sourceId, quote: content }],
              securityFlags: [],
            },
          ],
        }),
      });
      const updated = applied.updatedMemberBudgets?.find(
        (b) => b.memberId === member.memberId,
      );
      if (updated) {
        setMyBudgetCents(updated.maxBudgetCents);
      }
      setBudgetDraft("");
      setNotice(
        "已更新本人预算上限。如候选方案因预算无法发布，请重新生成最终行程预览。",
      );
      await load();
    });
  }
  async function publish() {
    if (!selected || !member) return;
    await act(async () => {
      const result = await api<{ nextPage: string }>(
        `${prefix}/plans/${encodeURIComponent(selected.id)}/select`,
        {
          method: "POST",
          body: JSON.stringify({
            selectedByMemberId: member.memberId,
            userConfirmed: true,
            baseVersion: selected.version,
            finalizationId: finalPreview?.finalizationId,
          }),
        },
      );
      clearPreviewDraft(tripId);
      setSelected(null);
      setFinalPreview(null);
      router.push(result.nextPage);
    });
  }

  const pageTitle =
    view === "new"
      ? "一起出发，从一个想法开始。"
      : view === "join"
        ? "加入这段共同的旅程。"
        : (workspace?.trip.title ?? "旅行协作空间");
  const pageSubtitle = workspace
    ? `${workspace.trip.origin}出发 · ${dateTime(workspace.trip.startAt)} — ${dateTime(workspace.trip.endAt)}`
    : "使用成员会话保存旅行进度，邀请链接只用于加入。";
  const navItems =
    view === "new" || view === "join"
      ? [
          {
            id: "new",
            label: view === "join" ? "加入旅行" : "创建旅行",
            href: "/trips/new",
            icon: <IconPlus size={16} />,
            active: true,
            stepIndex: 1,
          },
        ]
      : [
          {
            id: "collaborate",
            label: "整理共识",
            href: `${root}/collaborate`,
            icon: <IconUsers size={16} />,
            active: view === "collaborate",
            stepIndex: 1,
          },
          {
            id: "plans",
            label: "比较方案",
            href: `${root}/plans`,
            icon: <IconLayers size={16} />,
            active: view === "plans",
            stepIndex: 2,
          },
          {
            id: "plan",
            label: "共享行程",
            href: `${root}/plan`,
            icon: <IconCalendar size={16} />,
            active: view === "plan",
            stepIndex: 3,
          },
        ];

  return (
    <AppShell
      modeBadge="成员空间 · 报价以数据来源为准"
      title={pageTitle}
      subtitle={pageSubtitle}
      navItems={navItems}
      secondaryItems={
        view !== "new" && view !== "join"
          ? [
              {
                id: "map",
                label: "地点与天气",
                href: `${root}/map`,
                icon: <IconMapPin size={16} />,
              },
              {
                id: "materials",
                label: "群聊与截图",
                href: `${root}/materials`,
                icon: <IconFileText size={16} />,
              },
              {
                id: "live",
                label: "行中变化与通知",
                href: `${root}/live`,
                icon: <IconZap size={16} />,
                active: view === "live",
              },
            ]
          : undefined
      }
      sidebarFooter={
        member ? (
          <>
            <div className="identity-bar-meta">
              <strong>
                当前成员：{member.name} · {organizer ? "发起人" : "普通成员"}
              </strong>
              <p className="muted">成员会话已连接，刷新保留当前身份。</p>
            </div>
            <div className="identity-bar-actions">
              <button disabled={busy} onClick={() => void load()}>
                <IconRefresh size={14} />
                同步最新状态
              </button>
              <button disabled={busy} onClick={() => void logout()}>
                <IconLogOut size={14} />
                退出成员身份
              </button>
            </div>
          </>
        ) : (
          <div className="identity-bar-meta">
            <p className="muted">通过邀请链接加入后将绑定个人成员会话。</p>
          </div>
        )
      }
      headerActions={
        <>
          <Link className="button" href="/trips/new">
            <IconPlus size={15} />
            新建旅行
          </Link>
          {final && (view === "plan" || view === "live") && (
            <button onClick={() => setMine(!mine)}>
              {mine ? "查看共享行程" : "只看我的行程"}
            </button>
          )}
        </>
      }
      footerText="周末共创 · 成员空间"
      footerNote="报价按来源标注，发布行程不会产生真实订单。"
    >
        {error && (
          <section className="feedback error" role="alert">
            <h2>
              {error.code === "VERSION_CONFLICT"
                ? "方案已被更新"
                : error.status === 401
                  ? "成员身份已失效"
                  : error.status === 403
                    ? "无权进行此操作"
                    : error.status === 410
                      ? "邀请已失效"
                      : "操作未完成"}
            </h2>
            <p>{error.message}</p>
            <div className="actions">
              <button
                disabled={busy}
                onClick={() => {
                  setSelected(null);
                  void load();
                }}
              >
                加载最新状态
              </button>
              {error.code === "UNRESOLVED_HARD_CONSTRAINT" && (
                <Link className="button" href={`${root}/collaborate`}>
                  返回共识板
                </Link>
              )}
              {error.code === "PLAN_NOT_SELECTED" && (
                <Link className="button" href={`${root}/plans`}>
                  前往方案页
                </Link>
              )}
              <button onClick={() => setError(null)}>关闭提示，保留输入</button>
              <Link className="button" href="/">
                返回首页
              </Link>
            </div>
            <p className="hint">
              不会自动重提发布请求。身份失效时，请打开发起人提供的邀请链接。
            </p>
          </section>
        )}
        {notice && (
          <p role="status" className="feedback">
            {notice}
          </p>
        )}
        {view === "new" ? (
          <div className="bento-grid-12">
            <form className="panel span-7" onSubmit={create}>
              <div className="section-title">
                <h2 className="inline-icon-heading">
                  <IconCompass size={18} />
                  创建旅行
                </h2>
                <span>真实协作空间</span>
              </div>
              <div className="form-grid">
                <label className="full">
                  旅行名称
                  <input
                    name="title"
                    required
                    maxLength={80}
                    placeholder="朋友周末游"
                  />
                </label>
                <label>
                  出发地
                  <input name="origin" required defaultValue="北京" />
                </label>
                <label>
                  目的地偏好
                  <input name="destination" placeholder="不确定也可以" />
                </label>
                <label>
                  出发时间（北京时间）
                  <input type="datetime-local" name="start" required />
                </label>
                <label>
                  返程上限（北京时间）
                  <input type="datetime-local" name="end" required />
                </label>
                <label>
                  人数
                  <input
                    type="number"
                    name="count"
                    min={1}
                    max={50}
                    defaultValue={5}
                    required
                  />
                </label>
                <label>
                  你的昵称
                  <input name="name" maxLength={20} required />
                </label>
                <label>
                  个人预算（元，仅本人可见）
                  <input name="budget" type="number" min={0} step="0.01" />
                </label>
                <label>
                  共同偏好
                  <input name="preferences" placeholder="看海、拍照" />
                </label>
                <label className="full">
                  本人不可妥协的要求
                  <input
                    name="constraint"
                    placeholder="例如：周日20点前必须到家"
                  />
                </label>
              </div>
              <div className="actions">
                <button className="primary" disabled={busy}>
                  {busy ? "正在创建…" : "创建旅行并进入共识板"}
                </button>
              </div>
            </form>
            <aside className="panel story span-5">
              <div className="story-media" aria-hidden="true" />
              <div className="story-body">
                <h2>
                  把群聊期待，
                  <br />
                  整理成一起出发的路线。
                </h2>
                <p>
                  先保留每个人的时间和预算底线，再邀请同伴加入确认各自想法。
                </p>
                <ul>
                  <li>个人预算与硬约束仅本人可修改</li>
                  <li>支持共同行程与不同返程时间分支</li>
                  <li>真实报价来源标注，不自动产生预订</li>
                </ul>
                <div className="big-symbol">山 海 同 行</div>
              </div>
            </aside>
          </div>
        ) : loading ? (
          <section className="panel loading" role="status">
            正在核对成员身份与最新状态…
          </section>
        ) : view === "join" ? (
          preview && (
            <form className="panel narrow" onSubmit={join}>
              <h2>{preview.title}</h2>
              <p>
                {dateTime(preview.startAt)} — {dateTime(preview.endAt)}
              </p>
              <p>发起人：{preview.organizerName}</p>
              <label>
                你的昵称
                <input
                  name="name"
                  minLength={1}
                  maxLength={20}
                  required
                  autoComplete="nickname"
                />
              </label>
              <p className="hint">
                加入前不展示成员预算、约束和候选方案。已有有效身份会直接进入共识板。
              </p>
              <button className="primary" disabled={busy}>
                {busy ? "正在加入…" : "加入旅行"}
              </button>
            </form>
          )
        ) : !member ? (
          <section className="panel">
            <h2>使用邀请链接加入</h2>
            <p>
              请向发起人获取这次旅行的邀请链接。这里不会自动创建或模拟成员身份。
            </p>
          </section>
        ) : (
          <>
            {workspace && (
              <section className="bento-summary-bar">
                <div>
                  <strong>
                    {workspace.sharedState.currentVersion
                      ? `当前发布版本 v${workspace.sharedState.currentVersion}`
                      : "尚未发布"}
                  </strong>
                  <p className="hint" style={{ padding: 0, margin: "0.2rem 0 0" }}>
                    {workspace.sharedState.publishedByMemberId
                      ? `发布人：${name(workspace.sharedState.publishedByMemberId)}`
                      : "待发起人发布方案"}
                    {workspace.sharedState.publishedAt
                      ? ` · ${dateTime(workspace.sharedState.publishedAt)}`
                      : ""}
                    {" · "}最后更新：{dateTime(workspace.sharedState.lastUpdatedAt)}
                  </p>
                </div>
                <div className="metric-chips">
                  <div className="metric-chip">
                    <IconUsers size={15} />
                    <strong>{workspace.members.length}</strong>
                    <span>成员</span>
                  </div>
                  <div className="metric-chip">
                    <IconShield size={15} />
                    <strong>
                      {workspace.sharedState.unresolvedBlockingConflictIds.length}
                    </strong>
                    <span>未解阻塞冲突</span>
                  </div>
                </div>
                {organizer && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        let invitation = await api<OrganizerInviteLink>(
                          `${prefix}/invitation`,
                        );
                        if (
                          invitation.status !== "active" ||
                          !invitation.invitePath
                        ) {
                          invitation = await api<OrganizerInviteLink>(
                            `${prefix}/invitation`,
                            { method: "POST" },
                          );
                        }
                        const absoluteInvite = `${location.origin}${invitation.invitePath}`;
                        setInviteUrl(absoluteInvite);
                        const copied = await copyText(absoluteInvite);
                        setNotice(
                          copied
                            ? "邀请链接已复制。"
                            : "邀请链接已生成，当前浏览器不支持自动复制，请在下方输入框中手动复制。",
                        );
                      })
                    }
                  >
                    <IconCopy size={15} />
                    获取并复制邀请链接
                  </button>
                )}
                {inviteUrl && (
                  <label className="full">
                    完整邀请链接
                    <input
                      readOnly
                      value={inviteUrl}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                  </label>
                )}
              </section>
            )}
            {workspace && view === "collaborate" && (
              <div className="bento-grid-12">
                <section className="panel span-5">
                  <div className="section-title">
                    <h2 className="inline-icon-heading">
                      <IconCheck size={18} />
                      我们的共识
                    </h2>
                    <span>{workspace.members.length} 位同行伙伴</span>
                  </div>
                  <div className="avatars" style={{ marginBottom: "1rem" }}>
                    {workspace.members.map((m) => (
                      <span
                        key={m.id}
                        title={m.name}
                        className={
                          m.id === member.memberId ? "avatar current" : "avatar"
                        }
                      >
                        {m.name.slice(-1)}
                      </span>
                    ))}
                  </div>
                  {workspace.consensus.agreed.length ? (
                    <ul className="check-list">
                      {workspace.consensus.agreed.map((v) => (
                        <li key={v}>{v}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">还没有达成共识。</p>
                  )}
                  <h3>待澄清</h3>
                  {workspace.consensus.unknowns.length ? (
                    workspace.consensus.unknowns.map((v) => (
                      <p key={v.id}>{v.question}</p>
                    ))
                  ) : (
                    <p className="muted">暂无待澄清事项。</p>
                  )}
                  <div className="actions">
                    <Link className="button" href={`${root}/map`}>
                      搜索地点与选择行程草稿
                    </Link>
                    <Link className="button" href={`${root}/materials`}>
                      导入群聊与截图
                    </Link>
                  </div>
                  <p className="hint">
                    提取结果需要成员逐条确认后写入此共识板。
                  </p>
                </section>
                <section className="panel span-7">
                  <div className="section-title">
                    <h2 className="inline-icon-heading">
                      <IconShield size={18} />
                      冲突与确认
                    </h2>
                    <span>{workspace.consensus.conflicts.length} 项待协调</span>
                  </div>
                  {!workspace.consensus.conflicts.length && (
                    <p className="muted">暂无冲突。</p>
                  )}
                  {workspace.consensus.conflicts.map((c) => (
                    <article className={`conflict ${c.severity}`} key={c.id}>
                      <div className="section-title">
                        <h3>{c.title}</h3>
                        <span className="pill">{c.resolutionStatus}</span>
                      </div>
                      <p>{c.description}</p>
                      <p className="muted">
                        已确认：{names(c.confirmedByMemberIds) || "暂无"}
                        ；已拒绝：{names(c.declinedByMemberIds) || "暂无"}
                      </p>
                      {c.memberIds.includes(member.memberId) && (
                        <div className="actions">
                          {(["accept", "decline"] as const).map((decision) => (
                            <button
                              key={decision}
                              disabled={busy}
                              onClick={() =>
                                void act(async () => {
                                  await api(
                                    `${prefix}/conflicts/${c.id}/confirm`,
                                    {
                                      method: "POST",
                                      body: JSON.stringify({
                                        memberId: member.memberId,
                                        decision,
                                      }),
                                    },
                                  );
                                  await load();
                                })
                              }
                            >
                              {decision === "accept"
                                ? "我接受这个安排"
                                : "我暂不接受"}
                            </button>
                          ))}
                        </div>
                      )}
                    </article>
                  ))}
                </section>
                <section className="panel span-7">
                  <h2>补充我的约束</h2>
                  <p className="hint">
                    新成员加入后默认没有自己的约束。可在这里直接添加；保存后只归属当前成员，并立即重新计算共识与冲突。
                  </p>
                  <form onSubmit={(event) => void addOwnConstraint(event)}>
                    <label>
                      我的要求
                      <textarea
                        value={newConstraint}
                        disabled={busy}
                        maxLength={1000}
                        required
                        placeholder="例如：周日20:00前必须到家"
                        onChange={(event) =>
                          setNewConstraint(event.target.value)
                        }
                      />
                    </label>
                    <label className="field-spacer">
                      约束强度
                      <select
                        value={newConstraintHardness}
                        disabled={busy}
                        onChange={(event) =>
                          setNewConstraintHardness(
                            event.target.value as ConstraintHardness,
                          )
                        }
                      >
                        <option value="hard">硬约束</option>
                        <option value="soft">偏好</option>
                        <option value="unknown">待澄清</option>
                      </select>
                    </label>
                    <div className="actions">
                      <button
                        className="primary"
                        disabled={busy || !newConstraint.trim()}
                      >
                        {busy ? "正在保存…" : "添加本人约束"}
                      </button>
                    </div>
                  </form>
                </section>
                <section className="panel span-5">
                  <h2 className="inline-icon-heading">
                    <IconWallet size={18} />
                    我的预算上限
                  </h2>
                  <p className="hint">
                    仅本人可修改，其他成员和发起人不可见也不可代改。若最终行程因超出预算无法发布，可在这里调整后重新生成预览。
                    {myBudgetCents === undefined
                      ? ""
                      : myBudgetCents === null
                        ? " 当前：未设置上限"
                        : ` 当前：${money(myBudgetCents)}`}
                  </p>
                  <form onSubmit={(event) => void updateOwnBudget(event)}>
                    <label>
                      预算上限（元，留空表示不设上限）
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={budgetDraft}
                        disabled={busy}
                        onChange={(event) => setBudgetDraft(event.target.value)}
                      />
                    </label>
                    <div className="actions">
                      <button className="primary" disabled={busy}>
                        {busy ? "正在保存…" : "保存我的预算"}
                      </button>
                    </div>
                  </form>
                </section>
                <section className="panel span-12">
                  <div className="section-title">
                    <h2 className="inline-icon-heading">
                      <IconSparkles size={18} />
                      成员需求与来源
                    </h2>
                    <span>{workspace.signals.length} 条记录</span>
                  </div>
                  {!workspace.signals.length && (
                    <p>暂未录入需求，可先从材料导入页核对提取结果。</p>
                  )}
                  <div className="signal-grid">
                    {workspace.signals.map((s) => (
                      <article className="signal" key={s.id}>
                        <div className="section-title">
                          <strong>{name(s.memberId)}</strong>
                          <span className="pill">
                            {s.hardness === "hard" ? "硬约束" : "偏好"} · {s.status}
                          </span>
                        </div>
                        <p>{s.content}</p>
                        <details>
                          <summary>查看来源</summary>
                          <blockquote>
                            {s.source.quote ?? s.source.label}
                          </blockquote>
                        </details>
                        {s.memberId === member.memberId && (
                          <div className="actions">
                            <button
                              disabled={busy}
                              onClick={() => void updateSignal(s, "confirm")}
                            >
                              确认
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => {
                                setEditing(s);
                                setDraft(s.content);
                                setEditingHardness(s.hardness);
                              }}
                            >
                              修改
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => void updateSignal(s, "reject")}
                            >
                              理解有误
                            </button>
                          </div>
                        )}
                        {s.memberId !== member.memberId && (
                          <p className="hint">
                            该约束属于 {name(s.memberId)}
                            ，只能由本人登录后修改；其他成员和发起人都不能代改。
                          </p>
                        )}
                        {editing?.id === s.id && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void updateSignal(s, "edit");
                            }}
                          >
                            <label>
                              纠正内容
                              <textarea
                                value={draft}
                                onChange={(e) => setDraft(e.target.value)}
                                required
                                maxLength={1000}
                              />
                            </label>
                            <label className="field-spacer">
                              约束强度
                              <select
                                value={editingHardness}
                                disabled={busy}
                                onChange={(event) =>
                                  setEditingHardness(
                                    event.target
                                      .value as ConstraintHardness,
                                  )
                                }
                              >
                                <option value="hard">硬约束</option>
                                <option value="soft">偏好</option>
                                <option value="unknown">待澄清</option>
                              </select>
                            </label>
                            <div className="actions">
                              <button className="primary" disabled={busy || !draft.trim()}>
                                保存修改
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setEditing(null)}
                              >
                                取消
                              </button>
                            </div>
                          </form>
                        )}
                      </article>
                    ))}
                  </div>
                </section>
              </div>
            )}
            {view === "plans" && plans && (
              <>
                {organizer && (
                  <section className="panel">
                    <h2>AI 生成候选方案</h2>
                    <p>
                      根据已确认需求和工具结果生成三种取舍。完成后保存到候选列表，不自动发布。
                    </p>
                    <button
                      disabled={busy}
                      onClick={() =>
                        void act(async () => {
                          clearPreviewDraft(tripId);
                          setSelected(null);
                          setFinalPreview(null);
                          const response = await api<{
                            warnings: string[];
                            savedToCandidates: boolean;
                            execution: {
                              providerMode: string;
                              usedFallback: boolean;
                            };
                            toolObservations: { toolName: string }[];
                          }>(`${prefix}/ai/plans/generate`, {
                            method: "POST",
                            timeoutMs: LONG_REQUEST_TIMEOUT_MS.plans,
                          });
                          setGenerationNotes([
                            `生成模式：${response.execution.providerMode}${response.execution.usedFallback ? " · 已降级" : ""}`,
                            `工具查询记录：${response.toolObservations.length} 条`,
                            ...response.toolObservations.map(
                              (o) =>
                                `已查询：${({ search_transport: "交通方案", search_hotels: "住宿方案", get_weather: "天气参考", check_attraction: "景点开放信息", quote_ride: "用车估算", quote_transport: "交通报价参考" } as Record<string, string>)[o.toolName] ?? "旅行参考信息"}`,
                            ),
                            ...response.warnings,
                          ]);
                          await load();
                          setNotice(
                            response.savedToCandidates
                              ? "三套候选方案已保存，请逐项核对来源和取舍。"
                              : "结果未保存，请刷新或重试。",
                          );
                        })
                      }
                    >
                      {busy
                        ? "正在理解需求与查询工具，请稍候…"
                        : "生成三套方案"}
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
                        <div className="plan-card-head">
                          <span className="plan-tier">
                            {p.type === "safe"
                              ? `候选方案 · ${p.title} · 推荐共识`
                              : `候选方案 · ${p.title}`}
                          </span>
                          <h2>{p.destination}</h2>
                          <p className="price">
                            {money(p.estimatedTotalCostCents)}
                            <small>团队预计总费用</small>
                          </p>
                          <p className="plan-meta">
                            报价来源：{p.dataConfidence} · {p.durationText}
                          </p>
                        </div>
                        <div className="plan-card-body">
                          <p className="muted">{p.summary}</p>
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
                            <summary>风险与未知项</summary>
                            {[...p.risks, ...p.unknowns].map((v) => (
                              <p key={v}>{v}</p>
                            ))}
                          </details>
                          <button
                            className="primary"
                            disabled={
                              busy ||
                              !organizer ||
                              p.hardConstraintStatus === "failed"
                            }
                            onClick={() =>
                              void act(async () => {
                                const version =
                                  workspace!.sharedState.currentVersion;
                                const selectedPlaces =
                                  parseSelectedPlacesDraft(tripId);
                                const r = await api<FinalPreviewData>(
                                  `${prefix}/plans/${p.id}/finalize`,
                                  {
                                    method: "POST",
                                    body: JSON.stringify({
                                      baseVersion: version,
                                      selectedPlaces,
                                    }),
                                  },
                                );
                                const nextSelected = { id: p.id, version };
                                setFinalPreview(r);
                                setPreviewDirty(false);
                                setSelected(nextSelected);
                                savePreviewDraft(tripId, nextSelected, r);
                              })
                            }
                          >
                            生成最终行程预览
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
                {!plans.plans.length && (
                  <section className="panel">
                    <h2>暂无已保存的候选方案</h2>
                    <p>当前还没有可发布的方案，请等待方案准备完成后刷新。</p>
                  </section>
                )}
              </>
            )}
            {selected && (
              <section className="panel">
                <h2>核对最终行程，再确认发布</h2>
                {finalPreview && (
                  <>
                    <p className="hint">{finalPreview.previewNotice}</p>
                    <p>
                      预计总费用：
                      {money(finalPreview.confirmationSummary.teamTotalCents)} ·
                      本人费用：
                      {money(
                        finalPreview.confirmationSummary
                          .viewerMemberCostCents ?? 0,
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
                    {finalPreview.confirmationSummary.blockingReasons.map(
                      (v) => (
                        <p role="alert" key={v}>
                          {readable(v)}
                        </p>
                      ),
                    )}
                    {!finalPreview.publishable && (
                      <>
                        <Link className="button" href={`${root}/collaborate`}>
                          返回共识板处理阻塞项
                        </Link>
                        {finalPreview.confirmationSummary.blockingReasons.some(
                          (v) => v.includes("预算"),
                        ) && (
                          <p className="hint">
                            存在超预算成员：请相关成员在共识板“我的预算上限”中确认或调整预算，然后重新生成最终行程预览。
                          </p>
                        )}
                      </>
                    )}
                    <details>
                      <summary>核对风险、任务和价格来源</summary>
                      {finalPreview.finalPlan.risks.map((r) => (
                        <p key={r.id}>
                          {r.title}：{r.description}
                        </p>
                      ))}
                      {finalPreview.finalPlan.tasks.map((t) => (
                        <p key={t.id}>
                          {t.title} · {name(t.ownerMemberId)} ·{" "}
                          {dateTime(t.dueAt)}
                        </p>
                      ))}
                      {finalPreview.confirmationSummary.itemsRequiringOfficialRecheck.map(
                        (i) => (
                          <p key={i.costItemId}>
                            {i.title}：{i.recheckReason}
                          </p>
                        ),
                      )}
                    </details>
                    <p>{finalPreview.confirmationSummary.noAutoChargeNotice}</p>
                    <FinalDraftEditor
                      key={finalPreview.finalizationId}
                      preview={finalPreview}
                      workspace={workspace!}
                      baseVersion={selected.version}
                      onDirty={() => setPreviewDirty(true)}
                      onSaved={(value) => {
                        setFinalPreview(value);
                        setPreviewDirty(false);
                        savePreviewDraft(tripId, selected, value);
                      }}
                    />
                    {previewDirty && (
                      <p role="status">
                        有未保存的行程修改，请先保存并重新校验。
                      </p>
                    )}
                  </>
                )}

                <p>
                  基于版本 v{selected.version}。仅发布行程，不购票、支付或派车。
                </p>
                <div className="actions">
                  <button
                    disabled={busy}
                    onClick={() => {
                      clearPreviewDraft(tripId);
                      setSelected(null);
                      setFinalPreview(null);
                      setPreviewDirty(false);
                    }}
                  >
                    取消
                  </button>
                  <button
                    className="primary"
                    disabled={
                      busy ||
                      previewDirty ||
                      !finalPreview?.publishable ||
                      error?.code === "VERSION_CONFLICT"
                    }
                    onClick={() => void publish()}
                  >
                    确认发布
                  </button>
                </div>
              </section>
            )}
            {final && (view === "plan" || view === "live") && (
              <>
                <div className="final-overview panel">
                  <div>
                    <span className="version-tag">当前版本 · v{final.version}</span>
                    <h2>{final.title}</h2>
                    <p>北京时间 · 共同行程与个人分支</p>
                  </div>
                  <div>
                    <p className="price">
                      {money(final.totals.teamTotalCents)}
                      <small>团队预计费用 · 各费用来源见明细</small>
                    </p>
                  </div>
                  <div className="actions">
                    <button onClick={() => setMine(!mine)}>
                      {mine ? "查看共享行程" : "只看我的行程"}
                    </button>
                    <Link className="button" href={`${root}/live`}>
                      行中变化与我的通知
                    </Link>
                  </div>
                </div>
                <div className="bento-grid-12">
                  <section className="panel span-8">
                    <div className="section-title">
                      <h2 className="inline-icon-heading">
                        <IconClock size={18} />
                        {mine ? `${member.name}的行程` : "共享时间轴"}
                      </h2>
                      <span>共同主线与个人分支</span>
                    </div>
                    <div className="timeline">
                      {[
                        ...final.sharedSegments.map((s) => ({
                          ...s,
                          detail: s.location,
                          branch: false,
                        })),
                        ...final.branches.map((s) => ({ ...s, branch: true })),
                      ]
                        .filter(
                          (s) =>
                            !mine || s.participantIds.includes(member.memberId),
                        )
                        .sort((a, b) => a.startAt.localeCompare(b.startAt))
                        .map((s) => (
                          <article
                            className={
                              s.branch
                                ? "timeline-item branch-item"
                                : "timeline-item"
                            }
                            key={s.id}
                          >
                            <time>
                              {dateTime(s.startAt)} — {dateTime(s.endAt)}
                            </time>
                            <h3>{s.title}</h3>
                            <p>
                              {s.detail} · {names(s.participantIds)}
                            </p>
                          </article>
                        ))}
                    </div>
                  </section>
                  <aside className="panel span-4">
                    <h2 className="inline-icon-heading">
                      <IconWallet size={18} />
                      任务、风险与分摊
                    </h2>
                    <h3>成员预计费用</h3>
                    {final.totals.memberTotals
                      .filter((c) => !mine || c.memberId === member.memberId)
                      .map((c) => (
                        <div className="cost-row" key={c.memberId}>
                          <span>{name(c.memberId)}</span>
                          <strong>{money(c.costCents)}</strong>
                        </div>
                      ))}
                    <h3>待办任务</h3>
                    {final.tasks.map((t) => (
                      <p key={t.id}>
                        {t.title} · {name(t.ownerMemberId)} · {dateTime(t.dueAt)}
                      </p>
                    ))}
                    <h3>风险提醒</h3>
                    {final.risks.map((r) => (
                      <p key={r.id}>
                        {r.title}：{r.description}
                      </p>
                    ))}
                  </aside>
                </div>
                <section className="panel">
                  <h2>费用明细</h2>
                  {final.costItems
                    .filter(
                      (c) =>
                        !mine || c.participantIds.includes(member.memberId),
                    )
                    .map((c) => (
                      <div className="cost-row" key={c.id}>
                        <span>
                          {c.title} · {c.source} · {names(c.participantIds)}
                          {c.quotedAt && (
                            <> · 数据时间 {dateTime(c.quotedAt)}</>
                          )}
                          {c.provenance?.requiresUserRecheck && (
                            <small>
                              {" "}
                              ·{" "}
                              {c.provenance.recheckReason ?? "请到官方渠道复核"}
                            </small>
                          )}
                        </span>
                        <strong>{money(c.amountCents)}</strong>
                      </div>
                    ))}
                </section>
                {view === "plan" && workspace && (
                  <CostLedger
                    tripId={tripId}
                    member={member}
                    workspace={workspace}
                    mine={mine}
                  />
                )}
                <section className="panel">
                  <h2>核价与预订入口</h2>
                  <p className="hint">
                    以下为官方入口，需自行查询日期、班次和库存。行程估算未核验为实时价格；本站不会自动生成已支付订单。
                  </p>
                  <div className="actions">
                    <a
                      className="button"
                      href="https://www.12306.cn/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      铁路 12306 官方网站
                    </a>
                    <a
                      className="button"
                      href="https://map.baidu.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      百度地图核对路线
                    </a>
                  </div>
                </section>
                <Link className="button" href={`${root}/live`}>
                  行中变化与我的通知
                </Link>
                {view === "live" && workspace && (
                  <LiveChanges
                    tripId={tripId}
                    member={member}
                    workspace={workspace}
                    plan={final}
                    onPublished={load}
                  />
                )}
                <section className="panel">
                  <h2>版本记录 · 只读</h2>
                  {versions.map((v) => (
                    <article key={v.id} className="task">
                      <h3>
                        v{v.version}
                        {v.version === final.version
                          ? " · 当前版本"
                          : " · 历史版本"}
                      </h3>
                      <p>
                        发布人：{name(v.publishedByMemberId)} ·{" "}
                        {dateTime(v.publishedAt)}
                      </p>
                      <p className="muted">方案标识：{v.planId}</p>
                    </article>
                  ))}
                  <p className="hint">
                    当前仅支持查看发布记录，历史内容对比和回滚暂不可用。
                  </p>
                </section>
              </>
            )}
          </>
        )}
      </AppShell>
  );
}
