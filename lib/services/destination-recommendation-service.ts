import { z } from "zod";

import {
  generateStructured,
  readTextProviderConfigFromEnv,
  type PromptMessages,
  type TextProviderConfig,
} from "@/ai";
import { consumeMapQuota } from "@/lib/maps/map-access";
import { geocodeBaiduAddress } from "@/lib/providers";
import {
  formatRagContextForPrompt,
  retrieveTravelKnowledge,
  retrieveTravelKnowledgeSync,
} from "@/lib/rag";
import { consumeAiQuotaPersistent } from "@/lib/security/rate-limit";

const IsoDateTimeWithTimezoneSchema = z.string().datetime({ offset: true });

export const DestinationRecommendationInputSchema = z
  .object({
    origin: z.string().trim().min(1).max(80),
    startAt: IsoDateTimeWithTimezoneSchema,
    endAt: IsoDateTimeWithTimezoneSchema,
    expectedMemberCount: z.number().int().min(1).max(50),
    perPersonBudgetCents: z
      .number()
      .int()
      .nonnegative()
      .max(100_000_000)
      .optional(),
    preferences: z.array(z.string().trim().min(1).max(80)).max(12),
    hardConstraint: z.string().trim().max(1000).optional(),
  })
  .superRefine((value, context) => {
    if (Date.parse(value.endAt) <= Date.parse(value.startAt)) {
      context.addIssue({
        code: "custom",
        path: ["endAt"],
        message: "返程时间必须晚于出发时间",
      });
    }
  });

const AiDestinationSchema = z
  .object({
    city: z.string().trim().min(1).max(40),
    region: z.string().trim().min(1).max(80),
    theme: z.string().trim().min(1).max(80),
    whyFit: z.string().trim().min(1).max(300),
    estimatedTotalPerPersonCents: z.number().int().nonnegative(),
    estimatedTransportPerPersonCents: z.number().int().nonnegative(),
    suggestedTransport: z.string().trim().min(1).max(80),
    highlights: z.array(z.string().trim().min(1).max(80)).min(1).max(6),
    tradeoffs: z.array(z.string().trim().min(1).max(120)).max(4),
  })
  .strict();

const AiDestinationRecommendationSchema = z
  .object({
    summary: z.string().trim().min(1).max(300),
    destinations: z.array(AiDestinationSchema).length(3),
  })
  .strict();

const MOCK_DESTINATIONS: z.infer<
  typeof AiDestinationRecommendationSchema
> = {
  summary:
    "根据预算、时间和城市文化偏好，优先比较交通较方便的城市。以下均为估算，需用户确认。",
  destinations: [
    {
      city: "西安",
      region: "陕西省",
      theme: "博物馆与古城美食",
      whyFit: "博物馆资源集中，城市内交通便利，适合周末文化旅行。",
      estimatedTotalPerPersonCents: 180000,
      estimatedTransportPerPersonCents: 90000,
      suggestedTransport: "高铁",
      highlights: ["陕西历史博物馆", "西安城墙", "城市美食"],
      tradeoffs: ["热门博物馆需提前预约"],
    },
    {
      city: "洛阳",
      region: "河南省",
      theme: "历史遗迹与低预算慢游",
      whyFit: "历史景点集中，整体消费相对可控，适合预算型行程。",
      estimatedTotalPerPersonCents: 140000,
      estimatedTransportPerPersonCents: 60000,
      suggestedTransport: "高铁",
      highlights: ["龙门石窟", "洛阳博物馆", "老城街区"],
      tradeoffs: ["部分景点距离较远"],
    },
    {
      city: "南京",
      region: "江苏省",
      theme: "城市文化深度体验",
      whyFit: "博物馆、历史街区与餐饮选择丰富，公共交通方便。",
      estimatedTotalPerPersonCents: 210000,
      estimatedTransportPerPersonCents: 110000,
      suggestedTransport: "高铁",
      highlights: ["南京博物院", "明孝陵", "秦淮河"],
      tradeoffs: ["热门时段人流较多"],
    },
  ],
};

function requestActor(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "local-destination-recommendation"
  );
}

function monthFromIso(iso: string): number | undefined {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return undefined;
  const shifted = new Date(ms + 8 * 60 * 60_000);
  return shifted.getUTCMonth() + 1;
}

function buildMessages(
  input: z.infer<typeof DestinationRecommendationInputSchema>,
  ragContext?: string,
): PromptMessages {
  const userPayload = ragContext
    ? `${JSON.stringify(input)}\n\n${ragContext}`
    : JSON.stringify(input);
  return {
    version: "b3-destination-recommendation-v1",
    schemaName: "DraftPlan",
    schemaHash: "b3-destination-recommendation-v1",
    system:
      "你是旅行目的地推荐器。根据出发地、往返时间、人数、个人预算、偏好和硬约束，推荐恰好三个国内城市。预算和距离必须用于取舍。如提供了领域知识库检索参考（RAG），可优先引用其季节适配、玩法与风险提示，但不得声称实时票价或库存，也不得覆盖用户硬约束。价格只能作为估算。禁止输出行程中不存在的实时事实。只返回JSON对象：{summary,destinations:[{city,region,theme,whyFit,estimatedTotalPerPersonCents,estimatedTransportPerPersonCents,suggestedTransport,highlights,tradeoffs}]}。",
    user: userPayload,
  };
}

async function recommendWithAi(
  input: z.infer<typeof DestinationRecommendationInputSchema>,
  configOverride?: Partial<TextProviderConfig>,
  ragContext?: string,
) {
  const envConfig = readTextProviderConfigFromEnv(process.env);
  const config: TextProviderConfig = {
    ...envConfig,
    ...configOverride,
  };
  const result = await generateStructured({
    messages: buildMessages(input, ragContext),
    schemaName: "DraftPlan",
    schema: AiDestinationRecommendationSchema,
    config:
      config.mode === "mock"
        ? {
            ...config,
            mockResponder: () => MOCK_DESTINATIONS,
          }
        : config,
  });
  if (!result.ok) {
    throw new Error(result.errorMessage);
  }
  return result.parsed;
}

function haversineKm(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
) {
  const radius = 6371;
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);
  const value =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return Math.round(
    radius * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value)),
  );
}

export async function recommendDestinations(params: {
  request: Request;
  body: unknown;
  configOverride?: Partial<TextProviderConfig>;
}) {
  const input = DestinationRecommendationInputSchema.parse(params.body);
  const actor = requestActor(params.request);
  await consumeAiQuotaPersistent({
    tripId: "destination-recommendation",
    memberId: actor,
  });
  const month = monthFromIso(input.startAt);
  const ragQuery = [
    input.origin,
    ...input.preferences,
    input.hardConstraint ?? "",
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 600);
  const ragResult = await retrieveTravelKnowledge({
    query: ragQuery || "周末旅行 目的地推荐",
    kinds: ["destination_guide", "seasonal_tip"],
    month,
    themes: input.preferences,
    topK: 4,
  });
  const ragContext = formatRagContextForPrompt(ragResult);
  const aiResult = await recommendWithAi(
    input,
    params.configOverride,
    ragContext || undefined,
  );

  await consumeMapQuota({
    tripId: "destination-recommendation",
    memberId: actor,
  });
  const origin = await geocodeBaiduAddress({ address: input.origin });

  const destinations = [];
  for (const item of aiResult.destinations) {
    const cityCitations = retrieveTravelKnowledgeSync({
      query: item.city,
      city: item.city,
      kinds: ["destination_guide", "seasonal_tip"],
      month,
      topK: 2,
    }).citations;
    await consumeMapQuota({
      tripId: "destination-recommendation",
      memberId: actor,
    });
    try {
      const geocoded = await geocodeBaiduAddress({
        address: `${item.region}${item.city}`,
      });
      destinations.push({
        ...item,
        distanceKm: haversineKm(origin, geocoded),
        withinBudget:
          input.perPersonBudgetCents === undefined
            ? null
            : item.estimatedTotalPerPersonCents <=
              input.perPersonBudgetCents,
        dataConfidence: "estimated" as const,
        distanceSource: "straight_line_baidu_geocode" as const,
        knowledgeCitations: cityCitations,
      });
    } catch {
      destinations.push({
        ...item,
        distanceKm: null,
        withinBudget:
          input.perPersonBudgetCents === undefined
            ? null
            : item.estimatedTotalPerPersonCents <=
              input.perPersonBudgetCents,
        dataConfidence: "estimated" as const,
        distanceSource: null,
        knowledgeCitations: cityCitations,
      });
    }
  }

  return {
    summary: aiResult.summary,
    destinations,
    knowledgeCitations: ragResult.citations,
    ...(ragResult.warnings.length > 0 ? { warnings: ragResult.warnings } : {}),
    sourceBoundary:
      "费用为AI估算（结合领域知识库参考）；距离为百度地理编码坐标之间的直线距离，不代表实际交通里程或实时票价。",
  };
}
