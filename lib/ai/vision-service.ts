import { z } from "zod";

import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { isStorageConfigured, readStorageObjectAsBuffer } from "@/lib/infra/storage";
import {
  buildConsensusBoard,
  buildConstraintCard,
  createMockVisionResponder,
  deduplicateExtractedSignals,
  DEMO_FIVE_MEMBERS,
  DEMO_TRIP_ID,
  detectDeterministicConflicts,
  extractSignalsFromTextMaterial,
  extractSignalsFromVisionImages,
  IsoDateTimeWithTzSchema,
  mergeAndDeduplicateConflicts,
  MOCK_VISION_RESPONSES_BY_SOURCE_ID,
  NonEmptyStringSchema,
  readTextProviderConfigFromEnv,
  readVisionConfigFromEnv,
  SupportedImageMimeTypeSchema,
  VisionImageInputSchema,
  type AiRun,
  type ApiErrorCode,
  type ConflictItem,
  type ConsensusBoard,
  type ConstraintCard,
  type ExtractedGroupSignal,
  type Member,
  type MultimodalVisionConfig,
  type ScreenshotCategory,
  type TextProviderConfig,
  type UnknownItem,
  type VisionModelRawResponse,
  type WorkspaceSignal,
} from "../../ai";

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
    uploadedAssetIds: z.array(z.string().trim().min(1)).max(6).optional(),
    textMaterials: z.array(TextMaterialInputSchema).max(20).default([]),
  })
  .superRefine((value, ctx) => {
    if (
      value.images.length === 0 &&
      (value.uploadedAssetIds?.length ?? 0) === 0 &&
      value.textMaterials.length === 0
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["images"],
        message: "images、uploadedAssetIds 与 textMaterials 至少提供一项待提取材料",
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
  constraintCard: ConstraintCard;
  consensus: ConsensusBoard;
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
      code: ApiErrorCode;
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

function toWorkspaceSignalPreview(
  sig: ExtractedGroupSignal,
  index: number,
): WorkspaceSignal {
  const firstEvidence = sig.evidence[0];
  return {
    id: sig.id ?? `extracted-signal-${index + 1}`,
    memberId: sig.memberId,
    kind: sig.type,
    polarity: sig.polarity,
    hardness: sig.hardness,
    status: sig.status,
    confidence: sig.confidence,
    content: sig.content,
    source: {
      type: sig.sourceType,
      label: sig.sourceType === "screenshot" ? "截图识别" : "文本提取",
      quote: firstEvidence.quote,
      sourceId: firstEvidence.sourceId,
      ...(firstEvidence.imageRegion ? { imageRegion: firstEvidence.imageRegion } : {}),
      ...(firstEvidence.imageRegionScope
        ? { imageRegionScope: firstEvidence.imageRegionScope }
        : {}),
    },
    evidence: sig.evidence,
  };
}

function extractReturnDeadlinesFromSignals(
  signals: ExtractedGroupSignal[],
  tripEndDatePrefix: string,
): Array<{
  memberId: string;
  latestHomeArriveAt?: string;
  earliestReturnDepartAt?: string;
  sourceSignalId?: string;
}> {
  const specs: Array<{
    memberId: string;
    latestHomeArriveAt?: string;
    earliestReturnDepartAt?: string;
    sourceSignalId?: string;
  }> = [];

  for (let i = 0; i < signals.length; i += 1) {
    const sig = signals[i];
    if (!sig.memberId || sig.hardness !== "hard") {
      continue;
    }
    const timeMatch = /(\d{1,2}):(\d{2})/.exec(sig.content);
    const chineseHourMatch =
      !timeMatch ? /([八九十\d]{1,2})点(?:半)?/.exec(sig.content) : null;

    let hour: number | null = null;
    let minute = 0;
    if (timeMatch) {
      hour = Number(timeMatch[1]);
      minute = Number(timeMatch[2]);
    } else if (chineseHourMatch) {
      const token = chineseHourMatch[1];
      hour = token === "八" ? 20 : token === "九" ? 21 : Number(token);
      if (sig.content.includes("半")) {
        minute = 30;
      }
      if (/晚|下午|夜/.test(sig.content) && hour < 12) {
        hour += 12;
      }
    }
    if (hour === null || Number.isNaN(hour)) {
      continue;
    }

    const hh = String(hour).padStart(2, "0");
    const mm = String(minute).padStart(2, "0");
    const iso = `${tripEndDatePrefix}T${hh}:${mm}:00+08:00`;

    if (/前到|前必须到|前要到/.test(sig.content)) {
      specs.push({
        memberId: sig.memberId,
        latestHomeArriveAt: iso,
        sourceSignalId: sig.id ?? `extracted-signal-${i + 1}`,
      });
    } else if (/后才能|前走不了|以后才能/.test(sig.content)) {
      specs.push({
        memberId: sig.memberId,
        earliestReturnDepartAt: iso,
        sourceSignalId: sig.id ?? `extracted-signal-${i + 1}`,
      });
    }
  }

  return specs;
}

/**
 * Coordinates text-stage extraction + Scheme 1 Multimodal Vision extraction,
 * cross-source signal deduplication, deterministic conflict detection, and
 * ConstraintCard / ConsensusBoard construction for `POST /api/trips/[tripId]/extract`.
 */
export async function extractTripMaterials(params: {
  tripId: string;
  body: ExtractTripRequestBody;
  configOverride?: Partial<MultimodalVisionConfig>;
  textConfigOverride?: Partial<TextProviderConfig>;
}): Promise<ExtractTripServiceResult> {
  const origin = params.body.origin ?? "北京";
  const startAt = params.body.startAt ?? "2026-12-05T14:00:00+08:00";
  const endAt = params.body.endAt ?? "2026-12-06T20:00:00+08:00";
  const knownMembers =
    params.body.knownMembers ??
    (params.tripId === DEMO_TRIP_ID
      ? DEMO_FIVE_MEMBERS.map((m) => ({ id: m.id, name: m.name }))
      : []);

  const visionEnv = readVisionConfigFromEnv(process.env);
  const visionConfig: MultimodalVisionConfig = {
    ...visionEnv,
    ...params.configOverride,
  };
  if (visionConfig.mode === "mock" && !visionConfig.mockResponder) {
    visionConfig.mockResponder = buildAdaptiveMockResponder();
  }

  const textEnv = readTextProviderConfigFromEnv(process.env);
  const textConfig: TextProviderConfig = {
    ...textEnv,
    ...params.textConfigOverride,
  };

  const securityFlags = new Set<string>();
  const sources: ExtractSourceSummary[] = [];
  const transcriptParts: string[] = [];
  const textPromptPreviews: ExtractTripResponseData["textPromptPreviews"] = [];
  const collectedSignals: ExtractedGroupSignal[] = [];
  const collectedUnknowns: UnknownItem[] = [];
  const modelConflicts: ConflictItem[] = [];
  let latestTextAiRun: AiRun | null = null;
  let lastTextPromptVersion = "a-extract-v1.1.0";

  for (const textItem of params.body.textMaterials) {
    const textResult = await extractSignalsFromTextMaterial({
      tripId: params.tripId,
      origin,
      startAt,
      endAt,
      knownMembers,
      sourceId: textItem.sourceId,
      sourceType: textItem.sourceType,
      rawText: textItem.rawText,
      config: textConfig,
    });

    if (!textResult.ok) {
      return {
        ok: false,
        status: textResult.errorCode === "INVALID_REQUEST" ? 400 : 502,
        code: textResult.errorCode,
        message: textResult.errorMessage,
        field: "textMaterials",
      };
    }

    latestTextAiRun = textResult.aiRun;
    lastTextPromptVersion = textResult.promptVersion;
    for (const flag of textResult.extraction.securityFlags) {
      securityFlags.add(flag);
    }
    collectedSignals.push(...textResult.extraction.signals);
    collectedUnknowns.push(...textResult.extraction.unknowns);
    modelConflicts.push(...textResult.extraction.conflicts);

    textPromptPreviews.push({
      sourceId: textItem.sourceId,
      promptVersion: lastTextPromptVersion,
      sanitizedText: textResult.sanitizedText,
    });
    transcriptParts.push(`[${textItem.sourceId}] ${textResult.sanitizedText}`);
    sources.push({
      sourceId: textItem.sourceId,
      type: textItem.sourceType,
      label:
        textItem.sourceType === "chat"
          ? "群聊文本"
          : textItem.sourceType === "member_input"
            ? "成员补充"
            : "表单输入",
      sanitizedPreview: textResult.sanitizedText.slice(0, 120),
    });
  }

  let primaryAiRun = latestTextAiRun;
  let activeMode: "mock" | "live" = textConfig.mode;
  let activeProviderName = textConfig.providerName ?? "deepseek-openai-compat";
  let activeModel = textConfig.model ?? "deepseek-chat";

  let effectiveImages = [...params.body.images];
  const uploadedAssetIds = params.body.uploadedAssetIds ?? [];
  if (
    uploadedAssetIds.length > 0 &&
    isDatabaseMode() &&
    isStorageConfigured()
  ) {
    const assets = await prisma.uploadedAsset.findMany({
      where: {
        id: { in: uploadedAssetIds },
        tripId: params.tripId,
        deletedAt: null,
      },
      select: { id: true, objectKey: true, mimeType: true },
    });
    for (const asset of assets) {
      const mimeParsed = SupportedImageMimeTypeSchema.safeParse(asset.mimeType);
      if (!mimeParsed.success) continue;
      const file = await readStorageObjectAsBuffer(asset.objectKey);
      effectiveImages.push({
        sourceId: `asset-${asset.id}`,
        mimeType: mimeParsed.data,
        imageUri: `data:${mimeParsed.data};base64,${file.buffer.toString("base64")}`,
        caption: "对象存储直传截图",
      });
    }
    effectiveImages = effectiveImages.slice(0, 6);
  }

  if (effectiveImages.length > 0) {
    const visionResult = await extractSignalsFromVisionImages(
      {
        tripId: params.tripId,
        origin,
        startAt,
        endAt,
        knownMembers,
        images: effectiveImages,
      },
      visionConfig,
    );

    if (!visionResult.ok) {
      const isConfigError =
        visionResult.errorMessage?.includes("缺少") ||
        visionResult.errorMessage?.includes("校验失败");
      return {
        ok: false,
        status: isConfigError ? 400 : 502,
        code: isConfigError ? "INVALID_REQUEST" : "AI_PROVIDER_ERROR",
        message: visionResult.errorMessage ?? "多模态视觉识别失败",
        field: isConfigError ? "images" : undefined,
      };
    }

    primaryAiRun = visionResult.aiRun;
    activeMode = visionResult.providerMode;
    activeProviderName = visionResult.providerName;
    activeModel = visionResult.model;

    for (const flag of visionResult.extraction.securityFlags) {
      securityFlags.add(flag);
    }
    collectedSignals.push(...visionResult.extraction.signals);
    collectedUnknowns.push(...visionResult.extraction.unknowns);
    modelConflicts.push(...visionResult.extraction.conflicts);

    if (visionResult.sanitizedTranscript) {
      transcriptParts.push(visionResult.sanitizedTranscript);
    }
    for (const image of effectiveImages) {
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
  }

  const deduplicatedSignals = deduplicateExtractedSignals(collectedSignals);
  const workspaceSignals = deduplicatedSignals.map(toWorkspaceSignalPreview);

  const memberDomainList: Member[] =
    params.tripId === DEMO_TRIP_ID && !params.body.knownMembers
      ? [...DEMO_FIVE_MEMBERS]
      : knownMembers.map((m, idx) => ({
          id: m.id,
          name: m.name,
          role: idx === 0 ? "organizer" : "member",
          maxBudgetCents: null,
        }));

  const endDatePrefix = endAt.slice(0, 10);
  const returnDeadlines = extractReturnDeadlinesFromSignals(
    deduplicatedSignals,
    endDatePrefix,
  );

  const ruleConflicts = detectDeterministicConflicts({
    members: memberDomainList,
    signals: workspaceSignals,
    returnDeadlines,
  });
  const conflicts = mergeAndDeduplicateConflicts(
    ruleConflicts,
    modelConflicts,
  );

  const constraintCard = buildConstraintCard({
    tripId: params.tripId,
    origin,
    startAt,
    endAt,
    signals: workspaceSignals,
    unknowns: collectedUnknowns,
  });
  const consensus = buildConsensusBoard({
    signals: workspaceSignals,
    conflicts,
    unknowns: collectedUnknowns,
  });

  if (!primaryAiRun) {
    primaryAiRun = {
      id: `airun-extract-${Date.now()}`,
      tripId: params.tripId,
      stage: "extract",
      promptVersion: lastTextPromptVersion,
      model: activeModel,
      piiRedacted: true,
      toolCallsAttempted: [],
      blockedToolCalls: [],
      validation: "passed",
      validationErrors: [],
      userCorrection: null,
      outputConfidence: activeMode === "mock" ? "mock" : "estimated",
      createdAt: new Date().toISOString().replace("Z", "+00:00"),
    };
  }

  return {
    ok: true,
    data: {
      tripId: params.tripId,
      signals: deduplicatedSignals,
      unknowns: collectedUnknowns,
      conflicts,
      sources,
      constraintCard,
      consensus,
      aiRunId: primaryAiRun.id,
      aiRun: primaryAiRun,
      sanitizedTranscript: transcriptParts.join("\n"),
      securityFlags: Array.from(securityFlags),
      providerMode: activeMode,
      providerName: activeProviderName,
      model: activeModel,
      isDemo: activeMode === "mock" || params.tripId === DEMO_TRIP_ID,
      textPromptPreviews,
    },
  };
}
