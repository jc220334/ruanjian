import { apiError, apiSuccess } from "@/lib/api-response";
import { generatePlansWithTools } from "@/lib/ai/plan-generation-service";
import { buildPlanAgentContext } from "@/lib/ai/plan-context";
import { handleRouteError } from "@/lib/route-error";

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const { tripId } = await context.params;

  try {
    const planContext = await buildPlanAgentContext(request, tripId);
    const result = await generatePlansWithTools({
      context: planContext,
    });

    return apiSuccess({
      tripId,
      isDemo: planContext.isDemo,
      plans: result.plans,
      toolObservations: result.toolLoop.observations,
      warnings: result.toolLoop.warnings,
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
