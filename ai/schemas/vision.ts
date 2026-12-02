import { z } from "zod";

import { AiRunSchema } from "./ai-run";
import {
  ConfidenceScoreSchema,
  HardnessSchema,
  IsoDateTimeWithTzSchema,
  NonEmptyStringSchema,
  PolaritySchema,
  PositiveIntSchema,
  SignalKindSchema,
} from "./common";
import {
  BubbleSideSchema,
  SignalExtractionOutputSchema,
} from "./group-signal";

export const supportedImageMimeTypes = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export const SupportedImageMimeTypeSchema = z.enum(supportedImageMimeTypes);
export type SupportedImageMimeType = z.infer<
  typeof SupportedImageMimeTypeSchema
>;

export const screenshotCategories = [
  "chat_screenshot",
  "guide_post",
  "hotel_or_order",
  "mixed",
  "unknown",
] as const;

export const ScreenshotCategorySchema = z.enum(screenshotCategories);
export type ScreenshotCategory = z.infer<typeof ScreenshotCategorySchema>;

const MAX_DATA_URL_BASE64_CHARS = 12_000_000;
const DATA_IMAGE_URL_REGEX =
  /^data:(image\/(?:png|jpeg|webp));base64,[A-Za-z0-9+/=]+$/;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "::1" ||
    lower === "[::1]" ||
    lower === "0.0.0.0" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }
  if (/^127\./.test(lower) || /^10\./.test(lower) || /^169\.254\./.test(lower)) {
    return true;
  }
  if (/^192\.168\./.test(lower)) {
    return true;
  }
  const match172 = /^172\.(\d+)\./.exec(lower);
  if (match172) {
    const secondOctet = Number(match172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) {
      return true;
    }
  }
  return false;
}

export function isAllowedVisionImageUri(uri: string): boolean {
  if (uri.startsWith("data:")) {
    return (
      uri.length <= MAX_DATA_URL_BASE64_CHARS && DATA_IMAGE_URL_REGEX.test(uri)
    );
  }
  try {
    const parsed = new URL(uri);
    if (parsed.protocol !== "https:") {
      return false;
    }
    return !isPrivateOrLocalHostname(parsed.hostname);
  } catch {
    return false;
  }
}

export const VisionImageInputSchema = z.object({
  sourceId: NonEmptyStringSchema,
  imageUri: NonEmptyStringSchema.refine(
    isAllowedVisionImageUri,
    "图片地址仅支持合规 HTTPS 外链或 PNG/JPEG/WEBP base64 data URL",
  ),
  mimeType: SupportedImageMimeTypeSchema.optional(),
  widthPx: PositiveIntSchema.optional(),
  heightPx: PositiveIntSchema.optional(),
  caption: NonEmptyStringSchema.optional(),
});
export type VisionImageInput = z.infer<typeof VisionImageInputSchema>;

export const VisionExtractRequestSchema = z.object({
  tripId: NonEmptyStringSchema,
  origin: NonEmptyStringSchema,
  startAt: IsoDateTimeWithTzSchema,
  endAt: IsoDateTimeWithTzSchema,
  knownMembers: z
    .array(
      z.object({
        id: NonEmptyStringSchema,
        name: NonEmptyStringSchema,
      }),
    )
    .default([]),
  images: z.array(VisionImageInputSchema).min(1).max(6),
});
export type VisionExtractRequest = z.infer<typeof VisionExtractRequestSchema>;

export const NormalizedBboxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().gt(0).max(1),
  height: z.number().gt(0).max(1),
});
export type NormalizedBbox = z.infer<typeof NormalizedBboxSchema>;

export const VisionTranscribedSegmentSchema = z.object({
  sourceId: NonEmptyStringSchema,
  speakerName: NonEmptyStringSchema.nullable().default(null),
  bubbleSide: BubbleSideSchema.default("unknown"),
  quotedContext: NonEmptyStringSchema.nullable().default(null),
  rawText: NonEmptyStringSchema,
  approximateTimeText: NonEmptyStringSchema.nullable().default(null),
  confidence: ConfidenceScoreSchema,
  normalizedBbox: NormalizedBboxSchema.optional(),
});
export type VisionTranscribedSegment = z.infer<
  typeof VisionTranscribedSegmentSchema
>;

export const VisionCandidateSignalSchema = z.object({
  type: SignalKindSchema,
  memberId: NonEmptyStringSchema.nullable().default(null),
  memberName: NonEmptyStringSchema.nullable().default(null),
  content: NonEmptyStringSchema,
  polarity: PolaritySchema,
  hardness: HardnessSchema,
  confidence: ConfidenceScoreSchema,
  sourceId: NonEmptyStringSchema,
  quote: NonEmptyStringSchema,
  bubbleSide: BubbleSideSchema.optional(),
  normalizedBbox: NormalizedBboxSchema.optional(),
});
export type VisionCandidateSignal = z.infer<typeof VisionCandidateSignalSchema>;

export const VisionModelRawResponseSchema = z.object({
  screenshotCategory: ScreenshotCategorySchema.default("unknown"),
  segments: z.array(VisionTranscribedSegmentSchema).default([]),
  signals: z.array(VisionCandidateSignalSchema).default([]),
  unknowns: z
    .array(
      z.object({
        id: NonEmptyStringSchema.optional(),
        question: NonEmptyStringSchema,
        affectedMemberIds: z.array(NonEmptyStringSchema).default([]),
      }),
    )
    .default([]),
  conflicts: z
    .array(
      z.object({
        id: NonEmptyStringSchema.optional(),
        severity: z.enum(["blocking", "warning"]).default("warning"),
        title: NonEmptyStringSchema,
        description: NonEmptyStringSchema,
        memberIds: z.array(NonEmptyStringSchema).min(1),
      }),
    )
    .default([]),
});
export type VisionModelRawResponse = z.infer<
  typeof VisionModelRawResponseSchema
>;

export const VisionExtractResultSchema = z.object({
  ok: z.boolean(),
  providerMode: z.enum(["mock", "live"]),
  providerName: NonEmptyStringSchema,
  model: NonEmptyStringSchema,
  screenshotCategory: ScreenshotCategorySchema,
  sanitizedTranscript: z.string(),
  extraction: SignalExtractionOutputSchema,
  aiRun: AiRunSchema,
  errorMessage: z.string().optional(),
});
export type VisionExtractResult = z.infer<typeof VisionExtractResultSchema>;
