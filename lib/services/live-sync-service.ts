import { prisma } from "@/lib/db";

export type LiveSyncSnapshot = {
  tripId: string;
  revision: string;
  currentVersion: number;
  currentPlanId: string | null;
  status: string;
  updatedAt: string;
};

type LiveSyncListener = {
  onSnapshot: (snapshot: LiveSyncSnapshot) => void;
  onError?: (error: unknown) => void;
  onClose?: () => void;
};

type TripLiveSyncRoom = {
  listeners: Set<LiveSyncListener>;
  timer: ReturnType<typeof setInterval> | null;
  lastRevision: string | null;
  refreshing: boolean;
  pendingNotify: boolean;
};

type LiveSyncHubState = {
  rooms: Map<string, TripLiveSyncRoom>;
  inFlight: Map<string, Promise<LiveSyncSnapshot | null>>;
};

const DEFAULT_POLL_INTERVAL_MS = 2_500;

const globalLiveSync = globalThis as typeof globalThis & {
  __weekendLiveSyncHub?: LiveSyncHubState;
};

function getHub(): LiveSyncHubState {
  if (!globalLiveSync.__weekendLiveSyncHub) {
    globalLiveSync.__weekendLiveSyncHub = {
      rooms: new Map(),
      inFlight: new Map(),
    };
  }
  return globalLiveSync.__weekendLiveSyncHub;
}

function normalizeTimestampToIso(value: bigint | number | string | Date | null): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return new Date(Number(value)).toISOString();
  if (typeof value === "number") return new Date(value).toISOString();
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? value : new Date(parsed).toISOString();
  }
  return new Date(0).toISOString();
}

function normalizeRevision(
  rawRevision: bigint | number | string | Date | null,
  fallbackIso: string,
): string {
  if (rawRevision instanceof Date) return rawRevision.getTime().toString();
  if (typeof rawRevision === "bigint") return rawRevision.toString();
  if (typeof rawRevision === "number") return rawRevision.toString();
  if (typeof rawRevision === "string" && rawRevision.length > 0 && rawRevision !== "0") {
    return rawRevision;
  }
  return fallbackIso;
}

export async function getLiveSyncSnapshot(
  tripId: string,
): Promise<LiveSyncSnapshot | null> {
  const hub = getHub();
  const existing = hub.inFlight.get(tripId);
  if (existing) {
    return existing;
  }

  const queryPromise = (async (): Promise<LiveSyncSnapshot | null> => {
    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        currentVersion: number | bigint;
        currentPlanId: string | null;
        status: string;
        updatedAt: bigint | number | string | Date;
        revision: bigint | number | string | Date | null;
      }>
    >`
      SELECT
        t."id" AS "id",
        t."currentVersion" AS "currentVersion",
        t."currentPlanId" AS "currentPlanId",
        t."status" AS "status",
        t."updatedAt" AS "updatedAt",
        MAX(
          t."updatedAt",
          COALESCE((SELECT MAX("updatedAt") FROM "Plan" WHERE "tripId" = ${tripId}), 0),
          COALESCE((SELECT MAX("updatedAt") FROM "Member" WHERE "tripId" = ${tripId}), 0),
          COALESCE((SELECT MAX("updatedAt") FROM "ConflictConfirmation" WHERE "tripId" = ${tripId}), 0),
          COALESCE((SELECT MAX("updatedAt") FROM "CostItem" WHERE "tripId" = ${tripId}), 0),
          COALESCE((SELECT MAX("updatedAt") FROM "PlanVote" WHERE "tripId" = ${tripId}), 0),
          COALESCE((SELECT MAX("updatedAt") FROM "UserTransportEvidence" WHERE "tripId" = ${tripId}), 0),
          COALESCE((SELECT MAX("updatedAt") FROM "ChangeEventRecord" WHERE "tripId" = ${tripId}), 0),
          COALESCE((SELECT MAX("createdAt") FROM "Notification" WHERE "tripId" = ${tripId}), 0)
        ) AS "revision"
      FROM "Trip" t
      WHERE t."id" = ${tripId}
      LIMIT 1
    `;
    const row = rows[0];
    if (!row) return null;

    const updatedAtIso = normalizeTimestampToIso(row.updatedAt);
    return {
      tripId: row.id,
      revision: normalizeRevision(row.revision, updatedAtIso),
      currentVersion:
        typeof row.currentVersion === "bigint"
          ? Number(row.currentVersion)
          : row.currentVersion,
      currentPlanId: row.currentPlanId,
      status: row.status,
      updatedAt: updatedAtIso,
    };
  })();

  hub.inFlight.set(tripId, queryPromise);
  try {
    return await queryPromise;
  } finally {
    if (hub.inFlight.get(tripId) === queryPromise) {
      hub.inFlight.delete(tripId);
    }
  }
}

async function refreshRoom(tripId: string, room: TripLiveSyncRoom): Promise<void> {
  if (room.listeners.size === 0) return;
  if (room.refreshing) {
    room.pendingNotify = true;
    return;
  }
  room.refreshing = true;
  try {
    const snapshot = await getLiveSyncSnapshot(tripId);
    if (room.listeners.size === 0) return;
    if (!snapshot) {
      for (const listener of Array.from(room.listeners)) {
        listener.onClose?.();
      }
      if (room.timer) {
        clearInterval(room.timer);
        room.timer = null;
      }
      getHub().rooms.delete(tripId);
      return;
    }
    if (snapshot.revision !== room.lastRevision) {
      room.lastRevision = snapshot.revision;
      for (const listener of Array.from(room.listeners)) {
        listener.onSnapshot(snapshot);
      }
    }
  } catch (error) {
    for (const listener of Array.from(room.listeners)) {
      listener.onError?.(error);
    }
  } finally {
    room.refreshing = false;
    if (room.pendingNotify && room.listeners.size > 0) {
      room.pendingNotify = false;
      void refreshRoom(tripId, room);
    }
  }
}

export function subscribeTripLiveSync(
  tripId: string,
  listener: LiveSyncListener,
  options: {
    initialRevision?: string;
    pollIntervalMs?: number;
  } = {},
): () => void {
  const hub = getHub();
  let room = hub.rooms.get(tripId);
  if (!room) {
    room = {
      listeners: new Set(),
      timer: null,
      lastRevision: options.initialRevision ?? null,
      refreshing: false,
      pendingNotify: false,
    };
    hub.rooms.set(tripId, room);
  } else if (room.lastRevision === null && options.initialRevision !== undefined) {
    room.lastRevision = options.initialRevision;
  }

  room.listeners.add(listener);
  if (!room.timer) {
    const activeRoom = room;
    const interval = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    activeRoom.timer = setInterval(() => {
      void refreshRoom(tripId, activeRoom);
    }, interval);
  }

  return () => {
    const currentRoom = hub.rooms.get(tripId);
    if (!currentRoom) return;
    currentRoom.listeners.delete(listener);
    if (currentRoom.listeners.size === 0) {
      if (currentRoom.timer) {
        clearInterval(currentRoom.timer);
        currentRoom.timer = null;
      }
      hub.rooms.delete(tripId);
    }
  };
}

export function notifyTripLiveSync(tripId: string): void {
  const room = getHub().rooms.get(tripId);
  if (!room || room.listeners.size === 0) return;
  void refreshRoom(tripId, room);
}

export function getActiveLiveSyncSubscriberCount(tripId: string): number {
  return getHub().rooms.get(tripId)?.listeners.size ?? 0;
}
