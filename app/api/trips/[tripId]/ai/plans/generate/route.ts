import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { generatePlansWithTools } from "@/lib/ai/plan-generation-service";
import { buildPlanAgentContext } from "@/lib/ai/plan-context";
import { saveGeneratedCandidatePlans } from "@/lib/db-services/plan-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { enqueueJob, isQueueAvailable } from "@/lib/infra/queue";
import { handleRouteError } from "@/lib/route-error";
import { authorizeAndConsumeAiAccess } from "@/lib/security/ai-access";

const SelectedPlaceSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  name: z.string().trim().min(1).max(120),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(40).optional(),
  category: z.string().trim().max(120).optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  openingHours: z.string().trim().max(300).nullable().optional(),
  ticketPriceCents: z
    .number()
    .int()
    .nonnegative()
    .max(100_000_000)
    .nullable()
    .optional(),
});

const GeneratePlansBodySchema = z.object({
  selectedRegion: z.string().trim().max(40).optional(),
  selectedPlaces: z.array(SelectedPlaceSchema).max(12).default([]),
  async: z.boolean().optional(),
  idempotencyKey: z.string().trim().max(120).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const { tripId } = await context.params;

  try {
    await authorizeAndConsumeAiAccess({ request, tripId });
    const planContext = await buildPlanAgentContext(request, tripId);
    let body: unknown = {};
    if (
      request.body &&
      request.headers.get("content-type")?.includes("application/json")
    ) {
      try {
        body = await request.json();
      } catch {
        return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
      }
    }
    const parsedBody = GeneratePlansBodySchema.safeParse(body);
    if (!parsedBody.success) {
      return apiError(
        400,
        "INVALID_REQUEST",
        parsedBody.error.issues[0]?.message ?? "地图选点参数不合法",
        parsedBody.error.issues[0]?.path.join("."),
      );
    }
    const latestPlaceCity = [...parsedBody.data.selectedPlaces]
      .reverse()
      .find((place) => place.city)?.city;
    if (parsedBody.data.selectedRegion || latestPlaceCity) {
      planContext.destination =
        parsedBody.data.selectedRegion || latestPlaceCity!;
    }
    if (!planContext.destination.trim()) {
      return apiError(
        409,
        "DESTINATION_NOT_SET",
        "尚未建立具体目的地，请返回共识板设置目的地，或先在地图选择城市和地点。",
        "destination",
      );
    }
    planContext.selectedPlaces = parsedBody.data.selectedPlaces;
    const shouldRunAsync =
      (parsedBody.data.async === true ||
        process.env.AI_ASYNC_DEFAULT === "true") &&
      isQueueAvailable() &&
      isDatabaseMode();

    if (shouldRunAsync) {
      const queued = await enqueueJob({
        queueName: "ai-plan-generation",
        name: "generate-trip-plans",
        tripId,
        idempotencyKey: parsedBody.data.idempotencyKey,
        data: {
          tripId,
          destination: planContext.destination,
          selectedPlaces: planContext.selectedPlaces,
        },
      });
      return apiSuccess(
        {
          tripId,
          jobId: queued.jobId,
          status: queued.status,
          deduplicated: queued.deduplicated,
          pollUrl: `/api/jobs/${queued.jobId}`,
        },
        202,
      );
    }

    const result = await generatePlansWithTools({
      context: planContext,
    });
    const savedToCandidates = isDatabaseMode();

    if (savedToCandidates) {
      await saveGeneratedCandidatePlans({
        request,
        context: planContext,
        plans: result.plans,
      });
    }

    return apiSuccess({
      tripId,
      isDemo: planContext.isDemo,
      savedToCandidates,
      plans: result.plans,
      toolObservations: result.toolLoop.observations,
      warnings: result.toolLoop.warnings,
      knowledgeCitations: result.ragCitations,
      mcpTraces: result.mcpTraces,
      aiRun: result.aiRun,
      execution: result.execution,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      /DeepSeek|provider|timeout|fetch/i.test(error.message)
    ) {
      return apiError(
        502,
        "AI_PROVIDER_ERROR",
        "AI服务暂时不可用，请稍后重试",
      );
    }

    return handleRouteError(error);
  }
}
