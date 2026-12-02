import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { getHealthStatus } from "@/lib/health";

export const dynamic = "force-dynamic";

export async function GET() {
  const base = getHealthStatus();

  if (process.env.TRIP_DATA_MODE !== "db") {
    return NextResponse.json(
      {
        ...base,
        database: "not_required" as const,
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
    return NextResponse.json(
      {
        ...base,
        database: "ok" as const,
      },
      {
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
