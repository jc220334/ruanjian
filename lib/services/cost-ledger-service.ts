import { z } from "zod";

import {
  buildBudgetVisibilityView,
  buildTeamAnonymousBudgetWarning,
  computeCostLedger,
  computeCostSettlement,
  type CostItem as ContractCostItem,
  type Member as ContractMember,
} from "@/ai";
import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import {
  isDatabaseMode,
  parseWorkspaceJson,
} from "@/lib/db-services/trip-service";
import { notifyTripLiveSync } from "@/lib/services/live-sync-service";
import {
  demoMembers,
} from "@/lib/mock-data/five-person-trip";
import { MockServiceError } from "@/lib/mock-services/errors";
import {
  getMockStore,
  getRequestMemberId,
  isDemoTrip,
} from "@/lib/mock-services/store";
import type {
  CostItem,
  CostLedgerResponse,
  CostMutationResult,
  CreateCostInput,
  UpdateCostInput,
} from "@/types/trip";

export const createCostInputSchema = z.object({
  title: z.string().trim().min(1).max(100),
  category: z.string().trim().min(1).max(40).optional(),
  amountCents: z.number().int().nonnegative(),
  scope: z.enum(["shared", "branch", "personal"]),
  participantIds: z.array(z.string().trim().min(1)).min(1),
  payerId: z.string().trim().min(1).optional(),
  source: z.enum(["live", "cached", "estimated", "mock"]).optional(),
  status: z.enum(["estimated", "confirmed", "paid"]).optional(),
});

export const updateCostInputSchema = createCostInputSchema.partial();

type CostDbRecord = {
  id: string;
  tripId: string;
  title: string;
  category: string;
  amountCents: number;
  scope: string;
  participantIdsJson: string;
  payerId: string | null;
  source: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
};

type LedgerMember = {
  id: string;
  name: string;
  role: "organizer" | "member";
  maxBudgetCents: number | null;
};

function parseParticipantIds(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

function toCostItem(record: CostDbRecord): CostItem {
  return {
    id: record.id,
    title: record.title,
    category: record.category,
    amountCents: record.amountCents,
    scope: record.scope as CostItem["scope"],
    participantIds: parseParticipantIds(record.participantIdsJson),
    ...(record.payerId ? { payerId: record.payerId } : {}),
    source: record.source as CostItem["source"],
    status: record.status as CostItem["status"],
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toContractMember(member: LedgerMember): ContractMember {
  return {
    id: member.id,
    name: member.name,
    role: member.role,
    maxBudgetCents: member.maxBudgetCents,
  };
}

function toContractCostItem(item: CostItem): ContractCostItem {
  return {
    id: item.id,
    title: item.title,
    amountCents: item.amountCents,
    scope: item.scope,
    participantIds: item.participantIds,
    ...(item.payerId ? { payerId: item.payerId } : {}),
    source: item.source,
  };
}

function buildLedgerResponse(params: {
  tripId: string;
  isDemo: boolean;
  members: LedgerMember[];
  viewer: LedgerMember;
  items: CostItem[];
  settledTransferKeys?: string[];
}): CostLedgerResponse {
  const ledger = computeCostLedger({
    members: params.members.map(toContractMember),
    costItems: params.items.map(toContractCostItem),
  });
  const memberBudgets = buildBudgetVisibilityView(
    ledger.memberBreakdowns,
    {
      id: params.viewer.id,
      role: params.viewer.role,
    },
  );
  const visibleItems = params.items.filter(
    (item) =>
      item.scope === "shared" ||
      item.participantIds.includes(params.viewer.id),
  );

  const settlement = computeCostSettlement({
    members: params.members.map(toContractMember),
    costItems: params.items.map((item) => ({
      ...toContractCostItem(item),
      status: item.status,
    })),
  });

  return {
    tripId: params.tripId,
    isDemo: params.isDemo,
    items: visibleItems,
    teamTotalCents: ledger.totals.teamTotalCents,
    memberBudgets,
    overBudgetMemberIds: ledger.overBudgetMemberIds,
    teamBudgetWarning: buildTeamAnonymousBudgetWarning(ledger.memberBreakdowns),
    settlement,
    settledTransferKeys: params.settledTransferKeys ?? [],
  };
}

async function loadSettledTransferKeys(tripId: string): Promise<string[]> {
  if (!isDatabaseMode() || isDemoTrip(tripId)) {
    return getMockStore().settledTransferKeys ?? [];
  }
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: { workspaceJson: true },
  });
  if (!trip) return [];
  const stored = parseWorkspaceJson(trip.workspaceJson);
  return Array.isArray(stored.settledTransferKeys)
    ? stored.settledTransferKeys
    : [];
}

function validateCostInput(
  input: CreateCostInput,
  members: LedgerMember[],
  actor: LedgerMember,
) {
  const uniqueParticipants = Array.from(new Set(input.participantIds));
  const memberIds = new Set(members.map((member) => member.id));

  if (uniqueParticipants.length !== input.participantIds.length) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      "participantIds不能包含重复成员",
      "participantIds",
    );
  }

  for (const participantId of uniqueParticipants) {
    if (!memberIds.has(participantId)) {
      throw new MockServiceError(
        400,
        "INVALID_REQUEST",
        `成员${participantId}不属于当前旅行`,
        "participantIds",
      );
    }
  }

  if (input.payerId && !memberIds.has(input.payerId)) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      "付款人不属于当前旅行",
      "payerId",
    );
  }

  if (input.scope === "personal" && uniqueParticipants.length !== 1) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      "个人费用只能绑定一名成员",
      "participantIds",
    );
  }

  if (input.scope === "personal" && uniqueParticipants[0] !== actor.id) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "普通成员只能添加自己的个人费用",
    );
  }

  if (
    input.scope === "shared" &&
    actor.role !== "organizer" &&
    input.payerId !== actor.id
  ) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "普通成员仅可记录由本人垫付的共同费用",
    );
  }

  if (
    input.scope === "branch" &&
    !uniqueParticipants.includes(actor.id)
  ) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "成员只能添加自己参与的分支费用",
    );
  }

  return {
    ...input,
    participantIds: uniqueParticipants,
    title: input.title.trim(),
    category: input.category?.trim() || "other",
    source: input.source ?? "mock",
    status: input.status ?? "estimated",
  };
}

function requireMockMember(memberId: string): LedgerMember {
  const member = demoMembers.find((item) => item.id === memberId);
  if (!member) {
    throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
  }
  return {
    id: member.id,
    name: member.name,
    role: member.role,
    maxBudgetCents: member.maxBudgetCents ?? null,
  };
}

async function loadDatabaseMembers(tripId: string): Promise<LedgerMember[]> {
  const members = await prisma.member.findMany({
    where: { tripId },
    orderBy: { createdAt: "asc" },
  });
  return members.map((member) => ({
    id: member.id,
    name: member.name,
    role: member.role === "organizer" ? "organizer" : "member",
    maxBudgetCents: member.maxBudget,
  }));
}

export async function getCostLedger(
  request: Request,
  tripId: string,
): Promise<CostLedgerResponse> {
  if (!isDatabaseMode()) {
    if (!isDemoTrip(tripId)) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const actorId = getRequestMemberId(request);
    const viewer = requireMockMember(actorId);
    const state = getMockStore();
    const members = demoMembers.map((member) => ({
      id: member.id,
      name: member.name,
      role: member.role,
      maxBudgetCents: member.maxBudgetCents ?? null,
    }));
    return buildLedgerResponse({
      tripId,
      isDemo: true,
      members,
      viewer,
      items: state.costItems,
      settledTransferKeys: state.settledTransferKeys,
    });
  }

  const context = await getActiveMemberContext(request, tripId);
  const members = await loadDatabaseMembers(tripId);
  const viewer = members.find((member) => member.id === context.member.id);
  if (!viewer) {
    throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
  }
  const [rows, settledTransferKeys] = await Promise.all([
    prisma.costItem.findMany({
      where: { tripId },
      orderBy: { createdAt: "asc" },
    }),
    loadSettledTransferKeys(tripId),
  ]);
  return buildLedgerResponse({
    tripId,
    isDemo: false,
    members,
    viewer,
    items: rows.map(toCostItem),
    settledTransferKeys,
  });
}

export async function createCostItem(
  request: Request,
  tripId: string,
  rawInput: CreateCostInput,
): Promise<CostMutationResult> {
  const input = createCostInputSchema.parse(rawInput);

  if (!isDatabaseMode()) {
    if (!isDemoTrip(tripId)) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const actor = requireMockMember(getRequestMemberId(request));
    const members = demoMembers.map((member) => ({
      id: member.id,
      name: member.name,
      role: member.role,
      maxBudgetCents: member.maxBudgetCents ?? null,
    }));
    const valid = validateCostInput(input, members, actor);
    const state = getMockStore();
    const item: CostItem = {
      id: `cost-${crypto.randomUUID()}`,
      ...valid,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    state.costItems.push(item);
    return {
      item,
      ledger: buildLedgerResponse({
        tripId,
        isDemo: true,
        members,
        viewer: actor,
        items: state.costItems,
      }),
    };
  }

  const context = await getActiveMemberContext(request, tripId);
  const members = await loadDatabaseMembers(tripId);
  const actor = members.find((member) => member.id === context.member.id);
  if (!actor) {
    throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
  }
  const valid = validateCostInput(input, members, actor);
  const record = await prisma.costItem.create({
    data: {
      tripId,
      title: valid.title,
      category: valid.category,
      amountCents: valid.amountCents,
      scope: valid.scope,
      participantIdsJson: JSON.stringify(valid.participantIds),
      payerId: valid.payerId ?? null,
      source: valid.source,
      status: valid.status,
    },
  });
  notifyTripLiveSync(tripId);
  const item = toCostItem(record);
  return {
    item,
    ledger: buildLedgerResponse({
      tripId,
      isDemo: false,
      members,
      viewer: actor,
      items: (
        await prisma.costItem.findMany({
          where: { tripId },
          orderBy: { createdAt: "asc" },
        })
      ).map(toCostItem),
    }),
  };
}

export async function updateCostItem(
  request: Request,
  tripId: string,
  costId: string,
  rawInput: UpdateCostInput,
): Promise<CostMutationResult> {
  const patch = updateCostInputSchema.parse(rawInput);

  if (!isDatabaseMode()) {
    if (!isDemoTrip(tripId)) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const actor = requireMockMember(getRequestMemberId(request));
    const members = demoMembers.map((member) => ({
      id: member.id,
      name: member.name,
      role: member.role,
      maxBudgetCents: member.maxBudgetCents ?? null,
    }));
    const state = getMockStore();
    const existing = state.costItems.find((item) => item.id === costId);
    if (!existing) {
      throw new MockServiceError(404, "COST_NOT_FOUND", "找不到该费用");
    }
    assertCostMutationPermission(existing, actor);
    const valid = validateCostInput(
      {
        ...existing,
        ...patch,
        participantIds:
          patch.participantIds ?? existing.participantIds,
      },
      members,
      actor,
    );
    Object.assign(existing, valid, {
      updatedAt: new Date().toISOString(),
    });
    return {
      item: existing,
      ledger: buildLedgerResponse({
        tripId,
        isDemo: true,
        members,
        viewer: actor,
        items: state.costItems,
      }),
    };
  }

  const context = await getActiveMemberContext(request, tripId);
  const members = await loadDatabaseMembers(tripId);
  const actor = members.find((member) => member.id === context.member.id);
  const existingRow = await prisma.costItem.findFirst({
    where: { id: costId, tripId },
  });
  if (!actor) {
    throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
  }
  if (!existingRow) {
    throw new MockServiceError(404, "COST_NOT_FOUND", "找不到该费用");
  }
  const existing = toCostItem(existingRow);
  assertCostMutationPermission(existing, actor);
  const valid = validateCostInput(
    {
      ...existing,
      ...patch,
      participantIds:
        patch.participantIds ?? existing.participantIds,
    },
    members,
    actor,
  );
  const record = await prisma.costItem.update({
    where: { id: costId },
    data: {
      title: valid.title,
      category: valid.category,
      amountCents: valid.amountCents,
      scope: valid.scope,
      participantIdsJson: JSON.stringify(valid.participantIds),
      payerId: valid.payerId ?? null,
      source: valid.source,
      status: valid.status,
    },
  });
  const item = toCostItem(record);
  notifyTripLiveSync(tripId);
  return {
    item,
    ledger: buildLedgerResponse({
      tripId,
      isDemo: false,
      members,
      viewer: actor,
      items: (
        await prisma.costItem.findMany({
          where: { tripId },
          orderBy: { createdAt: "asc" },
        })
      ).map(toCostItem),
    }),
  };
}

function assertCostMutationPermission(
  item: CostItem,
  actor: LedgerMember,
) {
  if (
    item.scope === "shared" &&
    (actor.role === "organizer" || item.payerId === actor.id)
  ) {
    return;
  }

  if (item.scope === "shared") {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "普通成员只能修改自己垫付的共同费用",
    );
  }

  if (!item.participantIds.includes(actor.id)) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只能修改自己参与的费用",
    );
  }
}

export async function deleteCostItem(
  request: Request,
  tripId: string,
  costId: string,
): Promise<CostLedgerResponse> {
  if (!isDatabaseMode()) {
    if (!isDemoTrip(tripId)) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const actor = requireMockMember(getRequestMemberId(request));
    const members = demoMembers.map((member) => ({
      id: member.id,
      name: member.name,
      role: member.role,
      maxBudgetCents: member.maxBudgetCents ?? null,
    }));
    const state = getMockStore();
    const index = state.costItems.findIndex((item) => item.id === costId);
    if (index < 0) {
      throw new MockServiceError(404, "COST_NOT_FOUND", "找不到该费用");
    }
    assertCostMutationPermission(state.costItems[index], actor);
    state.costItems.splice(index, 1);
    return buildLedgerResponse({
      tripId,
      isDemo: true,
      members,
      viewer: actor,
      items: state.costItems,
    });
  }

  const context = await getActiveMemberContext(request, tripId);
  const members = await loadDatabaseMembers(tripId);
  const actor = members.find((member) => member.id === context.member.id);
  if (!actor) {
    throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
  }
  const existingRow = await prisma.costItem.findFirst({
    where: { id: costId, tripId },
  });
  if (!existingRow) {
    throw new MockServiceError(404, "COST_NOT_FOUND", "找不到该费用");
  }
  assertCostMutationPermission(toCostItem(existingRow), actor);
  await prisma.costItem.delete({ where: { id: costId } });
  notifyTripLiveSync(tripId);
  return buildLedgerResponse({
    tripId,
    isDemo: false,
    members,
    viewer: actor,
    items: (
      await prisma.costItem.findMany({
        where: { tripId },
        orderBy: { createdAt: "asc" },
      })
    ).map(toCostItem),
    settledTransferKeys: await loadSettledTransferKeys(tripId),
  });
}

const toggleSettlementSchema = z.object({
  transferKey: z.string().trim().min(3).max(200),
  settled: z.boolean(),
});

export async function toggleSettlementTransfer(params: {
  request: Request;
  tripId: string;
  body: unknown;
}): Promise<CostLedgerResponse> {
  const parsed = toggleSettlementSchema.safeParse(params.body);
  if (!parsed.success) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "结算状态参数不合法",
    );
  }
  const { transferKey, settled } = parsed.data;
  const match = transferKey.match(/^([^->]+)->([^:]+):(\d+)$/);
  if (!match) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      "transferKey 格式应为 fromId->toId:amountCents",
      "transferKey",
    );
  }
  const [, fromMemberId, toMemberId] = match;

  if (!isDatabaseMode() || isDemoTrip(params.tripId)) {
    if (!isDemoTrip(params.tripId)) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const actor = requireMockMember(getRequestMemberId(params.request));
    if (
      actor.role !== "organizer" &&
      actor.id !== fromMemberId &&
      actor.id !== toMemberId
    ) {
      throw new MockServiceError(
        403,
        "FORBIDDEN",
        "只有发起人或转账双方可以标记结清状态",
      );
    }
    const state = getMockStore();
    const keySet = new Set(state.settledTransferKeys ?? []);
    if (settled) keySet.add(transferKey);
    else keySet.delete(transferKey);
    state.settledTransferKeys = Array.from(keySet);
    const members = demoMembers.map((member) => ({
      id: member.id,
      name: member.name,
      role: member.role,
      maxBudgetCents: member.maxBudgetCents ?? null,
    }));
    return buildLedgerResponse({
      tripId: params.tripId,
      isDemo: true,
      members,
      viewer: actor,
      items: state.costItems,
      settledTransferKeys: state.settledTransferKeys,
    });
  }

  const context = await getActiveMemberContext(params.request, params.tripId);
  const members = await loadDatabaseMembers(params.tripId);
  const actor = members.find((member) => member.id === context.member.id);
  if (!actor) {
    throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
  }
  if (
    actor.role !== "organizer" &&
    actor.id !== fromMemberId &&
    actor.id !== toMemberId
  ) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有发起人或转账双方可以标记结清状态",
    );
  }

  const nextKeys = await prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findUnique({
      where: { id: params.tripId },
      select: { workspaceJson: true },
    });
    if (!trip) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const stored = parseWorkspaceJson(trip.workspaceJson);
    const keySet = new Set(
      Array.isArray(stored.settledTransferKeys)
        ? stored.settledTransferKeys
        : [],
    );
    if (settled) keySet.add(transferKey);
    else keySet.delete(transferKey);
    const updatedKeys = Array.from(keySet);
    await tx.trip.update({
      where: { id: params.tripId },
      data: {
        workspaceJson: JSON.stringify({
          ...stored,
          settledTransferKeys: updatedKeys,
        }),
      },
    });
    return updatedKeys;
  });

  notifyTripLiveSync(params.tripId);
  const rows = await prisma.costItem.findMany({
    where: { tripId: params.tripId },
    orderBy: { createdAt: "asc" },
  });
  return buildLedgerResponse({
    tripId: params.tripId,
    isDemo: false,
    members,
    viewer: actor,
    items: rows.map(toCostItem),
    settledTransferKeys: nextKeys,
  });
}
