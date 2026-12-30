"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as awarenessProtocol from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";

import {
  applyTripPlanToYDoc,
  readTripPlanFromYDoc,
  type CollaboratorAwareness,
} from "@/lib/collab/yjs-trip-doc";
import type { TripPlan } from "@/types/editorial-trip";

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

export type CollabStatus = "local" | "connecting" | "connected" | "reconnecting";

export function useYjsTripCollab(params: {
  tripId: string;
  enabled: boolean;
  trip: TripPlan;
  onRemoteTripUpdate: (nextTrip: TripPlan) => void;
  activeDayIndex: number;
  selectedItemId: string | null;
  hoveredItemId: string | null;
}) {
  const [status, setStatus] = useState<CollabStatus>("local");
  const [collaborators, setCollaborators] = useState<CollaboratorAwareness[]>([]);

  const docRef = useRef<Y.Doc | null>(null);
  const awarenessRef = useRef<awarenessProtocol.Awareness | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const tripRef = useRef<TripPlan>(params.trip);
  const onRemoteRef = useRef(params.onRemoteTripUpdate);
  const selfRef = useRef<{ id: string; name: string; color: string } | null>(null);
  const suppressingLocalRef = useRef(false);

  useEffect(() => {
    tripRef.current = params.trip;
  }, [params.trip]);

  useEffect(() => {
    onRemoteRef.current = params.onRemoteTripUpdate;
  }, [params.onRemoteTripUpdate]);

  useEffect(() => {
    if (!params.enabled) {
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const doc = new Y.Doc();
    const awareness = new awarenessProtocol.Awareness(doc);
    docRef.current = doc;
    awarenessRef.current = awareness;

    const sendBinary = (payload: Uint8Array) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    };

    const handleDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === "remote") {
        suppressingLocalRef.current = true;
        try {
          onRemoteRef.current(readTripPlanFromYDoc(doc, tripRef.current));
        } finally {
          suppressingLocalRef.current = false;
        }
        return;
      }
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MSG_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      sendBinary(encoding.toUint8Array(encoder));
    };

    const handleAwarenessUpdate = (
      changes: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) => {
      const selfId = selfRef.current?.id;
      const peers: CollaboratorAwareness[] = [];
      for (const [, state] of awareness.getStates()) {
        const c = state?.collaborator as CollaboratorAwareness | undefined;
        if (!c || !c.memberId) continue;
        if (selfId && c.memberId === selfId) continue;
        peers.push(c);
      }
      setCollaborators(peers);

      if (origin !== "remote") {
        const changed = [...changes.added, ...changes.updated, ...changes.removed];
        if (changed.length > 0) {
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, MSG_AWARENESS);
          encoding.writeVarUint8Array(
            encoder,
            awarenessProtocol.encodeAwarenessUpdate(awareness, changed),
          );
          sendBinary(encoding.toUint8Array(encoder));
        }
      }
    };

    doc.on("update", handleDocUpdate);
    awareness.on("update", handleAwarenessUpdate);

    async function connect() {
      if (cancelled) return;
      setStatus(attempt === 0 ? "connecting" : "reconnecting");

      try {
        const res = await fetch(
          `/api/trips/${encodeURIComponent(params.tripId)}/collab-token`,
        );
        if (!res.ok) {
          setStatus("local");
          return;
        }
        const json = (await res.json()) as {
          data?: {
            token: string;
            wsUrl: string;
            member: { id: string; name: string; color: string };
          };
        };
        if (!json.data || cancelled) {
          setStatus("local");
          return;
        }

        selfRef.current = json.data.member;
        const baseWs = json.data.wsUrl.replace(/\/+$/, "");
        const ws = new WebSocket(
          `${baseWs}/${encodeURIComponent(params.tripId)}?token=${encodeURIComponent(json.data.token)}`,
        );
        ws.binaryType = "arraybuffer";
        wsRef.current = ws;

        ws.onopen = () => {
          attempt = 0;
          setStatus("connected");
          // Initialize local doc state if empty
          if (doc.getArray("days").length === 0) {
            applyTripPlanToYDoc(doc, tripRef.current, "local");
          }
          // Send SyncStep1
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, MSG_SYNC);
          syncProtocol.writeSyncStep1(encoder, doc);
          sendBinary(encoding.toUint8Array(encoder));

          awareness.setLocalStateField("collaborator", {
            memberId: json.data!.member.id,
            name: json.data!.member.name,
            color: json.data!.member.color,
            activeDayIndex: params.activeDayIndex,
            selectedItemId: params.selectedItemId,
            hoveredItemId: params.hoveredItemId,
            updatedAt: Date.now(),
          } satisfies CollaboratorAwareness);
        };

        ws.onmessage = (event) => {
          if (!(event.data instanceof ArrayBuffer)) return;
          const decoder = decoding.createDecoder(new Uint8Array(event.data));
          const messageType = decoding.readVarUint(decoder);

          if (messageType === MSG_SYNC) {
            const replyEncoder = encoding.createEncoder();
            encoding.writeVarUint(replyEncoder, MSG_SYNC);
            syncProtocol.readSyncMessage(decoder, replyEncoder, doc, "remote");
            if (encoding.length(replyEncoder) > 1) {
              sendBinary(encoding.toUint8Array(replyEncoder));
            }
          } else if (messageType === MSG_AWARENESS) {
            const update = decoding.readVarUint8Array(decoder);
            awarenessProtocol.applyAwarenessUpdate(awareness, update, "remote");
          }
        };

        ws.onclose = () => {
          if (cancelled) return;
          attempt += 1;
          setStatus("reconnecting");
          const delayMs = Math.min(15_000, 1000 * 2 ** Math.min(attempt, 4));
          reconnectTimer = setTimeout(() => {
            void connect();
          }, delayMs);
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        setStatus("local");
      }
    }

    void connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      doc.off("update", handleDocUpdate);
      awareness.off("update", handleAwarenessUpdate);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      doc.destroy();
      docRef.current = null;
      awarenessRef.current = null;
      setCollaborators([]);
      setStatus("local");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.enabled, params.tripId]);

  useEffect(() => {
    const awareness = awarenessRef.current;
    const self = selfRef.current;
    if (!awareness || !self || status !== "connected") return;
    awareness.setLocalStateField("collaborator", {
      memberId: self.id,
      name: self.name,
      color: self.color,
      activeDayIndex: params.activeDayIndex,
      selectedItemId: params.selectedItemId,
      hoveredItemId: params.hoveredItemId,
      updatedAt: Date.now(),
    } satisfies CollaboratorAwareness);
  }, [params.activeDayIndex, params.selectedItemId, params.hoveredItemId, status]);

  const broadcastTripChange = useCallback((nextTrip: TripPlan) => {
    const doc = docRef.current;
    if (!doc || suppressingLocalRef.current) return;
    applyTripPlanToYDoc(doc, nextTrip, "local");
  }, []);

  return {
    status,
    collaborators,
    broadcastTripChange,
  };
}
