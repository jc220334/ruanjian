import { randomUUID } from "node:crypto";
import { z } from "zod";

import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import {
  isDatabaseMode,
  parseWorkspaceJson,
} from "@/lib/db-services/trip-service";
import { demoMembers } from "@/lib/mock-data/five-person-trip";
import { MockServiceError } from "@/lib/mock-services/errors";
import {
  getMockStore,
  getRequestMemberId,
  isDemoTrip,
} from "@/lib/mock-services/store";
import { notifyTripLiveSync } from "@/lib/services/live-sync-service";
import type { FinalTripPlan, TripTaskItem } from "@/types/trip";

export const CreateTripTaskSchema = z.object({
  title: z.string().trim().min(1).max(120),
  category: z.enum(["gear", "booking", "ticket", "other"]).default("other"),
  ownerMemberId: z.string().trim().min(1).nullable().optional(),
  dueAt: z.string().datetime({ offset: true }).optional(),
});

export const UpdateTripTaskSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  category: z.enum(["gear", "booking", "ticket", "other"]).optional(),
  ownerMemberId: z.string().trim().min(1).nullable().optional(),
  status: z.enum(["todo", "in_progress", "done"]).optional(),
});

function inferTaskCategory(title: string): TripTaskItem["category"] {
  if (/票|车次|高铁|航班|预约/.test(title)) return "ticket";
  if (/订|民宿|酒店|住宿|餐厅/.test(title)) return "booking";
  if (/带|雨伞|伞|充电宝|防晒|证件|药|外套/.test(title)) return "gear";
  return "other";
}

async function seedTasksFromPublishedVersion(
  tripId: string,
  currentVersion: number,
  fallbackDueAt: string,
): Promise<TripTaskItem[]> {
  if (currentVersion <= 0) return [];
  const version = await prisma.planVersion.findUnique({
    where: {
      tripId_version: {
        tripId,
        version: currentVersion,
      },
    },
    select: { snapshotJson: true },
  });
  if (!version) return [];
  try {
    const finalPlan = JSON.parse(version.snapshotJson) as FinalTripPlan;
    const nowIso = new Date().toISOString();
    return (finalPlan.tasks ?? []).map((task) => ({
      id: task.id,
      title: task.title,
      category: inferTaskCategory(task.title),
      ownerMemberId: task.ownerMemberId ?? null,
      dueAt: task.dueAt || fallbackDueAt,
      status: task.status === "canceled" ? "done" : (task.status ?? "todo"),
      updatedAt: nowIso,
    }));
  } catch {
    return [];
  }
}

async function resolveTaskTripContext(request: Request, tripId: string) {
  if (isDemoTrip(tripId) || !isDatabaseMode()) {
    if (!isDemoTrip(tripId)) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const actorId = getRequestMemberId(request);
    const actor = demoMembers.find((m) => m.id === actorId);
    if (!actor) {
      throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
    }
    return {
      isDemo: true,
      tripId,
      actor: { id: actor.id, role: actor.role },
      memberIds: new Set(demoMembers.map((m) => m.id)),
      defaultDueAt: "2026-12-05T08:00:00+08:00",
    };
  }

  const context = await getActiveMemberContext(request, tripId);
  const members = await prisma.member.findMany({
    where: { tripId },
    select: { id: true },
  });
  return {
    isDemo: false,
    tripId,
    actor: {
      id: context.member.id,
      role: context.member.role === "organizer" ? "organizer" : "member",
    },
    memberIds: new Set(members.map((m) => m.id)),
    defaultDueAt: context.trip.startAt.toISOString(),
  };
}

export async function listTripTasks(
  request: Request,
  tripId: string,
): Promise<{ tasks: TripTaskItem[] }> {
  const ctx = await resolveTaskTripContext(request, tripId);
  if (ctx.isDemo) {
    return { tasks: getMockStore().tasks };
  }

  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: {
      workspaceJson: true,
      currentVersion: true,
      startAt: true,
    },
  });
  if (!trip) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
  }
  const stored = parseWorkspaceJson(trip.workspaceJson);
  if (Array.isArray(stored.tasks)) {
    return { tasks: stored.tasks };
  }
  const seeded = await seedTasksFromPublishedVersion(
    tripId,
    trip.currentVersion,
    trip.startAt.toISOString(),
  );
  return { tasks: seeded };
}

export async function createTripTask(
  request: Request,
  tripId: string,
  body: unknown,
): Promise<{ task: TripTaskItem; tasks: TripTaskItem[] }> {
  const ctx = await resolveTaskTripContext(request, tripId);
  const parsed = CreateTripTaskSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "任务参数不合法",
      issue?.path.join("."),
    );
  }
  const input = parsed.data;
  if (input.ownerMemberId && !ctx.memberIds.has(input.ownerMemberId)) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      "负责人必须属于当前旅行",
      "ownerMemberId",
    );
  }
  const nowIso = new Date().toISOString();
  const task: TripTaskItem = {
    id: `task-${randomUUID().slice(0, 12)}`,
    title: input.title,
    category:
      input.category !== "other"
        ? input.category
        : inferTaskCategory(input.title),
    ownerMemberId:
      input.ownerMemberId === undefined ? ctx.actor.id : input.ownerMemberId,
    dueAt: input.dueAt ?? ctx.defaultDueAt,
    status: "todo",
    updatedAt: nowIso,
  };

  if (ctx.isDemo) {
    const store = getMockStore();
    store.tasks = [...store.tasks, task];
    return { task, tasks: store.tasks };
  }

  const tasks = await prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findUnique({
      where: { id: tripId },
      select: { workspaceJson: true, currentVersion: true, startAt: true },
    });
    if (!trip) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const stored = parseWorkspaceJson(trip.workspaceJson);
    const existing = Array.isArray(stored.tasks)
      ? stored.tasks
      : await seedTasksFromPublishedVersion(
          tripId,
          trip.currentVersion,
          trip.startAt.toISOString(),
        );
    const nextTasks = [...existing, task];
    await tx.trip.update({
      where: { id: tripId },
      data: {
        workspaceJson: JSON.stringify({
          ...stored,
          tasks: nextTasks,
        }),
      },
    });
    return nextTasks;
  });

  notifyTripLiveSync(tripId);
  return { task, tasks };
}

export async function updateTripTask(
  request: Request,
  tripId: string,
  taskId: string,
  body: unknown,
): Promise<{ task: TripTaskItem; tasks: TripTaskItem[] }> {
  const ctx = await resolveTaskTripContext(request, tripId);
  const parsed = UpdateTripTaskSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "任务更新参数不合法",
      issue?.path.join("."),
    );
  }
  const patch = parsed.data;
  if (
    patch.ownerMemberId !== undefined &&
    patch.ownerMemberId !== null &&
    !ctx.memberIds.has(patch.ownerMemberId)
  ) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      "负责人必须属于当前旅行",
      "ownerMemberId",
    );
  }

  const applyPatch = (list: TripTaskItem[]) => {
    const index = list.findIndex((item) => item.id === taskId);
    if (index < 0) {
      throw new MockServiceError(404, "TASK_NOT_FOUND", "找不到该分工任务");
    }
    const existing = list[index];
    const updated: TripTaskItem = {
      ...existing,
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.category !== undefined ? { category: patch.category } : {}),
      ...(patch.ownerMemberId !== undefined
        ? { ownerMemberId: patch.ownerMemberId }
        : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      updatedAt: new Date().toISOString(),
    };
    const nextTasks = [...list];
    nextTasks[index] = updated;
    return { updated, nextTasks };
  };

  if (ctx.isDemo) {
    const store = getMockStore();
    const { updated, nextTasks } = applyPatch(store.tasks);
    store.tasks = nextTasks;
    return { task: updated, tasks: nextTasks };
  }

  const result = await prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findUnique({
      where: { id: tripId },
      select: { workspaceJson: true, currentVersion: true, startAt: true },
    });
    if (!trip) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const stored = parseWorkspaceJson(trip.workspaceJson);
    const existing = Array.isArray(stored.tasks)
      ? stored.tasks
      : await seedTasksFromPublishedVersion(
          tripId,
          trip.currentVersion,
          trip.startAt.toISOString(),
        );
    const { updated, nextTasks } = applyPatch(existing);
    await tx.trip.update({
      where: { id: tripId },
      data: {
        workspaceJson: JSON.stringify({
          ...stored,
          tasks: nextTasks,
        }),
      },
    });
    return { updated, nextTasks };
  });

  notifyTripLiveSync(tripId);
  return { task: result.updated, tasks: result.nextTasks };
}

export async function deleteTripTask(
  request: Request,
  tripId: string,
  taskId: string,
): Promise<{ deletedTaskId: string; tasks: TripTaskItem[] }> {
  const ctx = await resolveTaskTripContext(request, tripId);

  const checkAndRemove = (list: TripTaskItem[]) => {
    const target = list.find((item) => item.id === taskId);
    if (!target) {
      throw new MockServiceError(404, "TASK_NOT_FOUND", "找不到该分工任务");
    }
    if (
      ctx.actor.role !== "organizer" &&
      target.ownerMemberId !== null &&
      target.ownerMemberId !== ctx.actor.id
    ) {
      throw new MockServiceError(
        403,
        "FORBIDDEN",
        "只能删除本人负责或由发起人管理的任务",
      );
    }
    return list.filter((item) => item.id !== taskId);
  };

  if (ctx.isDemo) {
    const store = getMockStore();
    store.tasks = checkAndRemove(store.tasks);
    return { deletedTaskId: taskId, tasks: store.tasks };
  }

  const nextTasks = await prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findUnique({
      where: { id: tripId },
      select: { workspaceJson: true, currentVersion: true, startAt: true },
    });
    if (!trip) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const stored = parseWorkspaceJson(trip.workspaceJson);
    const existing = Array.isArray(stored.tasks)
      ? stored.tasks
      : await seedTasksFromPublishedVersion(
          tripId,
          trip.currentVersion,
          trip.startAt.toISOString(),
        );
    const remaining = checkAndRemove(existing);
    await tx.trip.update({
      where: { id: tripId },
      data: {
        workspaceJson: JSON.stringify({
          ...stored,
          tasks: remaining,
        }),
      },
    });
    return remaining;
  });

  notifyTripLiveSync(tripId);
  return { deletedTaskId: taskId, tasks: nextTasks };
}
