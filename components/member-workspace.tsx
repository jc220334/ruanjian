"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { MemberAuthEmptyState } from "@/components/workspace/MemberAuthEmptyState";
import type { DestinationRecommendation } from "@/components/workspace/TripCreateComposer";
import type { FinalPreviewData } from "@/components/workspace/TripPlansView";

function WorkspaceSubviewLoading() {
  return (
    <div className="skeleton-stack" role="status" aria-label="视图加载中">
      <div className="skeleton-line title" style={{ maxWidth: 260, height: 20 }} />
      <div className="itinerary-skeleton-card">
        <div className="skeleton-thumb" />
        <div className="skeleton-body">
          <div className="skeleton-line short" />
          <div className="skeleton-line title" />
          <div className="skeleton-line long" />
        </div>
      </div>
    </div>
  );
}

const TripCollaborateView = dynamic(
  () =>
    import("@/components/workspace/TripCollaborateView").then(
      (mod) => mod.TripCollaborateView,
    ),
  { loading: () => <WorkspaceSubviewLoading /> },
);

const TripCreateComposer = dynamic(
  () =>
    import("@/components/workspace/TripCreateComposer").then(
      (mod) => mod.TripCreateComposer,
    ),
  { loading: () => <WorkspaceSubviewLoading /> },
);

const TripFinalView = dynamic(
  () =>
    import("@/components/workspace/TripFinalView").then(
      (mod) => mod.TripFinalView,
    ),
  { loading: () => <WorkspaceSubviewLoading /> },
);

const TripJoinView = dynamic(
  () =>
    import("@/components/workspace/TripJoinView").then(
      (mod) => mod.TripJoinView,
    ),
  { loading: () => <WorkspaceSubviewLoading /> },
);

const TripPlansView = dynamic(
  () =>
    import("@/components/workspace/TripPlansView").then(
      (mod) => mod.TripPlansView,
    ),
  { loading: () => <WorkspaceSubviewLoading /> },
);
import {
  IconCalendar,
  IconCopy,
  IconFileText,
  IconLayers,
  IconLogOut,
  IconMapPin,
  IconRefresh,
  IconRoute,
  IconShield,
  IconUsers,
  IconZap,
} from "@/components/ui-icons";
import { notifyGuideRefresh } from "@/lib/assistant/spotlight";
import { createClientId } from "@/lib/client-id";
import { loadPublishedTripSnapshot } from "@/lib/offline/trip-snapshot-db";
import {
  copyText,
  dateTime,
  LONG_REQUEST_TIMEOUT_MS,
  request,
  RequestError,
} from "@/lib/web-client";
import type {
  ConstraintHardness,
  CostLedgerResponse,
  FinalTripPlan,
  InvitePreview,
  MemberSession,
  MemberSignal,
  OrganizerInviteLink,
  PlanList,
  PlanVoteStance,
  PlanVoteSummary,
  TripWorkspaceV04,
} from "@/types/trip";

type View = "new" | "join" | "collaborate" | "plans" | "plan" | "live";

type Version = {
  id: string;
  planId: string;
  version: number;
  status: string;
  publishedByMemberId: string;
  publishedAt: string;
  snapshot?: FinalTripPlan;
};

const api = <T,>(path: string, init?: RequestInit & { timeoutMs?: number }) =>
  request<T>(path, "", init);
const inviteKey = (id: string) => `weekend:invite:${id}`;
const recoveryKey = (id: string) => `weekend:recovery:${id}`;
const previewDraftKey = (id: string) => `weekend:final-preview:${id}`;
const groupDraftKey = (id: string) => `weekend:groups:${id}`;
const PREVIEW_DRAFT_VERSION = 2;

const VOTE_STANCE_LABELS: Record<PlanVoteStance, string> = {
  love: "很想体验",
  acceptable: "可以接受",
  reluctant: "勉强接受",
  reject: "无法接受",
};

function savePreviewDraft(
  tripId: string,
  selected: { id: string; version: number },
  finalPreview: FinalPreviewData,
) {
  try {
    sessionStorage.setItem(
      previewDraftKey(tripId),
      JSON.stringify({
        scheduleVersion: PREVIEW_DRAFT_VERSION,
        selected,
        finalPreview,
      }),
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
      scheduleVersion?: unknown;
      selected?: { id?: unknown; version?: unknown };
      finalPreview?: FinalPreviewData;
    };
    if (
      parsed?.scheduleVersion === PREVIEW_DRAFT_VERSION &&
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

function clearPreviewDraft(tripId: string, clearGroups = false) {
  try {
    sessionStorage.removeItem(previewDraftKey(tripId));
    if (clearGroups) sessionStorage.removeItem(groupDraftKey(tripId));
  } catch {
    // ignore storage errors
  }
}

function finalizationDraft(tripId: string, version: number) {
  // A prepared group itinerary has its own meeting time and activity branches.
  let draft: {
    version: number;
    sharedSegments: unknown[];
    branches: unknown[];
  };
  try {
    const raw = sessionStorage.getItem(groupDraftKey(tripId));
    if (!raw) return { selectedPlaces: parseSelectedPlacesDraft(tripId) };
    draft = JSON.parse(raw);
  } catch {
    clearPreviewDraft(tripId, true);
    throw new RequestError(400, "INVALID_REQUEST", "无法读取分组草稿，请重新准备分组。");
  }
  if (
    draft?.version !== version || version !== 0 ||
    !Array.isArray(draft.sharedSegments) || !Array.isArray(draft.branches)
  ) {
    clearPreviewDraft(tripId, true);
    throw new RequestError(
      409,
      "VERSION_CONFLICT",
      "分组草稿已过期，请刷新后重新确认行程。",
    );
  }
  return { sharedSegments: draft.sharedSegments, branches: draft.branches };
}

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
  const tabParam = searchParams.get("tab") ?? "";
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

  const load = useCallback(
    async (showLoading = true) => {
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
        if (sequence !== generation.current) return;

        let w: TripWorkspaceV04;
        if (view === "collaborate") {
          const [workspaceData, ledger] = await Promise.all([
            api<TripWorkspaceV04>(`${prefix}/workspace`),
            api<CostLedgerResponse>(`${prefix}/costs`).catch(() => null),
          ]);
          if (sequence !== generation.current) return;
          w = workspaceData;
          setMember(session.member);
          setWorkspace(w);
          if (ledger) {
            const mineBudget = ledger.memberBudgets.find(
              (b) => b.memberId === session.member.memberId,
            );
            const nextCents = mineBudget ? mineBudget.maxBudgetCents : null;
            setMyBudgetCents(nextCents);
            if (showLoading) {
              setBudgetDraft(
                nextCents !== null ? String(nextCents / 100) : "",
              );
            }
          }
        } else if (view === "plans") {
          const [workspaceData, value] = await Promise.all([
            api<TripWorkspaceV04>(`${prefix}/workspace`),
            api<PlanList>(`${prefix}/plans`),
          ]);
          if (sequence !== generation.current) return;
          w = workspaceData;
          setMember(session.member);
          setWorkspace(w);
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
        } else if (view === "plan" || view === "live") {
          const [workspaceData, value, history] = await Promise.all([
            api<TripWorkspaceV04>(`${prefix}/workspace`),
            api<FinalTripPlan>(`${prefix}/final`),
            api<{ versions: Version[] }>(`${prefix}/versions`),
          ]);
          if (sequence !== generation.current) return;
          w = workspaceData;
          setMember(session.member);
          setWorkspace(w);
          setFinal(value);
          setVersions(history.versions);
        } else {
          w = await api<TripWorkspaceV04>(`${prefix}/workspace`);
          if (sequence !== generation.current) return;
          setMember(session.member);
          setWorkspace(w);
        }
        try {
          const savedRecovery =
            sessionStorage.getItem(recoveryKey(tripId)) ?? "";
          if (savedRecovery) {
            setRecoveryCode(savedRecovery);
          }
        } catch {
          // ignore storage read error
        }
      } catch (e) {
        if (sequence === generation.current) {
          const isOfflineFailure =
            (view === "plan" || view === "live") &&
            ((e instanceof RequestError &&
              (e.code === "NETWORK_ERROR" || e.code === "REQUEST_TIMEOUT")) ||
              (typeof navigator !== "undefined" && !navigator.onLine));
          if (isOfflineFailure) {
            const cached = await loadPublishedTripSnapshot(tripId);
            if (cached && sequence === generation.current) {
              setMember(
                cached.member ?? {
                  memberId: "offline-viewer",
                  name: "离线浏览",
                  role: "member",
                  budgetStatus: "not_shared",
                },
              );
              setWorkspace(cached.workspace);
              setFinal(cached.final);
              setVersions(cached.versions ?? []);
              setError(null);
              setNotice(
                `当前处于离线或弱网环境，已为你加载本地缓存的第 v${cached.final.version} 版行程。`,
              );
              return;
            }
          }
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
    },
    [view, tripId, root, prefix, router, inviteToken],
  );

  useEffect(() => {
    const sequence = generation;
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
          setNotice("同伴更新了行程安排，页面已同步最新内容。");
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
      notifyGuideRefresh();
    } catch (e) {
      setError(e as RequestError);
      if ((e as RequestError).status === 401) {
        generation.current++;
        clearPreviewDraft(tripId, true);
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
    "同伴";
  const names = (ids: string[]) => ids.map(name).join("、");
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
      const start = String(f.get("start"));
      const end = String(f.get("end"));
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
      sessionStorage.setItem(inviteKey(result.tripId), result.shareToken);
      if (result.recoveryCode) {
        sessionStorage.setItem(
          recoveryKey(result.tripId),
          result.recoveryCode,
        );
      }
      // The API just set the new member session cookie; a full navigation
      // guarantees the destination document is loaded with that session.
      window.location.assign(result.nextPage);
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
        "请先填好出发地、出行日期和人数，我就能帮你推荐城市。",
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

  function clearRecommendationField(nameKey: string) {
    const next = invalidRecommendationFields.filter((item) => item !== nameKey);
    setInvalidRecommendationFields(next);
    if (next.length === 0) {
      setDestinationRecommendationError("");
    }
  }

  async function join(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const rawBudget = String(f.get("budget") ?? "").trim();
    const budgetYuan = rawBudget ? Number(rawBudget) : null;
    const participationMode = String(f.get("participationMode") ?? "").trim();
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
            ...(budgetYuan !== null && Number.isFinite(budgetYuan) && budgetYuan >= 0
              ? { maxBudgetCents: Math.round(budgetYuan * 100) }
              : {}),
            ...(participationMode === "active" ||
            participationMode === "follow_group" ||
            participationMode === "delegated"
              ? { participationMode }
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
          ? "已生成并复制身份恢复码，建议发给自己保存。"
          : "已生成新的身份恢复码，请复制保存。",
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
      clearPreviewDraft(tripId, true);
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
        clearPreviewDraft(tripId, true);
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
    onBehalfOfMemberId?: string,
  ) {
    await act(async () => {
      const res = await api<{ summary: PlanVoteSummary }>(
        `${prefix}/plans/${encodeURIComponent(planId)}/vote`,
        {
          method: "POST",
          body: JSON.stringify({
            stance,
            ...(comment?.trim() ? { comment: comment.trim() } : {}),
            ...(onBehalfOfMemberId ? { onBehalfOfMemberId } : {}),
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
      setNotice(
        onBehalfOfMemberId
          ? `已代「${name(onBehalfOfMemberId)}」表态：${VOTE_STANCE_LABELS[stance]}。`
          : `已记录你的表态：${VOTE_STANCE_LABELS[stance]}（可随时调整）。`,
      );
    });
  }

  async function revokeVotePlan(planId: string, targetMemberId?: string) {
    await act(async () => {
      const query = targetMemberId
        ? `?memberId=${encodeURIComponent(targetMemberId)}`
        : "";
      const res = await api<{ summary: PlanVoteSummary }>(
        `${prefix}/plans/${encodeURIComponent(planId)}/vote${query}`,
        { method: "DELETE" },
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
      setNotice(
        targetMemberId
          ? `已撤销代「${name(targetMemberId)}」的表态。`
          : "已撤销你的表态，可以重新选择。",
      );
    });
  }

  async function setRecommendedPlanChoice(planId: string) {
    await act(async () => {
      await api(`${prefix}/governance/recommended-plan`, {
        method: "PUT",
        body: JSON.stringify({ planId }),
      });
      await load(false);
      setNotice("已设为发起人主推方案，同伴打开即可一键采纳。");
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
          expectedWorkspaceUpdatedAt: workspace.sharedState.lastUpdatedAt,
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
              evidence: [{ sourceId, quote: newConstraint.trim() }],
              securityFlags: [],
            },
          ],
        }),
      });
      setNewConstraint("");
      setNotice("已保存你的要求，并重新检查了大家的共识。");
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
        setBudgetDraft(
          updated.maxBudgetCents !== null
            ? String(updated.maxBudgetCents / 100)
            : "",
        );
      } else {
        setBudgetDraft("");
      }
      setNotice("已更新你的预算上限。");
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
      clearPreviewDraft(tripId, true);
      setSelected(null);
      setFinalPreview(null);
      router.push(result.nextPage);
    });
  }

  const isAuthEmptyState =
    view !== "new" && view !== "join" && !member && !loading;
  const hideTripTabs = view === "new" || view === "join" || isAuthEmptyState;

  const pageTitle =
    view === "new"
      ? "发起一次周末同行"
      : view === "join"
        ? "加入这段共同的旅程"
        : isAuthEmptyState
          ? "需要成员身份才能查看"
          : (workspace?.trip.title ?? "多人旅行协作");

  const pageSubtitle = workspace
    ? `${workspace.trip.origin}出发 · ${dateTime(workspace.trip.startAt)} — ${dateTime(workspace.trip.endAt)}`
    : view === "new"
      ? "填好路线、时间和同伴偏好，大家一起来定怎么玩。"
      : "使用邀请链接加入后即可和同伴同步行程。";

  const navItems = hideTripTabs
    ? []
    : [
        {
          id: "collaborate",
          label: "共识",
          href: `${root}/collaborate`,
          icon: <IconUsers size={15} />,
          active: view === "collaborate",
          stepIndex: 1,
        },
        {
          id: "plans",
          label: "方案",
          href: `${root}/plans`,
          icon: <IconLayers size={15} />,
          active: view === "plans",
          stepIndex: 2,
        },
        {
          id: "plan",
          label: "行程",
          href: `${root}/plan`,
          icon: <IconCalendar size={15} />,
          active: view === "plan",
          stepIndex: 3,
        },
      ];

  const errorHeading = error
    ? error.code === "VERSION_CONFLICT"
      ? "行程已有新版本"
      : error.status === 401
        ? "成员身份已失效"
        : error.status === 403
          ? "当前成员无权进行此操作"
          : error.status === 410
            ? "邀请链接已失效"
            : "操作未完成"
    : "";

  return (
    <AppShell
      title={pageTitle}
      subtitle={pageSubtitle}
      tripId={view !== "new" && view !== "join" ? tripId : undefined}
      tripTitle={workspace?.trip.title}
      destinationName={workspace?.trip.destinationPreference ?? undefined}
      activeTripTab={
        tabParam === "ledger"
          ? "ledger"
          : "collab"
      }
      hideTripTabs={hideTripTabs}
      hideStageHeader={Boolean(
        member &&
          workspace &&
          (view === "collaborate" ||
            view === "plans" ||
            view === "plan" ||
            view === "live"),
      )}
      navItems={navItems}
      secondaryItems={
        !hideTripTabs && member
          ? [
              {
                id: "map",
                label: "地点与天气",
                href: `${root}/map`,
                icon: <IconMapPin size={15} />,
              },
              {
                id: "materials",
                label: "群聊导入",
                href: `${root}/materials`,
                icon: <IconFileText size={15} />,
              },
              {
                id: "transport",
                label: "车次截图",
                href: `${root}/transport`,
                icon: <IconRoute size={15} />,
              },
              {
                id: "live",
                label: "行中调整",
                href: `${root}/live`,
                icon: <IconZap size={15} />,
                active: view === "live",
              },
            ]
          : undefined
      }
      sidebarFooter={
        member ? (
          <details className="collab-member-menu">
            <summary className="collab-member-trigger">
              <span
                className={`collab-member-dot ${syncStatus === "offline" ? "offline" : ""}`}
                aria-hidden="true"
              />
              <span>
                {member.name} · {organizer ? "发起人" : "同伴"}
              </span>
              {recoveryCode && (
                <span className="collab-recovery-alert-dot">恢复码</span>
              )}
            </summary>
            <div className="collab-member-panel">
              <p className="hint" style={{ margin: 0, padding: 0 }}>
                已加入本次旅行 ·{" "}
                {syncStatus === "connected"
                  ? "实时同步中"
                  : syncStatus === "connecting"
                    ? "连接中"
                    : syncStatus === "offline"
                      ? "连接恢复中"
                      : "自动刷新"}
              </p>
              {recoveryCode && (
                <div className="collab-member-recovery-box" role="status">
                  <div>
                    恢复码：<code>{recoveryCode}</code>
                  </div>
                  <p style={{ margin: 0, color: "var(--ink-secondary)" }}>
                    建议保存，换设备或清缓存后可用它找回原成员身份。
                  </p>
                  <div className="actions" style={{ marginTop: 0 }}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void copyText(recoveryCode).then((ok) =>
                          setNotice(
                            ok ? "恢复码已复制。" : "请手动复制上方恢复码。",
                          ),
                        )
                      }
                    >
                      <IconCopy size={14} />
                      复制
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
                      已保存
                    </button>
                  </div>
                </div>
              )}
              <div className="collab-member-panel-actions">
                <button disabled={busy} onClick={() => void load()}>
                  <IconRefresh size={14} />
                  刷新状态
                </button>
                <button disabled={busy} onClick={() => void rotateRecoveryCode()}>
                  <IconShield size={14} />
                  重新生成恢复码
                </button>
                <button disabled={busy} onClick={() => void logout()}>
                  <IconLogOut size={14} />
                  退出身份
                </button>
              </div>
            </div>
          </details>
        ) : undefined
      }
      headerActions={
        final && (view === "plan" || view === "live") ? (
          <button
            type="button"
            className="glass-pill-btn"
            onClick={() => setMine(!mine)}
          >
            {mine ? "查看全部行程" : "只看我的行程"}
          </button>
        ) : undefined
      }
      footerText="漫游志 · 多人周末行程协作"
      footerNote="所有价格与车次均以官方购票平台为准，不产生自动扣款"
    >
      {/* 401 在 !member 空状态页中直接内联提示，不与空状态卡片抢注意力 */}
      {error && !(isAuthEmptyState && error.status === 401) && (
        <section className="feedback error" role="alert">
          <h2>{errorHeading}</h2>
          {error.message && error.message.trim() !== errorHeading.trim() && (
            <p>{error.message}</p>
          )}
          <div className="actions">
            <button
              disabled={busy}
              onClick={() => {
                setSelected(null);
                void load();
              }}
            >
              重新加载
            </button>
            {error.code === "UNRESOLVED_HARD_CONSTRAINT" && (
              <Link className="button" href={`${root}/collaborate`}>
                返回同伴与共识
              </Link>
            )}
            {error.code === "PLAN_NOT_SELECTED" && (
              <Link className="button" href={`${root}/plans`}>
                去选定方案
              </Link>
            )}
            <button onClick={() => setError(null)}>关闭提示</button>
          </div>
        </section>
      )}

      {notice && (
        <p role="status" className="feedback">
          {notice}
        </p>
      )}

      {view === "new" ? (
        <TripCreateComposer
          destinationParam={destinationParam}
          templateParam={templateParam}
          originDraft={originDraft}
          onOriginChange={setOriginDraft}
          destinationDraft={destinationDraft}
          onDestinationChange={setDestinationDraft}
          countDraft={countDraft}
          onCountChange={setCountDraft}
          createBudgetDraft={createBudgetDraft}
          onCreateBudgetChange={setCreateBudgetDraft}
          preferencesDraft={preferencesDraft}
          onPreferencesChange={setPreferencesDraft}
          constraintDraft={constraintDraft}
          onConstraintChange={setConstraintDraft}
          destinationInputRef={destinationInputRef}
          invalidRecommendationFields={invalidRecommendationFields}
          onClearRecommendationField={clearRecommendationField}
          destinationRecommendationError={destinationRecommendationError}
          destinationRecommendationBusy={destinationRecommendationBusy}
          destinationRecommendations={destinationRecommendations}
          destinationRecommendationSummary={destinationRecommendationSummary}
          busy={busy}
          onCreate={create}
          onRecommendDestination={recommendDestination}
          onSelectRecommendedCity={(city) => {
            setDestinationDraft(city);
            setNotice(`已选择目的地「${city}」，填好旅行名称和昵称就可以创建了。`);
            requestAnimationFrame(() => {
              destinationInputRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "center",
              });
              destinationInputRef.current?.focus();
            });
          }}
        />
      ) : loading && !workspace ? (
        <section className="panel loading" role="status">
          正在打开行程，请稍候…
        </section>
      ) : view === "join" ? (
        <TripJoinView
          preview={preview}
          busy={busy}
          recoveryInput={recoveryInput}
          onRecoveryInputChange={setRecoveryInput}
          onJoin={join}
          onRecover={recover}
        />
      ) : !member ? (
        <MemberAuthEmptyState
          recoveryInput={recoveryInput}
          onRecoveryInputChange={setRecoveryInput}
          onRecover={recover}
          busy={busy}
          inlineError={
            error?.status === 401
              ? error.message && error.message !== "成员身份已失效"
                ? error.message
                : null
              : error?.message
          }
        />
      ) : (
        <>
          {workspace && view !== "collaborate" && (
            <section className="bento-summary-bar">
              <div>
                <strong>
                  {workspace.sharedState.currentVersion
                    ? `当前发布版本 v${workspace.sharedState.currentVersion}`
                    : "筹备中 · 尚未发布方案"}
                </strong>
                <p className="hint" style={{ padding: 0, margin: "0.2rem 0 0" }}>
                  {workspace.sharedState.publishedByMemberId
                    ? `发布人：${name(workspace.sharedState.publishedByMemberId)}`
                    : "大家确定好即可发布"}
                  {" · "}最后更新：{dateTime(workspace.sharedState.lastUpdatedAt)}
                </p>
              </div>
              <div className="metric-chips">
                <div className="metric-chip">
                  <IconUsers size={15} />
                  <strong>{workspace.members.length}</strong>
                  <span>位同伴</span>
                </div>
                <div className="metric-chip">
                  <IconShield size={15} />
                  <strong>
                    {workspace.sharedState.unresolvedBlockingConflictIds.length}
                  </strong>
                  <span>待协调冲突</span>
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
                          ? "邀请链接已复制，可以直接发给同行朋友。"
                          : "邀请链接已生成，请在下方复制。",
                      );
                    })
                  }
                >
                  <IconCopy size={15} />
                  复制邀请链接
                </button>
              )}
              {inviteUrl && (
                <label className="full">
                  邀请链接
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
            <>
              <TripCollaborateView
                root={root}
                workspace={workspace}
                member={member}
                organizer={organizer}
                busy={busy}
                myBudgetCents={myBudgetCents}
                budgetDraft={budgetDraft}
                onBudgetDraftChange={setBudgetDraft}
                onUpdateOwnBudget={updateOwnBudget}
                newConstraint={newConstraint}
                onNewConstraintChange={setNewConstraint}
                newConstraintHardness={newConstraintHardness}
                onNewConstraintHardnessChange={setNewConstraintHardness}
                onAddOwnConstraint={addOwnConstraint}
                pendingOwnSignals={pendingOwnSignals}
                pendingOwnConflicts={pendingOwnConflicts}
                onConfirmAllPendingSignals={confirmAllPendingSignals}
                onConfirmConflict={async (conflictId, decision) => {
                  await act(async () => {
                    await api(`${prefix}/conflicts/${conflictId}/confirm`, {
                      method: "POST",
                      body: JSON.stringify({
                        memberId: member.memberId,
                        decision,
                      }),
                    });
                    await load();
                  });
                }}
                onUpdateSignal={updateSignal}
                editing={editing}
                draft={draft}
                editingHardness={editingHardness}
                onStartEditSignal={(s) => {
                  setEditing(s);
                  setDraft(s.content);
                  setEditingHardness(s.hardness);
                }}
                onCancelEditSignal={() => setEditing(null)}
                onDraftChange={setDraft}
                onEditingHardnessChange={setEditingHardness}
                memberActionConfirm={memberActionConfirm}
                onSetMemberActionConfirm={setMemberActionConfirm}
                onExecuteMemberAction={executeMemberAction}
                onReloadWorkspace={() => load(false)}
                name={name}
                names={names}
              />

              <section className="bento-summary-bar" style={{ marginTop: "1.15rem" }}>
                <div>
                  <strong>
                    {workspace.sharedState.currentVersion
                      ? `当前发布版本 v${workspace.sharedState.currentVersion}`
                      : "筹备中 · 尚未发布方案"}
                  </strong>
                  <p className="hint" style={{ padding: 0, margin: "0.2rem 0 0" }}>
                    {workspace.sharedState.publishedByMemberId
                      ? `发布人：${name(workspace.sharedState.publishedByMemberId)}`
                      : "大家确定好即可发布"}
                    {" · "}最后更新：{dateTime(workspace.sharedState.lastUpdatedAt)}
                  </p>
                </div>
                <div className="metric-chips">
                  <div className="metric-chip">
                    <IconUsers size={15} />
                    <strong>{workspace.members.length}</strong>
                    <span>位同伴</span>
                  </div>
                  <div className="metric-chip">
                    <IconShield size={15} />
                    <strong>
                      {workspace.sharedState.unresolvedBlockingConflictIds.length}
                    </strong>
                    <span>待协调冲突</span>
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
                            ? "邀请链接已复制，可以直接发给同行朋友。"
                            : "邀请链接已生成，请在下方复制。",
                        );
                      })
                    }
                  >
                    <IconCopy size={15} />
                    复制邀请链接
                  </button>
                )}
                {inviteUrl && (
                  <label className="full">
                    邀请链接
                    <input
                      readOnly
                      value={inviteUrl}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                  </label>
                )}
              </section>
            </>
          )}

          {workspace && view === "plans" && (
            <TripPlansView
              root={root}
              workspace={workspace}
              plans={plans}
              organizer={organizer}
              busy={busy}
              generationNotes={generationNotes}
              onGeneratePlans={async () => {
                await act(async () => {
                  clearPreviewDraft(tripId);
                  setSelected(null);
                  setFinalPreview(null);
                  const selectedPlaces = parseSelectedPlacesDraft(tripId);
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
                    knowledgeCitations?: unknown[];
                    mcpTraces?: Array<{ status: string }>;
                  }>(`${prefix}/ai/plans/generate`, {
                    method: "POST",
                    timeoutMs: LONG_REQUEST_TIMEOUT_MS.plans,
                    body: JSON.stringify({
                      selectedRegion,
                      selectedPlaces,
                    }),
                  });
                  const mcpSuccessCount =
                    response.mcpTraces?.filter((trace) => trace.status === "ok")
                      .length ?? 0;
                  setGenerationNotes([
                    ...(selectedRegion
                      ? [`目的地：${selectedRegion}`]
                      : []),
                    ...(selectedPlaces.length
                      ? [
                          `已纳入地图自选景点 ${selectedPlaces.length} 个`,
                          "已按开放时间、路程与顺路顺序重新排程",
                        ]
                      : []),
                    ...(response.knowledgeCitations &&
                    response.knowledgeCitations.length > 0
                      ? [
                          `已引用领域知识库参考 ${response.knowledgeCitations.length} 条（可信度 cached/estimated）`,
                        ]
                      : []),
                    ...(mcpSuccessCount > 0
                      ? [`已通过受保护 MCP 桥接查询 ${mcpSuccessCount} 次`]
                      : []),
                    ...response.warnings,
                  ]);
                  await load(false);
                  setNotice(
                    response.savedToCandidates
                      ? "三套候选方案已生成，可以和同伴投票对比。"
                      : "生成未完成，请重试。",
                  );
                });
              }}
              rejectPlanId={rejectPlanId}
              rejectReasonDraft={rejectReasonDraft}
              onStartReject={(planId, existingReason) => {
                setRejectPlanId(planId);
                setRejectReasonDraft(existingReason);
              }}
              onCancelReject={() => setRejectPlanId(null)}
              onRejectReasonChange={setRejectReasonDraft}
              onVotePlan={votePlan}
              onRevokeVotePlan={revokeVotePlan}
              onProxyVotePlan={(planId, targetMemberId, stance) =>
                votePlan(planId, stance, undefined, targetMemberId)
              }
              onSetRecommendedPlan={setRecommendedPlanChoice}
              viewerMemberId={member.memberId}
              selected={selected}
              finalPreview={finalPreview}
              previewDirty={previewDirty}
              versionConflict={error?.code === "VERSION_CONFLICT"}
              onFinalizePlan={async (planId) => {
                await act(async () => {
                  const version = workspace.sharedState.currentVersion;
                  const r = await api<FinalPreviewData>(
                    `${prefix}/plans/${planId}/finalize`,
                    {
                      method: "POST",
                      body: JSON.stringify({
                        baseVersion: version,
                        ...finalizationDraft(tripId, version),
                      }),
                    },
                  );
                  const nextSelected = { id: planId, version };
                  setFinalPreview(r);
                  setPreviewDirty(false);
                  setSelected(nextSelected);
                  savePreviewDraft(tripId, nextSelected, r);
                });
              }}
              onDirtyPreview={() => setPreviewDirty(true)}
              onSavedPreview={(value) => {
                setFinalPreview(value);
                setPreviewDirty(false);
                if (selected) savePreviewDraft(tripId, selected, value);
              }}
              onCancelPreview={() => {
                clearPreviewDraft(tripId);
                setSelected(null);
                setFinalPreview(null);
                setPreviewDirty(false);
              }}
              onPublish={publish}
              name={name}
              names={names}
              readable={readable}
            />
          )}

          {final && (view === "plan" || view === "live") && (
            <TripFinalView
              view={view}
              tripId={tripId}
              root={root}
              final={final}
              workspace={workspace}
              member={member}
              versions={versions}
              mine={mine}
              onToggleMine={() => setMine(!mine)}
              onReload={load}
              name={name}
              names={names}
            />
          )}
        </>
      )}
    </AppShell>
  );
}
