import {
  canActAsProxy,
  evaluateDecisionOutcome,
  resolveDecisionDomain,
} from "@/lib/decision-policy";
import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import {
  isDatabaseMode,
  parseWorkspaceJson,
  type StoredWorkspace,
} from "@/lib/db-services/trip-service";
import {
  DEMO_ORGANIZER_ID,
  demoMembers,
} from "@/lib/mock-data/five-person-trip";
import { MockServiceError } from "@/lib/mock-services/errors";
import {
  getMockStore,
  getRequestMemberId,
  isDemoTrip,
} from "@/lib/mock-services/store";
import { notifyTripLiveSync } from "@/lib/services/live-sync-service";
import type {
  DecisionCategory,
  DecisionResponseStance,
  MemberGovernancePreference,
  ParticipationMode,
  QuickDecisionItem,
  TripGovernanceState,
} from "@/types/trip";

export function normalizeGovernance(
  raw?: Partial<TripGovernanceState> | null,
): TripGovernanceState {
  return {
    recommendedPlanId:
      typeof raw?.recommendedPlanId === "string"
        ? raw.recommendedPlanId
        : null,
    memberPreferences:
      raw?.memberPreferences && typeof raw.memberPreferences === "object"
        ? { ...raw.memberPreferences }
        : {},
    quickDecisions: Array.isArray(raw?.quickDecisions)
      ? raw.quickDecisions.map((item) => ({
          ...item,
          responses: Array.isArray(item.responses) ? item.responses : [],
          targetMemberIds: Array.isArray(item.targetMemberIds)
            ? item.targetMemberIds
            : [],
        }))
      : [],
    planVoteProxies:
      raw?.planVoteProxies && typeof raw.planVoteProxies === "object"
        ? { ...raw.planVoteProxies }
        : {},
  };
}

export function createDemoGovernance(): TripGovernanceState {
  const nowIso = "2026-12-01T10:30:00+08:00";
  const nonOrganizers = demoMembers.filter(
    (m) => m.id !== DEMO_ORGANIZER_ID,
  );
  const followMember = nonOrganizers[0];
  const delegatedMember = nonOrganizers[1];

  const memberPreferences: Record<string, MemberGovernancePreference> = {};
  if (followMember) {
    memberPreferences[followMember.id] = {
      memberId: followMember.id,
      participationMode: "follow_group",
      proxyMemberId: null,
      updatedAt: nowIso,
    };
  }
  if (delegatedMember) {
    memberPreferences[delegatedMember.id] = {
      memberId: delegatedMember.id,
      participationMode: "delegated",
      proxyMemberId: DEMO_ORGANIZER_ID,
      updatedAt: nowIso,
    };
  }

  return {
    recommendedPlanId: "plan-experience",
    memberPreferences,
    quickDecisions: [
      {
        id: "qd-demo-dining",
        title: "周六晚餐选餐厅",
        proposal:
          "发起人先定：船歌鱼水饺（闽江路店，人均约 ¥95，有不辣三鲜）",
        category: "dining",
        domain: "casual",
        estimatedDeltaCents: null,
        involvesPrivacy: false,
        createdByMemberId: DEMO_ORGANIZER_ID,
        targetMemberIds: [],
        status: "open",
        responses: [
          {
            memberId: DEMO_ORGANIZER_ID,
            stance: "adopt",
            reason: null,
            actedByMemberId: DEMO_ORGANIZER_ID,
            isProxy: false,
            updatedAt: nowIso,
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "qd-demo-upgrade",
        title: "住宿升级海景房（每人加 ¥150）",
        proposal: "将奥帆中心标间升级为海景露台房，人均增加 ¥150",
        category: "money",
        domain: "sensitive",
        estimatedDeltaCents: 15000,
        involvesPrivacy: false,
        createdByMemberId: DEMO_ORGANIZER_ID,
        targetMemberIds: [],
        status: "open",
        responses: [
          {
            memberId: DEMO_ORGANIZER_ID,
            stance: "adopt",
            reason: null,
            actedByMemberId: DEMO_ORGANIZER_ID,
            isProxy: false,
            updatedAt: nowIso,
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    planVoteProxies: {},
  };
}

function getDemoActor(request: Request, tripId: string) {
  if (!isDemoTrip(tripId)) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }
  const state = getMockStore();
  const actorId = getRequestMemberId(request);
  const actor = state.workspace.members.find((m) => m.id === actorId);
  if (!actor) {
    throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
  }
  return { state, actor };
}

function applyPreferenceUpdate(params: {
  governance: TripGovernanceState;
  actorMemberId: string;
  validMemberIds: Set<string>;
  participationMode: ParticipationMode;
  proxyMemberId?: string | null;
}): MemberGovernancePreference {
  let resolvedProxy: string | null = null;
  if (params.participationMode === "delegated") {
    const candidate = params.proxyMemberId?.trim() || null;
    if (!candidate) {
      throw new MockServiceError(
        400,
        "INVALID_REQUEST",
        "开启代理时请选择一位信任的同伴",
        "proxyMemberId",
      );
    }
    if (candidate === params.actorMemberId) {
      throw new MockServiceError(
        400,
        "INVALID_REQUEST",
        "不能将代理权限委托给自己",
        "proxyMemberId",
      );
    }
    if (!params.validMemberIds.has(candidate)) {
      throw new MockServiceError(
        404,
        "MEMBER_NOT_FOUND",
        "指定的代理人不在当前旅行中",
        "proxyMemberId",
      );
    }
    resolvedProxy = candidate;
  }

  const next: MemberGovernancePreference = {
    memberId: params.actorMemberId,
    participationMode: params.participationMode,
    proxyMemberId: resolvedProxy,
    updatedAt: new Date().toISOString(),
  };
  params.governance.memberPreferences[params.actorMemberId] = next;
  return next;
}

export async function updateMemberGovernancePreference(params: {
  request: Request;
  tripId: string;
  participationMode: ParticipationMode;
  proxyMemberId?: string | null;
}): Promise<{
  preference: MemberGovernancePreference;
  governance: TripGovernanceState;
}> {
  if (!isDatabaseMode()) {
    const { state, actor } = getDemoActor(params.request, params.tripId);
    const governance = normalizeGovernance(state.governance);
    const preference = applyPreferenceUpdate({
      governance,
      actorMemberId: actor.id,
      validMemberIds: new Set(state.workspace.members.map((m) => m.id)),
      participationMode: params.participationMode,
      proxyMemberId: params.proxyMemberId,
    });
    state.governance = governance;
    return { preference, governance };
  }

  const context = await getActiveMemberContext(params.request, params.tripId);
  const members = await prisma.member.findMany({
    where: { tripId: params.tripId },
    select: { id: true },
  });
  const stored = parseWorkspaceJson(context.trip.workspaceJson);
  const governance = normalizeGovernance(stored.governance);
  const preference = applyPreferenceUpdate({
    governance,
    actorMemberId: context.member.id,
    validMemberIds: new Set(members.map((m) => m.id)),
    participationMode: params.participationMode,
    proxyMemberId: params.proxyMemberId,
  });

  await prisma.trip.update({
    where: { id: params.tripId },
    data: {
      workspaceJson: JSON.stringify({
        ...stored,
        governance,
      } satisfies StoredWorkspace),
    },
  });
  notifyTripLiveSync(params.tripId);
  return { preference, governance };
}

export async function setRecommendedPlan(params: {
  request: Request;
  tripId: string;
  planId: string | null;
}): Promise<TripGovernanceState> {
  if (!isDatabaseMode()) {
    const { state, actor } = getDemoActor(params.request, params.tripId);
    if (actor.role !== "organizer") {
      throw new MockServiceError(
        403,
        "FORBIDDEN",
        "只有发起人可以设定主推方案",
      );
    }
    if (
      params.planId !== null &&
      !state.plans.some((p) => p.id === params.planId)
    ) {
      throw new MockServiceError(404, "PLAN_NOT_FOUND", "找不到该候选方案");
    }
    const governance = normalizeGovernance(state.governance);
    governance.recommendedPlanId = params.planId;
    state.governance = governance;
    return governance;
  }

  const context = await getActiveMemberContext(params.request, params.tripId);
  if (context.member.role !== "organizer") {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有发起人可以设定主推方案",
    );
  }
  if (params.planId !== null) {
    const plan = await prisma.plan.findFirst({
      where: { id: params.planId, tripId: params.tripId },
      select: { id: true },
    });
    if (!plan) {
      throw new MockServiceError(404, "PLAN_NOT_FOUND", "找不到该候选方案");
    }
  }
  const stored = parseWorkspaceJson(context.trip.workspaceJson);
  const governance = normalizeGovernance(stored.governance);
  governance.recommendedPlanId = params.planId;

  await prisma.trip.update({
    where: { id: params.tripId },
    data: {
      workspaceJson: JSON.stringify({
        ...stored,
        governance,
      } satisfies StoredWorkspace),
    },
  });
  notifyTripLiveSync(params.tripId);
  return governance;
}

function buildQuickDecision(params: {
  actorMemberId: string;
  title: string;
  proposal: string;
  category: DecisionCategory;
  estimatedDeltaCents?: number | null;
  involvesPrivacy?: boolean;
  targetMemberIds?: string[];
}): QuickDecisionItem {
  const nowIso = new Date().toISOString();
  const domain = resolveDecisionDomain({
    category: params.category,
    estimatedDeltaCents: params.estimatedDeltaCents,
    involvesPrivacy: params.involvesPrivacy,
  });
  const id = `qd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    title: params.title.trim(),
    proposal: params.proposal.trim(),
    category: params.category,
    domain,
    estimatedDeltaCents:
      params.estimatedDeltaCents && params.estimatedDeltaCents > 0
        ? Math.round(params.estimatedDeltaCents)
        : null,
    involvesPrivacy: Boolean(params.involvesPrivacy),
    createdByMemberId: params.actorMemberId,
    targetMemberIds: Array.isArray(params.targetMemberIds)
      ? Array.from(new Set(params.targetMemberIds))
      : [],
    status: "open",
    responses: [
      {
        memberId: params.actorMemberId,
        stance: "adopt",
        reason: null,
        actedByMemberId: params.actorMemberId,
        isProxy: false,
        updatedAt: nowIso,
      },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function createQuickDecision(params: {
  request: Request;
  tripId: string;
  title: string;
  proposal: string;
  category: DecisionCategory;
  estimatedDeltaCents?: number | null;
  involvesPrivacy?: boolean;
  targetMemberIds?: string[];
}): Promise<{ decision: QuickDecisionItem; governance: TripGovernanceState }> {
  if (!isDatabaseMode()) {
    const { state, actor } = getDemoActor(params.request, params.tripId);
    const governance = normalizeGovernance(state.governance);
    const decision = buildQuickDecision({
      actorMemberId: actor.id,
      ...params,
    });
    governance.quickDecisions = [decision, ...governance.quickDecisions];
    state.governance = governance;
    return { decision, governance };
  }

  const context = await getActiveMemberContext(params.request, params.tripId);
  const stored = parseWorkspaceJson(context.trip.workspaceJson);
  const governance = normalizeGovernance(stored.governance);
  const decision = buildQuickDecision({
    actorMemberId: context.member.id,
    ...params,
  });
  governance.quickDecisions = [decision, ...governance.quickDecisions];

  await prisma.trip.update({
    where: { id: params.tripId },
    data: {
      workspaceJson: JSON.stringify({
        ...stored,
        governance,
      } satisfies StoredWorkspace),
    },
  });
  notifyTripLiveSync(params.tripId);
  return { decision, governance };
}

function applyDecisionResponse(params: {
  governance: TripGovernanceState;
  decisionId: string;
  actorMemberId: string;
  targetMemberId: string;
  stance: DecisionResponseStance;
  reason?: string;
  validMemberIds: Set<string>;
}): QuickDecisionItem {
  const decision = params.governance.quickDecisions.find(
    (d) => d.id === params.decisionId,
  );
  if (!decision) {
    throw new MockServiceError(404, "DECISION_NOT_FOUND", "找不到该决定提议");
  }
  if (decision.status === "canceled") {
    throw new MockServiceError(409, "DECISION_CANCELED", "该提议已取消");
  }
  if (!params.validMemberIds.has(params.targetMemberId)) {
    throw new MockServiceError(404, "MEMBER_NOT_FOUND", "目标成员不在当前旅行中");
  }

  const domain = resolveDecisionDomain({
    category: decision.category,
    estimatedDeltaCents: decision.estimatedDeltaCents,
    involvesPrivacy: decision.involvesPrivacy,
  });
  const proxyCheck = canActAsProxy({
    domain,
    actorMemberId: params.actorMemberId,
    targetMemberId: params.targetMemberId,
    memberPreferences: params.governance.memberPreferences,
  });
  if (!proxyCheck.allowed) {
    throw new MockServiceError(
      403,
      domain === "sensitive" ? "DELEGATION_BLOCKED_SENSITIVE" : "FORBIDDEN",
      proxyCheck.reason ?? "无权代该成员表态",
    );
  }

  const nowIso = new Date().toISOString();
  const isProxy = params.actorMemberId !== params.targetMemberId;
  const trimmedReason = params.reason?.trim() || null;

  decision.responses = decision.responses.filter(
    (r) => r.memberId !== params.targetMemberId,
  );
  decision.responses.push({
    memberId: params.targetMemberId,
    stance: params.stance,
    reason: trimmedReason,
    actedByMemberId: params.actorMemberId,
    isProxy,
    updatedAt: nowIso,
  });
  decision.updatedAt = nowIso;
  return decision;
}

export async function respondQuickDecision(params: {
  request: Request;
  tripId: string;
  decisionId: string;
  stance: DecisionResponseStance;
  reason?: string;
  onBehalfOfMemberId?: string;
}): Promise<{ decision: QuickDecisionItem; governance: TripGovernanceState }> {
  if (!isDatabaseMode()) {
    const { state, actor } = getDemoActor(params.request, params.tripId);
    const governance = normalizeGovernance(state.governance);
    const decision = applyDecisionResponse({
      governance,
      decisionId: params.decisionId,
      actorMemberId: actor.id,
      targetMemberId: params.onBehalfOfMemberId?.trim() || actor.id,
      stance: params.stance,
      reason: params.reason,
      validMemberIds: new Set(state.workspace.members.map((m) => m.id)),
    });
    state.governance = governance;
    return { decision, governance };
  }

  const context = await getActiveMemberContext(params.request, params.tripId);
  const members = await prisma.member.findMany({
    where: { tripId: params.tripId },
    select: { id: true },
  });
  const stored = parseWorkspaceJson(context.trip.workspaceJson);
  const governance = normalizeGovernance(stored.governance);
  const decision = applyDecisionResponse({
    governance,
    decisionId: params.decisionId,
    actorMemberId: context.member.id,
    targetMemberId: params.onBehalfOfMemberId?.trim() || context.member.id,
    stance: params.stance,
    reason: params.reason,
    validMemberIds: new Set(members.map((m) => m.id)),
  });

  await prisma.trip.update({
    where: { id: params.tripId },
    data: {
      workspaceJson: JSON.stringify({
        ...stored,
        governance,
      } satisfies StoredWorkspace),
    },
  });
  notifyTripLiveSync(params.tripId);
  return { decision, governance };
}

function applyRevokeDecisionResponse(params: {
  governance: TripGovernanceState;
  decisionId: string;
  actorMemberId: string;
  targetMemberId: string;
}): QuickDecisionItem {
  const decision = params.governance.quickDecisions.find(
    (d) => d.id === params.decisionId,
  );
  if (!decision) {
    throw new MockServiceError(404, "DECISION_NOT_FOUND", "找不到该决定提议");
  }
  const existing = decision.responses.find(
    (r) => r.memberId === params.targetMemberId,
  );
  if (!existing) {
    return decision;
  }
  if (
    params.targetMemberId !== params.actorMemberId &&
    existing.actedByMemberId !== params.actorMemberId
  ) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只能撤回本人或自己代为确认的表态",
    );
  }
  decision.responses = decision.responses.filter(
    (r) => r.memberId !== params.targetMemberId,
  );
  decision.updatedAt = new Date().toISOString();
  return decision;
}

export async function revokeQuickDecisionResponse(params: {
  request: Request;
  tripId: string;
  decisionId: string;
  targetMemberId?: string;
}): Promise<{ decision: QuickDecisionItem; governance: TripGovernanceState }> {
  if (!isDatabaseMode()) {
    const { state, actor } = getDemoActor(params.request, params.tripId);
    const governance = normalizeGovernance(state.governance);
    const decision = applyRevokeDecisionResponse({
      governance,
      decisionId: params.decisionId,
      actorMemberId: actor.id,
      targetMemberId: params.targetMemberId?.trim() || actor.id,
    });
    state.governance = governance;
    return { decision, governance };
  }

  const context = await getActiveMemberContext(params.request, params.tripId);
  const stored = parseWorkspaceJson(context.trip.workspaceJson);
  const governance = normalizeGovernance(stored.governance);
  const decision = applyRevokeDecisionResponse({
    governance,
    decisionId: params.decisionId,
    actorMemberId: context.member.id,
    targetMemberId: params.targetMemberId?.trim() || context.member.id,
  });

  await prisma.trip.update({
    where: { id: params.tripId },
    data: {
      workspaceJson: JSON.stringify({
        ...stored,
        governance,
      } satisfies StoredWorkspace),
    },
  });
  notifyTripLiveSync(params.tripId);
  return { decision, governance };
}

function applyDecisionStatusUpdate(params: {
  governance: TripGovernanceState;
  decisionId: string;
  actorMemberId: string;
  actorRole: "organizer" | "member";
  status: "open" | "adopted" | "canceled";
  members: Array<{ id: string; name: string }>;
}): QuickDecisionItem {
  const decision = params.governance.quickDecisions.find(
    (d) => d.id === params.decisionId,
  );
  if (!decision) {
    throw new MockServiceError(404, "DECISION_NOT_FOUND", "找不到该决定提议");
  }
  if (
    params.actorRole !== "organizer" &&
    decision.createdByMemberId !== params.actorMemberId
  ) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有发起人或提议人可以更改决定状态",
    );
  }
  if (params.status === "adopted") {
    const outcome = evaluateDecisionOutcome({
      decision,
      members: params.members,
      memberPreferences: params.governance.memberPreferences,
    });
    if (outcome.vetoedMemberIds.length > 0) {
      throw new MockServiceError(
        409,
        "DECISION_VETOED",
        "有成员否决了该提议，请先调整后再落地",
      );
    }
    if (
      outcome.domain === "sensitive" &&
      outcome.awaitingExplicitMemberIds.length > 0
    ) {
      throw new MockServiceError(
        409,
        "SENSITIVE_CONSENT_REQUIRED",
        "涉及钱或隐私的决定中，沉默不等于同意，仍有成员未本人确认",
      );
    }
  }
  decision.status = params.status;
  decision.updatedAt = new Date().toISOString();
  return decision;
}

export async function updateQuickDecisionStatus(params: {
  request: Request;
  tripId: string;
  decisionId: string;
  status: "open" | "adopted" | "canceled";
}): Promise<{ decision: QuickDecisionItem; governance: TripGovernanceState }> {
  if (!isDatabaseMode()) {
    const { state, actor } = getDemoActor(params.request, params.tripId);
    const governance = normalizeGovernance(state.governance);
    const decision = applyDecisionStatusUpdate({
      governance,
      decisionId: params.decisionId,
      actorMemberId: actor.id,
      actorRole: actor.role,
      status: params.status,
      members: state.workspace.members.map((m) => ({ id: m.id, name: m.name })),
    });
    state.governance = governance;
    return { decision, governance };
  }

  const context = await getActiveMemberContext(params.request, params.tripId);
  const members = await prisma.member.findMany({
    where: { tripId: params.tripId },
    select: { id: true, name: true },
  });
  const stored = parseWorkspaceJson(context.trip.workspaceJson);
  const governance = normalizeGovernance(stored.governance);
  const decision = applyDecisionStatusUpdate({
    governance,
    decisionId: params.decisionId,
    actorMemberId: context.member.id,
    actorRole: context.member.role === "organizer" ? "organizer" : "member",
    status: params.status,
    members,
  });

  await prisma.trip.update({
    where: { id: params.tripId },
    data: {
      workspaceJson: JSON.stringify({
        ...stored,
        governance,
      } satisfies StoredWorkspace),
    },
  });
  notifyTripLiveSync(params.tripId);
  return { decision, governance };
}
