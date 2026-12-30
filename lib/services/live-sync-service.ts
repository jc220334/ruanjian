import { prisma } from "@/lib/db";
import {
  isRedisConfigured,
  redisPublish,
  redisSubscribe,
} from "@/lib/infra/redis";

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
  unsubscribeRedis: (() => Promise<void>) | null;
  lastRevision: string | null;
  refreshing: boolean;
  pendingNotify: boolean;
};

type LiveSyncHubState = {
  rooms: Map<string, TripLiveSyncRoom>;
  inFlight: Map<string, Promise<LiveSyncSnapshot | null>>;
};

const DEFAULT_FALLBACK_POLL_INTERVAL_MS = 2_500;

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

export function liveSyncChannel(tripId: string): string {
  return `trip:live-sync:${tripId}`;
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
        GREATEST(
          t."updatedAt",
          COALESCE((SELECT MAX("updatedAt") FROM "Plan" WHERE "tripId" = ${tripId}), TIMESTAMP '1970-01-01 00:00:00'),
          COALESCE((SELECT MAX("updatedAt") FROM "Member" WHERE "tripId" = ${tripId}), TIMESTAMP '1970-01-01 00:00:00'),
          COALESCE((SELECT MAX("updatedAt") FROM "ConflictConfirmation" WHERE "tripId" = ${tripId}), TIMESTAMP '1970-01-01 00:00:00'),
          COALESCE((SELECT MAX("updatedAt") FROM "CostItem" WHERE "tripId" = ${tripId}), TIMESTAMP '1970-01-01 00:00:00'),
          COALESCE((SELECT MAX("updatedAt") FROM "PlanVote" WHERE "tripId" = ${tripId}), TIMESTAMP '1970-01-01 00:00:00'),
          COALESCE((SELECT MAX("updatedAt") FROM "UserTransportEvidence" WHERE "tripId" = ${tripId}), TIMESTAMP '1970-01-01 00:00:00'),
          COALESCE((SELECT MAX("updatedAt") FROM "ChangeEventRecord" WHERE "tripId" = ${tripId}), TIMESTAMP '1970-01-01 00:00:00'),
          COALESCE((SELECT MAX("createdAt") FROM "Notification" WHERE "tripId" = ${tripId}), TIMESTAMP '1970-01-01 00:00:00')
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
      if (room.unsubscribeRedis) {
        void room.unsubscribeRedis();
        room.unsubscribeRedis = null;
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
      unsubscribeRedis: null,
      lastRevision: options.initialRevision ?? null,
      refreshing: false,
      pendingNotify: false,
    };
    hub.rooms.set(tripId, room);
  } else if (room.lastRevision === null && options.initialRevision !== undefined) {
    room.lastRevision = options.initialRevision;
  }

  room.listeners.add(listener);

  if (isRedisConfigured()) {
    // Production mode: Redis Pub/Sub push without polling the DB every 2.5s
    if (!room.unsubscribeRedis) {
      const activeRoom = room;
      void redisSubscribe(liveSyncChannel(tripId), (message) => {
        try {
          const parsed = JSON.parse(message) as { snapshot?: LiveSyncSnapshot };
          if (parsed.snapshot) {
            if (parsed.snapshot.revision !== activeRoom.lastRevision) {
              activeRoom.lastRevision = parsed.snapshot.revision;
              for (const fn of Array.from(activeRoom.listeners)) {
                fn.onSnapshot(parsed.snapshot);
              }
            }
            return;
          }
        } catch {
          // Fall through to snapshot fetch
        }
        void refreshRoom(tripId, activeRoom);
      }).then((unsub) => {
        if (activeRoom.listeners.size === 0) {
          void unsub();
        } else {
          activeRoom.unsubscribeRedis = unsub;
        }
      });
    }
  } else if (!room.timer) {
    // Fallback strictly for single-instance/test mode without REDIS_URL
    const activeRoom = room;
    const interval = options.pollIntervalMs ?? DEFAULT_FALLBACK_POLL_INTERVAL_MS;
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
      if (currentRoom.unsubscribeRedis) {
        void currentRoom.unsubscribeRedis();
        currentRoom.unsubscribeRedis = null;
      }
      hub.rooms.delete(tripId);
    }
  };
}

export function notifyTripLiveSync(tripId: string, snapshot?: LiveSyncSnapshot): void {
  if (isRedisConfigured()) {
    void redisPublish(
      liveSyncChannel(tripId),
      JSON.stringify({ tripId, ts: Date.now(), ...(snapshot ? { snapshot } : {}) }),
    );
  }
  const room = getHub().rooms.get(tripId);
  if (!room || room.listeners.size === 0) return;
  void refreshRoom(tripId, room);
}

export function getActiveLiveSyncSubscriberCount(tripId: string): number {
  return getHub().rooms.get(tripId)?.listeners.size ?? 0;
}
