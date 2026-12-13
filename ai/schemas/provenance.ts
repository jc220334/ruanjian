import { z } from "zod";

import {
  DataConfidenceSchema,
  IsoDateTimeWithTzSchema,
  NonEmptyStringSchema,
  type DataConfidence,
} from "./common";

export const dataSourceKinds = [
  "verified_live_api",
  "provider_cache",
  "weather_forecast",
  "official_deeplink",
  "screenshot_ocr",
  "user_confirmed_screenshot",
  "baidu_reference",
  "user_oral",
  "heuristic_estimate",
  "mock_adapter",
  "untrusted_text",
] as const;

export const DataSourceKindSchema = z.enum(dataSourceKinds);
export type DataSourceKind = z.infer<typeof DataSourceKindSchema>;

export type SourceKindConfidencePolicy = {
  allowedConfidences: readonly DataConfidence[];
  mustRecheck: boolean;
  canClaimRealTimeInventory: boolean;
};

export const ALLOWED_CONFIDENCE_BY_SOURCE_KIND: Record<
  DataSourceKind,
  SourceKindConfidencePolicy
> = {
  verified_live_api: {
    allowedConfidences: ["live", "cached"],
    mustRecheck: false,
    canClaimRealTimeInventory: true,
  },
  provider_cache: {
    allowedConfidences: ["cached"],
    mustRecheck: true,
    canClaimRealTimeInventory: false,
  },
  weather_forecast: {
    allowedConfidences: ["cached", "estimated"],
    mustRecheck: true,
    canClaimRealTimeInventory: false,
  },
  official_deeplink: {
    allowedConfidences: ["estimated", "cached"],
    mustRecheck: true,
    canClaimRealTimeInventory: false,
  },
  screenshot_ocr: {
    allowedConfidences: ["estimated"],
    mustRecheck: true,
    canClaimRealTimeInventory: false,
  },
  user_confirmed_screenshot: {
    allowedConfidences: ["user_confirmed_screenshot"],
    mustRecheck: true,
    canClaimRealTimeInventory: false,
  },
  baidu_reference: {
    allowedConfidences: ["baidu_reference"],
    mustRecheck: true,
    canClaimRealTimeInventory: false,
  },
  user_oral: {
    allowedConfidences: ["estimated"],
    mustRecheck: true,
    canClaimRealTimeInventory: false,
  },
  heuristic_estimate: {
    allowedConfidences: ["estimated"],
    mustRecheck: true,
    canClaimRealTimeInventory: false,
  },
  mock_adapter: {
    allowedConfidences: ["mock"],
    mustRecheck: true,
    canClaimRealTimeInventory: false,
  },
  untrusted_text: {
    allowedConfidences: ["estimated"],
    mustRecheck: true,
    canClaimRealTimeInventory: false,
  },
};

const DISALLOWED_DEEPLINK_HOSTS = new Set([
  "example.invalid",
  "example.com",
  "example.org",
  "example.net",
  "localhost",
  "127.0.0.1",
  "::1",
]);

export function validateOfficialDeepLinkUrl(rawUrl: string): {
  valid: boolean;
  reason?: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: "deepLinkUrl 必须是合法 URL" };
  }

  if (parsed.protocol !== "https:") {
    return {
      valid: false,
      reason: "官方深链 deepLinkUrl 必须使用 https 协议",
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    DISALLOWED_DEEPLINK_HOSTS.has(host) ||
    host.endsWith(".invalid") ||
    host.endsWith(".local")
  ) {
    return {
      valid: false,
      reason: `官方深链不得指向占位或本地域名 (${host})`,
    };
  }

  return { valid: true };
}

export const DataProvenanceSchema = z
  .object({
    sourceKind: DataSourceKindSchema,
    provider: NonEmptyStringSchema,
    confidence: DataConfidenceSchema,
    observedAt: IsoDateTimeWithTzSchema,
    expiresAt: IsoDateTimeWithTzSchema.optional(),
    requiresUserRecheck: z.boolean(),
    recheckReason: NonEmptyStringSchema.optional(),
    sourceRef: NonEmptyStringSchema.optional(),
    deepLinkUrl: z.string().url().optional(),
    isRealTimeInventory: z.boolean().default(false),
  })
  .superRefine((prov, ctx) => {
    const policy = ALLOWED_CONFIDENCE_BY_SOURCE_KIND[prov.sourceKind];

    if (!policy.allowedConfidences.includes(prov.confidence)) {
      ctx.addIssue({
        code: "custom",
        path: ["confidence"],
        message: `数据源 ${prov.sourceKind} 仅允许可信度 [${policy.allowedConfidences.join(", ")}]，禁止标注为 "${prov.confidence}"`,
      });
    }

    if (!policy.canClaimRealTimeInventory && prov.isRealTimeInventory) {
      ctx.addIssue({
        code: "custom",
        path: ["isRealTimeInventory"],
        message: `数据源 ${prov.sourceKind} 禁止声明为实时库存（isRealTimeInventory 必须为 false）`,
      });
    }

    if (policy.mustRecheck && !prov.requiresUserRecheck) {
      ctx.addIssue({
        code: "custom",
        path: ["requiresUserRecheck"],
        message: `数据源 ${prov.sourceKind} 必须设置 requiresUserRecheck=true，提示用户核对`,
      });
    }

    if (prov.expiresAt) {
      const observedMs = Date.parse(prov.observedAt);
      const expiresMs = Date.parse(prov.expiresAt);
      if (Number.isNaN(expiresMs) || expiresMs <= observedMs) {
        ctx.addIssue({
          code: "custom",
          path: ["expiresAt"],
          message: "expiresAt 必须晚于 observedAt",
        });
      }
    }

    if (prov.deepLinkUrl) {
      const linkCheck = validateOfficialDeepLinkUrl(prov.deepLinkUrl);
      if (!linkCheck.valid) {
        ctx.addIssue({
          code: "custom",
          path: ["deepLinkUrl"],
          message: linkCheck.reason ?? "官方深链 URL 不合法",
        });
      }
    }
  });
export type DataProvenance = z.infer<typeof DataProvenanceSchema>;

export const DataProvenanceDisplayCopySchema = z.object({
  badge: NonEmptyStringSchema,
  tone: z.enum(["live", "cached", "warning", "mock", "expired"]),
  summary: NonEmptyStringSchema,
  recheckBanner: NonEmptyStringSchema.nullable(),
  sourceLabel: NonEmptyStringSchema,
});
export type DataProvenanceDisplayCopy = z.infer<
  typeof DataProvenanceDisplayCopySchema
>;
