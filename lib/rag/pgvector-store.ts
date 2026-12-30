import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { logger } from "@/lib/infra/logger";
import type {
  KnowledgeCitation,
  KnowledgeDocument,
  KnowledgeDocumentKind,
  RagRetrievalHit,
  RagRetrievalResult,
} from "@/lib/rag/types";

type PgKnowledgeRow = {
  id: string;
  kind: string;
  city: string;
  region: string | null;
  attractionName: string | null;
  title: string;
  summary: string;
  content: string;
  themesJson: string;
  tipsJson: string;
  risksJson: string;
  openingHours: string | null;
  closedWeekdaysJson: string | null;
  reservationHint: string | null;
  rainFriendly: boolean;
  indoorAlternative: boolean;
  sourceTitle: string;
  sourceUrl: string | null;
  checkedAt: string;
  confidence: string;
  semanticScore: number | null;
};

function parseJsonArray<T>(raw: string | null | undefined, fallback: T[]): T[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function formatVectorLiteral(vector: number[]): string {
  return `[${vector.map((n) => (Number.isFinite(n) ? Number(n.toFixed(6)) : 0)).join(",")}]`;
}

export function computeRrfScore(ranks: Array<number | null>, k = 60): number {
  let sum = 0;
  for (const rank of ranks) {
    if (rank !== null && rank >= 0) {
      sum += 1 / (k + rank + 1);
    }
  }
  return Number(sum.toFixed(6));
}

function rowToDocument(row: PgKnowledgeRow): KnowledgeDocument {
  const closed = parseJsonArray<number>(row.closedWeekdaysJson, []);
  return {
    id: row.id,
    kind: row.kind as KnowledgeDocumentKind,
    city: row.city,
    region: row.region ?? row.city,
    ...(row.attractionName ? { attractionName: row.attractionName } : {}),
    title: row.title,
    summary: row.summary,
    content: row.content,
    themes: parseJsonArray<string>(row.themesJson, []),
    suitableMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    tips: parseJsonArray<string>(row.tipsJson, []),
    risks: parseJsonArray<string>(row.risksJson, []),
    ...(row.openingHours ? { openingHours: row.openingHours } : {}),
    ...(closed.length > 0 ? { closedWeekdays: closed } : {}),
    ...(row.reservationHint ? { reservationHint: row.reservationHint } : {}),
    rainFriendly: row.rainFriendly,
    indoorAlternative: row.indoorAlternative,
    source: {
      title: row.sourceTitle,
      ...(row.sourceUrl ? { url: row.sourceUrl } : {}),
      checkedAt: row.checkedAt,
    },
    confidence:
      row.confidence === "cached" ? "cached" : "estimated",
  };
}

export async function upsertKnowledgeDocumentsToPg(
  docs: KnowledgeDocument[],
  options?: {
    embeddings?: Map<string, number[]>;
    embeddingModel?: string;
  },
): Promise<{ upserted: number; vectorized: number }> {
  if (!isDatabaseMode()) {
    return { upserted: 0, vectorized: 0 };
  }

  let upserted = 0;
  let vectorized = 0;

  for (const doc of docs) {
    await prisma.knowledgeDocumentRecord.upsert({
      where: { id: doc.id },
      create: {
        id: doc.id,
        kind: doc.kind,
        city: doc.city,
        region: doc.region ?? null,
        attractionName: doc.attractionName ?? null,
        title: doc.title,
        summary: doc.summary,
        content: doc.content,
        themesJson: JSON.stringify(doc.themes ?? []),
        tipsJson: JSON.stringify(doc.tips ?? []),
        risksJson: JSON.stringify(doc.risks ?? []),
        openingHours: doc.openingHours ?? null,
        closedWeekdaysJson: doc.closedWeekdays
          ? JSON.stringify(doc.closedWeekdays)
          : null,
        reservationHint: doc.reservationHint ?? null,
        rainFriendly: Boolean(doc.rainFriendly),
        indoorAlternative: Boolean(doc.indoorAlternative),
        sourceTitle: doc.source.title,
        sourceUrl: doc.source.url ?? null,
        checkedAt: doc.source.checkedAt,
        confidence: doc.confidence,
        embeddingModel: options?.embeddingModel ?? null,
      },
      update: {
        kind: doc.kind,
        city: doc.city,
        region: doc.region ?? null,
        attractionName: doc.attractionName ?? null,
        title: doc.title,
        summary: doc.summary,
        content: doc.content,
        themesJson: JSON.stringify(doc.themes ?? []),
        tipsJson: JSON.stringify(doc.tips ?? []),
        risksJson: JSON.stringify(doc.risks ?? []),
        openingHours: doc.openingHours ?? null,
        closedWeekdaysJson: doc.closedWeekdays
          ? JSON.stringify(doc.closedWeekdays)
          : null,
        reservationHint: doc.reservationHint ?? null,
        rainFriendly: Boolean(doc.rainFriendly),
        indoorAlternative: Boolean(doc.indoorAlternative),
        sourceTitle: doc.source.title,
        sourceUrl: doc.source.url ?? null,
        checkedAt: doc.source.checkedAt,
        confidence: doc.confidence,
        ...(options?.embeddingModel
          ? { embeddingModel: options.embeddingModel }
          : {}),
      },
    });
    upserted += 1;

    const vec = options?.embeddings?.get(doc.id);
    if (vec && vec.length > 0) {
      const literal = formatVectorLiteral(vec);
      await prisma.$executeRawUnsafe(
        `UPDATE "KnowledgeDocumentRecord" SET "embedding" = $1::vector WHERE "id" = $2`,
        literal,
        doc.id,
      );
      vectorized += 1;
    }
  }

  return { upserted, vectorized };
}

export async function searchKnowledgeInPg(params: {
  query: string;
  city?: string;
  kinds?: KnowledgeDocumentKind[];
  rainFriendlyOnly?: boolean;
  topK?: number;
  queryVector?: number[];
}): Promise<RagRetrievalResult | null> {
  if (!isDatabaseMode()) return null;

  const topK = Math.max(1, Math.min(20, params.topK ?? 4));
  const conditions: string[] = [];
  const values: unknown[] = [];

  if (params.city?.trim()) {
    values.push(`%${params.city.trim().replace(/市$/, "")}%`);
    conditions.push(`("city" ILIKE $${values.length} OR "city" = '通用')`);
  }
  if (params.kinds && params.kinds.length > 0) {
    values.push(params.kinds);
    conditions.push(`"kind" = ANY($${values.length}::text[])`);
  }
  if (params.rainFriendlyOnly) {
    conditions.push(`("rainFriendly" = true OR "indoorAlternative" = true)`);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  try {
    let semanticRows: PgKnowledgeRow[] = [];
    if (params.queryVector && params.queryVector.length > 0) {
      const vecIdx = values.length + 1;
      const limitIdx = values.length + 2;
      const vecLiteral = formatVectorLiteral(params.queryVector);
      semanticRows = await prisma.$queryRawUnsafe<PgKnowledgeRow[]>(
        `SELECT "id","kind","city","region","attractionName","title","summary","content",
                "themesJson","tipsJson","risksJson","openingHours","closedWeekdaysJson",
                "reservationHint","rainFriendly","indoorAlternative","sourceTitle",
                "sourceUrl","checkedAt","confidence",
                (1 - ("embedding" <=> $${vecIdx}::vector)) AS "semanticScore"
         FROM "KnowledgeDocumentRecord"
         ${whereClause ? `${whereClause} AND "embedding" IS NOT NULL` : `WHERE "embedding" IS NOT NULL`}
         ORDER BY "embedding" <=> $${vecIdx}::vector ASC
         LIMIT $${limitIdx}`,
        ...values,
        vecLiteral,
        topK * 3,
      );
    }

    const qIdx = values.length + 1;
    const lexLimitIdx = values.length + 2;
    const likePattern = `%${params.query.trim()}%`;
    const lexRows = await prisma.$queryRawUnsafe<PgKnowledgeRow[]>(
      `SELECT "id","kind","city","region","attractionName","title","summary","content",
              "themesJson","tipsJson","risksJson","openingHours","closedWeekdaysJson",
              "reservationHint","rainFriendly","indoorAlternative","sourceTitle",
              "sourceUrl","checkedAt","confidence",
              NULL::double precision AS "semanticScore"
       FROM "KnowledgeDocumentRecord"
       ${whereClause ? `${whereClause} AND ("title" ILIKE $${qIdx} OR "summary" ILIKE $${qIdx} OR "content" ILIKE $${qIdx})` : `WHERE ("title" ILIKE $${qIdx} OR "summary" ILIKE $${qIdx} OR "content" ILIKE $${qIdx})`}
       LIMIT $${lexLimitIdx}`,
      ...values,
      likePattern,
      topK * 3,
    );

    if (semanticRows.length === 0 && lexRows.length === 0) {
      return null;
    }

    const byId = new Map<
      string,
      { row: PgKnowledgeRow; semRank: number | null; lexRank: number | null }
    >();
    semanticRows.forEach((row, idx) => {
      byId.set(row.id, { row, semRank: idx, lexRank: null });
    });
    lexRows.forEach((row, idx) => {
      const existing = byId.get(row.id);
      if (existing) {
        existing.lexRank = idx;
      } else {
        byId.set(row.id, { row, semRank: null, lexRank: idx });
      }
    });

    const ranked = Array.from(byId.values())
      .map((entry) => ({
        ...entry,
        rrf: computeRrfScore([entry.semRank, entry.lexRank]),
      }))
      .sort((a, b) => b.rrf - a.rrf)
      .slice(0, topK);

    const maxRrf = Math.max(...ranked.map((r) => r.rrf), 0.0001);
    const hits: RagRetrievalHit[] = ranked.map((entry) => {
      const doc = rowToDocument(entry.row);
      const score = Number(Math.min(1, entry.rrf / maxRrf).toFixed(4));
      const retrievalMethod =
        entry.semRank !== null ? "hybrid_semantic" : "hybrid_lexical";
      const citation: KnowledgeCitation = {
        documentId: doc.id,
        kind: doc.kind,
        city: doc.city,
        title: doc.title,
        snippet: doc.summary,
        sourceTitle: doc.source.title,
        ...(doc.source.url ? { sourceUrl: doc.source.url } : {}),
        checkedAt: doc.source.checkedAt,
        confidence: doc.confidence,
        score,
        retrievalMethod,
      };
      return {
        document: doc,
        score,
        lexicalScore: entry.lexRank !== null ? score : 0,
        ...(entry.row.semanticScore !== null
          ? { semanticScore: Number(entry.row.semanticScore.toFixed(4)) }
          : {}),
        retrievalMethod,
        citation,
      };
    });

    return {
      enabled: true,
      mode: semanticRows.length > 0 ? "embedding_hybrid" : "local_hybrid",
      query: params.query,
      hits,
      citations: hits.map((h) => h.citation),
      warnings: [],
    };
  } catch (err) {
    logger.warn({ err }, "pgvector knowledge search failed, falling back to local corpus");
    return null;
  }
}
