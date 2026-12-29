import { z } from "zod";

export const knowledgeDocumentKinds = [
  "destination_guide",
  "attraction_rule",
  "rain_fallback",
  "seasonal_tip",
] as const;

export const KnowledgeDocumentKindSchema = z.enum(knowledgeDocumentKinds);
export type KnowledgeDocumentKind = z.infer<typeof KnowledgeDocumentKindSchema>;

export const RagConfidenceSchema = z.enum(["cached", "estimated"]);
export type RagConfidence = z.infer<typeof RagConfidenceSchema>;

export const KnowledgeSourceSchema = z.object({
  title: z.string().trim().min(1).max(160),
  url: z.string().url().optional(),
  checkedAt: z.string().datetime({ offset: true }),
});
export type KnowledgeSource = z.infer<typeof KnowledgeSourceSchema>;

export const KnowledgeDocumentSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    kind: KnowledgeDocumentKindSchema,
    city: z.string().trim().min(1).max(40),
    region: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(160),
    summary: z.string().trim().min(1).max(400),
    content: z.string().trim().min(1).max(2400),
    themes: z.array(z.string().trim().min(1).max(40)).min(1).max(12),
    suitableMonths: z
      .array(z.number().int().min(1).max(12))
      .min(1)
      .max(12),
    avoidMonths: z.array(z.number().int().min(1).max(12)).max(12).optional(),
    attractionName: z.string().trim().min(1).max(80).optional(),
    openingHours: z.string().trim().min(1).max(200).optional(),
    closedWeekdays: z
      .array(z.number().int().min(0).max(6))
      .max(7)
      .optional(),
    reservationRequired: z.boolean().optional(),
    reservationHint: z.string().trim().min(1).max(240).optional(),
    estimatedTicketCents: z.number().int().nonnegative().nullable().optional(),
    indoorAlternative: z.boolean().optional(),
    rainFriendly: z.boolean().optional(),
    addressHint: z.string().trim().min(1).max(200).optional(),
    estimatedCostPerPersonCents: z.number().int().nonnegative().optional(),
    recommendedDuration: z.string().trim().min(1).max(80).optional(),
    risks: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
    tips: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
    source: KnowledgeSourceSchema,
    confidence: RagConfidenceSchema,
  })
  .strict();

export type KnowledgeDocument = z.infer<typeof KnowledgeDocumentSchema>;

export const KnowledgeCitationSchema = z.object({
  documentId: z.string().trim().min(1),
  kind: KnowledgeDocumentKindSchema,
  city: z.string().trim().min(1),
  title: z.string().trim().min(1),
  snippet: z.string().trim().min(1).max(400),
  sourceTitle: z.string().trim().min(1),
  sourceUrl: z.string().url().optional(),
  checkedAt: z.string().datetime({ offset: true }),
  confidence: RagConfidenceSchema,
  score: z.number().min(0).max(1),
  retrievalMethod: z.enum(["hybrid_lexical", "hybrid_semantic"]),
});

export type KnowledgeCitation = z.infer<typeof KnowledgeCitationSchema>;

export const RagQueryInputSchema = z.object({
  query: z.string().trim().min(1).max(600),
  city: z.string().trim().min(1).max(40).optional(),
  kinds: z.array(KnowledgeDocumentKindSchema).min(1).max(4).optional(),
  month: z.number().int().min(1).max(12).optional(),
  themes: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  rainFriendlyOnly: z.boolean().optional(),
  topK: z.number().int().min(1).max(10).default(4),
  minScore: z.number().min(0).max(1).default(0.12),
});

export type RagQueryInput = z.input<typeof RagQueryInputSchema>;
export type ParsedRagQueryInput = z.infer<typeof RagQueryInputSchema>;

export type RagRetrievalHit = {
  document: KnowledgeDocument;
  score: number;
  lexicalScore: number;
  semanticScore?: number;
  retrievalMethod: "hybrid_lexical" | "hybrid_semantic";
  citation: KnowledgeCitation;
};

export type RagEmbeddingMode = "off" | "openai-compat";

export type RagConfig = {
  enabled: boolean;
  defaultTopK: number;
  embeddingMode: RagEmbeddingMode;
  embeddingBaseUrl?: string;
  embeddingApiKey?: string;
  embeddingModel?: string;
  timeoutMs: number;
};

export type RagRetrievalMode =
  | "local_hybrid"
  | "embedding_hybrid"
  | "disabled";

export type RagRetrievalResult = {
  enabled: boolean;
  mode: RagRetrievalMode;
  query: string;
  hits: RagRetrievalHit[];
  citations: KnowledgeCitation[];
  warnings: string[];
};

export type TravelMaterialChunk = {
  chunkId: string;
  sourceId: string;
  title: string;
  city?: string;
  text: string;
  startOffset: number;
  endOffset: number;
};
