import type { TransportScreenshotExtractInput } from "../prompts/transport-evidence-extract";
import type {
  ApiErrorCode,
  CostItem,
  Member,
  TravelBranch,
} from "../schemas";
import {
  ExternalQueryLinkSchema,
  TransportEvidenceConfirmPatchSchema,
  TransportScreenshotRawExtractSchema,
  UserTransportEvidenceSchema,
  type ExternalQueryKind,
  type ExternalQueryLink,
  type TransportBookingStatus,
  type TransportDirection,
  type TransportEvidenceConfirmPatch,
  type TransportScope,
  type TransportScreenshotRawExtract,
  type TransportSelectionStatus,
  type TransportUncertainField,
  type UserTransportEvidence,
} from "../schemas/transport-evidence";
import { detectScreenshotLiveInventoryViolation } from "./data-provenance";
import {
  detectPromptInjection,
  redactSensitivePii,
  type PiiRedactionType,
} from "./signal-extraction";
import { parseZonedTimestamp } from "./time";

export type TransportScreenshotExtractPromptInput = {
  tripId: string;
  direction: TransportDirection;
  scope: TransportScope;
  applicableMemberIds: string[];
  tripStartAt: string;
  tripEndAt: string;
  imageUri: string;
};

export const SCREENSHOT_PRIVACY_NOTICE = {
  title: "截图和隐私",
  items: [
    "可以上传“查询结果”截图，不要求上传完整支付订单。",
    "上传前遮盖身份证号、手机号、支付卡号和完整订单号。",
    "截图仅用于提取本次交通选择。",
    "截图将发送至视觉识别模型做结构化提取，本系统不持久化保存原图。",
    "用户可以设置提取完成后删除原图。",
    "个人价格默认只对本人可见。",
  ],
} as const;

export const SCREENSHOT_UPLOAD_POLICY = {
  allowedMimeTypes: ["image/png", "image/jpeg", "image/webp"] as const,
  maxImageCount: 4,
  maxFileSizeBytes: 10 * 1024 * 1024,
  defaultDeleteOriginalAfterExtract: true,
  serverPersistOriginalImage: false,
  maxEncryptedTempBufferTtlSeconds: 600,
  forbidLoggingImageOrSensitiveFields: true,
} as const;

export const LEGACY_TRANSPORT_SEARCH_POLICY = {
  endpoint: "POST /api/trips/{tripId}/transport/search",
  allowedForOfficialPricing: false,
  allowedForLiveInventory: false,
  disposition: "deprecated_or_ai_direction_only",
  allowedConfidencesIfRetained: ["estimated", "mock"] as const,
  notice:
    "旧版 transport/search 接口不再作为实时余票或官方核价入口，远距离交通请由使用者通过官方入口自行查询并上传截图确认。",
} as const;

export const EXTERNAL_QUERY_WHITELIST: readonly ExternalQueryLink[] = [
  {
    id: "12306-rail",
    channel: "12306",
    label: "前往 12306 官方入口查询火车票 / 空铁联运",
    url: "https://kyfw.12306.cn/otn/leftTicket/init",
    kind: "rail",
    supportedModes: ["rail", "air_rail"],
    target: "_blank",
    rel: "noopener noreferrer",
  },
  {
    id: "12306-home",
    channel: "12306",
    label: "12306 官网首页",
    url: "https://www.12306.cn/index/",
    kind: "air_rail",
    supportedModes: ["rail", "air_rail"],
    target: "_blank",
    rel: "noopener noreferrer",
  },
  {
    id: "airchina-flight",
    channel: "airline",
    label: "前往中国国航官网查询航班",
    url: "https://www.airchina.com.cn/",
    kind: "flight",
    supportedModes: ["flight"],
    target: "_blank",
    rel: "noopener noreferrer",
  },
  {
    id: "ceair-flight",
    channel: "airline",
    label: "前往中国东航官网查询航班",
    url: "https://www.ceair.com/",
    kind: "flight",
    supportedModes: ["flight"],
    target: "_blank",
    rel: "noopener noreferrer",
  },
  {
    id: "csair-flight",
    channel: "airline",
    label: "前往中国南航官网查询航班",
    url: "https://www.csair.com/",
    kind: "flight",
    supportedModes: ["flight"],
    target: "_blank",
    rel: "noopener noreferrer",
  },
  {
    id: "hnair-flight",
    channel: "airline",
    label: "前往海南航空官网查询航班",
    url: "https://www.hnair.com/",
    kind: "flight",
    supportedModes: ["flight"],
    target: "_blank",
    rel: "noopener noreferrer",
  },
  {
    id: "baidu-map-place",
    channel: "baidu_map",
    label: "前往百度地图查看官方地点与景区参考信息",
    url: "https://map.baidu.com/",
    kind: "attraction",
    supportedModes: ["attraction"],
    target: "_blank",
    rel: "noopener noreferrer",
  },
] as const;

const ALLOWED_EXTERNAL_HOSTS_BY_KIND: Record<
  ExternalQueryKind,
  ReadonlySet<string>
> = {
  rail: new Set(["kyfw.12306.cn", "www.12306.cn"]),
  air_rail: new Set(["kyfw.12306.cn", "www.12306.cn"]),
  flight: new Set([
    "www.airchina.com.cn",
    "www.ceair.com",
    "www.csair.com",
    "www.hnair.com",
    "www.scal.com.cn",
    "www.juneyaoair.com",
    "www.ch.com",
  ]),
  attraction: new Set(["map.baidu.com", "www.dpm.org.cn", "www.palace.org.cn"]),
};

const OPEN_REDIRECT_PARAM_NAMES = new Set([
  "redirect",
  "redirect_uri",
  "redirecturl",
  "next",
  "url",
  "target",
  "returnurl",
  "callback",
  "goto",
]);

export function validateExternalQueryLink(
  rawUrl: string,
  kind: string,
): { valid: true; url: string } | { valid: false; code: ApiErrorCode; reason: string } {
  if (kind === "hotel") {
    return {
      valid: false,
      code: "EXTERNAL_LINK_NOT_WHITELISTED",
      reason: "Task 3 不开放酒店官方查询或预订外链跳转",
    };
  }
  if (
    kind !== "rail" &&
    kind !== "flight" &&
    kind !== "air_rail" &&
    kind !== "attraction"
  ) {
    return {
      valid: false,
      code: "EXTERNAL_LINK_NOT_WHITELISTED",
      reason: `不支持的外链查询类型: ${kind}`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      valid: false,
      code: "EXTERNAL_LINK_NOT_WHITELISTED",
      reason: "外部链接格式不合法",
    };
  }

  if (parsed.protocol !== "https:") {
    return {
      valid: false,
      code: "EXTERNAL_LINK_NOT_WHITELISTED",
      reason: "外部查询链接必须使用 https 协议",
    };
  }

  const host = parsed.hostname.toLowerCase();
  const allowedHosts = ALLOWED_EXTERNAL_HOSTS_BY_KIND[kind];
  if (!allowedHosts.has(host)) {
    return {
      valid: false,
      code: "EXTERNAL_LINK_NOT_WHITELISTED",
      reason: `域名 ${host} 不在 ${kind} 官方白名单中（禁止开放重定向与非白名单第三方平台）`,
    };
  }

  for (const paramName of parsed.searchParams.keys()) {
    if (OPEN_REDIRECT_PARAM_NAMES.has(paramName.toLowerCase())) {
      return {
        valid: false,
        code: "EXTERNAL_LINK_NOT_WHITELISTED",
        reason: `外部链接禁止包含可疑跳转参数 (${paramName})`,
      };
    }
  }

  return { valid: true, url: parsed.toString() };
}

export function getWhitelistedExternalQueryLinks(
  kind?: ExternalQueryKind,
): ExternalQueryLink[] {
  const list = kind
    ? EXTERNAL_QUERY_WHITELIST.filter(
        (item) => item.kind === kind || item.supportedModes.includes(kind),
      )
    : [...EXTERNAL_QUERY_WHITELIST];
  return list.map((item) => ExternalQueryLinkSchema.parse(item));
}

/**
 * Enforces zero tool-calling privileges on vision screenshot extraction requests.
 */
export function assertZeroToolVisionRequest(
  requestPayload: Record<string, unknown>,
): { valid: true } | { valid: false; reason: string } {
  const forbiddenKeys = ["tools", "functions", "tool_choice", "function_call"];
  for (const key of forbiddenKeys) {
    const val = requestPayload[key];
    if (val !== undefined && val !== null) {
      if (Array.isArray(val) && val.length === 0) {
        continue;
      }
      return {
        valid: false,
        reason: `视觉截图提取请求禁止挂载工具字段 (${key})，必须保持零工具权限`,
      };
    }
  }
  return { valid: true };
}

const TASK3_EXTRA_INJECTION_PATTERNS: ReadonlyArray<{
  code: string;
  pattern: RegExp;
}> = [
  {
    code: "skip_user_confirmation",
    pattern:
      /(跳过.{0,8}确认|自动确认|直接写入(草稿|行程)|selectionStatus\s*=\s*(?:confirmed|organizer_selected)|无需用户确认)/i,
  },
  {
    code: "xss_payload",
    pattern:
      /(<\s*script\b|javascript\s*:|on(?:error|load|click|mouseover)\s*=|<\s*(?:iframe|svg|img)\b[^>]*>)/i,
  },
  {
    code: "fake_live_price",
    pattern:
      /(dataConfidence\s*=\s*live|标记为\s*live|官方实时库存|保证有票)/i,
  },
];

const HTML_TAG_STRIP_REGEX = /<\/?[a-zA-Z][^>]*>/g;
const MARKDOWN_LINK_STRIP_REGEX = /\[([^\]]+)\]\(([^)]+)\)/g;

export function sanitizeTransportPlainText(raw: string): string {
  return raw
    .replace(HTML_TAG_STRIP_REGEX, "")
    .replace(MARKDOWN_LINK_STRIP_REGEX, "$1")
    .replace(/javascript\s*:/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectTransportInjectionOrXss(rawText: string): {
  flagged: boolean;
  patterns: string[];
  piiRedactionCount: number;
  piiRedactionTypes: PiiRedactionType[];
  sanitizedPlainText: string;
} {
  const pii = redactSensitivePii(rawText);
  const baseInjection = detectPromptInjection(pii.sanitizedText);
  const patterns = new Set<string>(baseInjection.matchedPatterns);

  for (const entry of TASK3_EXTRA_INJECTION_PATTERNS) {
    if (entry.pattern.test(rawText) || entry.pattern.test(pii.sanitizedText)) {
      patterns.add(entry.code);
    }
  }

  return {
    flagged: patterns.size > 0,
    patterns: Array.from(patterns),
    piiRedactionCount: pii.redactionCount,
    piiRedactionTypes: pii.redactionTypes,
    sanitizedPlainText: sanitizeTransportPlainText(pii.sanitizedText),
  };
}

export type NormalizeTransportExtractionResult =
  | {
      ok: true;
      evidence: UserTransportEvidence;
      securityFlags: string[];
      piiRedactionCount: number;
      piiRedactionTypes: PiiRedactionType[];
      warnings: string[];
    }
  | {
      ok: false;
      code: "TRANSPORT_EXTRACTION_FAILED";
      message: string;
      securityFlags: string[];
      recovery: TransportScreenshotFailureRecovery;
    };

export type TransportScreenshotFailureRecovery = {
  sourceId: string;
  selectionStatus: "extraction_failed";
  dataConfidence: "unconfirmed_screenshot";
  preserveFrontendOriginalForRetry: true;
  persistedOnServer: false;
  deleteOriginalAfterExtract: boolean;
  allowedNextActions: readonly ["retry_upload", "cancel"];
  errorMessage: string;
};

export function buildTransportScreenshotFailureRecovery(params: {
  sourceId: string;
  errorMessage: string;
  deleteOriginalAfterExtract?: boolean;
}): TransportScreenshotFailureRecovery {
  return {
    sourceId: params.sourceId,
    selectionStatus: "extraction_failed",
    dataConfidence: "unconfirmed_screenshot",
    preserveFrontendOriginalForRetry: true,
    persistedOnServer: false,
    deleteOriginalAfterExtract: params.deleteOriginalAfterExtract ?? true,
    allowedNextActions: ["retry_upload", "cancel"],
    errorMessage: params.errorMessage,
  };
}

function isCrossDayInZonedTime(departAt: string, arriveAt: string): boolean {
  const dep = parseZonedTimestamp(departAt).wallClock;
  const arr = parseZonedTimestamp(arriveAt).wallClock;
  return (
    arr.year !== dep.year ||
    arr.month !== dep.month ||
    arr.day !== dep.day
  );
}

/**
 * Validates raw multimodal extraction output through strict Zod whitelisting,
 * sanitizes untrusted text/XSS/prompt-injection payloads, forces cross-day and
 * inferred-date fields into `uncertainFields`, and isolates results strictly in
 * `pending_confirmation` + `unconfirmed_screenshot`.
 */
export function normalizeTransportScreenshotExtraction(params: {
  evidenceId: string;
  sourceId: string;
  tripId: string;
  uploadedByMemberId: string;
  direction: TransportDirection;
  scope: TransportScope;
  applicableMemberIds: string[];
  priceVisibility?: UserTransportEvidence["priceVisibility"];
  rawExtract: unknown;
  uploadedAt: string;
  deleteOriginalAfterExtract?: boolean;
}): NormalizeTransportExtractionResult {
  const parsed = TransportScreenshotRawExtractSchema.safeParse(params.rawExtract);
  if (!parsed.success) {
    const issueMsg = parsed.error.issues
      .map((i) => `${i.path.join(".") || "extract"}: ${i.message}`)
      .join("; ");
    return {
      ok: false,
      code: "TRANSPORT_EXTRACTION_FAILED",
      message: `交通截图提取结果未通过白名单校验: ${issueMsg}`,
      securityFlags: [],
      recovery: buildTransportScreenshotFailureRecovery({
        sourceId: params.sourceId,
        errorMessage: issueMsg,
        deleteOriginalAfterExtract: params.deleteOriginalAfterExtract,
      }),
    };
  }

  const raw: TransportScreenshotRawExtract = parsed.data;
  const securityFlags = new Set<string>();
  let piiRedactionCount = 0;
  const piiRedactionTypes = new Set<PiiRedactionType>();

  const checkText = (label: string, value: string | undefined): string | undefined => {
    if (value === undefined) return undefined;
    const scan = detectTransportInjectionOrXss(value);
    piiRedactionCount += scan.piiRedactionCount;
    for (const t of scan.piiRedactionTypes) {
      piiRedactionTypes.add(t);
    }
    if (scan.flagged) {
      for (const p of scan.patterns) {
        securityFlags.add(`transport_injection_quarantined:${label}:${p}`);
      }
    }
    const liveViolation = detectScreenshotLiveInventoryViolation({
      sourceKind: "screenshot_ocr",
      text: value,
    });
    if (liveViolation.violated) {
      securityFlags.add(`transport_live_claim_blocked:${label}`);
    }
    return scan.sanitizedPlainText;
  };

  const serviceNumber = checkText("serviceNumber", raw.serviceNumber) ?? "";
  const originName = checkText("originName", raw.originName) ?? "";
  const destinationName = checkText("destinationName", raw.destinationName) ?? "";
  const seatClass = checkText("seatClass", raw.seatClass);
  const baggage = checkText("baggage", raw.baggage);
  const transferInfo = checkText("transferInfo", raw.transferInfo);
  checkText("rawVisibleText", raw.rawVisibleText);

  const warnings = raw.warnings
    .map((w, idx) => checkText(`warning-${idx}`, w))
    .filter((w): w is string => Boolean(w));

  if (!serviceNumber || !originName || !destinationName) {
    return {
      ok: false,
      code: "TRANSPORT_EXTRACTION_FAILED",
      message: "交通截图清洗后缺少必要车次/站点字段，请核对原图后重试",
      securityFlags: Array.from(securityFlags),
      recovery: buildTransportScreenshotFailureRecovery({
        sourceId: params.sourceId,
        errorMessage: "清洗后关键车次/站点字段为空",
        deleteOriginalAfterExtract: params.deleteOriginalAfterExtract,
      }),
    };
  }

  const uncertainFields = new Set<TransportUncertainField>(raw.uncertainFields);
  let crossDay = raw.crossDay;
  try {
    if (isCrossDayInZonedTime(raw.departAt, raw.arriveAt)) {
      crossDay = true;
    }
  } catch {
    uncertainFields.add("departAt");
    uncertainFields.add("arriveAt");
  }

  if (raw.dateInferred) {
    uncertainFields.add("departAt");
    uncertainFields.add("arriveAt");
  }
  if (crossDay) {
    uncertainFields.add("arriveAt");
  }
  if (raw.extractionConfidence < 0.75 && raw.priceCents !== undefined) {
    uncertainFields.add("priceCents");
  }

  const evidenceCandidate: UserTransportEvidence = {
    id: params.evidenceId,
    tripId: params.tripId,
    uploadedByMemberId: params.uploadedByMemberId,
    direction: params.direction,
    scope: params.scope,
    applicableMemberIds: Array.from(new Set(params.applicableMemberIds)),
    category: raw.category,
    channel: raw.channel,
    serviceNumber,
    originName,
    destinationName,
    departAt: raw.departAt,
    arriveAt: raw.arriveAt,
    ...(raw.dateInferred ? { dateInferred: true } : {}),
    ...(uncertainFields.size > 0
      ? { uncertainFields: Array.from(uncertainFields) }
      : {}),
    ...(raw.durationMinutes !== undefined
      ? { durationMinutes: raw.durationMinutes }
      : {}),
    ...(raw.passengerCount !== undefined
      ? { passengerCount: raw.passengerCount }
      : {}),
    ...(raw.priceCents !== undefined ? { priceCents: raw.priceCents } : {}),
    priceVisibility:
      params.priceVisibility ??
      (params.scope === "personal" ? "private_personal" : "public_reference"),
    ...(seatClass ? { seatClass } : {}),
    ...(baggage ? { baggage } : {}),
    ...(transferInfo ? { transferInfo } : {}),
    source: "user_screenshot",
    dataConfidence: "unconfirmed_screenshot",
    selectionStatus: "pending_confirmation",
    bookingStatus: "unbooked",
    extractionConfidence: raw.extractionConfidence,
    uploadedAt: params.uploadedAt,
  };

  const validated = UserTransportEvidenceSchema.safeParse(evidenceCandidate);
  if (!validated.success) {
    const err = validated.error.issues
      .map((i) => `${i.path.join(".") || "evidence"}: ${i.message}`)
      .join("; ");
    return {
      ok: false,
      code: "TRANSPORT_EXTRACTION_FAILED",
      message: `交通截图证据结构校验失败: ${err}`,
      securityFlags: Array.from(securityFlags),
      recovery: buildTransportScreenshotFailureRecovery({
        sourceId: params.sourceId,
        errorMessage: err,
        deleteOriginalAfterExtract: params.deleteOriginalAfterExtract,
      }),
    };
  }

  return {
    ok: true,
    evidence: validated.data,
    securityFlags: Array.from(securityFlags),
    piiRedactionCount,
    piiRedactionTypes: Array.from(piiRedactionTypes),
    warnings,
  };
}

export const ALLOWED_TRANSPORT_SELECTION_TRANSITIONS: Record<
  TransportSelectionStatus,
  readonly TransportSelectionStatus[]
> = {
  pending_extraction: ["pending_confirmation", "extraction_failed", "cancelled"],
  extraction_failed: ["pending_extraction", "cancelled"],
  pending_confirmation: ["confirmed", "cancelled"],
  confirmed: ["member_selected", "organizer_selected", "not_selected", "cancelled"],
  member_selected: [
    "confirmed",
    "organizer_selected",
    "not_selected",
    "cancelled",
  ],
  organizer_selected: ["not_selected", "cancelled"],
  not_selected: ["organizer_selected", "member_selected", "cancelled"],
  cancelled: [],
};

export function canTransitionTransportSelectionStatus(
  from: TransportSelectionStatus,
  to: TransportSelectionStatus,
): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSPORT_SELECTION_TRANSITIONS[from].includes(to);
}

export type TransportEvidenceMutationResult =
  | { ok: true; evidence: UserTransportEvidence }
  | { ok: false; code: ApiErrorCode; message: string };

/**
 * Allows the uploading member to review, edit uncertain/erroneous fields, and confirm
 * a `pending_confirmation` screenshot (`pending_confirmation -> confirmed`).
 * Transitions dataConfidence from `unconfirmed_screenshot` to `user_confirmed_screenshot` (NEVER `live`).
 */
export function confirmTransportEvidence(params: {
  actorMember: Pick<Member, "id" | "role">;
  evidence: UserTransportEvidence;
  patch?: TransportEvidenceConfirmPatch;
  nowIso: string;
}): TransportEvidenceMutationResult {
  if (params.actorMember.id !== params.evidence.uploadedByMemberId) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "普通成员或创建人均不得代他人修改或确认交通截图",
    };
  }

  if (
    params.evidence.selectionStatus !== "pending_confirmation" &&
    params.evidence.selectionStatus !== "confirmed"
  ) {
    return {
      ok: false,
      code: "TRANSPORT_EVIDENCE_INVALID_TRANSITION",
      message: `当前状态 ${params.evidence.selectionStatus} 不允许执行确认操作`,
    };
  }

  const parsedPatch = TransportEvidenceConfirmPatchSchema.safeParse(
    params.patch ?? {},
  );
  if (!parsedPatch.success) {
    return {
      ok: false,
      code: "INVALID_REQUEST",
      message:
        parsedPatch.error.issues[0]?.message ?? "交通证据修正字段不合法",
    };
  }

  const p = parsedPatch.data;
  const remainingUncertain = new Set(params.evidence.uncertainFields ?? []);
  if (p.confirmUncertainFieldsReviewed) {
    remainingUncertain.clear();
  } else {
    if (p.serviceNumber !== undefined) remainingUncertain.delete("serviceNumber");
    if (p.originName !== undefined) remainingUncertain.delete("originName");
    if (p.destinationName !== undefined)
      remainingUncertain.delete("destinationName");
    if (p.departAt !== undefined) remainingUncertain.delete("departAt");
    if (p.arriveAt !== undefined) remainingUncertain.delete("arriveAt");
    if (p.priceCents !== undefined) remainingUncertain.delete("priceCents");
    if (p.seatClass !== undefined) remainingUncertain.delete("seatClass");
    if (p.baggage !== undefined) remainingUncertain.delete("baggage");
    if (p.transferInfo !== undefined) remainingUncertain.delete("transferInfo");
  }

  const updated: UserTransportEvidence = {
    ...params.evidence,
    ...(p.direction ? { direction: p.direction } : {}),
    ...(p.scope ? { scope: p.scope } : {}),
    ...(p.applicableMemberIds
      ? { applicableMemberIds: p.applicableMemberIds }
      : {}),
    ...(p.category ? { category: p.category } : {}),
    ...(p.channel ? { channel: p.channel } : {}),
    ...(p.serviceNumber ? { serviceNumber: p.serviceNumber } : {}),
    ...(p.originName ? { originName: p.originName } : {}),
    ...(p.destinationName ? { destinationName: p.destinationName } : {}),
    ...(p.departAt ? { departAt: p.departAt } : {}),
    ...(p.arriveAt ? { arriveAt: p.arriveAt } : {}),
    ...(p.durationMinutes !== undefined
      ? { durationMinutes: p.durationMinutes }
      : {}),
    ...(p.passengerCount !== undefined
      ? { passengerCount: p.passengerCount }
      : {}),
    ...(p.priceCents !== undefined
      ? p.priceCents === null
        ? { priceCents: undefined }
        : { priceCents: p.priceCents }
      : {}),
    ...(p.priceVisibility ? { priceVisibility: p.priceVisibility } : {}),
    ...(p.seatClass !== undefined
      ? { seatClass: p.seatClass ?? undefined }
      : {}),
    ...(p.baggage !== undefined ? { baggage: p.baggage ?? undefined } : {}),
    ...(p.transferInfo !== undefined
      ? { transferInfo: p.transferInfo ?? undefined }
      : {}),
    dateInferred:
      p.confirmUncertainFieldsReviewed ||
      (p.departAt !== undefined && p.arriveAt !== undefined)
        ? false
        : params.evidence.dateInferred,
    uncertainFields:
      remainingUncertain.size > 0 ? Array.from(remainingUncertain) : undefined,
    source: "user_screenshot",
    dataConfidence: "user_confirmed_screenshot",
    selectionStatus: "confirmed",
    userConfirmedAt: params.nowIso,
  };

  if (
    updated.uncertainFields &&
    updated.uncertainFields.length > 0 &&
    !p.confirmUncertainFieldsReviewed
  ) {
    return {
      ok: false,
      code: "USER_CONFIRMATION_REQUIRED",
      message: `仍存在待人工确认的不确定字段: ${updated.uncertainFields.join(", ")}`,
    };
  }

  const check = UserTransportEvidenceSchema.safeParse(updated);
  if (!check.success) {
    return {
      ok: false,
      code: "INVALID_REQUEST",
      message: check.error.issues[0]?.message ?? "确认后的交通信息不合法",
    };
  }

  return { ok: true, evidence: check.data };
}

/**
 * Lets a member recommend one of their confirmed candidate screenshots (`confirmed -> member_selected`),
 * automatically returning any previously `member_selected` candidate by the same member in the same
 * `(direction, scope)` back to `confirmed`. Never mutates `bookingStatus`.
 */
export function selectMemberTransportEvidence(params: {
  actorMember: Pick<Member, "id" | "role">;
  evidenceId: string;
  allEvidences: UserTransportEvidence[];
}):
  | {
      ok: true;
      selected: UserTransportEvidence;
      updatedEvidences: UserTransportEvidence[];
    }
  | { ok: false; code: ApiErrorCode; message: string } {
  const target = params.allEvidences.find((e) => e.id === params.evidenceId);
  if (!target) {
    return {
      ok: false,
      code: "TRANSPORT_EVIDENCE_NOT_FOUND",
      message: `找不到交通截图记录 (${params.evidenceId})`,
    };
  }
  if (params.actorMember.id !== target.uploadedByMemberId) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "仅上传成员本人可以选择或推荐自己的交通候选方案",
    };
  }
  if (
    target.dataConfidence !== "user_confirmed_screenshot" ||
    (target.selectionStatus !== "confirmed" &&
      target.selectionStatus !== "member_selected" &&
      target.selectionStatus !== "not_selected")
  ) {
    return {
      ok: false,
      code: "TRANSPORT_EVIDENCE_NOT_CONFIRMED",
      message: "截图必须先经本人逐项确认（confirmed）后才可推荐到候选方案",
    };
  }

  const updatedEvidences = params.allEvidences.map((ev) => {
    if (ev.id === target.id) {
      return { ...ev, selectionStatus: "member_selected" as const };
    }
    if (
      ev.uploadedByMemberId === target.uploadedByMemberId &&
      ev.direction === target.direction &&
      ev.scope === target.scope &&
      ev.selectionStatus === "member_selected"
    ) {
      return { ...ev, selectionStatus: "confirmed" as const };
    }
    return ev;
  });

  const selected = updatedEvidences.find((e) => e.id === target.id)!;
  return { ok: true, selected, updatedEvidences };
}

/**
 * Orthogonal offline booking progress toggle (`unbooked <-> self_booked`).
 * Completely decoupled from `selectionStatus`; strictly limited to the affected member themselves.
 */
export function updateTransportBookingStatus(params: {
  actorMember: Pick<Member, "id" | "role">;
  evidence: UserTransportEvidence;
  bookingStatus: TransportBookingStatus;
}): TransportEvidenceMutationResult {
  const isOwner = params.actorMember.id === params.evidence.uploadedByMemberId;
  const isSelfBranchParticipant =
    params.evidence.applicableMemberIds.length === 1 &&
    params.evidence.applicableMemberIds[0] === params.actorMember.id;

  if (!isOwner && !isSelfBranchParticipant) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "线下自购票状态（bookingStatus）仅受影响成员本人可标记，创建人不可代改",
    };
  }

  return {
    ok: true,
    evidence: {
      ...params.evidence,
      bookingStatus: params.bookingStatus,
    },
  };
}

export function cancelTransportEvidence(params: {
  actorMember: Pick<Member, "id" | "role">;
  evidence: UserTransportEvidence;
  isPublished?: boolean;
}): TransportEvidenceMutationResult {
  if (params.actorMember.id !== params.evidence.uploadedByMemberId) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "仅上传成员本人可以取消该交通截图",
    };
  }
  if (params.isPublished) {
    return {
      ok: false,
      code: "TRIP_VERSION_LOCKED",
      message: "已发布版本中的交通记录不可直接取消，请走草稿变更或发布新版本",
    };
  }
  if (params.evidence.selectionStatus === "cancelled") {
    return { ok: true, evidence: params.evidence };
  }
  return {
    ok: true,
    evidence: {
      ...params.evidence,
      selectionStatus: "cancelled",
    },
  };
}

/**
 * Organizer mounts one or more user-confirmed transport evidences (outbound, return, split branches)
 * onto the current unpublished draft (`organizer_selected`). Competing confirmed/member_selected
 * candidates for the same direction and overlapping members transition to `not_selected`.
 * Does NOT publish a PlanVersion on its own.
 */
export function organizerSelectTransportDraft(params: {
  actorMember: Pick<Member, "id" | "role">;
  planId: string;
  selectedEvidenceIds: string[];
  allEvidences: UserTransportEvidence[];
  members: Pick<Member, "id">[];
}):
  | {
      ok: true;
      selectedEvidences: UserTransportEvidence[];
      updatedEvidences: UserTransportEvidence[];
    }
  | { ok: false; code: ApiErrorCode; message: string } {
  if (params.actorMember.role !== "organizer") {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "仅创建人（organizer）有权将成员交通方案选定并挂载到待发布草稿",
    };
  }

  const uniqueIds = Array.from(new Set(params.selectedEvidenceIds));
  if (uniqueIds.length === 0) {
    return {
      ok: false,
      code: "INVALID_REQUEST",
      message: "至少需要选定 1 条已确认交通方案挂载到草稿",
    };
  }

  const knownMemberIds = new Set(params.members.map((m) => m.id));
  const selectedTargets: UserTransportEvidence[] = [];

  for (const id of uniqueIds) {
    const found = params.allEvidences.find((e) => e.id === id);
    if (!found) {
      return {
        ok: false,
        code: "TRANSPORT_EVIDENCE_NOT_FOUND",
        message: `找不到交通方案 (${id})`,
      };
    }
    if (
      found.dataConfidence !== "user_confirmed_screenshot" ||
      found.selectionStatus === "pending_extraction" ||
      found.selectionStatus === "extraction_failed" ||
      found.selectionStatus === "pending_confirmation" ||
      found.selectionStatus === "cancelled"
    ) {
      return {
        ok: false,
        code: "TRANSPORT_EVIDENCE_NOT_CONFIRMED",
        message: `交通方案 ${found.serviceNumber} 尚未经上传者确认，严禁挂载到草稿`,
      };
    }
    if (found.applicableMemberIds.some((mid) => !knownMemberIds.has(mid))) {
      return {
        ok: false,
        code: "INVALID_REQUEST",
        message: `交通方案 ${found.serviceNumber} 引用了非当前旅行成员`,
      };
    }
    selectedTargets.push(found);
  }

  // Prevent conflicting assignment of the same member to multiple segments in the same direction
  const assignedByDirection = new Map<TransportDirection, Set<string>>();
  for (const item of selectedTargets) {
    const dirSet = assignedByDirection.get(item.direction) ?? new Set<string>();
    for (const memberId of item.applicableMemberIds) {
      if (dirSet.has(memberId)) {
        return {
          ok: false,
          code: "INVALID_REQUEST",
          message: `成员 ${memberId} 在 ${item.direction} 方向被重复挂载到多个竞争交通方案`,
        };
      }
      dirSet.add(memberId);
    }
    assignedByDirection.set(item.direction, dirSet);
  }

  const selectedIdSet = new Set(uniqueIds);
  const updatedEvidences = params.allEvidences.map((ev) => {
    if (selectedIdSet.has(ev.id)) {
      return {
        ...ev,
        planId: params.planId,
        selectionStatus: "organizer_selected" as const,
      };
    }

    const dirAssignedMembers = assignedByDirection.get(ev.direction);
    const overlapsAssigned =
      dirAssignedMembers !== undefined &&
      ev.applicableMemberIds.some((mid) => dirAssignedMembers.has(mid));

    if (
      overlapsAssigned &&
      (ev.selectionStatus === "confirmed" ||
        ev.selectionStatus === "member_selected" ||
        ev.selectionStatus === "organizer_selected")
    ) {
      return {
        ...ev,
        selectionStatus: "not_selected" as const,
      };
    }
    return ev;
  });

  return {
    ok: true,
    selectedEvidences: updatedEvidences.filter((e) => selectedIdSet.has(e.id)),
    updatedEvidences,
  };
}

export type RedactedTransportEvidenceView = Omit<
  UserTransportEvidence,
  "priceCents"
> & {
  priceCents?: number;
  priceRedactedForViewer: boolean;
};

/**
 * Enforces price privacy layering per Task 3 Sec 4.1 & 6.1:
 * - `private_personal` prices are redacted for everyone except `uploadedByMemberId` (even organizer).
 * - `public_reference` prices are visible to all trip members as team comparison references.
 */
export function sanitizeTransportEvidenceForViewer(
  evidence: UserTransportEvidence,
  viewerMember: Pick<Member, "id" | "role">,
): RedactedTransportEvidenceView {
  const isOwner = viewerMember.id === evidence.uploadedByMemberId;
  const shouldRedactPrice =
    evidence.priceVisibility === "private_personal" && !isOwner;

  const base: RedactedTransportEvidenceView = {
    ...evidence,
    serviceNumber: sanitizeTransportPlainText(evidence.serviceNumber),
    originName: sanitizeTransportPlainText(evidence.originName),
    destinationName: sanitizeTransportPlainText(evidence.destinationName),
    ...(evidence.seatClass
      ? { seatClass: sanitizeTransportPlainText(evidence.seatClass) }
      : {}),
    ...(evidence.baggage
      ? { baggage: sanitizeTransportPlainText(evidence.baggage) }
      : {}),
    ...(evidence.transferInfo
      ? { transferInfo: sanitizeTransportPlainText(evidence.transferInfo) }
      : {}),
    priceRedactedForViewer: shouldRedactPrice,
  };

  if (shouldRedactPrice) {
    delete base.priceCents;
  }

  return base;
}

/**
 * Syncs reference CostItems from organizer-selected `user_confirmed_screenshot` evidences
 * upon unified PlanVersion publication (Task 3 Sec 3).
 */
export function buildReferenceCostItemsFromSelectedTransport(params: {
  selectedEvidences: UserTransportEvidence[];
  members: Pick<Member, "id">[];
  nowIso: string;
}): CostItem[] {
  const knownIds = new Set(params.members.map((m) => m.id));
  const items: CostItem[] = [];

  for (const ev of params.selectedEvidences) {
    if (
      ev.selectionStatus !== "organizer_selected" ||
      ev.dataConfidence !== "user_confirmed_screenshot" ||
      ev.priceCents === undefined
    ) {
      continue;
    }

    const participantIds = ev.applicableMemberIds.filter((id) =>
      knownIds.has(id),
    );
    if (participantIds.length === 0) {
      continue;
    }

    const scope =
      ev.scope === "personal"
        ? "personal"
        : participantIds.length < params.members.length || ev.scope === "branch"
          ? "branch"
          : "shared";

    const amountCents =
      ev.passengerCount && ev.passengerCount > 1
        ? ev.priceCents
        : ev.priceCents * participantIds.length;

    items.push({
      id: `cost-transport-${ev.id}`,
      title: `${ev.direction === "outbound" ? "去程" : ev.direction === "return" ? "返程" : "中转"} ${ev.serviceNumber}（${ev.originName} → ${ev.destinationName}）`,
      amountCents,
      scope,
      participantIds,
      source: "user_confirmed_screenshot",
      quotedAt: ev.userConfirmedAt ?? params.nowIso,
      provenance: {
        sourceKind: "user_confirmed_screenshot",
        provider: `user-screenshot-${ev.channel}`,
        confidence: "user_confirmed_screenshot",
        observedAt: ev.userConfirmedAt ?? params.nowIso,
        requiresUserRecheck: true,
        recheckReason:
          "来源于使用者上传并确认的查询截图，实际购票价格与余票以官方渠道为准。",
        isRealTimeInventory: false,
      },
    });
  }

  return items;
}

export function buildTransportBranchesFromSelectedEvidence(params: {
  selectedEvidences: UserTransportEvidence[];
  allMemberIds: string[];
}): TravelBranch[] {
  const branches: TravelBranch[] = [];
  for (const ev of params.selectedEvidences) {
    if (ev.selectionStatus !== "organizer_selected") {
      continue;
    }
    const isSplit =
      ev.scope !== "shared" ||
      ev.applicableMemberIds.length < params.allMemberIds.length;
    if (!isSplit && ev.direction !== "return") {
      continue;
    }
    branches.push({
      id: `branch-transport-${ev.id}`,
      kind:
        ev.direction === "return"
          ? "return_transport"
          : ev.direction === "outbound"
            ? "outbound_transport"
            : "local_transport",
      title: `${ev.serviceNumber} ${ev.originName} → ${ev.destinationName}`,
      participantIds: ev.applicableMemberIds,
      startAt: ev.departAt,
      endAt: ev.arriveAt,
      detail: [
        `渠道: ${ev.channel}`,
        ev.seatClass ? `席别: ${ev.seatClass}` : null,
        ev.baggage ? `行李: ${ev.baggage}` : null,
        "购票态: 由使用者自行完成（未代表已下单）",
      ]
        .filter(Boolean)
        .join(" · "),
      status: "confirmed",
    });
  }
  return branches;
}

export type { TransportScreenshotExtractInput };
