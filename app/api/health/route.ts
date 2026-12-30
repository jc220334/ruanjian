import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { getHealthStatus } from "@/lib/health";
import { checkRedisHealth } from "@/lib/infra/redis";

export const dynamic = "force-dynamic";

export async function GET() {
  const base = getHealthStatus();
  const redis = await checkRedisHealth();

  if (process.env.TRIP_DATA_MODE !== "db") {
    return NextResponse.json(
      {
        ...base,
        database: "not_required" as const,
        redis,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
    const isDegraded = redis === "unavailable";
    return NextResponse.json(
      {
        ...base,
        status: isDegraded ? ("degraded" as const) : ("ok" as const),
        database: "ok" as const,
        redis,
      },
      {
        status: isDegraded ? 503 : 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch {
    return NextResponse.json(
      {
        ...base,
        status: "degraded" as const,
        database: "unavailable" as const,
        redis,
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }
}
