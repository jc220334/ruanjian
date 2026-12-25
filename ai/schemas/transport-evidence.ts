import { z } from "zod";

import {
  CentsSchema,
  ConfidenceScoreSchema,
  IsoDateTimeWithTzSchema,
  NonEmptyStringSchema,
  PositiveIntSchema,
} from "./common";

const RAW_HTML_OR_SCRIPT_TAG_REGEX =
  /<\s*\/?\s*(?:script|iframe|img|svg|object|embed|style|a|div|span|p|br|body|html)\b[^>]*>/i;

function safePlainString(maxLen: number, label: string) {
  return NonEmptyStringSchema.max(maxLen, `${label} 长度不能超过 ${maxLen} 字符`).refine(
    (value) => !RAW_HTML_OR_SCRIPT_TAG_REGEX.test(value),
    `${label} 禁止包含 HTML 或脚本标签`,
  );
}

export const transportDirections = ["outbound", "return", "transfer"] as const;
export const TransportDirectionSchema = z.enum(transportDirections);
export type TransportDirection = z.infer<typeof TransportDirectionSchema>;

export const transportScopes = ["shared", "branch", "personal"] as const;
export const TransportScopeSchema = z.enum(transportScopes);
export type TransportScope = z.infer<typeof TransportScopeSchema>;

export const transportCategories = ["rail", "flight"] as const;
export const TransportCategorySchema = z.enum(transportCategories);
export type TransportCategory = z.infer<typeof TransportCategorySchema>;

export const transportChannels = ["12306", "airline", "other"] as const;
export const TransportChannelSchema = z.enum(transportChannels);
export type TransportChannel = z.infer<typeof TransportChannelSchema>;

export const transportPriceVisibilities = [
  "public_reference",
  "private_personal",
] as const;
export const TransportPriceVisibilitySchema = z.enum(transportPriceVisibilities);
export type TransportPriceVisibility = z.infer<
  typeof TransportPriceVisibilitySchema
>;

export const transportEvidenceConfidences = [
  "unconfirmed_screenshot",
  "user_confirmed_screenshot",
] as const;
export const TransportEvidenceConfidenceSchema = z.enum(
  transportEvidenceConfidences,
);
export type TransportEvidenceConfidence = z.infer<
  typeof TransportEvidenceConfidenceSchema
>;

export const transportSelectionStatuses = [
  "pending_extraction",
  "extraction_failed",
  "pending_confirmation",
  "confirmed",
  "member_selected",
  "organizer_selected",
  "not_selected",
  "cancelled",
] as const;
export const TransportSelectionStatusSchema = z.enum(
  transportSelectionStatuses,
);
export type TransportSelectionStatus = z.infer<
  typeof TransportSelectionStatusSchema
>;

export const transportBookingStatuses = ["unbooked", "self_booked"] as const;
export const TransportBookingStatusSchema = z.enum(transportBookingStatuses);
export type TransportBookingStatus = z.infer<
  typeof TransportBookingStatusSchema
>;

export const transportUncertainFieldNames = [
  "category",
  "channel",
  "serviceNumber",
  "originName",
  "destinationName",
  "departAt",
  "arriveAt",
  "durationMinutes",
  "passengerCount",
  "priceCents",
  "seatClass",
  "baggage",
  "transferInfo",
] as const;
export const TransportUncertainFieldSchema = z.enum(
  transportUncertainFieldNames,
);
export type TransportUncertainField = z.infer<
  typeof TransportUncertainFieldSchema
>;

const UNCONFIRMED_SELECTION_STATUSES = new Set<TransportSelectionStatus>([
  "pending_extraction",
  "extraction_failed",
  "pending_confirmation",
]);

const CONFIRMED_OR_SELECTED_STATUSES = new Set<TransportSelectionStatus>([
  "confirmed",
  "member_selected",
  "organizer_selected",
]);

export const UserTransportEvidenceSchema = z
  .object({
    id: NonEmptyStringSchema.max(64),
    tripId: NonEmptyStringSchema.max(64),
    planId: NonEmptyStringSchema.max(64).optional(),
    uploadedByMemberId: NonEmptyStringSchema.max(64),
    direction: TransportDirectionSchema,
    scope: TransportScopeSchema,
    applicableMemberIds: z.array(NonEmptyStringSchema.max(64)).min(1),
    category: TransportCategorySchema,
    channel: TransportChannelSchema,
    serviceNumber: safePlainString(32, "车次/航班号"),
    originName: safePlainString(64, "出发站/机场"),
    destinationName: safePlainString(64, "到达站/机场"),
    departAt: IsoDateTimeWithTzSchema,
    arriveAt: IsoDateTimeWithTzSchema,
    dateInferred: z.boolean().optional(),
    uncertainFields: z.array(TransportUncertainFieldSchema).optional(),
    durationMinutes: PositiveIntSchema.max(10080).optional(),
    passengerCount: PositiveIntSchema.max(50).optional(),
    priceCents: CentsSchema.optional(),
    priceVisibility: TransportPriceVisibilitySchema,
    seatClass: safePlainString(120, "席别/舱位").optional(),
    baggage: safePlainString(120, "行李额").optional(),
    transferInfo: safePlainString(120, "中转信息").optional(),
    source: z.literal("user_screenshot"),
    dataConfidence: TransportEvidenceConfidenceSchema,
    selectionStatus: TransportSelectionStatusSchema,
    bookingStatus: TransportBookingStatusSchema,
    extractionConfidence: ConfidenceScoreSchema,
    uploadedAt: IsoDateTimeWithTzSchema,
    userConfirmedAt: IsoDateTimeWithTzSchema.optional(),
  })
  .superRefine((evidence, ctx) => {
    if (
      new Set(evidence.applicableMemberIds).size !==
      evidence.applicableMemberIds.length
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["applicableMemberIds"],
        message: "applicableMemberIds 不允许重复成员 ID",
      });
    }

    if (
      evidence.scope === "personal" &&
      evidence.applicableMemberIds.length !== 1
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["applicableMemberIds"],
        message: "scope 为 personal 时，applicableMemberIds 只能包含 1 位成员",
      });
    }

    const departMs = Date.parse(evidence.departAt);
    const arriveMs = Date.parse(evidence.arriveAt);
    if (Number.isNaN(departMs) || Number.isNaN(arriveMs) || arriveMs <= departMs) {
      ctx.addIssue({
        code: "custom",
        path: ["arriveAt"],
        message: "arriveAt 必须晚于 departAt（跨日到达须显式计算为次日时间）",
      });
    }

    if (UNCONFIRMED_SELECTION_STATUSES.has(evidence.selectionStatus)) {
      if (evidence.dataConfidence !== "unconfirmed_screenshot") {
        ctx.addIssue({
          code: "custom",
          path: ["dataConfidence"],
          message: `${evidence.selectionStatus} 状态的 dataConfidence 必须为 unconfirmed_screenshot`,
        });
      }
      if (evidence.userConfirmedAt !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["userConfirmedAt"],
          message: "未确认截图不可提前写入 userConfirmedAt",
        });
      }
    }

    if (CONFIRMED_OR_SELECTED_STATUSES.has(evidence.selectionStatus)) {
      if (evidence.dataConfidence !== "user_confirmed_screenshot") {
        ctx.addIssue({
          code: "custom",
          path: ["dataConfidence"],
          message: `${evidence.selectionStatus} 状态的 dataConfidence 必须为 user_confirmed_screenshot`,
        });
      }
      if (!evidence.userConfirmedAt) {
        ctx.addIssue({
          code: "custom",
          path: ["userConfirmedAt"],
          message: `${evidence.selectionStatus} 状态必须记录 userConfirmedAt`,
        });
      }
    }
  });
export type UserTransportEvidence = z.infer<typeof UserTransportEvidenceSchema>;

export const TransportScreenshotRawExtractSchema = z.object({
  category: TransportCategorySchema,
  channel: TransportChannelSchema.default("other"),
  serviceNumber: NonEmptyStringSchema.max(32),
  originName: NonEmptyStringSchema.max(64),
  destinationName: NonEmptyStringSchema.max(64),
  departAt: IsoDateTimeWithTzSchema,
  arriveAt: IsoDateTimeWithTzSchema,
  crossDay: z.boolean().default(false),
  dateInferred: z.boolean().default(false),
  uncertainFields: z.array(TransportUncertainFieldSchema).default([]),
  durationMinutes: PositiveIntSchema.max(10080).optional(),
  passengerCount: PositiveIntSchema.max(50).optional(),
  priceCents: CentsSchema.optional(),
  seatClass: NonEmptyStringSchema.max(120).optional(),
  baggage: NonEmptyStringSchema.max(120).optional(),
  transferInfo: NonEmptyStringSchema.max(120).optional(),
  extractionConfidence: ConfidenceScoreSchema,
  rawVisibleText: z.string().max(1000).optional(),
  warnings: z.array(NonEmptyStringSchema.max(200)).max(10).default([]),
});
export type TransportScreenshotRawExtract = z.infer<
  typeof TransportScreenshotRawExtractSchema
>;

export const TransportEvidenceConfirmPatchSchema = z
  .object({
    direction: TransportDirectionSchema.optional(),
    scope: TransportScopeSchema.optional(),
    applicableMemberIds: z.array(NonEmptyStringSchema.max(64)).min(1).optional(),
    category: TransportCategorySchema.optional(),
    channel: TransportChannelSchema.optional(),
    serviceNumber: safePlainString(32, "车次/航班号").optional(),
    originName: safePlainString(64, "出发站/机场").optional(),
    destinationName: safePlainString(64, "到达站/机场").optional(),
    departAt: IsoDateTimeWithTzSchema.optional(),
    arriveAt: IsoDateTimeWithTzSchema.optional(),
    durationMinutes: PositiveIntSchema.max(10080).optional(),
    passengerCount: PositiveIntSchema.max(50).optional(),
    priceCents: CentsSchema.nullable().optional(),
    priceVisibility: TransportPriceVisibilitySchema.optional(),
    seatClass: safePlainString(120, "席别/舱位").nullable().optional(),
    baggage: safePlainString(120, "行李额").nullable().optional(),
    transferInfo: safePlainString(120, "中转信息").nullable().optional(),
    confirmUncertainFieldsReviewed: z.boolean().optional(),
  })
  .strict();
export type TransportEvidenceConfirmPatch = z.infer<
  typeof TransportEvidenceConfirmPatchSchema
>;

export const OrganizerTransportDraftMountInputSchema = z.object({
  planId: NonEmptyStringSchema.max(64),
  selectedEvidenceIds: z.array(NonEmptyStringSchema.max(64)).min(1),
});
export type OrganizerTransportDraftMountInput = z.infer<
  typeof OrganizerTransportDraftMountInputSchema
>;

export const externalQueryKinds = [
  "rail",
  "flight",
  "air_rail",
  "attraction",
] as const;
export const ExternalQueryKindSchema = z.enum(externalQueryKinds);
export type ExternalQueryKind = z.infer<typeof ExternalQueryKindSchema>;

export const ExternalQueryLinkSchema = z.object({
  id: NonEmptyStringSchema.max(64),
  channel: NonEmptyStringSchema.max(40),
  label: safePlainString(80, "入口名称"),
  url: z.string().url(),
  kind: ExternalQueryKindSchema,
  supportedModes: z.array(ExternalQueryKindSchema).min(1),
  target: z.literal("_blank"),
  rel: z.literal("noopener noreferrer"),
});
export type ExternalQueryLink = z.infer<typeof ExternalQueryLinkSchema>;

export const BaiduAttractionDetailSchema = z.object({
  uid: NonEmptyStringSchema.max(64),
  name: safePlainString(100, "景点名称"),
  address: safePlainString(200, "景点地址"),
  location: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  }),
  telephone: safePlainString(40, "联系电话").optional(),
  category: safePlainString(60, "景点分类").optional(),
  openingHours: safePlainString(120, "开放时间").optional(),
  rating: z.number().min(0).max(5).optional(),
  detailUrl: z.string().url().optional(),
  referencePriceYuan: z.number().nonnegative().nullable().optional(),
  fetchedAt: IsoDateTimeWithTzSchema,
  dataConfidence: z.literal("baidu_reference"),
  isExpiredCacheFallback: z.boolean().default(false),
});
export type BaiduAttractionDetail = z.infer<typeof BaiduAttractionDetailSchema>;
