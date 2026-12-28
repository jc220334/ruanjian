"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { parseAssistantRoute } from "@/lib/assistant/guide-engine";
import {
  GUIDE_REFRESH_EVENT,
  type AssistantPageType,
  type NegotiationSnapshot,
} from "@/lib/assistant/types";
import { identityKey, request, RequestError } from "@/lib/web-client";
import type {
  AppNotification,
  MemberSession,
  PlanList,
  SharedState,
  TripWorkspace,
} from "@/types/trip";

const ASSISTANT_FRESH_TTL_MS = 15_000;
const ASSISTANT_STAGGER_MS = 250;

const DATA_PAGES = new Set<AssistantPageType>([
  "collaborate",
  "materials",
  "negotiation",
  "map",
  "plans",
  "plan",
  "live",
  "transport",
]);

export type AssistantContextData = {
  pathname: string;
  pageType: AssistantPageType;
  tripId: string | null;
  loading: boolean;
  authenticated: boolean;
  member: MemberSession | null;
  workspace: (TripWorkspace & { sharedState?: SharedState }) | null;
  plans: PlanList | null;
  negotiation: NegotiationSnapshot | null;
  notifications: AppNotification[];
};

const EMPTY_DATA = {
  authenticated: false,
  member: null as MemberSession | null,
  workspace: null as (TripWorkspace & { sharedState?: SharedState }) | null,
  plans: null as PlanList | null,
  negotiation: null as NegotiationSnapshot | null,
  notifications: [] as AppNotification[],
};

function readDemoMemberId(tripId: string): string {
  try {
    return sessionStorage.getItem(identityKey(tripId)) ?? "";
  } catch {
    return "";
  }
}

export function useAssistantContext(): AssistantContextData {
  const pathname = usePathname() || "/";
  const { pageType, tripId } = parseAssistantRoute(pathname);
  const needsData = Boolean(tripId && DATA_PAGES.has(pageType));

  const [state, setState] = useState<{
    loading: boolean;
    tripId: string | null;
    authenticated: boolean;
    member: MemberSession | null;
    workspace: (TripWorkspace & { sharedState?: SharedState }) | null;
    plans: PlanList | null;
    negotiation: NegotiationSnapshot | null;
    notifications: AppNotification[];
  }>({
    loading: false,
    tripId: null,
    ...EMPTY_DATA,
  });

  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const lastLoadedRef = useRef<{ tripId: string; at: number } | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadContext = useCallback(async (force = false) => {
    if (!tripId || !needsData) {
      return;
    }

    if (
      !force &&
      lastLoadedRef.current &&
      lastLoadedRef.current.tripId === tripId &&
      Date.now() - lastLoadedRef.current.at < ASSISTANT_FRESH_TTL_MS
    ) {
      return;
    }

    const seq = ++seqRef.current;
    const enc = encodeURIComponent(tripId);
    const savedDemoId = readDemoMemberId(tripId);

    let sessionMember: MemberSession | null = null;
    let demoHeaderId = "";

    try {
      const sessionRes = await request<{ member: MemberSession }>(
        `/api/session?tripId=${enc}`,
        "",
        { timeoutMs: 8000 },
      );
      sessionMember = sessionRes.member;
    } catch (err) {
      if (!(err instanceof RequestError) || err.status !== 401) {
        // Non-401 session failure: fall through to try workspace quietly
      }
    }

    if (!mountedRef.current || seq !== seqRef.current) return;

    let workspace: (TripWorkspace & { sharedState?: SharedState }) | null = null;
    try {
      workspace = await request<TripWorkspace & { sharedState?: SharedState }>(
        `/api/trips/${enc}/workspace`,
        sessionMember ? "" : savedDemoId,
        { timeoutMs: 10000 },
      );
    } catch {
      if (!mountedRef.current || seq !== seqRef.current) return;
      setState({
        loading: false,
        tripId,
        ...EMPTY_DATA,
      });
      return;
    }

    if (!mountedRef.current || seq !== seqRef.current) return;

    let resolvedMember: MemberSession | null = sessionMember;
    if (!resolvedMember && workspace.trip.isDemo) {
      const found =
        workspace.members.find((m) => m.id === savedDemoId) ??
        workspace.members[0] ??
        null;
      if (found) {
        resolvedMember = {
          memberId: found.id,
          name: found.name,
          role: found.role,
          budgetStatus: found.budgetStatus,
        };
        demoHeaderId = found.id;
      }
    }

    if (!resolvedMember) {
      setState({
        loading: false,
        tripId,
        authenticated: false,
        member: null,
        workspace: null,
        plans: null,
        negotiation: null,
        notifications: [],
      });
      return;
    }

    const [plansResult, noticesResult, negotiationResult] =
      await Promise.allSettled([
        request<PlanList>(`/api/trips/${enc}/plans`, demoHeaderId, {
          timeoutMs: 10000,
        }),
        request<{ notifications: AppNotification[] }>(
          `/api/trips/${enc}/notifications`,
          demoHeaderId,
          { timeoutMs: 10000 },
        ),
        !workspace.trip.isDemo
          ? request<NegotiationSnapshot>(
              `/api/trips/${enc}/negotiation`,
              "",
              { timeoutMs: 10000 },
            )
          : Promise.resolve(null),
      ]);

    if (!mountedRef.current || seq !== seqRef.current) return;

    lastLoadedRef.current = { tripId, at: Date.now() };
    setState({
      loading: false,
      tripId,
      authenticated: true,
      member: resolvedMember,
      workspace,
      plans: plansResult.status === "fulfilled" ? plansResult.value : null,
      notifications:
        noticesResult.status === "fulfilled"
          ? noticesResult.value.notifications
          : [],
      negotiation:
        negotiationResult.status === "fulfilled"
          ? negotiationResult.value
          : null,
    });
  }, [needsData, tripId]);

  useEffect(() => {
    if (!needsData) {
      seqRef.current += 1;
      lastLoadedRef.current = null;
      return;
    }

    const timer = setTimeout(() => {
      void loadContext(false);
    }, ASSISTANT_STAGGER_MS);

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingForce = false;
    const scheduleRefresh = (force: boolean) => {
      pendingForce = pendingForce || force;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const shouldForce = pendingForce;
        pendingForce = false;
        void loadContext(shouldForce);
      }, 150);
    };

    const onForceRefresh = () => scheduleRefresh(true);
    const onPassiveRefresh = () => scheduleRefresh(false);
    const onVisibility = () => {
      if (document.visibilityState === "visible") scheduleRefresh(false);
    };

    window.addEventListener(GUIDE_REFRESH_EVENT, onForceRefresh);
    window.addEventListener("focus", onPassiveRefresh);
    window.addEventListener("storage", onForceRefresh);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearTimeout(timer);
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener(GUIDE_REFRESH_EVENT, onForceRefresh);
      window.removeEventListener("focus", onPassiveRefresh);
      window.removeEventListener("storage", onForceRefresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [loadContext, needsData]);

  if (!needsData || state.tripId !== tripId) {
    return {
      pathname,
      pageType,
      tripId,
      loading: needsData,
      ...EMPTY_DATA,
    };
  }

  return {
    pathname,
    pageType,
    tripId,
    loading: state.loading,
    authenticated: state.authenticated,
    member: state.member,
    workspace: state.workspace,
    plans: state.plans,
    negotiation: state.negotiation,
    notifications: state.notifications,
  };
}
