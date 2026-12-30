import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { WebSocketServer, type WebSocket } from "ws";
import * as awarenessProtocol from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";

import { verifyCollabToken } from "../lib/collab/collab-token";
import { prisma } from "../lib/db";
import { logger } from "../lib/infra/logger";
import { isRedisConfigured, redisPublish, redisSubscribe } from "../lib/infra/redis";

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;
const PERSIST_DEBOUNCE_MS = 1_500;
const INSTANCE_ID = randomUUID();
const PORT = Number(process.env.COLLAB_PORT ?? 3001);

type CollabRoom = {
  tripId: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  clients: Map<WebSocket, Set<number>>;
  persistTimer: ReturnType<typeof setTimeout> | null;
  dirty: boolean;
  unsubscribeRedis: (() => Promise<void>) | null;
  loaded: Promise<void>;
};

const rooms = new Map<string, CollabRoom>();

function collabRedisChannel(tripId: string): string {
  return `collab:yjs:${tripId}`;
}

async function persistRoomState(room: CollabRoom): Promise<void> {
  if (!room.dirty) return;
  room.dirty = false;
  const state = Buffer.from(Y.encodeStateAsUpdate(room.doc));
  try {
    await prisma.canvasDocument.upsert({
      where: { tripId: room.tripId },
      create: {
        tripId: room.tripId,
        state,
        version: 1,
      },
      update: {
        state,
        version: { increment: 1 },
      },
    });
  } catch (err) {
    room.dirty = true;
    logger.error({ err, tripId: room.tripId }, "Failed to persist Yjs canvas document");
  }
}

function schedulePersist(room: CollabRoom): void {
  room.dirty = true;
  if (room.persistTimer) return;
  room.persistTimer = setTimeout(() => {
    room.persistTimer = null;
    void persistRoomState(room);
  }, PERSIST_DEBOUNCE_MS);
}

function broadcastBinary(
  room: CollabRoom,
  payload: Uint8Array,
  exclude?: WebSocket,
): void {
  for (const ws of room.clients.keys()) {
    if (ws === exclude) continue;
    if (ws.readyState === ws.OPEN) {
      ws.send(payload);
    }
  }
}

function encodeSyncUpdateMessage(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

function encodeAwarenessMessage(
  awareness: awarenessProtocol.Awareness,
  clients: number[],
): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_AWARENESS);
  encoding.writeVarUint8Array(
    encoder,
    awarenessProtocol.encodeAwarenessUpdate(awareness, clients),
  );
  return encoding.toUint8Array(encoder);
}

async function getOrCreateRoom(tripId: string): Promise<CollabRoom> {
  const existing = rooms.get(tripId);
  if (existing) {
    await existing.loaded;
    return existing;
  }

  const doc = new Y.Doc();
  const awareness = new awarenessProtocol.Awareness(doc);
  const room: CollabRoom = {
    tripId,
    doc,
    awareness,
    clients: new Map(),
    persistTimer: null,
    dirty: false,
    unsubscribeRedis: null,
    loaded: Promise.resolve(),
  };

  doc.on("update", (update: Uint8Array, origin: unknown) => {
    // Broadcast to local peers
    const msg = encodeSyncUpdateMessage(update);
    broadcastBinary(room, msg, origin as WebSocket | undefined);
    // Persist & publish to other collab instances when update didn't come from Redis/DB
    if (origin !== "redis" && origin !== "db") {
      schedulePersist(room);
      if (isRedisConfigured()) {
        void redisPublish(
          collabRedisChannel(tripId),
          JSON.stringify({
            instanceId: INSTANCE_ID,
            kind: "update",
            data: Buffer.from(update).toString("base64"),
          }),
        );
      }
    }
  });

  awareness.on(
    "update",
    (
      changes: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) => {
      const changedClients = [...changes.added, ...changes.updated, ...changes.removed];
      if (changedClients.length === 0) return;

      if (origin && room.clients.has(origin as WebSocket)) {
        const controlled = room.clients.get(origin as WebSocket)!;
        for (const id of changes.added) controlled.add(id);
        for (const id of changes.removed) controlled.delete(id);
      }

      const encoded = encodeAwarenessMessage(awareness, changedClients);
      broadcastBinary(room, encoded);

      if (origin !== "redis" && isRedisConfigured()) {
        const awarenessBytes = awarenessProtocol.encodeAwarenessUpdate(
          awareness,
          changedClients,
        );
        void redisPublish(
          collabRedisChannel(tripId),
          JSON.stringify({
            instanceId: INSTANCE_ID,
            kind: "awareness",
            data: Buffer.from(awarenessBytes).toString("base64"),
          }),
        );
      }
    },
  );

  room.loaded = (async () => {
    try {
      const saved = await prisma.canvasDocument.findUnique({
        where: { tripId },
        select: { state: true },
      });
      if (saved?.state && saved.state.length > 0) {
        Y.applyUpdate(doc, new Uint8Array(saved.state), "db");
      }
    } catch (err) {
      logger.warn({ err, tripId }, "Failed to load persisted canvas document");
    }

    if (isRedisConfigured()) {
      room.unsubscribeRedis = await redisSubscribe(
        collabRedisChannel(tripId),
        (raw) => {
          try {
            const msg = JSON.parse(raw) as {
              instanceId: string;
              kind: "update" | "awareness";
              data: string;
            };
            if (msg.instanceId === INSTANCE_ID) return;
            const bytes = new Uint8Array(Buffer.from(msg.data, "base64"));
            if (msg.kind === "update") {
              Y.applyUpdate(doc, bytes, "redis");
            } else if (msg.kind === "awareness") {
              awarenessProtocol.applyAwarenessUpdate(awareness, bytes, "redis");
            }
          } catch (err) {
            logger.warn({ err, tripId }, "Invalid Redis collab broadcast message");
          }
        },
      );
    }
  })();

  rooms.set(tripId, room);
  await room.loaded;
  return room;
}

const httpServer = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        status: "ok",
        service: "collab-server",
        activeRooms: rooms.size,
      }),
    );
    return;
  }
  res.writeHead(404);
  res.end("Not Found");
});

const wss = new WebSocketServer({ noServer: true });

httpServer.on("upgrade", (req, socket, head) => {
  try {
    const reqUrl = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const match = /^\/collab\/([^/]+)$/.exec(reqUrl.pathname);
    if (!match) {
      socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
      socket.destroy();
      return;
    }
    const tripId = decodeURIComponent(match[1]!);
    const token = reqUrl.searchParams.get("token") ?? "";
    const claims = verifyCollabToken(token, tripId);
    if (!claims) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, tripId, claims.memberId);
    });
  } catch {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.destroy();
  }
});

wss.on("connection", (ws: WebSocket, tripId: string, memberId: string) => {
  void getOrCreateRoom(tripId).then((room) => {
    room.clients.set(ws, new Set());
    logger.info({ tripId, memberId, roomSize: room.clients.size }, "Collab client joined");

    // Send initial Sync Step 1
    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, MSG_SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, room.doc);
    ws.send(encoding.toUint8Array(syncEncoder));

    // Send current awareness states
    const awarenessStates = room.awareness.getStates();
    if (awarenessStates.size > 0) {
      ws.send(encodeAwarenessMessage(room.awareness, Array.from(awarenessStates.keys())));
    }

    ws.on("message", (raw) => {
      try {
        const message =
          raw instanceof ArrayBuffer
            ? new Uint8Array(raw)
            : Array.isArray(raw)
              ? new Uint8Array(Buffer.concat(raw))
              : new Uint8Array(raw);
        const decoder = decoding.createDecoder(message);
        const messageType = decoding.readVarUint(decoder);

        if (messageType === MSG_SYNC) {
          const replyEncoder = encoding.createEncoder();
          encoding.writeVarUint(replyEncoder, MSG_SYNC);
          syncProtocol.readSyncMessage(decoder, replyEncoder, room.doc, ws);
          if (encoding.length(replyEncoder) > 1) {
            ws.send(encoding.toUint8Array(replyEncoder));
          }
        } else if (messageType === MSG_AWARENESS) {
          const update = decoding.readVarUint8Array(decoder);
          awarenessProtocol.applyAwarenessUpdate(room.awareness, update, ws);
        }
      } catch (err) {
        logger.warn({ err, tripId }, "Failed to handle collab WS message");
      }
    });

    ws.on("close", () => {
      const controlled = room.clients.get(ws);
      room.clients.delete(ws);
      if (controlled && controlled.size > 0) {
        awarenessProtocol.removeAwarenessStates(
          room.awareness,
          Array.from(controlled),
          "disconnect",
        );
      }

      if (room.clients.size === 0) {
        if (room.persistTimer) {
          clearTimeout(room.persistTimer);
          room.persistTimer = null;
        }
        void persistRoomState(room).finally(() => {
          if (room.clients.size === 0) {
            if (room.unsubscribeRedis) {
              void room.unsubscribeRedis();
              room.unsubscribeRedis = null;
            }
            room.doc.destroy();
            rooms.delete(tripId);
          }
        });
      }
    });
  });
});

httpServer.listen(PORT, "0.0.0.0", () => {
  logger.info({ port: PORT }, "Yjs collaborative WebSocket server listening");
});

async function shutdown(signal: string) {
  logger.info({ signal }, "Shutting down collab server");
  const flushPromises: Promise<void>[] = [];
  for (const room of rooms.values()) {
    if (room.persistTimer) {
      clearTimeout(room.persistTimer);
      room.persistTimer = null;
    }
    flushPromises.push(persistRoomState(room));
  }
  await Promise.allSettled(flushPromises);
  wss.close();
  httpServer.close();
  await prisma.$disconnect().catch(() => undefined);
  process.exit(0);
}

process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
