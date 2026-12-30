import { timingSafeEqual } from "node:crypto";

import { renderPrometheusMetrics } from "@/lib/infra/telemetry";

export const dynamic = "force-dynamic";

function isAuthorized(request: Request): boolean {
  const configuredToken = process.env.METRICS_BEARER_TOKEN?.trim();
  if (!configuredToken) {
    return process.env.NODE_ENV !== "production";
  }
  const auth = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (!match) return false;
  const supplied = Buffer.from(match[1]!.trim());
  const expected = Buffer.from(configuredToken);
  if (supplied.length !== expected.length) return false;
  return timingSafeEqual(supplied, expected);
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const body = renderPrometheusMetrics();
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
