import { sanitizeMaterialForAi } from "@/ai";
import { isPlaceOpenOnDate } from "@/lib/ai/itinerary-planning";
import { isDatabaseMode } from "@/lib/db-services/trip-service";

import { getKnowledgeCorpus } from "./corpus";
import { searchKnowledgeInPg } from "./pgvector-store";
import {
  RagQueryInputSchema,
  type KnowledgeCitation,
  type KnowledgeDocument,
  type RagConfig,
  type RagQueryInput,
  type RagRetrievalHit,
  type RagRetrievalResult,
} from "./types";

const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ["看海", "海边", "海滨", "栈桥", "海鸥", "沙滩", "海岸"],
  ["下雨", "降雨", "雨天", "室内", "避雨", "雨季", "暴雨"],
  ["省钱", "预算", "低预算", "性价比", "便宜", "实惠"],
  ["古镇", "水乡", "古城", "园林", "老城"],
  ["拍照", "打卡", "文艺", "出片", "咖啡"],
  ["闭馆", "周一", "开放时间", "预约", "门票", "抢票"],
  ["爬山", "徒步", "低爬升", "低强度", "不费腿", "轻松"],
  ["美食", "小吃", "海鲜", "火锅", "茶馆", "夜宵"],
  ["博物馆", "展馆", "历史", "文化", "文物"],
  ["打车", "网约车", "五人", "超载", "七座", "拼车"],
];

const embeddingCache = new Map<string, number[]>();

export function readRagConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): RagConfig {
  const rawTopK = Number(env.RAG_TOP_K ?? 4);
  const defaultTopK = Number.isFinite(rawTopK)
    ? Math.max(1, Math.min(10, Math.round(rawTopK)))
    : 4;
  const embeddingMode =
    env.RAG_EMBEDDING_MODE?.trim().toLowerCase() === "openai-compat"
      ? "openai-compat"
      : "off";
  const rawTimeout = Number(env.RAG_EMBEDDING_TIMEOUT_MS ?? 6000);
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.max(500, Math.min(30_000, Math.round(rawTimeout)))
    : 6000;

  return {
    enabled: env.RAG_ENABLED !== "false",
    defaultTopK,
    embeddingMode,
    embeddingBaseUrl: env.RAG_EMBEDDING_BASE_URL?.trim() || undefined,
    embeddingApiKey: env.RAG_EMBEDDING_API_KEY?.trim() || undefined,
    embeddingModel: env.RAG_EMBEDDING_MODEL?.trim() || undefined,
    timeoutMs,
  };
}

function normalizeCity(raw?: string): string {
  if (!raw) return "";
  return raw
    .trim()
    .toLocaleLowerCase("zh-CN")
    .replace(/(特别行政区|自治区|省|市|区|县)$/u, "");
}

function tokenizeText(text: string): string[] {
  const normalized = text.toLocaleLowerCase("zh-CN");
  const tokens: string[] = [];

  // Alphanumeric / English words
  const latinMatches = normalized.match(/[a-z0-9]+/g);
  if (latinMatches) {
    for (const token of latinMatches) {
      if (token.length >= 2) tokens.push(token);
    }
  }

  // Chinese sequences -> unigrams and bigrams
  const cjkRuns = normalized.match(/[\u4e00-\u9fff]+/g);
  if (cjkRuns) {
    for (const run of cjkRuns) {
      if (run.length === 1) {
        tokens.push(run);
        continue;
      }
      for (let i = 0; i < run.length; i += 1) {
        tokens.push(run[i]!);
        if (i + 1 < run.length) {
          tokens.push(run.slice(i, i + 2));
        }
      }
    }
  }

  return tokens;
}

function expandQueryTerms(query: string, extraThemes: string[] = []): string[] {
  const combined = `${query} ${extraThemes.join(" ")}`.toLocaleLowerCase("zh-CN");
  const termSet = new Set<string>(tokenizeText(combined));

  for (const group of SYNONYM_GROUPS) {
    const matched = group.some((word) =>
      combined.includes(word.toLocaleLowerCase("zh-CN")),
    );
    if (matched) {
      for (const word of group) {
        termSet.add(word.toLocaleLowerCase("zh-CN"));
        for (const sub of tokenizeText(word)) {
          termSet.add(sub);
        }
      }
    }
  }

  return Array.from(termSet);
}

function termFrequency(tokens: string[]): Map<string, number> {
  const freq = new Map<string, number>();
  for (const token of tokens) {
    freq.set(token, (freq.get(token) ?? 0) + 1);
  }
  return freq;
}

function computeWeightedFieldTerms(doc: KnowledgeDocument): Map<string, number> {
  const weighted = new Map<string, number>();
  const addField = (text: string | undefined, weight: number) => {
    if (!text) return;
    const freq = termFrequency(tokenizeText(text));
    for (const [token, count] of freq) {
      weighted.set(token, (weighted.get(token) ?? 0) + count * weight);
    }
  };

  addField(doc.city, 3.0);
  addField(doc.region, 2.2);
  addField(doc.attractionName, 3.0);
  addField(doc.title, 2.5);
  addField(doc.themes.join(" "), 2.0);
  addField(doc.summary, 1.5);
  addField(doc.content, 1.0);
  addField(doc.tips.join(" "), 1.0);
  addField(doc.risks.join(" "), 1.0);
  return weighted;
}

function buildSnippet(doc: KnowledgeDocument): string {
  const base = doc.openingHours
    ? `${doc.summary}（开放：${doc.openingHours}）`
    : doc.summary;
  return base.length > 380 ? `${base.slice(0, 377)}...` : base;
}

function toCitation(
  doc: KnowledgeDocument,
  score: number,
  retrievalMethod: "hybrid_lexical" | "hybrid_semantic",
): KnowledgeCitation {
  return {
    documentId: doc.id,
    kind: doc.kind,
    city: doc.city,
    title: doc.title,
    snippet: buildSnippet(doc),
    sourceTitle: doc.source.title,
    ...(doc.source.url ? { sourceUrl: doc.source.url } : {}),
    checkedAt: doc.source.checkedAt,
    confidence: doc.confidence,
    score: Number(Math.max(0, Math.min(1, score)).toFixed(4)),
    retrievalMethod,
  };
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

function docEmbeddingText(doc: KnowledgeDocument): string {
  return `${doc.city} ${doc.title} ${doc.themes.join(" ")} ${doc.summary} ${doc.content}`;
}

async function fetchEmbeddings(params: {
  texts: string[];
  config: RagConfig;
  fetchFn: typeof fetch;
}): Promise<number[][]> {
  const { config, fetchFn, texts } = params;
  if (!config.embeddingBaseUrl || !config.embeddingApiKey || !config.embeddingModel) {
    throw new Error("RAG embedding 配置不完整");
  }
  const endpoint = `${config.embeddingBaseUrl.replace(/\/+$/, "")}/embeddings`;
  const response = await fetchFn(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.embeddingApiKey}`,
    },
    body: JSON.stringify({
      model: config.embeddingModel,
      input: texts,
    }),
    signal: AbortSignal.timeout(config.timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`RAG embedding HTTP ${response.status}`);
  }
  const payload = (await response.json()) as {
    data?: Array<{ embedding?: unknown; index?: number }>;
  };
  if (!Array.isArray(payload.data) || payload.data.length !== texts.length) {
    throw new Error("RAG embedding 响应格式不合法");
  }
  const ordered = [...payload.data].sort(
    (a, b) => (a.index ?? 0) - (b.index ?? 0),
  );
  return ordered.map((item) => {
    if (
      !Array.isArray(item.embedding) ||
      item.embedding.some((n) => typeof n !== "number" || !Number.isFinite(n))
    ) {
      throw new Error("RAG embedding 向量元素非法");
    }
    return item.embedding as number[];
  });
}

function filterCorpus(
  corpus: KnowledgeDocument[],
  input: ReturnType<typeof RagQueryInputSchema.parse>,
): KnowledgeDocument[] {
  const kindSet = input.kinds ? new Set(input.kinds) : null;
  const targetCity = normalizeCity(input.city);
  const includesRainFallback = !kindSet || kindSet.has("rain_fallback");

  const filtered = corpus.filter((doc) => {
    if (kindSet && !kindSet.has(doc.kind)) return false;
    if (input.rainFriendlyOnly && !doc.rainFriendly && !doc.indoorAlternative) {
      return false;
    }
    return true;
  });

  if (!targetCity) return filtered;

  const hasSpecificCityRain = filtered.some(
    (doc) =>
      doc.kind === "rain_fallback" &&
      doc.city !== "通用" &&
      (normalizeCity(doc.city) === targetCity ||
        normalizeCity(doc.city).includes(targetCity) ||
        targetCity.includes(normalizeCity(doc.city))),
  );

  // Prioritize city match while keeping generic tips/fallbacks eligible
  return filtered.filter((doc) => {
    const docCity = normalizeCity(doc.city);
    if (
      docCity === targetCity ||
      docCity.includes(targetCity) ||
      targetCity.includes(docCity)
    ) {
      return true;
    }
    if (doc.city === "通用") {
      if (doc.kind === "rain_fallback" && includesRainFallback) {
        return !hasSpecificCityRain || input.rainFriendlyOnly === true;
      }
      return true;
    }
    return false;
  });
}

export function retrieveTravelKnowledgeSync(
  rawInput: RagQueryInput,
  options?: {
    config?: RagConfig;
    corpus?: KnowledgeDocument[];
  },
): RagRetrievalResult {
  const config = options?.config ?? readRagConfigFromEnv();
  const input = RagQueryInputSchema.parse(rawInput);

  if (!config.enabled) {
    return {
      enabled: false,
      mode: "disabled",
      query: input.query,
      hits: [],
      citations: [],
      warnings: ["轻量领域 RAG 已通过 RAG_ENABLED=false 关闭。"],
    };
  }

  const corpus = options?.corpus ?? getKnowledgeCorpus();
  const candidates = filterCorpus(corpus, input);
  if (candidates.length === 0) {
    return {
      enabled: true,
      mode: "local_hybrid",
      query: input.query,
      hits: [],
      citations: [],
      warnings: [],
    };
  }

  const queryTerms = expandQueryTerms(input.query, input.themes);
  const queryLower = input.query.toLocaleLowerCase("zh-CN");
  const targetCity = normalizeCity(input.city);
  const totalDocs = candidates.length;

  const docTermMaps = candidates.map((doc) => ({
    doc,
    terms: computeWeightedFieldTerms(doc),
  }));

  // Compute IDF over candidate pool
  const df = new Map<string, number>();
  for (const entry of docTermMaps) {
    for (const term of queryTerms) {
      if (entry.terms.has(term)) {
        df.set(term, (df.get(term) ?? 0) + 1);
      }
    }
  }

  const avgDocLen =
    docTermMaps.reduce(
      (sum, entry) =>
        sum +
        Array.from(entry.terms.values()).reduce((acc, val) => acc + val, 0),
      0,
    ) / Math.max(1, docTermMaps.length);

  const k1 = 1.2;
  const b = 0.75;

  const rawScored = docTermMaps.map(({ doc, terms }) => {
    const docLen = Array.from(terms.values()).reduce((acc, val) => acc + val, 0);
    let bm25 = 0;

    for (const term of queryTerms) {
      const tf = terms.get(term) ?? 0;
      if (tf <= 0) continue;
      const docFreq = df.get(term) ?? 0;
      const idf = Math.log(1 + (totalDocs - docFreq + 0.5) / (docFreq + 0.5));
      const denom = tf + k1 * (1 - b + b * (docLen / Math.max(1, avgDocLen)));
      bm25 += idf * ((tf * (k1 + 1)) / denom);
    }

    // Exact phrase/name boosts
    let boost = 0;
    const docCityNorm = normalizeCity(doc.city);
    if (
      targetCity &&
      docCityNorm &&
      (docCityNorm === targetCity ||
        docCityNorm.includes(targetCity) ||
        targetCity.includes(docCityNorm))
    ) {
      boost += 1.8;
    } else if (
      docCityNorm &&
      doc.city !== "通用" &&
      queryLower.includes(docCityNorm)
    ) {
      boost += 1.6;
    }

    if (doc.attractionName) {
      const nameLower = doc.attractionName.toLocaleLowerCase("zh-CN");
      if (queryLower.includes(nameLower) || nameLower.includes(queryLower)) {
        boost += 2.6;
      }
    }

    if (input.month) {
      if (doc.avoidMonths?.includes(input.month)) {
        boost -= 0.45;
      } else if (doc.suitableMonths.includes(input.month)) {
        boost += 0.35;
      }
    }

    if (input.themes && input.themes.length > 0) {
      const themeMatches = input.themes.filter((t) =>
        doc.themes.some((dt) => {
          const tl = t.toLocaleLowerCase("zh-CN");
          const dtl = dt.toLocaleLowerCase("zh-CN");
          return dtl.includes(tl) || tl.includes(dtl);
        }),
      ).length;
      boost += Math.min(1.2, themeMatches * 0.4);
    }

    return {
      doc,
      rawScore: Math.max(0, bm25 + boost),
    };
  });

  const maxRaw = Math.max(...rawScored.map((item) => item.rawScore), 0);
  const topK = input.topK ?? config.defaultTopK;

  const hits: RagRetrievalHit[] = rawScored
    .map(({ doc, rawScore }) => {
      const normalizedScore =
        maxRaw > 0 ? Math.min(1, rawScore / Math.max(maxRaw, 3.0)) : 0;
      return {
        doc,
        score: normalizedScore,
      };
    })
    .filter((item) => item.score >= input.minScore)
    .sort((a, bItem) => bItem.score - a.score)
    .slice(0, topK)
    .map(({ doc, score }) => ({
      document: doc,
      score: Number(score.toFixed(4)),
      lexicalScore: Number(score.toFixed(4)),
      retrievalMethod: "hybrid_lexical" as const,
      citation: toCitation(doc, score, "hybrid_lexical"),
    }));

  return {
    enabled: true,
    mode: "local_hybrid",
    query: input.query,
    hits,
    citations: hits.map((hit) => hit.citation),
    warnings: [],
  };
}

export async function retrieveTravelKnowledge(
  rawInput: RagQueryInput,
  options?: {
    config?: RagConfig;
    corpus?: KnowledgeDocument[];
    fetchFn?: typeof fetch;
  },
): Promise<RagRetrievalResult> {
  const config = options?.config ?? readRagConfigFromEnv();
  const input = RagQueryInputSchema.parse(rawInput);

  if (!config.enabled) {
    return {
      enabled: false,
      mode: "disabled",
      query: input.query,
      hits: [],
      citations: [],
      warnings: ["轻量领域 RAG 已通过 RAG_ENABLED=false 关闭。"],
    };
  }

  const candidateTopK = Math.min(10, Math.max(input.topK * 2, 6));
  const preferPgVector =
    isDatabaseMode() &&
    (process.env.RAG_STORE_MODE?.trim().toLowerCase() === "pgvector" ||
      (process.env.NODE_ENV === "production" &&
        process.env.RAG_STORE_MODE?.trim().toLowerCase() !== "local"));

  if (preferPgVector) {
    let queryVector: number[] | undefined;
    if (
      config.embeddingMode === "openai-compat" &&
      config.embeddingBaseUrl &&
      config.embeddingApiKey &&
      config.embeddingModel
    ) {
      try {
        const sanitizedQuery = sanitizeMaterialForAi(input.query).sanitizedText;
        const vectors = await fetchEmbeddings({
          texts: [sanitizedQuery],
          config,
          fetchFn: options?.fetchFn ?? globalThis.fetch,
        });
        queryVector = vectors[0];
      } catch {
        queryVector = undefined;
      }
    }
    const pgResult = await searchKnowledgeInPg({
      query: input.query,
      ...(input.city ? { city: input.city } : {}),
      ...(input.kinds ? { kinds: input.kinds } : {}),
      ...(input.rainFriendlyOnly ? { rainFriendlyOnly: input.rainFriendlyOnly } : {}),
      topK: input.topK,
      queryVector,
    });
    if (pgResult && pgResult.hits.length > 0) {
      return pgResult;
    }
  }

  const lexicalResult = retrieveTravelKnowledgeSync(
    { ...input, topK: candidateTopK, minScore: Math.min(input.minScore, 0.08) },
    { config, corpus: options?.corpus },
  );

  if (
    config.embeddingMode !== "openai-compat" ||
    !config.embeddingBaseUrl ||
    !config.embeddingApiKey ||
    !config.embeddingModel ||
    lexicalResult.hits.length === 0
  ) {
    const trimmed = lexicalResult.hits
      .filter((hit) => hit.score >= input.minScore)
      .slice(0, input.topK);
    return {
      enabled: true,
      mode: "local_hybrid",
      query: input.query,
      hits: trimmed,
      citations: trimmed.map((hit) => hit.citation),
      warnings: lexicalResult.warnings,
    };
  }

  try {
    const sanitizedQuery = sanitizeMaterialForAi(input.query).sanitizedText;
    const missingDocs: KnowledgeDocument[] = [];
    for (const hit of lexicalResult.hits) {
      const cacheKey = `${config.embeddingModel}:${hit.document.id}`;
      if (!embeddingCache.has(cacheKey)) {
        missingDocs.push(hit.document);
      }
    }

    const fetchFn = options?.fetchFn ?? globalThis.fetch;
    const textsToEmbed = [
      sanitizedQuery,
      ...missingDocs.map((doc) => docEmbeddingText(doc)),
    ];
    const vectors = await fetchEmbeddings({
      texts: textsToEmbed,
      config,
      fetchFn,
    });
    const queryVector = vectors[0]!;
    missingDocs.forEach((doc, index) => {
      const cacheKey = `${config.embeddingModel}:${doc.id}`;
      embeddingCache.set(cacheKey, vectors[index + 1]!);
    });

    const blendedHits: RagRetrievalHit[] = lexicalResult.hits
      .map((hit) => {
        const cacheKey = `${config.embeddingModel}:${hit.document.id}`;
        const docVector = embeddingCache.get(cacheKey) ?? [];
        const semanticScore = cosineSimilarity(queryVector, docVector);
        const blendedScore = 0.55 * hit.lexicalScore + 0.45 * semanticScore;
        return {
          document: hit.document,
          score: Number(blendedScore.toFixed(4)),
          lexicalScore: hit.lexicalScore,
          semanticScore: Number(semanticScore.toFixed(4)),
          retrievalMethod: "hybrid_semantic" as const,
          citation: toCitation(hit.document, blendedScore, "hybrid_semantic"),
        };
      })
      .filter((hit) => hit.score >= input.minScore)
      .sort((a, bItem) => bItem.score - a.score)
      .slice(0, input.topK);

    return {
      enabled: true,
      mode: "embedding_hybrid",
      query: input.query,
      hits: blendedHits,
      citations: blendedHits.map((hit) => hit.citation),
      warnings: [],
    };
  } catch (error) {
    const trimmed = lexicalResult.hits
      .filter((hit) => hit.score >= input.minScore)
      .slice(0, input.topK);
    return {
      enabled: true,
      mode: "local_hybrid",
      query: input.query,
      hits: trimmed,
      citations: trimmed.map((hit) => hit.citation),
      warnings: [
        `RAG 向量重排不可用，已降级为本地混合检索：${error instanceof Error ? error.message : "未知错误"}`,
      ],
    };
  }
}

export function resetRagEmbeddingCacheForTests(): void {
  embeddingCache.clear();
}

export type AttractionRuleMatch = {
  document: KnowledgeDocument;
  citation: KnowledgeCitation;
  openOnDate: boolean | null;
  closedReason: string | null;
};

function weekdayInShanghai(date: string): number | null {
  const iso = /T\d{2}:\d{2}/.test(date) ? date : `${date.slice(0, 10)}T12:00:00+08:00`;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  const shifted = new Date(parsed + 8 * 60 * 60_000);
  return shifted.getUTCDay();
}

export function findAttractionRule(params: {
  attractionQuery: string;
  city?: string;
  date?: string;
  config?: RagConfig;
  corpus?: KnowledgeDocument[];
}): AttractionRuleMatch | null {
  const result = retrieveTravelKnowledgeSync(
    {
      query: params.attractionQuery,
      ...(params.city ? { city: params.city } : {}),
      kinds: ["attraction_rule"],
      topK: 5,
      minScore: 0.1,
    },
    { config: params.config, corpus: params.corpus },
  );

  if (!result.enabled || result.hits.length === 0) return null;

  const queryLower = params.attractionQuery.trim().toLocaleLowerCase("zh-CN");
  const queryBigrams = new Set(
    tokenizeText(queryLower).filter((token) => token.length >= 2),
  );

  const matched =
    result.hits.find((hit) => {
      const name = hit.document.attractionName?.toLocaleLowerCase("zh-CN") ?? "";
      return (
        name.length > 0 &&
        (name === queryLower ||
          name.includes(queryLower) ||
          queryLower.includes(name))
      );
    }) ??
    result.hits.find((hit) => {
      const name = hit.document.attractionName?.toLocaleLowerCase("zh-CN") ?? "";
      if (!name || queryBigrams.size === 0) return false;
      const nameBigrams = tokenizeText(name).filter((token) => token.length >= 2);
      if (nameBigrams.length === 0) return false;
      const overlap = nameBigrams.filter((token) => queryBigrams.has(token)).length;
      return overlap >= 2 && overlap / nameBigrams.length >= 0.5;
    });

  if (!matched) return null;

  let openOnDate: boolean | null = null;
  let closedReason: string | null = null;

  if (params.date) {
    const weekday = weekdayInShanghai(params.date);
    if (
      weekday !== null &&
      matched.document.closedWeekdays &&
      matched.document.closedWeekdays.includes(weekday)
    ) {
      openOnDate = false;
      const dayLabel = ["日", "一", "二", "三", "四", "五", "六"][weekday] ?? "";
      closedReason = `${matched.document.attractionName ?? matched.document.title}常规周${dayLabel}闭馆（法定节假日除外，请以官方公告为准）`;
    } else if (matched.document.openingHours) {
      openOnDate = isPlaceOpenOnDate(matched.document.openingHours, params.date);
    }
  }

  return {
    document: matched.document,
    citation: matched.citation,
    openOnDate,
    closedReason,
  };
}

export function findRainFallbacks(params: {
  city?: string;
  query?: string;
  topK?: number;
  config?: RagConfig;
  corpus?: KnowledgeDocument[];
}): RagRetrievalResult {
  return retrieveTravelKnowledgeSync(
    {
      query: params.query?.trim() || `${params.city ?? ""} 下雨 室内 避雨 替代方案`,
      ...(params.city ? { city: params.city } : {}),
      kinds: ["rain_fallback"],
      rainFriendlyOnly: true,
      topK: params.topK ?? 2,
      minScore: 0.1,
    },
    { config: params.config, corpus: params.corpus },
  );
}

export function formatRagContextForPrompt(result: RagRetrievalResult): string {
  if (!result.enabled || result.hits.length === 0) return "";
  const payload = result.hits.map((hit) => ({
    id: hit.document.id,
    kind: hit.document.kind,
    city: hit.document.city,
    title: hit.document.title,
    summary: hit.document.summary,
    ...(hit.document.openingHours ? { openingHours: hit.document.openingHours } : {}),
    ...(hit.document.reservationHint
      ? { reservationHint: hit.document.reservationHint }
      : {}),
    ...(hit.document.risks.length > 0 ? { risks: hit.document.risks } : {}),
    ...(hit.document.tips.length > 0 ? { tips: hit.document.tips } : {}),
    source: hit.document.source.title,
    checkedAt: hit.document.source.checkedAt,
    confidence: hit.document.confidence,
    score: hit.score,
  }));

  return [
    "<DOMAIN_KNOWLEDGE_RAG>",
    "以下内容为本地精选旅行领域知识库检索参考，可信度仅限 cached/estimated。",
    "严禁用其覆盖成员已确认硬约束，严禁将其表述为官方实时余票/实时价格/实时库存。",
    JSON.stringify(payload),
    "</DOMAIN_KNOWLEDGE_RAG>",
  ].join("\n");
}
