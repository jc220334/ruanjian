import {
  buildExtractSignalsMessages,
  createMockVisionResponder,
  DEMO_FIVE_MEMBERS,
  DEMO_TRIP_ID,
  extractSignalsFromVisionImages,
  IsoDateTimeWithTzSchema,
  MOCK_VISION_RESPONSES_BY_SOURCE_ID,
  NonEmptyStringSchema,
  readVisionConfigFromEnv,
  sanitizeMaterialForAi,
  SupportedImageMimeTypeSchema,
  VisionImageInputSchema,
  type AiRun,
  type ConflictItem,
  type ExtractedGroupSignal,
  type MultimodalVisionConfig,
  type ScreenshotCategory,
  type UnknownItem,
  type VisionModelRawResponse,
} from "../../ai";
import { z } from "zod";

export const TextMaterialInputSchema = z.object({
  sourceId: NonEmptyStringSchema,
  sourceType: z.enum(["chat", "member_input", "form"]).default("chat"),
  rawText: NonEmptyStringSchema,
});
export type TextMaterialInput = z.infer<typeof TextMaterialInputSchema>;

export const ExtractTripRequestBodySchema = z
  .object({
    origin: NonEmptyStringSchema.optional(),
    startAt: IsoDateTimeWithTzSchema.optional(),
    endAt: IsoDateTimeWithTzSchema.optional(),
    knownMembers: z
      .array(
        z.object({
          id: NonEmptyStringSchema,
          name: NonEmptyStringSchema,
        }),
      )
      .optional(),
    images: z.array(VisionImageInputSchema).max(6).default([]),
    textMaterials: z.array(TextMaterialInputSchema).max(20).default([]),
  })
  .superRefine((value, ctx) => {
    if (value.images.length === 0 && value.textMaterials.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["images"],
        message: "images 与 textMaterials 至少提供一项待提取材料",
      });
    }
    if (value.startAt && value.endAt) {
      if (Date.parse(value.endAt) <= Date.parse(value.startAt)) {
        ctx.addIssue({
          code: "custom",
          path: ["endAt"],
          message: "endAt 必须晚于 startAt",
        });
      }
    }
  });
export type ExtractTripRequestBody = z.infer<
  typeof ExtractTripRequestBodySchema
>;

export type ExtractSourceSummary = {
  sourceId: string;
  type: "screenshot" | "chat" | "member_input" | "form";
  label: string;
  mimeType?: z.infer<typeof SupportedImageMimeTypeSchema>;
  screenshotCategory?: ScreenshotCategory;
  sanitizedPreview: string;
};

export type ExtractTripResponseData = {
  tripId: string;
  signals: ExtractedGroupSignal[];
  unknowns: UnknownItem[];
  conflicts: ConflictItem[];
  sources: ExtractSourceSummary[];
  aiRunId: string;
  aiRun: AiRun;
  sanitizedTranscript: string;
  securityFlags: string[];
  providerMode: "mock" | "live";
  providerName: string;
  model: string;
  isDemo: boolean;
  textPromptPreviews: Array<{
    sourceId: string;
    promptVersion: string;
    sanitizedText: string;
  }>;
};

export type ExtractTripServiceResult =
  | {
      ok: true;
      data: ExtractTripResponseData;
    }
  | {
      ok: false;
      status: 400 | 502;
      code: string;
      message: string;
      field?: string;
    };

function buildAdaptiveMockResponder(): (
  request: Parameters<ReturnType<typeof createMockVisionResponder>>[0],
) => VisionModelRawResponse {
  const baseResponder = createMockVisionResponder();
  const defaultTemplate = MOCK_VISION_RESPONSES_BY_SOURCE_ID["src-vision-chat"];

  return (request) => {
    const firstSourceId = request.images[0]?.sourceId ?? "upload-image-1";
    if (MOCK_VISION_RESPONSES_BY_SOURCE_ID[firstSourceId]) {
      return baseResponder(request);
    }
    return {
      screenshotCategory: defaultTemplate.screenshotCategory,
      segments: defaultTemplate.segments.map((seg) => ({
        ...seg,
        sourceId: firstSourceId,
      })),
      signals: defaultTemplate.signals.map((sig) => ({
        ...sig,
        sourceId: firstSourceId,
      })),
      unknowns: defaultTemplate.unknowns,
      conflicts: defaultTemplate.conflicts,
    };
  };
}

/**
 * Coordinates Scheme 1 Multimodal Vision extraction for uploaded screenshots
 * alongside sanitized text chat materials for `POST /api/trips/[tripId]/extract`.
 */
export async function extractTripMaterials(params: {
  tripId: string;
  body: ExtractTripRequestBody;
  configOverride?: Partial<MultimodalVisionConfig>;
}): Promise<ExtractTripServiceResult> {
  const origin = params.body.origin ?? "北京";
  const startAt = params.body.startAt ?? "2026-12-05T14:00:00+08:00";
  const endAt = params.body.endAt ?? "2026-12-06T20:00:00+08:00";
  const knownMembers =
    params.body.knownMembers ??
    (params.tripId === DEMO_TRIP_ID
      ? DEMO_FIVE_MEMBERS.map((m) => ({ id: m.id, name: m.name }))
      : []);

  const envConfig = readVisionConfigFromEnv(process.env);
  const effectiveConfig: MultimodalVisionConfig = {
    ...envConfig,
    ...params.configOverride,
  };
  if (effectiveConfig.mode === "mock" && !effectiveConfig.mockResponder) {
    effectiveConfig.mockResponder = buildAdaptiveMockResponder();
  }

  const securityFlags = new Set<string>();
  const sources: ExtractSourceSummary[] = [];
  const transcriptParts: string[] = [];
  const textPromptPreviews: ExtractTripResponseData["textPromptPreviews"] = [];

  for (const textItem of params.body.textMaterials) {
    const sanitized = sanitizeMaterialForAi(textItem.rawText);
    if (sanitized.promptInjection.flagged) {
      for (const pattern of sanitized.promptInjection.matchedPatterns) {
        securityFlags.add(
          `prompt_injection_detected:${textItem.sourceId}:${pattern}`,
        );
      }
    }
    const prompt = buildExtractSignalsMessages({
      tripId: params.tripId,
      origin,
      startAt,
      endAt,
      knownMembers,
      sanitizedMaterialText: sanitized.sanitizedText,
      sourceType: textItem.sourceType,
      sourceId: textItem.sourceId,
    });
    textPromptPreviews.push({
      sourceId: textItem.sourceId,
      promptVersion: prompt.version,
      sanitizedText: sanitized.sanitizedText,
    });
    transcriptParts.push(`[${textItem.sourceId}] ${sanitized.sanitizedText}`);
    sources.push({
      sourceId: textItem.sourceId,
      type: textItem.sourceType,
      label:
        textItem.sourceType === "chat"
          ? "群聊文本"
          : textItem.sourceType === "member_input"
            ? "成员补充"
            : "表单输入",
      sanitizedPreview: sanitized.sanitizedText.slice(0, 120),
    });
  }

  if (params.body.images.length === 0) {
    const nowIso = new Date().toISOString().replace("Z", "+00:00");
    const aiRun: AiRun = {
      id: `airun-text-${Date.now()}`,
      tripId: params.tripId,
      stage: "extract",
      promptVersion:
        textPromptPreviews[0]?.promptVersion ?? "a-extract-v1.0.0",
      model: effectiveConfig.model ?? "sanitized-text-only",
      piiRedacted: true,
      toolCallsAttempted: [],
      blockedToolCalls: [],
      validation: "passed",
      validationErrors: [],
      userCorrection: null,
      outputConfidence: "mock",
      createdAt: nowIso,
    };
    return {
      ok: true,
      data: {
        tripId: params.tripId,
        signals: [],
        unknowns: [],
        conflicts: [],
        sources,
        aiRunId: aiRun.id,
        aiRun,
        sanitizedTranscript: transcriptParts.join("\n"),
        securityFlags: Array.from(securityFlags),
        providerMode: effectiveConfig.mode,
        providerName: effectiveConfig.providerName ?? "sanitized-text-prep",
        model: effectiveConfig.model ?? "mock-vision-vlm",
        isDemo: effectiveConfig.mode === "mock" || params.tripId === DEMO_TRIP_ID,
        textPromptPreviews,
      },
    };
  }

  const visionResult = await extractSignalsFromVisionImages(
    {
      tripId: params.tripId,
      origin,
      startAt,
      endAt,
      knownMembers,
      images: params.body.images,
    },
    effectiveConfig,
  );

  if (!visionResult.ok) {
    const isConfigError =
      visionResult.errorMessage?.includes("缺少") ||
      visionResult.errorMessage?.includes("校验失败");
    return {
      ok: false,
      status: isConfigError ? 400 : 502,
      code: isConfigError ? "INVALID_REQUEST" : "UPSTREAM_VISION_ERROR",
      message: visionResult.errorMessage ?? "多模态视觉识别失败",
      field: isConfigError ? "images" : undefined,
    };
  }

  for (const flag of visionResult.extraction.securityFlags) {
    securityFlags.add(flag);
  }
  if (visionResult.sanitizedTranscript) {
    transcriptParts.push(visionResult.sanitizedTranscript);
  }
  for (const image of params.body.images) {
    sources.push({
      sourceId: image.sourceId,
      type: "screenshot",
      label: image.caption ?? "截图多模态理解",
      mimeType: image.mimeType,
      screenshotCategory: visionResult.screenshotCategory,
      sanitizedPreview:
        visionResult.sanitizedTranscript.slice(0, 120) || "截图已解析",
    });
  }

  return {
    ok: true,
    data: {
      tripId: params.tripId,
      signals: visionResult.extraction.signals,
      unknowns: visionResult.extraction.unknowns,
      conflicts: visionResult.extraction.conflicts,
      sources,
      aiRunId: visionResult.aiRun.id,
      aiRun: visionResult.aiRun,
      sanitizedTranscript: transcriptParts.join("\n"),
      securityFlags: Array.from(securityFlags),
      providerMode: visionResult.providerMode,
      providerName: visionResult.providerName,
      model: visionResult.model,
      isDemo:
        visionResult.providerMode === "mock" || params.tripId === DEMO_TRIP_ID,
      textPromptPreviews,
    },
  };
}
