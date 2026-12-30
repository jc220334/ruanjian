import { sanitizeImageBeforeVlm } from "@/lib/security/image-privacy-guard";
import { buildVisionExtractMessages, VISION_EXTRACT_PROMPT_VERSION } from "../prompts";
import {
  extractJsonTextCandidate,
  formatZodIssuesForRepair,
} from "../providers/text-client";
import {
  sanitizeMaterialForAi,
  deduplicateExtractedSignals,
  type PiiRedactionType,
} from "../rules";
import {
  SignalExtractionOutputSchema,
  VisionExtractRequestSchema,
  VisionModelRawResponseSchema,
  type AiRun,
  type ExtractedGroupSignal,
  type ImageRegion,
  type NormalizedBbox,
  type SignalExtractionOutput,
  type VisionExtractRequest,
  type VisionExtractResult,
  type VisionImageInput,
  type VisionModelRawResponse,
} from "../schemas";

export type VisionFetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export type MultimodalVisionConfig = {
  mode: "mock" | "live";
  providerName?: string;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  maxRetries?: number;
  includeJsonResponseFormat?: boolean;
  fetchFn?: VisionFetchLike;
  mockResponder?: (request: VisionExtractRequest) => VisionModelRawResponse;
  now?: () => Date;
};

type OpenAiChatCompletionResponse = {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }> | null;
    };
  }>;
  error?: {
    message?: string;
  };
};

export function readVisionConfigFromEnv(
  env: Record<string, string | undefined>,
): Omit<MultimodalVisionConfig, "fetchFn" | "mockResponder" | "now"> {
  const rawMode = env.VISION_PROVIDER_MODE?.trim().toLowerCase();
  const mode = rawMode === "live" ? "live" : "mock";
  return {
    mode,
    providerName: env.VISION_PROVIDER_NAME?.trim() || "openai-compatible-vision",
    baseUrl: env.VISION_API_BASE_URL?.trim() || undefined,
    apiKey: env.VISION_API_KEY?.trim() || undefined,
    model: env.VISION_MODEL?.trim() || "mock-vision-vlm",
  };
}

/**
 * Extracts raw text content from OpenAI-compatible responses and strips
 * markdown ```json fences commonly returned by multimodal vision models.
 */
export function parseVisionModelJsonContent(
  rawText: string,
): VisionModelRawResponse {
  const trimmed = rawText.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidateJson = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const parsedJson: unknown = JSON.parse(candidateJson);
  return VisionModelRawResponseSchema.parse(parsedJson);
}

function toPixelImageRegion(
  normalized: NormalizedBbox | undefined,
  image: VisionImageInput | undefined,
): ImageRegion | undefined {
  if (!normalized || !image?.widthPx || !image?.heightPx) {
    return undefined;
  }
  const width = Math.max(1, Math.round(normalized.width * image.widthPx));
  const height = Math.max(1, Math.round(normalized.height * image.heightPx));
  return {
    x: Math.max(0, Math.round(normalized.x * image.widthPx)),
    y: Math.max(0, Math.round(normalized.y * image.heightPx)),
    width,
    height,
  };
}

export type NormalizedVisionOutput = {
  sanitizedTranscript: string;
  extraction: SignalExtractionOutput;
  piiRedactionCount: number;
  piiRedactionTypes: PiiRedactionType[];
};

/**
 * Applies deterministic PII redaction, prompt-injection quarantine,
 * full-image provenance fallback, and deduplication on raw Vision LLM output.
 */
export function normalizeAndSanitizeVisionOutput(params: {
  request: VisionExtractRequest;
  rawModelOutput: VisionModelRawResponse;
}): NormalizedVisionOutput {
  const imageBySourceId = new Map(
    params.request.images.map((img) => [img.sourceId, img]),
  );
  const securityFlags = new Set<string>();
  const transcriptLines: string[] = [];
  let piiRedactionCount = 0;
  const piiRedactionTypes = new Set<PiiRedactionType>();
  const recordPii = (res: ReturnType<typeof sanitizeMaterialForAi>) => {
    piiRedactionCount += res.piiRedaction.redactionCount;
    for (const t of res.piiRedaction.redactionTypes) {
      piiRedactionTypes.add(t);
    }
  };

  for (const segment of params.rawModelOutput.segments) {
    const cleanText = sanitizeMaterialForAi(segment.rawText);
    recordPii(cleanText);
    if (cleanText.promptInjection.flagged) {
      for (const pattern of cleanText.promptInjection.matchedPatterns) {
        securityFlags.add(
          `prompt_injection_detected:${segment.sourceId}:${pattern}`,
        );
      }
    }

    let cleanQuotedPrefix = "";
    if (segment.quotedContext) {
      const cleanQuote = sanitizeMaterialForAi(segment.quotedContext);
      recordPii(cleanQuote);
      if (cleanQuote.promptInjection.flagged) {
        for (const pattern of cleanQuote.promptInjection.matchedPatterns) {
          securityFlags.add(
            `prompt_injection_detected:${segment.sourceId}:${pattern}`,
          );
        }
      }
      cleanQuotedPrefix = ` [引用: ${cleanQuote.sanitizedText}]`;
    }

    const speaker = segment.speakerName ?? `未署名(${segment.bubbleSide})`;
    transcriptLines.push(
      `[${segment.sourceId}] ${speaker}:${cleanQuotedPrefix} ${cleanText.sanitizedText}`,
    );
  }

  const sanitizedSignals: ExtractedGroupSignal[] = [];
  for (const candidate of params.rawModelOutput.signals) {
    const cleanContent = sanitizeMaterialForAi(candidate.content);
    const cleanQuote = sanitizeMaterialForAi(candidate.quote);
    recordPii(cleanContent);
    recordPii(cleanQuote);

    if (
      cleanContent.promptInjection.flagged ||
      cleanQuote.promptInjection.flagged
    ) {
      const patterns = [
        ...cleanContent.promptInjection.matchedPatterns,
        ...cleanQuote.promptInjection.matchedPatterns,
      ];
      for (const pattern of patterns) {
        securityFlags.add(
          `quarantined_injected_signal:${candidate.sourceId}:${pattern}`,
        );
      }
      continue;
    }

    const imageMeta = imageBySourceId.get(candidate.sourceId);
    const pixelRegion = toPixelImageRegion(candidate.normalizedBbox, imageMeta);

    sanitizedSignals.push({
      type: candidate.type,
      memberId: candidate.memberId,
      memberName: candidate.memberName,
      content: cleanContent.sanitizedText,
      polarity: candidate.polarity,
      hardness: candidate.hardness,
      status: "pending",
      confidence: candidate.confidence,
      sourceType: "screenshot",
      evidence: [
        {
          sourceId: candidate.sourceId,
          quote: cleanQuote.sanitizedText,
          ...(pixelRegion
            ? {
                imageRegion: pixelRegion,
                imageRegionScope: "estimated_bbox" as const,
              }
            : { imageRegionScope: "full_image" as const }),
          ...(candidate.bubbleSide ? { bubbleSide: candidate.bubbleSide } : {}),
        },
      ],
    });
  }

  const deduplicatedSignals = deduplicateExtractedSignals(sanitizedSignals);

  const normalizedUnknowns = params.rawModelOutput.unknowns.map((item, idx) => ({
    id: item.id ?? `vision-unknown-${idx + 1}`,
    question: sanitizeMaterialForAi(item.question).sanitizedText,
    affectedMemberIds: item.affectedMemberIds,
  }));

  const normalizedConflicts = params.rawModelOutput.conflicts.map(
    (conflict, idx) => ({
      id: conflict.id ?? `vision-conflict-${idx + 1}`,
      severity: conflict.severity,
      title: sanitizeMaterialForAi(conflict.title).sanitizedText,
      description: sanitizeMaterialForAi(conflict.description).sanitizedText,
      memberIds: conflict.memberIds,
      resolutionStatus: "unresolved" as const,
      confirmedByMemberIds: [],
      declinedByMemberIds: [],
    }),
  );

  const extraction = SignalExtractionOutputSchema.parse({
    signals: deduplicatedSignals,
    unknowns: normalizedUnknowns,
    conflicts: normalizedConflicts,
    securityFlags: Array.from(securityFlags),
  });

  return {
    sanitizedTranscript: transcriptLines.join("\n"),
    extraction,
    piiRedactionCount,
    piiRedactionTypes: Array.from(piiRedactionTypes),
  };
}

function buildEmptyExtraction(securityFlags: string[] = []): SignalExtractionOutput {
  return {
    signals: [],
    unknowns: [],
    conflicts: [],
    securityFlags,
  };
}

function extractTextFromCompletionPayload(
  payload: OpenAiChatCompletionResponse,
): string {
  const rawContent = payload.choices?.[0]?.message?.content;
  if (typeof rawContent === "string") {
    return rawContent;
  }
  if (Array.isArray(rawContent)) {
    return rawContent
      .map((part) => (part.type === "text" && part.text ? part.text : ""))
      .join("\n")
      .trim();
  }
  return "";
}

/**
 * Executes Scheme 1 (Multimodal Vision LLM API) extraction against OpenAI-compatible
 * endpoints (Qwen-VL / GLM-4V / Doubao-Vision / GPT-4o) or deterministic mock mode.
 */
export async function extractSignalsFromVisionImages(
  rawRequest: VisionExtractRequest,
  config: MultimodalVisionConfig,
): Promise<VisionExtractResult> {
  const nowIso = (config.now?.() ?? new Date()).toISOString().replace("Z", "+00:00");
  const providerName =
    config.providerName ??
    (config.mode === "mock" ? "mock-vision" : "openai-compatible-vision");
  const model = config.model ?? (config.mode === "mock" ? "mock-vision-vlm" : "unset");

  const makeFailureResult = (message: string): VisionExtractResult => {
    const aiRun: AiRun = {
      id: `airun-vision-${Date.now()}`,
      tripId: rawRequest.tripId || "unknown-trip",
      stage: "extract",
      promptVersion: VISION_EXTRACT_PROMPT_VERSION,
      model,
      piiRedacted: true,
      piiRedactionCount: 0,
      piiRedactionTypes: [],
      rawMediaRetained: false,
      toolCallsAttempted: [],
      blockedToolCalls: [],
      validation: "failed",
      validationErrors: [message],
      userCorrection: null,
      outputConfidence: config.mode === "mock" ? "mock" : "estimated",
      createdAt: nowIso,
    };
    return {
      ok: false,
      providerMode: config.mode,
      providerName,
      model,
      screenshotCategory: "unknown",
      sanitizedTranscript: "",
      extraction: buildEmptyExtraction(),
      aiRun,
      errorMessage: message,
    };
  };

  const parsedRequest = VisionExtractRequestSchema.safeParse(rawRequest);
  if (!parsedRequest.success) {
    const issueMsg = parsedRequest.error.issues
      .map((i) => `${i.path.join(".") || "request"}: ${i.message}`)
      .join("; ");
    return makeFailureResult(`多模态请求参数校验失败: ${issueMsg}`);
  }
  const request = parsedRequest.data;

  try {
    let rawModelOutput: VisionModelRawResponse;

    if (config.mode === "mock") {
      if (!config.mockResponder) {
        return makeFailureResult("mock 模式缺少 mockResponder 提供模拟响应");
      }
      rawModelOutput = VisionModelRawResponseSchema.parse(
        config.mockResponder(request),
      );
    } else {
      if (!config.baseUrl || !config.apiKey || !config.model) {
        return makeFailureResult(
          "live 视觉模式缺少必要配置: baseUrl、apiKey 与 model 均不可为空",
        );
      }

      const fetchFn = config.fetchFn ?? globalThis.fetch;
      const endpoint = `${config.baseUrl.replace(/\/+$/, "")}/chat/completions`;
      const sanitizedImages = await Promise.all(
        request.images.map(async (img) => {
          const guarded = await sanitizeImageBeforeVlm({
            imageUri: img.imageUri,
            mimeType: img.mimeType ?? "image/png",
          });
          return {
            ...img,
            imageUri: guarded.sanitizedImageUri,
          };
        }),
      );
      const messages = buildVisionExtractMessages({
        ...request,
        images: sanitizedImages,
      });
      const maxRetries = Math.max(0, config.maxRetries ?? 1);
      const maxAttempts = 1 + maxRetries;
      const conversation: Array<{ role: "system" | "user" | "assistant"; content: unknown }> = [
        { role: "system", content: messages.system },
        { role: "user", content: messages.userParts },
      ];

      let parsedLiveOutput: VisionModelRawResponse | null = null;
      let lastIssueText = "";

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const requestBody: Record<string, unknown> = {
          model: config.model,
          temperature: 0.1,
          messages: conversation,
        };
        if (config.includeJsonResponseFormat) {
          requestBody.response_format = { type: "json_object" };
        }

        const response = await fetchFn(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(config.timeoutMs ?? 120_000),
        });

        if (!response.ok) {
          return makeFailureResult(
            `视觉大模型接口返回异常状态码 HTTP ${response.status}`,
          );
        }

        const payload = (await response.json()) as OpenAiChatCompletionResponse;
        if (payload.error?.message) {
          return makeFailureResult(
            `视觉大模型接口报错: ${payload.error.message}`,
          );
        }

        const textContent = extractTextFromCompletionPayload(payload);
        if (!textContent) {
          return makeFailureResult("视觉大模型返回空响应内容");
        }

        const candidateJson = extractJsonTextCandidate(textContent);
        let rawJson: unknown;
        try {
          rawJson = JSON.parse(candidateJson);
        } catch (jsonErr) {
          lastIssueText =
            jsonErr instanceof Error ? jsonErr.message : "JSON 语法错误";
          if (attempt < maxAttempts) {
            conversation.push({ role: "assistant", content: textContent });
            conversation.push({
              role: "user",
              content: `上一次输出不是合法 JSON（${lastIssueText}），请重新只输出纯 JSON 对象。`,
            });
            continue;
          }
          return makeFailureResult(
            `视觉大模型响应在重试后仍无法解析为合法 JSON: ${lastIssueText}`,
          );
        }

        const zodCheck = VisionModelRawResponseSchema.safeParse(rawJson);
        if (zodCheck.success) {
          parsedLiveOutput = zodCheck.data;
          break;
        }

        lastIssueText = formatZodIssuesForRepair(zodCheck.error);
        if (attempt < maxAttempts) {
          conversation.push({ role: "assistant", content: textContent });
          conversation.push({
            role: "user",
            content: `上一次输出未通过 VisionModelRawResponse Schema 校验，请仅修复以下字段错误并输出合法 JSON：\n${lastIssueText}`,
          });
        }
      }

      if (!parsedLiveOutput) {
        return makeFailureResult(
          `视觉大模型响应校验失败: ${lastIssueText}`,
        );
      }

      rawModelOutput = parsedLiveOutput;
    }

    const normalized = normalizeAndSanitizeVisionOutput({
      request,
      rawModelOutput,
    });

    const aiRun: AiRun = {
      id: `airun-vision-${Date.now()}`,
      tripId: request.tripId,
      stage: "extract",
      promptVersion: VISION_EXTRACT_PROMPT_VERSION,
      model,
      piiRedacted: true,
      piiRedactionCount: normalized.piiRedactionCount,
      piiRedactionTypes: normalized.piiRedactionTypes,
      rawMediaRetained: false,
      toolCallsAttempted: [],
      blockedToolCalls: normalized.extraction.securityFlags.filter((flag) =>
        flag.startsWith("quarantined_"),
      ),
      validation: "passed",
      validationErrors: [],
      userCorrection: null,
      outputConfidence: config.mode === "mock" ? "mock" : "estimated",
      createdAt: nowIso,
    };

    return {
      ok: true,
      providerMode: config.mode,
      providerName,
      model,
      screenshotCategory: rawModelOutput.screenshotCategory,
      sanitizedTranscript: normalized.sanitizedTranscript,
      extraction: normalized.extraction,
      aiRun,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "未知多模态识图解析错误";
    return makeFailureResult(message);
  }
}
