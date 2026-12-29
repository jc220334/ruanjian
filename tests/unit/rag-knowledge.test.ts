import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BUILTIN_TRAVEL_KNOWLEDGE,
  chunkLongTravelMaterial,
  findAttractionRule,
  findRainFallbacks,
  KnowledgeDocumentSchema,
  registerCustomKnowledgeDocuments,
  resetCustomKnowledgeDocumentsForTests,
  resetRagEmbeddingCacheForTests,
  retrieveTravelKnowledge,
  retrieveTravelKnowledgeSync,
} from "@/lib/rag";

beforeEach(() => {
  vi.stubEnv("RAG_ENABLED", "true");
  vi.stubEnv("RAG_EMBEDDING_MODE", "off");
  resetCustomKnowledgeDocumentsForTests();
  resetRagEmbeddingCacheForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetCustomKnowledgeDocumentsForTests();
  resetRagEmbeddingCacheForTests();
});

describe("Lightweight domain RAG knowledge base", () => {
  it("validates every built-in document and forbids live confidence claims", () => {
    expect(BUILTIN_TRAVEL_KNOWLEDGE.length).toBeGreaterThanOrEqual(30);
    for (const doc of BUILTIN_TRAVEL_KNOWLEDGE) {
      const parsed = KnowledgeDocumentSchema.safeParse(doc);
      expect(parsed.success).toBe(true);
      expect(["cached", "estimated"]).toContain(doc.confidence);
      expect(doc.confidence).not.toBe("live");
    }
  });

  it("retrieves relevant cities and rain fallbacks via CJK hybrid lexical matching and synonyms", () => {
    const seaResult = retrieveTravelKnowledgeSync({
      query: "想看海 拍照",
      kinds: ["destination_guide"],
      month: 12,
      topK: 3,
    });
    expect(seaResult.enabled).toBe(true);
    expect(seaResult.mode).toBe("local_hybrid");
    expect(seaResult.citations.length).toBeGreaterThan(0);
    expect(["青岛", "厦门"]).toContain(seaResult.citations[0]!.city);
    expect(seaResult.citations[0]!.retrievalMethod).toBe("hybrid_lexical");

    const rainResult = findRainFallbacks({
      city: "青岛",
      query: "周日下午下雨 避雨",
      topK: 2,
    });
    expect(rainResult.hits.length).toBeGreaterThan(0);
    expect(rainResult.hits[0]!.document.city).toBe("青岛");
    expect(rainResult.hits[0]!.document.rainFriendly).toBe(true);
  });

  it("detects Monday closure rules deterministically for museums and ignores unrelated names", () => {
    // 2026-12-07 is a Monday in Asia/Shanghai
    const monday = findAttractionRule({
      attractionQuery: "陕西历史博物馆",
      city: "西安",
      date: "2026-12-07",
    });
    expect(monday).not.toBeNull();
    expect(monday?.openOnDate).toBe(false);
    expect(monday?.closedReason).toContain("周一闭馆");

    // 2026-12-08 is a Tuesday
    const tuesday = findAttractionRule({
      attractionQuery: "陕西历史博物馆",
      city: "西安",
      date: "2026-12-08",
    });
    expect(tuesday).not.toBeNull();
    expect(tuesday?.openOnDate).toBe(true);

    const unrelated = findAttractionRule({
      attractionQuery: "完全不存在的虚构火星游乐园XYZ",
      city: "青岛",
      date: "2026-12-08",
    });
    expect(unrelated).toBeNull();
  });

  it("chunks long travel material with exact overlapping offsets", () => {
    const text = "第一天到达青岛栈桥看海鸥。".repeat(40);
    const chunks = chunkLongTravelMaterial({
      sourceId: "src-guide-01",
      title: "青岛游记长文",
      city: "青岛",
      text,
      chunkSize: 120,
      overlap: 30,
    });
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(text.slice(chunk.startOffset, chunk.endOffset)).toBe(chunk.text);
    }
    expect(chunks[1]!.startOffset).toBe(chunks[0]!.endOffset - 30);
  });

  it("redacts PII before calling OpenAI-compatible embeddings and falls back on error", async () => {
    const capturedBodies: string[] = [];
    const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
      capturedBodies.push(String(init?.body ?? ""));
      const parsed = JSON.parse(String(init?.body ?? "{}")) as {
        input: string[];
      };
      return Response.json({
        data: parsed.input.map((_, index) => ({
          index,
          embedding: index === 0 ? [1, 0, 0] : [0.9, 0.1, 0],
        })),
      });
    });

    const semantic = await retrieveTravelKnowledge(
      {
        query: "青岛看海 联系我 13812345678",
        city: "青岛",
        topK: 2,
      },
      {
        config: {
          enabled: true,
          defaultTopK: 4,
          embeddingMode: "openai-compat",
          embeddingBaseUrl: "https://embed.test/v1",
          embeddingApiKey: "secret-key",
          embeddingModel: "text-embedding-test",
          timeoutMs: 3000,
        },
        fetchFn,
      },
    );

    expect(semantic.mode).toBe("embedding_hybrid");
    expect(semantic.citations[0]?.retrievalMethod).toBe("hybrid_semantic");
    expect(capturedBodies[0]).not.toContain("13812345678");

    const failingFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("embedding offline"));
    const fallback = await retrieveTravelKnowledge(
      {
        query: "青岛看海",
        city: "青岛",
        topK: 2,
      },
      {
        config: {
          enabled: true,
          defaultTopK: 4,
          embeddingMode: "openai-compat",
          embeddingBaseUrl: "https://embed.test/v1",
          embeddingApiKey: "secret-key",
          embeddingModel: "text-embedding-uncached",
          timeoutMs: 3000,
        },
        fetchFn: failingFetch,
      },
    );

    expect(fallback.mode).toBe("local_hybrid");
    expect(fallback.hits.length).toBeGreaterThan(0);
    expect(fallback.warnings.join(" ")).toContain("降级");
  });

  it("supports custom registered docs and disables cleanly when RAG_ENABLED=false", () => {
    registerCustomKnowledgeDocuments([
      {
        id: "custom-test-doc",
        kind: "destination_guide",
        city: "威海",
        region: "山东省",
        title: "威海火炬八街周末参考",
        summary: "冬季看海安静出片，适合高铁轻松周末。",
        content: "威海适合低强度海岸线拍照。",
        themes: ["海边", "看海", "拍照"],
        suitableMonths: [1, 2, 11, 12],
        risks: ["海风大"],
        tips: ["备防风外套"],
        source: {
          title: "自定义测试知识源",
          checkedAt: "2026-12-20T10:00:00+08:00",
        },
        confidence: "estimated",
      },
    ]);

    const found = retrieveTravelKnowledgeSync({
      query: "威海",
      city: "威海",
      topK: 2,
    });
    expect(found.hits[0]?.document.id).toBe("custom-test-doc");

    const disabled = retrieveTravelKnowledgeSync(
      { query: "青岛", topK: 2 },
      {
        config: {
          enabled: false,
          defaultTopK: 4,
          embeddingMode: "off",
          timeoutMs: 3000,
        },
      },
    );
    expect(disabled.enabled).toBe(false);
    expect(disabled.mode).toBe("disabled");
    expect(disabled.hits).toHaveLength(0);
  });
});
