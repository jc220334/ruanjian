import { authorizeMapAccess } from "@/lib/maps/map-access";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { getLiveSyncSnapshot } from "@/lib/services/live-sync-service";

export const dynamic = "force-dynamic";

const POLL_INTERVAL_MS = 2_500;
const HEARTBEAT_INTERVAL_MS = 15_000;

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

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let lastRevision = initialSnapshot.revision;
      let ticking = false;
      const timers: {
        poll?: ReturnType<typeof setInterval>;
        heartbeat?: ReturnType<typeof setInterval>;
      } = {};

      const close = () => {
        if (closed) return;
        closed = true;
        if (timers.poll) clearInterval(timers.poll);
        if (timers.heartbeat) clearInterval(timers.heartbeat);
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

      const tick = async () => {
        if (closed || ticking) return;
        ticking = true;
        try {
          const snapshot = await getLiveSyncSnapshot(tripId);
          if (!snapshot) {
            close();
            return;
          }
          if (snapshot.revision !== lastRevision) {
            lastRevision = snapshot.revision;
            send("shared-state", snapshot);
          }
        } catch {
          send("sync-error", {
            code: "LIVE_SYNC_POLL_FAILED",
            message: "共享状态刷新失败",
          });
        } finally {
          ticking = false;
        }
      };

      send("shared-state", initialSnapshot);
      timers.poll = setInterval(() => void tick(), POLL_INTERVAL_MS);
      timers.heartbeat = setInterval(() => {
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
