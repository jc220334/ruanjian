import {
  ALLOWED_CONFIDENCE_BY_SOURCE_KIND,
  DataProvenanceSchema,
  type AvailabilityLevel,
  type DataConfidence,
  type DataProvenance,
  type DataProvenanceDisplayCopy,
  type DataSourceKind,
} from "../schemas";

export const DATA_CONFIDENCE_UI_COPY = {
  verified_live_api: {
    badge: "实时数据",
    tone: "live" as const,
    defaultSummary: "来自已接入的官方/合作方实时接口，仍以下单页面最终结算为准。",
    defaultRecheckBanner: null,
  },
  provider_cache: {
    badge: "缓存快照 · 需复核",
    tone: "cached" as const,
    defaultSummary: "来自服务端短时缓存，出发或下单前建议重新查询确认。",
    defaultRecheckBanner: "价格或时刻可能已更新，请重新核对。",
  },
  weather_forecast: {
    badge: "气象预报 · 非确定事实",
    tone: "cached" as const,
    defaultSummary: "来自天气预报接口，多日预报存在波动，仅作行程参考。",
    defaultRecheckBanner: "临行前请重新查看最新天气变化。",
  },
  official_deeplink: {
    badge: "官方链接 · 需跳转核价",
    tone: "warning" as const,
    defaultSummary: "跳转至官方平台查看实时余票与价格，不在本软件内代扣或锁价。",
    defaultRecheckBanner: "请点击官方链接并在官方页面核对实时余票与最终价格。",
  },
  screenshot_ocr: {
    badge: "截图识别 · 待核对",
    tone: "warning" as const,
    defaultSummary: "从聊天或攻略截图识别的参考信息，不代表当前实时库存或实价。",
    defaultRecheckBanner: "截图信息可能已过期，请成员核对或前往官方渠道确认。",
  },
  user_confirmed_screenshot: {
    badge: "使用者上传并确认",
    tone: "cached" as const,
    defaultSummary:
      "由使用者自行查询官方渠道后上传截图并逐项确认，不代表官方实时余票或锁价。",
    defaultRecheckBanner:
      "购票与付款均由使用者自行在官方渠道完成，下单前请以官方页面为准。",
  },
  baidu_reference: {
    badge: "百度参考票价",
    tone: "warning" as const,
    defaultSummary: "来自百度地点信息，仅作参考票价，不是实时门票价格或官方库存。",
    defaultRecheckBanner: "不是实时门票价格，门票由使用者自行购买。",
  },
  user_oral: {
    badge: "成员口述 · 待核对",
    tone: "warning" as const,
    defaultSummary: "由成员在群聊或表单中口述填报，未经官方价格接口校验。",
    defaultRecheckBanner: "由成员填报，涉及预订与费用时请核对原始凭据。",
  },
  heuristic_estimate: {
    badge: "参考估算 · 待核对",
    tone: "warning" as const,
    defaultSummary: "基于规则或 AI 根据公开信息估算，仅用于方案比较与预算评估。",
    defaultRecheckBanner: "估算价格非真实报价，发布或预订前请以官方页面为准。",
  },
  mock_adapter: {
    badge: "演示数据（Mock）",
    tone: "mock" as const,
    defaultSummary: "来自系统演示适配器，仅用于功能演练，不构成真实航班/车次/酒店报价。",
    defaultRecheckBanner: "当前为演示报价（Mock），切勿作为真实下单依据。",
  },
  untrusted_text: {
    badge: "外部文本 · 待核对",
    tone: "warning" as const,
    defaultSummary: "来自未核验文本摘录，必须经成员确认并复核后方可使用。",
    defaultRecheckBanner: "请核对原文来源后再纳入正式预算。",
  },
} as const;

const LIVE_INVENTORY_CLAIM_REGEX =
  /(实时余票|实时库存|官方实时价|保证有票|当前实时有房|已锁价|实时可订|实时票价|可立即预约|官方库存)/;

export function detectScreenshotLiveInventoryViolation(params: {
  sourceKind: DataSourceKind;
  text: string;
  claimedConfidence?: DataConfidence;
  isRealTimeInventory?: boolean;
}): { violated: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const policy = ALLOWED_CONFIDENCE_BY_SOURCE_KIND[params.sourceKind];

  if (
    params.claimedConfidence &&
    !policy.allowedConfidences.includes(params.claimedConfidence)
  ) {
    reasons.push(
      `来源 ${params.sourceKind} 不可标注为 "${params.claimedConfidence}"`,
    );
  }

  if (!policy.canClaimRealTimeInventory && params.isRealTimeInventory) {
    reasons.push(`来源 ${params.sourceKind} 禁止声明为实时库存`);
  }

  if (
    !policy.canClaimRealTimeInventory &&
    LIVE_INVENTORY_CLAIM_REGEX.test(params.text)
  ) {
    reasons.push(
      `来源 ${params.sourceKind} 的文本不得将非实时来源描述为实时库存或实时余票`,
    );
  }

  return {
    violated: reasons.length > 0,
    reasons,
  };
}

export type ProvenanceValidationResult = {
  valid: boolean;
  expired: boolean;
  errors: string[];
};

export function validateDataProvenance(
  provenance: DataProvenance,
  options?: {
    nowIso?: string;
    claimedAvailability?: AvailabilityLevel;
  },
): ProvenanceValidationResult {
  const errors: string[] = [];
  const parsed = DataProvenanceSchema.safeParse(provenance);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push(`${issue.path.join(".") || "provenance"}: ${issue.message}`);
    }
  }

  const policy = ALLOWED_CONFIDENCE_BY_SOURCE_KIND[provenance.sourceKind];
  if (
    options?.claimedAvailability &&
    (options.claimedAvailability === "available" ||
      options.claimedAvailability === "few") &&
    !policy.canClaimRealTimeInventory &&
    (provenance.confidence === "live" || provenance.isRealTimeInventory)
  ) {
    errors.push(
      `数据源 ${provenance.sourceKind} 禁止宣称确定性的实时余票/库存状态 (${options.claimedAvailability})`,
    );
  }

  let expired = false;
  if (provenance.expiresAt) {
    const nowMs = options?.nowIso ? Date.parse(options.nowIso) : Date.now();
    const expiresMs = Date.parse(provenance.expiresAt);
    if (!Number.isNaN(expiresMs) && nowMs >= expiresMs) {
      expired = true;
      errors.push(
        `报价或数据已于 ${provenance.expiresAt} 过期，需重新查询或人工核对`,
      );
    }
  }

  return {
    valid: errors.length === 0,
    expired,
    errors,
  };
}

export function formatDataProvenanceDisplay(
  provenance: DataProvenance,
  nowIso?: string,
): DataProvenanceDisplayCopy {
  const template = DATA_CONFIDENCE_UI_COPY[provenance.sourceKind];
  const validation = validateDataProvenance(provenance, { nowIso });
  const sourceLabel = `${provenance.provider} · 观测于 ${provenance.observedAt}`;

  if (validation.expired) {
    return {
      badge: "报价已过期 · 需重查",
      tone: "expired",
      summary: `${template.defaultSummary}（有效期至 ${provenance.expiresAt}）`,
      recheckBanner:
        provenance.recheckReason ??
        `数据已超过有效期（${provenance.expiresAt}），请重新获取最新报价或前往官方链接核对。`,
      sourceLabel,
    };
  }

  return {
    badge: template.badge,
    tone: template.tone,
    summary: template.defaultSummary,
    recheckBanner: provenance.requiresUserRecheck
      ? (provenance.recheckReason ?? template.defaultRecheckBanner)
      : null,
    sourceLabel,
  };
}

export const BAIDU_QUOTA_DEFAULTS = {
  rateLimitPerMinute: 20,
  dailyQuota: 80,
  providerDailyQuota: 80,
  routeCacheTtlSeconds: 900,
  nameAddressCacheTtlSeconds: 7 * 86400,
  detailPriceCacheTtlSeconds: 24 * 3600,
  timezone: "Asia/Shanghai",
  persistenceBackend: "sqlite",
} as const;

export type BaiduAttractionReferencePriceDisplay = {
  hasReferencePrice: boolean;
  priceText: string;
  sourceText: "来源：百度地点信息";
  updatedAtText: string;
  disclaimer: "说明：不是实时门票价格，门票由使用者自行购买";
  dataConfidence: "baidu_reference";
  cacheStatusNotice: "缓存已过期，仅供参考" | null;
};

/**
 * Formats Baidu attraction reference pricing per Task 3 Sec 7:
 * missing, empty, or `0` prices NEVER render as "免费" or "¥0".
 */
export function formatBaiduAttractionReferencePrice(params: {
  priceYuan?: number | string | null;
  fetchedAt: string;
  isExpiredCacheFallback?: boolean;
}): BaiduAttractionReferencePriceDisplay {
  const raw = params.priceYuan;
  const numericPrice =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && raw.trim() !== ""
        ? Number(raw.trim())
        : NaN;
  const hasReferencePrice =
    Number.isFinite(numericPrice) && numericPrice > 0;

  return {
    hasReferencePrice,
    priceText: hasReferencePrice
      ? `参考票价：¥${numericPrice}`
      : "暂无参考票价，请以官方购票渠道为准",
    sourceText: "来源：百度地点信息",
    updatedAtText: `更新时间：${params.fetchedAt}`,
    disclaimer: "说明：不是实时门票价格，门票由使用者自行购买",
    dataConfidence: "baidu_reference",
    cacheStatusNotice: params.isExpiredCacheFallback
      ? "缓存已过期，仅供参考"
      : null,
  };
}

export type BaiduQuotaDegradationDecision = {
  allowRemoteRequest: boolean;
  serveFromCache: boolean;
  isExpiredCacheFallback: boolean;
  quotaExhausted: boolean;
  blocksCoreTripFlow: false;
  errorCode?: "MAP_DAILY_QUOTA_EXHAUSTED";
  notice: string | null;
};

/**
 * Evaluates shared account-level Baidu daily quota protection (80/day default,
 * persisted in SQLite by Asia/Shanghai natural day) and read-only expired cache degradation.
 */
export function evaluateBaiduQuotaDegradation(params: {
  dailyUsedCount: number;
  dailyLimit?: number;
  hasFreshCache: boolean;
  hasExpiredCache: boolean;
}): BaiduQuotaDegradationDecision {
  const dailyLimit = params.dailyLimit ?? BAIDU_QUOTA_DEFAULTS.dailyQuota;

  if (params.hasFreshCache) {
    return {
      allowRemoteRequest: false,
      serveFromCache: true,
      isExpiredCacheFallback: false,
      quotaExhausted: false,
      blocksCoreTripFlow: false,
      notice: null,
    };
  }

  if (params.dailyUsedCount >= dailyLimit) {
    if (params.hasExpiredCache) {
      return {
        allowRemoteRequest: false,
        serveFromCache: true,
        isExpiredCacheFallback: true,
        quotaExhausted: true,
        blocksCoreTripFlow: false,
        errorCode: "MAP_DAILY_QUOTA_EXHAUSTED",
        notice: "缓存已过期，仅供参考",
      };
    }
    return {
      allowRemoteRequest: false,
      serveFromCache: false,
      isExpiredCacheFallback: false,
      quotaExhausted: true,
      blocksCoreTripFlow: false,
      errorCode: "MAP_DAILY_QUOTA_EXHAUSTED",
      notice: "今日百度地图免费额度已用完，已停止远端请求，不影响行程编辑与发布。",
    };
  }

  return {
    allowRemoteRequest: true,
    serveFromCache: false,
    isExpiredCacheFallback: false,
    quotaExhausted: false,
    blocksCoreTripFlow: false,
    notice: null,
  };
}
