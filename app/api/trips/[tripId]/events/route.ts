import { apiSuccess } from "@/lib/api-response";
import { authorizeMapAccess } from "@/lib/maps/map-access";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import {
  getLiveSyncSnapshot,
  subscribeTripLiveSync,
} from "@/lib/services/live-sync-service";

export const dynamic = "force-dynamic";

const HEARTBEAT_INTERVAL_MS = 15_000;

function wantsJsonSnapshot(request: Request): boolean {
  const url = new URL(request.url);
  if (url.searchParams.get("mode")?.trim().toLowerCase() === "snapshot") {
    return true;
  }
  const accept = request.headers.get("accept")?.toLowerCase() ?? "";
  return accept.includes("application/json") && !accept.includes("text/event-stream");
}

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const { tripId } = await context.params;
  await authorizeMapAccess({ request, tripId });
  if (!isDatabaseMode()) {
    return Response.json(
      {
        error: {
          code: "LIVE_SYNC_UNAVAILABLE",
          message: "演示模式不支持实时同步",
        },
      },
      { status: 400 },
    );
  }

  const initialSnapshot = await getLiveSyncSnapshot(tripId);
  if (!initialSnapshot) {
    return Response.json(
      {
        error: {
          code: "TRIP_NOT_FOUND",
          message: "找不到该旅行",
        },
      },
      { status: 404 },
    );
  }

  if (wantsJsonSnapshot(request)) {
    return apiSuccess({ snapshot: initialSnapshot });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let unsubscribe: (() => void) | null = null;
      let heartbeat: ReturnType<typeof setInterval> | null = null;

      const close = () => {
        if (closed) return;
        closed = true;
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
        try {
          controller.close();
        } catch {
          // Stream may already be closed by the client.
        }
      };

      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(
              `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
            ),
          );
        } catch {
          close();
        }
      };

      send("shared-state", initialSnapshot);

      unsubscribe = subscribeTripLiveSync(
        tripId,
        {
          onSnapshot: (snapshot) => send("shared-state", snapshot),
          onError: () =>
            send("sync-error", {
              code: "LIVE_SYNC_POLL_FAILED",
              message: "共享状态刷新失败",
            }),
          onClose: close,
        },
        { initialRevision: initialSnapshot.revision },
      );

      heartbeat = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(": heartbeat\n\n"));
          } catch {
            close();
          }
        }
      }, HEARTBEAT_INTERVAL_MS);

      request.signal.addEventListener("abort", close, { once: true });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
