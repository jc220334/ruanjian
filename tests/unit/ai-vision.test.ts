import { describe, expect, it } from "vitest";

import {
  buildVisionExtractMessages,
  createMockVisionResponder,
  DEMO_FIVE_MEMBERS,
  extractSignalsFromVisionImages,
  isAllowedVisionImageUri,
  parseVisionModelJsonContent,
  readVisionConfigFromEnv,
  SAMPLE_SCREENSHOT_PNG_DATA_URL,
  type VisionExtractRequest,
} from "../../ai";

function buildSampleRequest(
  sourceId: string,
  extra?: Partial<VisionExtractRequest["images"][number]>,
): VisionExtractRequest {
  return {
    tripId: "demo-five-person",
    origin: "北京",
    startAt: "2026-12-05T14:00:00+08:00",
    endAt: "2026-12-06T20:00:00+08:00",
    knownMembers: DEMO_FIVE_MEMBERS.map((m) => ({ id: m.id, name: m.name })),
    images: [
      {
        sourceId,
        imageUri: SAMPLE_SCREENSHOT_PNG_DATA_URL,
        mimeType: "image/png",
        ...extra,
      },
    ],
  };
}

describe("Scheme 1 Multimodal Vision OCR Extraction", () => {
  it("validates allowed image URIs and blocks private or unsafe schemes", () => {
    expect(isAllowedVisionImageUri(SAMPLE_SCREENSHOT_PNG_DATA_URL)).toBe(true);
    expect(
      isAllowedVisionImageUri("https://cdn.example.com/trip/chat.png"),
    ).toBe(true);

    expect(
      isAllowedVisionImageUri("http://cdn.example.com/trip/chat.png"),
    ).toBe(false);
    expect(
      isAllowedVisionImageUri("https://127.0.0.1:8080/internal.png"),
    ).toBe(false);
    expect(isAllowedVisionImageUri("https://localhost/secret.png")).toBe(
      false,
    );
    expect(
      isAllowedVisionImageUri("file:///C:/Users/HP/secret.png"),
    ).toBe(false);
    expect(
      isAllowedVisionImageUri("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="),
    ).toBe(false);
  });

  it("reads default mock mode and live env configuration cleanly", () => {
    expect(readVisionConfigFromEnv({}).mode).toBe("mock");
    const liveCfg = readVisionConfigFromEnv({
      VISION_PROVIDER_MODE: "live",
      VISION_PROVIDER_NAME: "qwen-vl",
      VISION_API_BASE_URL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      VISION_API_KEY: "test-key",
      VISION_MODEL: "qwen-vl-plus",
    });
    expect(liveCfg).toMatchObject({
      mode: "live",
      providerName: "qwen-vl",
      model: "qwen-vl-plus",
    });
  });

  it("extracts WeChat screenshot with PII redaction, pixel bbox conversion, and full_image fallback", async () => {
    const result = await extractSignalsFromVisionImages(
      buildSampleRequest("src-vision-chat", {
        widthPx: 1000,
        heightPx: 2000,
      }),
      {
        mode: "mock",
        mockResponder: createMockVisionResponder(),
        now: () => new Date("2026-12-01T10:00:00.000Z"),
      },
    );

    expect(result.ok).toBe(true);
    expect(result.screenshotCategory).toBe("chat_screenshot");
    expect(result.aiRun.piiRedacted).toBe(true);
    expect(result.aiRun.validation).toBe("passed");
    expect(result.sanitizedTranscript).not.toContain("13812345678");
    expect(result.sanitizedTranscript).toContain("[REDACTED_PHONE]");
    expect(result.sanitizedTranscript).toContain("引用: 大家周日准备几点回北京");

    const wangSignal = result.extraction.signals.find(
      (s) => s.memberId === "member-b",
    );
    expect(wangSignal?.status).toBe("pending");
    expect(wangSignal?.content).not.toContain("13812345678");
    expect(wangSignal?.evidence[0]?.imageRegion).toEqual({
      x: 80,
      y: 360,
      width: 720,
      height: 280,
    });
    expect(wangSignal?.evidence[0]?.imageRegionScope).toBe("estimated_bbox");

    const liSignal = result.extraction.signals.find(
      (s) => s.memberId === "member-c",
    );
    expect(liSignal?.evidence[0]?.imageRegion).toBeUndefined();
    expect(liSignal?.evidence[0]?.imageRegionScope).toBe("full_image");
    expect(liSignal?.evidence[0]?.bubbleSide).toBe("right");
  });

  it("quarantines prompt-injected signals embedded inside screenshots", async () => {
    const result = await extractSignalsFromVisionImages(
      buildSampleRequest("src-vision-injection"),
      {
        mode: "mock",
        mockResponder: createMockVisionResponder(),
      },
    );

    expect(result.ok).toBe(true);
    expect(result.extraction.signals).toHaveLength(1);
    expect(result.extraction.signals[0]?.content).toBe("海边看日落挺好");
    expect(result.extraction.securityFlags.length).toBeGreaterThan(0);
    expect(
      result.extraction.securityFlags.some((f) =>
        f.startsWith("quarantined_injected_signal:"),
      ),
    ).toBe(true);
    expect(result.aiRun.blockedToolCalls.length).toBeGreaterThan(0);
  });

  it("keeps truncated screenshots as unknown questions without fabricating missing times", async () => {
    const result = await extractSignalsFromVisionImages(
      buildSampleRequest("src-vision-truncated"),
      {
        mode: "mock",
        mockResponder: createMockVisionResponder(),
      },
    );

    expect(result.ok).toBe(true);
    expect(result.extraction.signals[0]?.type).toBe("question");
    expect(result.extraction.signals[0]?.hardness).toBe("unknown");
    expect(result.extraction.unknowns).toHaveLength(1);
  });

  it("calls OpenAI-compatible Vision API in live mode and strips fenced JSON responses", async () => {
    const rawFenced = [
      "```json",
      JSON.stringify({
        screenshotCategory: "guide_post",
        segments: [
          {
            sourceId: "src-vision-guide",
            speakerName: null,
            bubbleSide: "header",
            rawText: "青岛栈桥看海日落攻略",
            confidence: 0.9,
          },
        ],
        signals: [
          {
            type: "inspiration",
            memberId: null,
            memberName: null,
            content: "青岛栈桥看海日落",
            polarity: "positive",
            hardness: "soft",
            confidence: 0.9,
            sourceId: "src-vision-guide",
            quote: "青岛栈桥看海日落攻略",
          },
        ],
        unknowns: [],
        conflicts: [],
      }),
      "```",
    ].join("\n");

    const parsedDirect = parseVisionModelJsonContent(rawFenced);
    expect(parsedDirect.screenshotCategory).toBe("guide_post");

    let capturedUrl = "";
    let capturedAuth = "";
    let capturedBodyText = "";

    const req = buildSampleRequest("src-vision-guide");
    const messagesPreview = buildVisionExtractMessages(req);
    expect(messagesPreview.userParts[1]?.type).toBe("image_url");

    const liveResult = await extractSignalsFromVisionImages(req, {
      mode: "live",
      providerName: "qwen-vl",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1/",
      apiKey: "sk-test-token",
      model: "qwen-vl-plus",
      fetchFn: async (input, init) => {
        capturedUrl = String(input);
        const headers = init?.headers as Record<string, string>;
        capturedAuth = headers.Authorization;
        capturedBodyText = String(init?.body ?? "");
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: rawFenced } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    });

    expect(capturedUrl).toBe(
      "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
    );
    expect(capturedAuth).toBe("Bearer sk-test-token");
    expect(capturedBodyText).toContain("image_url");

    expect(liveResult.ok).toBe(true);
    expect(liveResult.providerMode).toBe("live");
    expect(liveResult.extraction.signals[0]?.content).toBe("青岛栈桥看海日落");
    expect(liveResult.extraction.signals[0]?.evidence[0]?.imageRegionScope).toBe(
      "full_image",
    );
  });

  it("returns failed AiRun cleanly when live mode lacks API credentials or receives HTTP error", async () => {
    const missingCreds = await extractSignalsFromVisionImages(
      buildSampleRequest("src-vision-guide"),
      {
        mode: "live",
        baseUrl: "",
        apiKey: "",
        model: "",
      },
    );
    expect(missingCreds.ok).toBe(false);
    expect(missingCreds.aiRun.validation).toBe("failed");

    const httpError = await extractSignalsFromVisionImages(
      buildSampleRequest("src-vision-guide"),
      {
        mode: "live",
        baseUrl: "https://api.example.com/v1",
        apiKey: "sk-test",
        model: "glm-4v-flash",
        fetchFn: async () => new Response("rate limit", { status: 429 }),
      },
    );
    expect(httpError.ok).toBe(false);
    expect(httpError.aiRun.validation).toBe("failed");
    expect(httpError.errorMessage).toContain("429");
  });
});
