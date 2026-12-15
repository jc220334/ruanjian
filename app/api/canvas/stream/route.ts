import { z } from "zod";
import { inferCityProfile } from "@/lib/editorial-trips";
import { recalculateDayTransits } from "@/lib/geo-utils";
import type {
  CanvasStreamEvent,
  ItineraryItem,
  QuickIntentKey,
  TripPlan,
} from "@/types/editorial-trip";

const ItineraryItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(["sight", "food", "hotel", "cafe", "transit"]),
  coordinates: z.tuple([z.number(), z.number()]),
  coverUrl: z.string().min(1),
  blurhash: z.string().optional(),
  startTime: z.string().optional(),
  durationMin: z.number().int().positive(),
  tags: z.array(z.string()).default([]),
  aiNote: z.string().optional(),
  address: z.string().optional(),
  openHours: z.string().optional(),
  openAlert: z.string().optional(),
  tips: z.array(z.string()).optional(),
  estimatedCostYuan: z.number().nonnegative().optional(),
  isBranch: z.boolean().optional(),
  participants: z.array(z.string()).optional(),
});

const StreamRequestSchema = z.object({
  trip: z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    destination: z.object({
      name: z.string().min(1),
      themeAccent: z.string().optional(),
      center: z.tuple([z.number(), z.number()]),
    }),
    days: z.array(
      z.object({
        dayIndex: z.number().int().positive(),
        date: z.string(),
        summary: z.string(),
        items: z.array(ItineraryItemSchema),
      }),
    ),
  }),
  prompt: z.string().trim().min(1).max(300),
  quickIntent: z
    .enum(["slower", "indoor_rain", "budget", "food", "photo"])
    .optional(),
  targetDayIndex: z.number().int().positive().default(1),
});

function inferIntent(
  prompt: string,
  quickIntent?: QuickIntentKey,
): QuickIntentKey | "custom" {
  if (quickIntent) return quickIntent;
  if (/慢|松|宽松|休闲|躺|咖啡|发呆/.test(prompt)) return "slower";
  if (/雨|室内|博物馆|美术馆|画廊|书店|遮风/.test(prompt)) return "indoor_rain";
  if (/预算|省钱|平价|性价比|免费|便宜/.test(prompt)) return "budget";
  if (/吃|美食|夜市|小吃|海鲜|火锅|餐厅/.test(prompt)) return "food";
  if (/拍|日落|摄影|蓝调|机位|出片/.test(prompt)) return "photo";
  return "custom";
}

function buildCuratedItemsForIntent(params: {
  trip: z.infer<typeof StreamRequestSchema>["trip"];
  targetDayIndex: number;
  intent: QuickIntentKey | "custom";
  prompt: string;
}): {
  mode: "append" | "replace";
  summary: string;
  daySummary?: string;
  items: ItineraryItem[];
} {
  const { trip, targetDayIndex, intent, prompt } = params;
  const destName = trip.destination.name;
  const [lng, lat] = trip.destination.center;
  const coverUrl = inferCityProfile(destName).coverUrl;
  const targetDay =
    trip.days.find((d) => d.dayIndex === targetDayIndex) ?? trip.days[0];
  const existing = targetDay?.items ?? [];
  const uid = Date.now().toString(36).slice(-4);

  if (intent === "slower") {
    const kept = existing.slice(0, Math.max(2, existing.length - 1)).map((item) => ({
      ...item,
      durationMin: Math.min(180, item.durationMin + 20),
      aiNote: `${item.aiNote ?? "精选节点"} · 已适当放宽停留时间`,
    }));
    const cafeStop: ItineraryItem = {
      id: `ai-slower-${uid}`,
      name: `${destName}临窗手冲咖啡与阅读歇脚`,
      category: "cafe",
      coordinates: [Number((lng + 0.0085).toFixed(4)), Number((lat - 0.0045).toFixed(4))],
      coverUrl: "/images/coastal-daylight.png",
      startTime: "14:45",
      durationMin: 85,
      tags: ["慢节奏", "低疲劳", "下午茶"],
      aiNote: "替换密集赶路站，留出 85 分钟晒太阳与聊天放空。",
      openHours: "09:30–21:00",
      tips: ["靠窗位置午后采光最好"],
      estimatedCostYuan: 48,
    };
    return {
      mode: "replace",
      daySummary: `慢游微调 · 削减赶路并融入午后咖啡歇脚`,
      summary: `已为 Day ${targetDayIndex} 放慢节奏：延长单站停留并加入咖啡歇脚。`,
      items: recalculateDayTransits([...kept, cafeStop]),
    };
  }

  if (intent === "indoor_rain") {
    const keptIndoor = existing
      .filter((item) => item.tags.some((t) => /室内|博物馆|咖啡|餐饮/.test(t)) || item.category === "food" || item.category === "cafe")
      .slice(0, 2);
    const indoorAdditions: ItineraryItem[] = [
      {
        id: `ai-rain-1-${uid}`,
        name: `${destName}城市美术馆与当代特展`,
        category: "sight",
        coordinates: [Number((lng - 0.009).toFixed(4)), Number((lat + 0.006).toFixed(4))],
        coverUrl: "/images/china/hangzhou-west-lake.jpg",
        startTime: "10:00",
        durationMin: 110,
        tags: ["避雨室内", "恒温展馆", "建筑美学"],
        aiNote: "全程室内连廊无缝遮风避雨，展陈光影与中庭非常适合慢拍。",
        openHours: "09:00–17:00（周一闭馆）",
        tips: ["可携带随身雨具寄存在入口储物柜"],
        estimatedCostYuan: 0,
      },
      {
        id: `ai-rain-2-${uid}`,
        name: `${destName}独立书店与暖饮茶室`,
        category: "cafe",
        coordinates: [Number((lng + 0.006).toFixed(4)), Number((lat + 0.003).toFixed(4))],
        coverUrl: "/images/china/xiamen-gulangyu.jpg",
        startTime: "14:30",
        durationMin: 95,
        tags: ["避雨室内", "安静舒适", "热饮"],
        aiNote: "听窗外雨声翻阅城市杂志与旅行画册，不惧恶劣天气。",
        openHours: "10:00–22:00",
        tips: ["二楼阅读区配有电源插座"],
        estimatedCostYuan: 45,
      },
    ];
    const combined = [...keptIndoor, ...indoorAdditions];
    return {
      mode: "replace",
      daySummary: `雨天室内预案 · 恒温展馆与暖饮书店动线`,
      summary: `已切换 Day ${targetDayIndex} 为避雨室内方案，保留餐饮并替换户外站点。`,
      items: recalculateDayTransits(combined),
    };
  }

  if (intent === "budget") {
    const trimmed = existing.map((item) => ({
      ...item,
      estimatedCostYuan:
        item.estimatedCostYuan && item.estimatedCostYuan > 60
          ? Math.round(item.estimatedCostYuan * 0.65)
          : item.estimatedCostYuan ?? 0,
    }));
    const freeSpot: ItineraryItem = {
      id: `ai-budget-${uid}`,
      name: `${destName}免费城市观景步道与地道小吃摊`,
      category: "food",
      coordinates: [Number((lng - 0.005).toFixed(4)), Number((lat - 0.007).toFixed(4))],
      coverUrl,
      startTime: "17:30",
      durationMin: 75,
      tags: ["零门票", "高性价比", "本地烟火"],
      aiNote: "精选零门票观景点搭配本地人常去的平价小吃，人均省下约 40%。",
      openHours: "全天开放",
      tips: ["公交地铁直达，无需额外打车"],
      estimatedCostYuan: 32,
    };
    return {
      mode: "replace",
      daySummary: `轻预算优化 · 零门票地标与本地平价风味`,
      summary: `已压缩 Day ${targetDayIndex} 人均开支，替换高溢价消费并增补免费风景线。`,
      items: recalculateDayTransits([...trimmed.slice(0, 3), freeSpot]),
    };
  }

  if (intent === "food") {
    const foodStop: ItineraryItem = {
      id: `ai-food-${uid}`,
      name: `${destName}老街口碑风味小馆`,
      category: "food",
      coordinates: [Number((lng + 0.011).toFixed(4)), Number((lat + 0.007).toFixed(4))],
      coverUrl: "/images/china/chongqing-hongyadong.jpg",
      startTime: "18:30",
      durationMin: 90,
      tags: ["地道风味", "老字号", "不踩雷"],
      aiNote: "避开旅游团扎堆主街，深入居民区品尝当季招牌风味。",
      openHours: "11:00–22:30",
      tips: ["建议提前在手机取号避免饭点等位"],
      estimatedCostYuan: 78,
    };
    return {
      mode: "append",
      summary: `已在 Day ${targetDayIndex} 末尾加入「${foodStop.name}」美食站。`,
      items: [foodStop],
    };
  }

  if (intent === "photo") {
    const photoStop: ItineraryItem = {
      id: `ai-photo-${uid}`,
      name: `${destName}黄金蓝调落日天台机位`,
      category: "sight",
      coordinates: [Number((lng - 0.011).toFixed(4)), Number((lat + 0.008).toFixed(4))],
      coverUrl: "/images/twilight-coast.jpg",
      startTime: "16:30",
      durationMin: 70,
      tags: ["黄金时段", "逆光剪影", "全景封面"],
      aiNote: "日落前 40 分钟到达，可同时拍下暖金色余晖与华灯初上的蓝调时刻。",
      openHours: "全天开放",
      tips: ["开启手机 2x–3x 焦段压缩城市天际线效果极佳"],
      estimatedCostYuan: 0,
    };
    return {
      mode: "append",
      summary: `已为 Day ${targetDayIndex} 增补日落蓝调黄金机位。`,
      items: [photoStop],
    };
  }

  // 自然语言自定义节点
  const cleanTitle = prompt.replace(/^请?(帮我|帮忙)?(添加|增加|加入|安排|改成|换个)?/, "").trim().slice(0, 22);
  const customStop: ItineraryItem = {
    id: `ai-custom-${uid}`,
    name: `${destName} · ${cleanTitle || "定制漫步站"}`,
    category: /吃|餐|面|火锅|海鲜/.test(prompt)
      ? "food"
      : /咖啡|茶|甜品/.test(prompt)
        ? "cafe"
        : /住|酒店|民宿/.test(prompt)
          ? "hotel"
          : "sight",
    coordinates: [Number((lng + 0.007).toFixed(4)), Number((lat - 0.006).toFixed(4))],
    coverUrl,
    startTime: "15:30",
    durationMin: 80,
    tags: ["AI 定制编排", "顺路推荐"],
    aiNote: `根据你的想法「${prompt.slice(0, 28)}」就近编排的高适配节点。`,
    openHours: "09:00–21:00",
    tips: ["可在画布中上下拖拽自由调整先后顺序"],
    estimatedCostYuan: 45,
  };
  return {
    mode: "append",
    summary: `已响应「${prompt.slice(0, 24)}」并流式加入 Day ${targetDayIndex}。`,
    items: [customStop],
  };
}

async function tryDeepSeekAugment(params: {
  trip: z.infer<typeof StreamRequestSchema>["trip"];
  targetDayIndex: number;
  prompt: string;
}): Promise<{
  summary: string;
  items: ItineraryItem[];
} | null> {
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
  const mode = process.env.DEEPSEEK_PROVIDER_MODE?.trim().toLowerCase();
  if (mode !== "live" || !apiKey) return null;

  const baseUrl =
    process.env.DEEPSEEK_API_BASE_URL?.trim() || "https://api.deepseek.com/v1";
  const model = process.env.DEEPSEEK_MODEL?.trim() || "deepseek-chat";
  const dest = params.trip.destination.name;
  const [centerLng, centerLat] = params.trip.destination.center;
  const coverUrl = inferCityProfile(dest).coverUrl;

  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({
        model,
        temperature: 0.4,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "你是高审美旅行策划助手。根据用户需求输出 JSON：{\"summary\":\"一句话变更摘要\",\"items\":[{\"name\":\"地点名称\",\"category\":\"sight|food|hotel|cafe\",\"lng\":number,\"lat\":number,\"startTime\":\"HH:MM\",\"durationMin\":number,\"tags\":[\"标签1\",\"标签2\"],\"aiNote\":\"一句话推荐理由\",\"estimatedCostYuan\":number}]}，最多2个地点，坐标必须在目的地附近0.15度内。",
          },
          {
            role: "user",
            content: `目的地：${dest}（中心坐标 ${centerLng}, ${centerLat}），目标 Day ${params.targetDayIndex}。用户需求：${params.prompt}`,
          },
        ],
      }),
    });
    if (!response.ok) return null;
    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content) as {
      summary?: string;
      items?: Array<{
        name?: string;
        category?: string;
        lng?: number;
        lat?: number;
        startTime?: string;
        durationMin?: number;
        tags?: string[];
        aiNote?: string;
        estimatedCostYuan?: number;
      }>;
    };
    if (!Array.isArray(parsed.items) || parsed.items.length === 0) return null;

    const uid = Date.now().toString(36).slice(-4);
    const items: ItineraryItem[] = parsed.items.slice(0, 2).map((raw, idx) => {
      const cat =
        raw.category === "food" ||
        raw.category === "hotel" ||
        raw.category === "cafe"
          ? raw.category
          : "sight";
      const safeLng =
        typeof raw.lng === "number" && Math.abs(raw.lng - centerLng) < 0.4
          ? raw.lng
          : Number((centerLng + (idx + 1) * 0.008).toFixed(4));
      const safeLat =
        typeof raw.lat === "number" && Math.abs(raw.lat - centerLat) < 0.4
          ? raw.lat
          : Number((centerLat - idx * 0.006).toFixed(4));
      return {
        id: `ai-live-${uid}-${idx}`,
        name: String(raw.name || `${dest}精选地点`).slice(0, 36),
        category: cat,
        coordinates: [safeLng, safeLat],
        coverUrl,
        startTime: raw.startTime || "15:30",
        durationMin: Math.max(30, Math.min(240, Number(raw.durationMin) || 75)),
        tags: Array.isArray(raw.tags) && raw.tags.length ? raw.tags.slice(0, 3) : ["AI 编排"],
        aiNote: raw.aiNote || "基于实时语义理解推荐的高口碑节点。",
        estimatedCostYuan: Number(raw.estimatedCostYuan) || 0,
      };
    });

    return {
      summary: parsed.summary || `已根据「${params.prompt.slice(0, 20)}」生成新节点。`,
      items,
    };
  } catch {
    return null;
  }
}

function encodeSse(event: CanvasStreamEvent): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return new Response(
      JSON.stringify({ error: { code: "INVALID_JSON", message: "请求体不是有效 JSON" } }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const parsed = StreamRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({
        error: {
          code: "INVALID_REQUEST",
          message: parsed.error.issues[0]?.message ?? "参数校验失败",
        },
      }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const { trip, prompt, quickIntent, targetDayIndex } = parsed.data;
  const intent = inferIntent(prompt, quickIntent);

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        controller.enqueue(
          encodeSse({ type: "start", targetDayIndex, prompt }),
        );

        const curated = buildCuratedItemsForIntent({
          trip,
          targetDayIndex,
          intent,
          prompt,
        });

        controller.enqueue(
          encodeSse({
            type: "skeleton",
            targetDayIndex,
            count: curated.items.length,
            mode: curated.mode,
          }),
        );

        let providerMode: "live" | "curated" = "curated";
        let finalSummary = curated.summary;
        let finalItems = curated.items;
        let finalMode = curated.mode;

        if (intent === "custom") {
          const liveResult = await tryDeepSeekAugment({
            trip,
            targetDayIndex,
            prompt,
          });
          if (liveResult) {
            providerMode = "live";
            finalSummary = liveResult.summary;
            finalItems = liveResult.items;
            finalMode = "append";
          }
        }

        if (finalMode === "replace") {
          await waitMs(180);
          controller.enqueue(
            encodeSse({
              type: "replace_day",
              targetDayIndex,
              summary:
                curated.daySummary ??
                (trip.days.find((d) => d.dayIndex === targetDayIndex)?.summary ||
                  "已更新当日行程"),
              items: finalItems,
            }),
          );
        } else {
          for (let i = 0; i < finalItems.length; i++) {
            await waitMs(220);
            controller.enqueue(
              encodeSse({
                type: "item",
                targetDayIndex,
                item: finalItems[i],
                index: i,
              }),
            );
          }
        }

        await waitMs(120);
        controller.enqueue(
          encodeSse({
            type: "summary",
            message: finalSummary,
            providerMode,
          }),
        );
        controller.enqueue(encodeSse({ type: "done" }));
      } catch (err) {
        controller.enqueue(
          encodeSse({
            type: "error",
            message:
              err instanceof Error ? err.message : "流式编排意外中断，请重试",
          }),
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

// Type guard export for tests
export type { TripPlan };
