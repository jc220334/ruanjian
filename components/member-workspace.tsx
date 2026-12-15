"use client";

import Link from "next/link";
import Image from "next/image";
import { AppShell } from "@/components/app-shell";
import {
  JournalBranchTimeline,
  JourneyComposerPreview,
  PostcardHeroBanner,
  PRESET_CONSTRAINTS,
  PRESET_PREFERENCES,
  PrivacyBudgetSlider,
  ProgressRingPill,
  RouteBoardingTicket,
  TravelerAvatarStepper,
} from "@/components/journal/TravelWidgets";
import { EditorialMap } from "@/components/map/EditorialMap";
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
  IconEdit,
  IconFileText,
  IconLayers,
  IconLogOut,
  IconMapPin,
  IconPlus,
  IconRefresh,
  IconRoute,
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
  PlanVoteStance,
  PlanVoteSummary,
  FinalTripPlan,
  MemberSignal,
  OrganizerInviteLink,
  ConstraintHardness,
  CostLedgerResponse,
} from "@/types/trip";

type View = "new" | "join" | "collaborate" | "plans" | "plan" | "live";

type DestinationRecommendation = {
  city: string;
  region: string;
  theme: string;
  whyFit: string;
  estimatedTotalPerPersonCents: number;
  estimatedTransportPerPersonCents: number;
  suggestedTransport: string;
  highlights: string[];
  tradeoffs: string[];
  distanceKm: number | null;
  withinBudget: boolean | null;
  dataConfidence: "estimated";
  distanceSource: "straight_line_baidu_geocode" | null;
};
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
const recoveryKey = (id: string) => `weekend:recovery:${id}`;
const previewDraftKey = (id: string) => `weekend:final-preview:${id}`;

const VOTE_STANCE_LABELS: Record<PlanVoteStance, string> = {
  love: "很想体验",
  acceptable: "可以接受",
  reluctant: "勉强接受",
  reject: "无法接受",
};

const SIGNAL_STATUS_LABELS: Record<MemberSignal["status"], string> = {
  pending: "待本人确认",
  confirmed: "已确认",
  rejected: "已否定",
};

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
      .map((item) => {
        const optionalText = (value: unknown, maxLength: number) =>
          typeof value === "string" && value.trim()
            ? value.trim().slice(0, maxLength)
            : undefined;
        const id = optionalText(item.id, 120);
        const city = optionalText(item.city, 40);
        const category = optionalText(item.category, 120);
        const openingHours = optionalText(item.openingHours, 300);
        const ticketPriceCents =
          typeof item.ticketPriceCents === "number" &&
          Number.isFinite(item.ticketPriceCents) &&
          item.ticketPriceCents >= 0
            ? Math.min(100_000_000, Math.round(item.ticketPriceCents))
            : undefined;
        return {
          ...(id ? { id } : {}),
          name: String(item.name).trim().slice(0, 120),
          address: String(item.address ?? "")
            .trim()
            .slice(0, 300),
          ...(city ? { city } : {}),
          ...(category ? { category } : {}),
          latitude: Number(item.latitude),
          longitude: Number(item.longitude),
          ...(openingHours ? { openingHours } : {}),
          ...(ticketPriceCents !== undefined ? { ticketPriceCents } : {}),
        };
      });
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
  const searchParams = useSearchParams();
  const inviteToken = searchParams.get("invite") ?? "";
  const templateParam = searchParams.get("template") ?? "";
  const destinationParam = searchParams.get("destination") ?? "";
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
  const [originDraft, setOriginDraft] = useState("北京");
  const [destinationDraft, setDestinationDraft] = useState(destinationParam);
  const [countDraft, setCountDraft] = useState(5);
  const [createBudgetDraft, setCreateBudgetDraft] = useState("");
  const [preferencesDraft, setPreferencesDraft] = useState("");
  const [constraintDraft, setConstraintDraft] = useState("");
  const [destinationRecommendations, setDestinationRecommendations] =
    useState<DestinationRecommendation[]>([]);
  const [destinationRecommendationSummary, setDestinationRecommendationSummary] =
    useState("");
  const [destinationRecommendationError, setDestinationRecommendationError] =
    useState("");
  const [invalidRecommendationFields, setInvalidRecommendationFields] =
    useState<string[]>([]);
  const [destinationRecommendationBusy, setDestinationRecommendationBusy] =
    useState(false);
  const destinationInputRef = useRef<HTMLInputElement | null>(null);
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
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [memberActionConfirm, setMemberActionConfirm] = useState<{
    type: "remove" | "transfer" | "leave";
    memberId: string;
    memberName: string;
  } | null>(null);
  const [rejectPlanId, setRejectPlanId] = useState<string | null>(null);
  const [rejectReasonDraft, setRejectReasonDraft] = useState("");
  const [syncStatus, setSyncStatus] = useState<
    "connecting" | "connected" | "polling" | "offline"
  >("polling");
  const generation = useRef(0);
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  const load = useCallback(async (showLoading = true) => {
    const sequence = ++generation.current;
    if (showLoading) setLoading(true);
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
      try {
        const savedRecovery = sessionStorage.getItem(recoveryKey(tripId)) ?? "";
        if (savedRecovery) {
          setRecoveryCode(savedRecovery);
        }
      } catch {
        // ignore storage read error
      }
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
  useEffect(() => {
    if (!member || view === "new" || view === "join") return;

    let disposed = false;
    let source: EventSource | null = null;
    let pollingTimer: ReturnType<typeof setInterval> | undefined;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let receivedRevision = false;

    const refresh = () => {
      if (
        disposed ||
        busyRef.current ||
        document.visibilityState === "hidden"
      ) {
        return;
      }
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        if (disposed || busyRef.current) return;
        void load(false);
      }, 250);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const onFocus = () => refresh();
    const startPollingFallback = () => {
      if (!pollingTimer) {
        pollingTimer = setInterval(refresh, 30_000);
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);

    if (workspace?.trip.isDemo || typeof EventSource === "undefined") {
      queueMicrotask(() => {
        if (!disposed) setSyncStatus("polling");
      });
      startPollingFallback();
    } else {
      queueMicrotask(() => {
        if (!disposed) setSyncStatus("connecting");
      });
      source = new EventSource(
        `${prefix}/events?tripId=${encodeURIComponent(tripId)}`,
      );
      source.addEventListener("shared-state", () => {
        if (disposed) return;
        if (pollingTimer) {
          clearInterval(pollingTimer);
          pollingTimer = undefined;
        }
        setSyncStatus("connected");
        if (receivedRevision) {
          setNotice("其他成员已更新共享状态，页面已自动同步。");
          refresh();
        }
        receivedRevision = true;
      });
      source.addEventListener("sync-error", () => {
        if (!disposed) setSyncStatus("offline");
        startPollingFallback();
      });
      source.onerror = () => {
        if (!disposed) setSyncStatus("offline");
        startPollingFallback();
      };
    }

    return () => {
      disposed = true;
      source?.close();
      if (pollingTimer) clearInterval(pollingTimer);
      if (refreshTimer) clearTimeout(refreshTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [load, member, prefix, tripId, view, workspace?.trip.isDemo]);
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
  const pendingOwnSignals =
    member && workspace
      ? workspace.signals.filter(
          (s) => s.memberId === member.memberId && s.status === "pending",
        )
      : [];
  const pendingOwnConflicts =
    member && workspace
      ? workspace.consensus.conflicts.filter(
          (c) =>
            c.memberIds.includes(member.memberId) &&
            !c.confirmedByMemberIds.includes(member.memberId) &&
            !c.declinedByMemberIds.includes(member.memberId),
        )
      : [];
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
        recoveryCode?: string;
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
            ...(String(f.get("age") ?? "").trim()
              ? { age: Number(f.get("age")) }
              : {}),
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
      if (result.recoveryCode) {
        sessionStorage.setItem(
          recoveryKey(result.tripId),
          result.recoveryCode,
        );
      }
      router.push(result.nextPage);
    });
  }
  async function recommendDestination(form: HTMLFormElement | null) {
    if (!form || destinationRecommendationBusy) return;
    const values = new FormData(form);
    const origin = String(values.get("origin") ?? "").trim();
    const start = String(values.get("start") ?? "");
    const end = String(values.get("end") ?? "");
    const members = Number(values.get("count") ?? 0);
    const budget = Number(values.get("budget") ?? 0);
    if (!origin || !start || !end || members < 1) {
      const missing = [
        ...(!origin ? ["origin"] : []),
        ...(!start ? ["start"] : []),
        ...(!end ? ["end"] : []),
        ...(members < 1 ? ["count"] : []),
      ];
      setInvalidRecommendationFields(missing);
      setDestinationRecommendationError(
        "还不能推荐城市：请先补全出发地、出发时间、返程时间和人数。",
      );
      requestAnimationFrame(() => {
        const field = form.querySelector<HTMLInputElement>(
          `[name="${missing[0]}"]`,
        );
        field?.scrollIntoView({ behavior: "smooth", block: "center" });
        field?.focus();
      });
      return;
    }
    setInvalidRecommendationFields([]);
    setDestinationRecommendationBusy(true);
    setDestinationRecommendationError("");
    setDestinationRecommendationSummary("");
    try {
      const result = await request<{
        summary: string;
        destinations: DestinationRecommendation[];
      }>("/api/destination-recommendations", "", {
        method: "POST",
        timeoutMs: LONG_REQUEST_TIMEOUT_MS.plans,
        body: JSON.stringify({
          origin,
          startAt: `${start}:00+08:00`,
          endAt: `${end}:00+08:00`,
          expectedMemberCount: members,
          ...(budget > 0
            ? { perPersonBudgetCents: Math.round(budget * 100) }
            : {}),
          preferences: String(values.get("preferences") ?? "")
            .split(/[、,，;；\s]+/)
            .map((item) => item.trim())
            .filter(Boolean),
          hardConstraint: String(values.get("constraint") ?? "").trim(),
        }),
      });
      setDestinationRecommendations(result.destinations);
      setDestinationRecommendationSummary(result.summary);
    } catch (recommendationError) {
      setDestinationRecommendationError(
        (recommendationError as Error).message,
      );
    } finally {
      setDestinationRecommendationBusy(false);
    }
  }
  function clearRecommendationField(name: string) {
    const next = invalidRecommendationFields.filter((item) => item !== name);
    setInvalidRecommendationFields(next);
    if (next.length === 0) {
      setDestinationRecommendationError("");
    }
  }
  async function join(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await act(async () => {
      const result = await api<{ recoveryCode?: string; nextPage: string }>(
        `${prefix}/members`,
        {
          method: "POST",
          body: JSON.stringify({
            shareToken: invite,
            name: String(f.get("name")).trim(),
            ...(String(f.get("age") ?? "").trim()
              ? { age: Number(f.get("age")) }
              : {}),
          }),
        },
      );
      if (result.recoveryCode) {
        sessionStorage.setItem(recoveryKey(tripId), result.recoveryCode);
      }
      router.push(result.nextPage);
    });
  }
  async function recover(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!recoveryInput.trim()) return;
    await act(async () => {
      const result = await api<{ nextPage: string }>(
        `${prefix}/session/recover`,
        {
          method: "POST",
          body: JSON.stringify({ recoveryCode: recoveryInput.trim() }),
        },
      );
      setRecoveryInput("");
      if (view === "join") {
        router.replace(result.nextPage);
      } else {
        await load();
        setNotice("已找回原成员身份。");
      }
    });
  }
  async function rotateRecoveryCode() {
    await act(async () => {
      const result = await api<{ recoveryCode: string }>(
        `${prefix}/session/recovery-code`,
        { method: "POST" },
      );
      setRecoveryCode(result.recoveryCode);
      try {
        sessionStorage.setItem(recoveryKey(tripId), result.recoveryCode);
      } catch {
        // ignore storage quota errors
      }
      const copied = await copyText(result.recoveryCode);
      setNotice(
        copied
          ? "已生成并复制身份恢复码（旧恢复码已失效），建议发给自己微信保存。"
          : "已生成新的身份恢复码（旧恢复码已失效），请手动复制保存。",
      );
    });
  }
  async function logout() {
    await act(async () => {
      await api(`/api/session?tripId=${encodeURIComponent(tripId)}`, {
        method: "DELETE",
      });
      generation.current++;
      sessionStorage.removeItem(inviteKey(tripId));
      sessionStorage.removeItem(recoveryKey(tripId));
      clearPreviewDraft(tripId);
      setRecoveryCode("");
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
      setNotice("已退出本次旅行的身份。可使用恢复码或邀请链接重新进入。");
    });
  }
  async function confirmAllPendingSignals(pendingSignals: MemberSignal[]) {
    if (!pendingSignals.length) return;
    await act(async () => {
      for (const s of pendingSignals) {
        await api(`${prefix}/signals/${encodeURIComponent(s.id)}`, {
          method: "PATCH",
          body: JSON.stringify({ action: "confirm" }),
        });
      }
      await load();
      setNotice(`已一键确认 ${pendingSignals.length} 条个人需求。`);
    });
  }
  async function executeMemberAction() {
    if (!memberActionConfirm) return;
    const target = memberActionConfirm;
    await act(async () => {
      if (target.type === "transfer") {
        await api(
          `${prefix}/members/${encodeURIComponent(target.memberId)}/transfer`,
          { method: "POST" },
        );
        setMemberActionConfirm(null);
        await load();
        setNotice(`已将发起人权限转让给 ${target.memberName}。`);
        return;
      }
      const result = await api<{ selfLeft: boolean }>(
        `${prefix}/members/${encodeURIComponent(target.memberId)}`,
        { method: "DELETE" },
      );
      setMemberActionConfirm(null);
      if (result.selfLeft) {
        sessionStorage.removeItem(inviteKey(tripId));
        sessionStorage.removeItem(recoveryKey(tripId));
        clearPreviewDraft(tripId);
        router.push("/");
        return;
      }
      await load();
      setNotice(`已移除成员 ${target.memberName}。`);
    });
  }
  async function votePlan(
    planId: string,
    stance: PlanVoteStance,
    comment?: string,
  ) {
    await act(async () => {
      const res = await api<{ summary: PlanVoteSummary }>(
        `${prefix}/plans/${encodeURIComponent(planId)}/vote`,
        {
          method: "POST",
          body: JSON.stringify({
            stance,
            ...(comment?.trim() ? { comment: comment.trim() } : {}),
          }),
        },
      );
      setPlans((prev) =>
        prev
          ? {
              ...prev,
              votesByPlanId: {
                ...(prev.votesByPlanId ?? {}),
                [planId]: res.summary,
              },
            }
          : prev,
      );
      setRejectPlanId(null);
      setRejectReasonDraft("");
      setNotice(`已记录你的表态：${VOTE_STANCE_LABELS[stance]}。`);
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
      await load(false);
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
      await load(false);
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
      await load(false);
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
      tripId={view !== "new" && view !== "join" ? tripId : undefined}
      navItems={navItems}
      headerActionsPlacement="header"
      secondaryItemsPlacement="stage"
      secondaryItems={
        view !== "new" && view !== "join" && member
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
                id: "transport",
                label: "交通截图",
                href: `${root}/transport`,
                icon: <IconRoute size={16} />,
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
              <p className="muted">
                成员会话已连接。
                <span
                  className={`live-sync-badge ${syncStatus}`}
                  title={
                    syncStatus === "connected"
                      ? "其他成员的状态变化会自动刷新"
                      : syncStatus === "connecting"
                        ? "正在连接共享状态"
                        : syncStatus === "offline"
                          ? "实时连接中断，将在重新聚焦或轮询时刷新"
                          : "当前为定时与聚焦刷新"
                  }
                >
                  {syncStatus === "connected"
                    ? "实时同步"
                    : syncStatus === "connecting"
                      ? "正在连接"
                      : syncStatus === "offline"
                        ? "连接恢复中"
                        : "自动刷新"}
                </span>
              </p>
            </div>
            <div className="identity-bar-actions">
              <button disabled={busy} onClick={() => void load()}>
                <IconRefresh size={14} />
                同步最新状态
              </button>
              <button disabled={busy} onClick={() => void rotateRecoveryCode()}>
                <IconShield size={14} />
                身份恢复码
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
          <section className="composer-editorial-shell">
            <div className="composer-editorial-grid">
              <form className="composer-open-form" onSubmit={create}>
                <header className="composer-open-head">
                  <div className="composer-head-title-row">
                    <span className="composer-compass-badge" aria-hidden="true">
                      <IconCompass size={20} />
                    </span>
                    <div>
                      <span className="composer-kicker-stamp">真实协作空间</span>
                      <h2>出发，写下你们的周末故事</h2>
                    </div>
                  </div>
                  <p className="composer-head-lead">
                    轻填路线票面与底线，右侧点选景区实景邮票即刻切换灵感，建好后一键邀请同伴对齐方案。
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
                        defaultValue={
                          destinationParam
                            ? `一起周末去${destinationParam}`
                            : templateParam
                              ? "复刻路线 · 周末共创"
                              : ""
                        }
                        placeholder="例如：五个人周末去青岛"
                      />
                      <IconEdit size={15} className="composer-input-trailing" />
                    </span>
                  </label>

                  <RouteBoardingTicket
                    origin={originDraft}
                    originInvalid={invalidRecommendationFields.includes("origin")}
                    onOriginChange={(next) => {
                      setOriginDraft(next);
                      clearRecommendationField("origin");
                    }}
                    destination={destinationDraft}
                    onDestinationChange={(next) => setDestinationDraft(next)}
                    destinationInputRef={destinationInputRef}
                  />

                  <div className="composer-date-duo">
                    <label className="composer-underline-field">
                      <span className="composer-field-caption">
                        <IconCalendar size={12} />
                        出发时间（北京时间）
                      </span>
                      <input
                        type="datetime-local"
                        name="start"
                        required
                        className="composer-underline-input"
                        aria-invalid={invalidRecommendationFields.includes("start")}
                        onChange={() => clearRecommendationField("start")}
                      />
                    </label>

                    <label className="composer-underline-field">
                      <span className="composer-field-caption">
                        <IconCalendar size={12} />
                        返程上限（北京时间）
                      </span>
                      <input
                        type="datetime-local"
                        name="end"
                        required
                        className="composer-underline-input"
                        aria-invalid={invalidRecommendationFields.includes("end")}
                        onChange={() => clearRecommendationField("end")}
                      />
                    </label>
                  </div>
                </div>

                <div className="composer-tear-divider" aria-hidden="true" />

                <div className="composer-step-block">
                  <div className="composer-step-head">
                    <span className="composer-step-circle is-coral" aria-hidden="true">02</span>
                    <span className="composer-step-title">同行人、隐私预算与偏好</span>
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
                      count={countDraft}
                      invalid={invalidRecommendationFields.includes("count")}
                      onChange={(next) => {
                        setCountDraft(next);
                        clearRecommendationField("count");
                      }}
                    />

                    <label className="composer-underline-field">
                      <span className="composer-field-caption">你的昵称</span>
                      <input
                        name="name"
                        maxLength={20}
                        required
                        className="composer-underline-input"
                        placeholder="例如：小张"
                      />
                    </label>
                  </div>

                  <label className="composer-underline-field">
                    <span className="composer-field-caption">年龄（用于骑行判断）</span>
                    <input
                      name="age"
                      type="number"
                      min={6}
                      max={100}
                      step={1}
                      className="composer-underline-input"
                      placeholder="例如：28"
                    />
                    <small className="field-note">
                      仅用于判断骑行资格：普通自行车通常需满12周岁，共享电瓶车通常需满16周岁。其他成员只能获知年龄段，看不到具体年龄；留空时不会推荐骑行。
                    </small>
                  </label>

                  <PrivacyBudgetSlider
                    value={createBudgetDraft}
                    onChange={setCreateBudgetDraft}
                    placeholder="可留空"
                  />

                  <div className="composer-sticker-section">
                    <label className="composer-underline-field">
                      <span className="composer-field-caption">共同偏好</span>
                      <input
                        name="preferences"
                        value={preferencesDraft}
                        className="composer-underline-input"
                        onChange={(event) => setPreferencesDraft(event.target.value)}
                        placeholder="看海、拍照，或点选下方贴纸"
                      />
                    </label>
                    <div className="composer-sticker-pool" aria-label="快捷共同偏好贴纸">
                      {PRESET_PREFERENCES.map((pref, idx) => {
                        const tokens = preferencesDraft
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
                              setPreferencesDraft(nextTokens.join("、"));
                            }}
                          >
                            {isPicked ? "✓ " : "+ "}
                            {pref}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="composer-sticker-section">
                    <label className="composer-underline-field">
                      <span className="composer-field-caption">本人不可妥协的要求</span>
                      <input
                        name="constraint"
                        value={constraintDraft}
                        className="composer-underline-input"
                        onChange={(event) => setConstraintDraft(event.target.value)}
                        placeholder="例如：往返时间安排、住宿环境、交通方式或景点偏好"
                      />
                    </label>
                    <div className="composer-sticker-pool" aria-label="常见底线贴纸">
                      {PRESET_CONSTRAINTS.map((c) => {
                        const tokens = constraintDraft
                          .split(/[；;]/)
                          .map((s) => s.trim())
                          .filter(Boolean);
                        const isPicked = tokens.includes(c);
                        return (
                          <button
                            key={c}
                            type="button"
                            className={`composer-sticker is-coral-tint ${isPicked ? "is-picked" : ""}`}
                            onClick={() => {
                              const nextTokens = isPicked
                                ? tokens.filter((t) => t !== c)
                                : [...tokens, c];
                              setConstraintDraft(nextTokens.join("；"));
                            }}
                          >
                            {isPicked ? "✓ " : "+ "}
                            {c}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {destinationRecommendationError && (
                  <div
                    className="recommendation-alert"
                    role="alert"
                    aria-live="assertive"
                  >
                    <strong>推荐条件未填写完整</strong>
                    <p>{destinationRecommendationError}</p>
                  </div>
                )}

                <div className="composer-open-actions">
                  <button
                    className="composer-submit-pill"
                    disabled={busy}
                  >
                    <span>{busy ? "正在创建…" : "创建旅行并进入共识板"}</span>
                    <IconArrowRight size={16} />
                  </button>
                  <button
                    type="button"
                    className="composer-recommend-link"
                    disabled={destinationRecommendationBusy || busy}
                    onClick={(event) =>
                      void recommendDestination(event.currentTarget.form)
                    }
                  >
                    {destinationRecommendationBusy
                      ? "正在分析预算与距离…"
                      : "不知道去哪，帮我推荐城市"}
                  </button>
                </div>

                {destinationRecommendations.length > 0 && (
                  <div className="signal-grid" style={{ marginTop: "0.75rem" }}>
                    {destinationRecommendations.map((item) => (
                      <article className="signal" key={`${item.city}-${item.region}`}>
                        <div className="section-title">
                          <h3>
                            {item.city} · {item.theme}
                          </h3>
                          <span className="pill">
                            {item.withinBudget === null
                              ? "预算待填写"
                              : item.withinBudget
                                ? "预算内"
                                : "可能超预算"}
                          </span>
                        </div>
                        <p>{item.whyFit}</p>
                        <p className="hint">
                          参考总费用 {money(item.estimatedTotalPerPersonCents)}/人 ·
                          交通 {money(item.estimatedTransportPerPersonCents)}/人
                          {item.distanceKm === null
                            ? ""
                            : ` · 距出发地约 ${item.distanceKm} 公里（直线）`}
                        </p>
                        <p className="hint">
                          建议交通：{item.suggestedTransport} · 亮点：
                          {item.highlights.join("、")}
                        </p>
                        {item.tradeoffs.length > 0 && (
                          <p className="warning-text">
                            取舍：{item.tradeoffs.join("、")}
                          </p>
                        )}
                        <button
                          type="button"
                          className="primary"
                          onClick={() => {
                            setDestinationDraft(item.city);
                            setNotice(
                              `已选择${item.city}，请继续填写旅行名称和昵称后创建旅行。`,
                            );
                            requestAnimationFrame(() => {
                              destinationInputRef.current?.scrollIntoView({
                                behavior: "smooth",
                                block: "center",
                              });
                              destinationInputRef.current?.focus();
                            });
                          }}
                        >
                          使用 {item.city} 并返回表单
                        </button>
                      </article>
                    ))}
                  </div>
                )}
                {destinationRecommendationSummary && (
                  <p className="hint">
                    {destinationRecommendationSummary}
                    。费用为 AI 估算，距离为百度坐标之间的直线距离。
                  </p>
                )}
              </form>

              <JourneyComposerPreview
                origin={originDraft}
                destination={destinationDraft}
                memberCount={countDraft}
                onPickDestination={(city) => setDestinationDraft(city)}
              />
            </div>
          </section>
        ) : loading && !workspace ? (
          <section className="panel loading" role="status">
            正在核对成员身份与最新状态…
          </section>
        ) : view === "join" ? (
          <div className="bento-grid-12">
            {preview && (
              <form className="panel span-7" onSubmit={join}>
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
                <label>
                  年龄（用于骑行判断）
                  <input
                    name="age"
                    type="number"
                    min={6}
                    max={100}
                    step={1}
                    placeholder="例如：28"
                    autoComplete="off"
                  />
                  <small className="field-note">
                    仅用于判断骑行资格：普通自行车通常需满12周岁，共享电瓶车通常需满16周岁。其他成员只能获知年龄段，看不到具体年龄；留空时不会推荐骑行。
                  </small>
                </label>
                <p className="hint">
                  加入前不展示成员预算、约束和候选方案。已有有效身份会直接进入共识板。
                </p>
                <button className="primary" disabled={busy}>
                  {busy ? "正在加入…" : "加入旅行"}
                </button>
              </form>
            )}
            <form
              className={preview ? "panel span-5" : "panel narrow"}
              onSubmit={recover}
            >
              <h2>已有身份？用恢复码找回</h2>
              <p className="hint">
                如果此前已加入过本次旅行，可输入保存的 12 位身份恢复码恢复原成员与发起人身份，无需重复建号。
              </p>
              <label>
                身份恢复码
                <input
                  value={recoveryInput}
                  disabled={busy}
                  required
                  placeholder="例如：AB12-CD34-EF56"
                  onChange={(e) => setRecoveryInput(e.target.value)}
                />
              </label>
              <div className="actions">
                <button className="primary" disabled={busy || !recoveryInput.trim()}>
                  {busy ? "正在找回…" : "找回原身份"}
                </button>
              </div>
            </form>
          </div>
        ) : !member ? (
          <section className="panel narrow">
            <h2>使用邀请链接或恢复码进入</h2>
            <p>
              当前处于真实数据库协作模式：新加入请向发起人获取邀请链接，或新建一场由你发起的旅行；如果此前已加入过本次旅行，可用 12 位恢复码找回原身份。
            </p>
            <div className="actions" style={{ marginBottom: "1rem" }}>
              <Link className="button primary" href="/trips/new">
                + 创建一场新旅行并进入共识板
              </Link>
              <Link className="button" href={`/trip/${encodeURIComponent(tripId)}`}>
                浏览空间地图画布
              </Link>
            </div>
            <form onSubmit={recover}>
              <label>
                身份恢复码
                <input
                  value={recoveryInput}
                  disabled={busy}
                  required
                  placeholder="例如：AB12-CD34-EF56"
                  onChange={(e) => setRecoveryInput(e.target.value)}
                />
              </label>
              <div className="actions">
                <button className="primary" disabled={busy || !recoveryInput.trim()}>
                  {busy ? "正在找回…" : "用恢复码找回身份"}
                </button>
              </div>
            </form>
          </section>
        ) : (
          <>
            {recoveryCode && (
              <section className="recovery-banner" role="status">
                <div>
                  <strong>
                    你的本次旅行身份恢复码：<code>{recoveryCode}</code>
                  </strong>
                  <p className="hint" style={{ padding: 0, margin: "0.2rem 0 0" }}>
                    可发给自己微信保存，换设备或清缓存后用恢复码找回本人/发起人身份。
                  </p>
                </div>
                <div className="actions" style={{ marginTop: 0 }}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void copyText(recoveryCode).then((ok) =>
                        setNotice(
                          ok
                            ? "恢复码已复制。"
                            : "当前浏览器不支持自动复制，请手动复制恢复码。",
                        ),
                      )
                    }
                  >
                    <IconCopy size={14} />
                    复制恢复码
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRecoveryCode("");
                      try {
                        sessionStorage.removeItem(recoveryKey(tripId));
                      } catch {
                        // ignore
                      }
                    }}
                  >
                    我已保存，收起
                  </button>
                </div>
              </section>
            )}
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
                <div className="span-12">
                  <PostcardHeroBanner
                    statusBadge={
                      workspace.sharedState.currentVersion
                        ? `v${workspace.sharedState.currentVersion} 已同步 · 持续共创`
                        : "需求收集中 · 成员共创"
                    }
                    title={workspace.trip.title}
                    subtitle={`${workspace.trip.origin}出发 · 每位同伴均可补充或核对自己的不可妥协条件。`}
                    destinationName={
                      workspace.trip.destinationPreference ?? "青岛"
                    }
                    stampTitle="CO-CREATE"
                    stampSubtitle={`${workspace.members.length}人同行`}
                    members={workspace.members}
                    currentMemberId={member.memberId}
                    weatherText={`${dateTime(workspace.trip.startAt)} — ${dateTime(workspace.trip.endAt)}`}
                    actions={
                      <>
                        <Link className="button" href={`${root}/map`}>
                          地点与天气
                        </Link>
                        <Link className="button" href={`${root}/materials`}>
                          导入群聊与截图
                        </Link>
                        <Link className="button primary" href={`${root}/plans`}>
                          进入三方案对比
                        </Link>
                      </>
                    }
                  />
                  <div className="progress-rings-row">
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
                      subtitle="成员会话独立隔离"
                    />
                    <ProgressRingPill
                      percent={
                        workspace.sharedState.unresolvedBlockingConflictIds
                          .length === 0
                          ? 100
                          : 45
                      }
                      title={
                        workspace.sharedState.unresolvedBlockingConflictIds
                          .length === 0
                          ? "无未解阻塞冲突"
                          : `${workspace.sharedState.unresolvedBlockingConflictIds.length} 项阻塞待确认`
                      }
                      subtitle="确认后即可发布方案"
                      tone={
                        workspace.sharedState.unresolvedBlockingConflictIds
                          .length === 0
                          ? "accent"
                          : "branch"
                      }
                    />
                  </div>
                </div>
                {(pendingOwnSignals.length > 0 ||
                  pendingOwnConflicts.length > 0) && (
                  <section className="panel span-12 quick-confirm-card">
                    <div className="section-title">
                      <h2 className="inline-icon-heading">
                        <IconSparkles size={18} />
                        30 秒个人确认卡
                      </h2>
                      {pendingOwnSignals.length > 0 && (
                        <button
                          type="button"
                          className="primary"
                          disabled={busy}
                          onClick={() =>
                            void confirmAllPendingSignals(pendingOwnSignals)
                          }
                        >
                          全部确认（{pendingOwnSignals.length} 条）
                        </button>
                      )}
                    </div>
                    <p className="hint" style={{ padding: 0 }}>
                      以下内容由发起人代录或涉及你的刚性安排，核对没问题点「全部确认」即可加入排程。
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
                            onClick={() => void updateSignal(s, "confirm")}
                          >
                            确认
                          </button>
                          <button
                            type="button"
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
                            type="button"
                            disabled={busy}
                            onClick={() => void updateSignal(s, "reject")}
                          >
                            理解有误
                          </button>
                        </div>
                        {editing?.id === s.id && (
                          <form
                            style={{ marginTop: "0.75rem" }}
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
                              <button
                                className="primary"
                                disabled={busy || !draft.trim()}
                              >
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
                      </article>
                    ))}
                    {myBudgetCents === null && (
                      <form
                        className="actions"
                        style={{ alignItems: "flex-end", flexWrap: "wrap" }}
                        onSubmit={(event) => void updateOwnBudget(event)}
                      >
                        <label style={{ flex: "1 1 220px" }}>
                          顺便设置个人预算上限（元，选填，仅本人可见）
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="例如：500"
                            value={budgetDraft}
                            disabled={busy}
                            onChange={(event) =>
                              setBudgetDraft(event.target.value)
                            }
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
                  <details style={{ marginBottom: "1rem" }}>
                    <summary>成员管理（{workspace.members.length} 人）</summary>
                    {workspace.members.map((m) => (
                      <div className="member-manage-row" key={m.id}>
                        <span>
                          <strong>{m.name}</strong> ·{" "}
                          {m.role === "organizer" ? "发起人" : "普通成员"}
                          {m.id === member.memberId ? "（我）" : ""}
                        </span>
                        <div className="actions" style={{ marginTop: 0 }}>
                          {organizer && m.id !== member.memberId && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  setMemberActionConfirm({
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
                                  setMemberActionConfirm({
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
                                setMemberActionConfirm({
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
                            ? `确认将发起人权限转让给「${memberActionConfirm.memberName}」？转让后你将变为普通成员。`
                            : memberActionConfirm.type === "remove"
                              ? `确认移除成员「${memberActionConfirm.memberName}」？若该成员已有记账记录则无法直接移除。`
                              : "确认退出本次旅行？退出后需要新邀请或恢复码才能再进入。"}
                        </p>
                        <div className="actions">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setMemberActionConfirm(null)}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            className="primary"
                            disabled={busy}
                            onClick={() => void executeMemberAction()}
                          >
                            确认执行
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
                                  await load(false);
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
                        placeholder="例如：往返时间安排、住宿环境要求、交通方式选择、景点类型选择"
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
                            {s.hardness === "hard"
                              ? "硬约束"
                              : s.hardness === "soft"
                                ? "偏好"
                                : "待澄清"}{" "}
                            · {SIGNAL_STATUS_LABELS[s.status] ?? s.status}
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
                          const selectedPlaces =
                            parseSelectedPlacesDraft(tripId);
                          const selectedRegion =
                            sessionStorage.getItem(
                              `weekend:places-region:${tripId}`,
                            ) ?? "";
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
                            body: JSON.stringify({
                              selectedRegion,
                              selectedPlaces,
                            }),
                          });
                          setGenerationNotes([
                            ...(selectedRegion
                              ? [`地图目的地：${selectedRegion}`]
                              : []),
                            ...(selectedPlaces.length
                              ? [
                                  `地图已选景点：${selectedPlaces.length} 个`,
                                  "AI 已忽略点击顺序，按开放时间、路程、票价与方案类型重新编排",
                                ]
                              : []),
                            `生成模式：${response.execution.providerMode}${response.execution.usedFallback ? " · 已降级" : ""}`,
                            `工具查询记录：${response.toolObservations.length} 条`,
                            ...response.toolObservations.map(
                              (o) =>
                                `已查询：${({ search_transport: "交通方案", search_hotels: "住宿方案", get_weather: "天气参考", check_attraction: "景点开放信息", quote_ride: "用车估算", quote_transport: "交通报价参考" } as Record<string, string>)[o.toolName] ?? "旅行参考信息"}`,
                            ),
                            ...response.warnings,
                          ]);
                          await load(false);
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
                              ? `候选方案 · ${p.title} · 推荐共识`
                              : `候选方案 · ${p.title}`}
                          </span>
                        </div>
                        <div className="plan-card-head">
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
                          {p.visitOrder && p.visitOrder.length > 0 && (
                            <div className="route-order">
                              <strong>AI 推荐游览顺序</strong>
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
                            <summary>风险与未知项</summary>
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
                                    想体验 {voteSummary?.counts.love ?? 0} · 可接受{" "}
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
                                          setRejectPlanId(p.id);
                                          setRejectReasonDraft(
                                            voteSummary?.myVote?.stance ===
                                              "reject"
                                              ? (voteSummary.myVote.comment ??
                                                  "")
                                              : "",
                                          );
                                          return;
                                        }
                                        void votePlan(p.id, stance);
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
                                      void votePlan(
                                        p.id,
                                        "reject",
                                        rejectReasonDraft,
                                      );
                                    }}
                                  >
                                    <label>
                                      填写无法接受的原因（必填）
                                      <input
                                        required
                                        maxLength={200}
                                        disabled={busy}
                                        value={rejectReasonDraft}
                                        placeholder="例如：太赶了 / 超过个人预算预期"
                                        onChange={(e) =>
                                          setRejectReasonDraft(e.target.value)
                                        }
                                      />
                                    </label>
                                    <div className="actions">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => setRejectPlanId(null)}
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
                                        提交不接受原因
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
                                    style={{ padding: 0, color: "#9f3620" }}
                                    key={`reason-${v.memberId}`}
                                  >
                                    {name(v.memberId)} 无法接受原因：{v.comment}
                                  </p>
                                ))}
                                {organizer && rejectVotes.length > 0 && (
                                  <p className="hint" style={{ padding: 0 }}>
                                    有成员标记无法接受，建议先看原因或协调分支后再定稿。
                                  </p>
                                )}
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
            {final && (view === "plan" || view === "live") && (() => {
              const editorialMapTrip = convertFinalPlanToEditorialTrip(
                final,
                workspace,
              );
              return (
              <>
                <PostcardHeroBanner
                  statusBadge={`当前版本 v${final.version} · 共创主干与个人分轨`}
                  title={final.title}
                  subtitle={`${workspace?.trip.origin ?? "出发地"}出发 · 共同体验与个人分轨在同一张旅行手账中同步。`}
                  destinationName={editorialMapTrip.destination.name}
                  stampTitle="JOURNAL"
                  stampSubtitle={`v${final.version} · ${workspace?.members.length ?? 1}人`}
                  members={workspace?.members ?? []}
                  currentMemberId={member.memberId}
                  weatherText={
                    workspace
                      ? `${dateTime(workspace.trip.startAt)} — ${dateTime(workspace.trip.endAt)}`
                      : undefined
                  }
                  actions={
                    <>
                      <button onClick={() => setMine(!mine)}>
                        {mine ? "查看共享行程" : "只看我的行程"}
                      </button>
                      <Link className="button primary" href={`${root}/live`}>
                        行中变化与我的通知
                      </Link>
                    </>
                  }
                />
                <div className="bento-grid-12">
                  <section className="panel span-7">
                    <div className="section-title">
                      <h2 className="inline-icon-heading">
                        <IconClock size={18} />
                        {mine ? `${member.name}的行程` : "共享主干与个人分轨时间轴"}
                      </h2>
                      <span>含车次票根与返程分支</span>
                    </div>
                    <JournalBranchTimeline
                      sharedSegments={final.sharedSegments}
                      branches={final.branches}
                      memberName={(id) => name(id)}
                      destinationName={editorialMapTrip.destination.name}
                      personal={mine}
                      viewerMemberId={member.memberId}
                    />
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
                          全屏交互 →
                        </Link>
                      </div>
                      <div className="journal-arch-map">
                        <EditorialMap
                          center={editorialMapTrip.destination.center}
                          days={editorialMapTrip.days}
                          isCoastal={editorialMapTrip.isCoastal}
                          readOnly
                          showDegradeToggle={false}
                        />
                      </div>
                    </div>

                    <div className="panel">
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
                    </div>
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
              );
            })()}
          </>
        )}
      </AppShell>
  );
}
