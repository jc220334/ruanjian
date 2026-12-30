import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { resolveAuthenticatedUser } from "@/lib/auth/account-service";
import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { enqueueJob, isQueueAvailable } from "@/lib/infra/queue";
import { upsertKnowledgeDocumentsToPg } from "@/lib/rag/pgvector-store";
import type { KnowledgeDocument } from "@/lib/rag/types";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

async function requireAdmin(request: Request): Promise<boolean> {
  const adminToken = process.env.ADMIN_API_TOKEN?.trim();
  const auth = request.headers.get("authorization") ?? "";
  if (adminToken && auth.toLowerCase().startsWith("bearer ")) {
    const provided = Buffer.from(auth.slice(7).trim());
    const expected = Buffer.from(adminToken);
    if (
      provided.length === expected.length &&
      timingSafeEqual(provided, expected)
    ) {
      return true;
    }
  }
  const user = await resolveAuthenticatedUser(request);
  return user?.role === "admin";
}

const knowledgeDocSchema = z.object({
  id: z.string().trim().min(1).max(120),
  kind: z.enum([
    "destination_guide",
    "attraction_rule",
    "rain_fallback",
    "seasonal_tip",
  ]),
  city: z.string().trim().min(1).max(40),
  region: z.string().trim().min(1).max(80).optional(),
  attractionName: z.string().trim().max(120).optional(),
  title: z.string().trim().min(1).max(120),
  summary: z.string().trim().min(1).max(500),
  content: z.string().trim().min(1).max(5000),
  themes: z.array(z.string().trim()).default([]),
  tips: z.array(z.string().trim()).default([]),
  risks: z.array(z.string().trim()).default([]),
  openingHours: z.string().trim().max(200).optional(),
  closedWeekdays: z.array(z.number().int().min(0).max(6)).optional(),
  reservationHint: z.string().trim().max(200).optional(),
  rainFriendly: z.boolean().default(false),
  indoorAlternative: z.boolean().default(false),
  sourceTitle: z.string().trim().min(1).max(120),
  sourceUrl: z.string().url().optional(),
  checkedAt: z.string().trim().min(4).max(40),
  confidence: z.enum(["cached", "estimated"]).default("cached"),
});

export async function GET(request: Request) {
  if (!(await requireAdmin(request))) {
    return apiError(403, "FORBIDDEN", "需要管理员权限或 ADMIN_API_TOKEN");
  }
  if (!isDatabaseMode()) {
    return apiSuccess({ documents: [], mode: "mock" });
  }
  try {
    const city = new URL(request.url).searchParams.get("city") ?? undefined;
    const documents = await prisma.knowledgeDocumentRecord.findMany({
      ...(city ? { where: { city } } : {}),
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return apiSuccess({ documents });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  if (!(await requireAdmin(request))) {
    return apiError(403, "FORBIDDEN", "需要管理员权限或 ADMIN_API_TOKEN");
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = z
    .object({ documents: z.array(knowledgeDocSchema).min(1).max(200) })
    .safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "知识文档格式不合法",
    );
  }

  try {
    const docs: KnowledgeDocument[] = parsed.data.documents.map((d) => ({
      id: d.id,
      kind: d.kind,
      city: d.city,
      region: d.region ?? d.city,
      ...(d.attractionName ? { attractionName: d.attractionName } : {}),
      title: d.title,
      summary: d.summary,
      content: d.content,
      themes: d.themes,
      suitableMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      tips: d.tips,
      risks: d.risks,
      ...(d.openingHours ? { openingHours: d.openingHours } : {}),
      ...(d.closedWeekdays ? { closedWeekdays: d.closedWeekdays } : {}),
      ...(d.reservationHint ? { reservationHint: d.reservationHint } : {}),
      rainFriendly: d.rainFriendly,
      indoorAlternative: d.indoorAlternative,
      source: {
        title: d.sourceTitle,
        ...(d.sourceUrl ? { url: d.sourceUrl } : {}),
        checkedAt: d.checkedAt,
      },
      confidence: d.confidence,
    }));

    const result = await upsertKnowledgeDocumentsToPg(docs);
    let reindexJobId: string | null = null;
    if (isQueueAvailable() && isDatabaseMode()) {
      const queued = await enqueueJob({
        queueName: "rag-reindex",
        name: "reindex-knowledge",
        data: { count: docs.length, ids: docs.map((d) => d.id) },
      });
      reindexJobId = queued.jobId;
    }

    return apiSuccess({ ...result, reindexJobId }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
