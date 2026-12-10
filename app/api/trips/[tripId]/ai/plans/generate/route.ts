import { apiError, apiSuccess } from "@/lib/api-response";
import { generatePlansWithTools } from "@/lib/ai/plan-generation-service";
import { buildPlanAgentContext } from "@/lib/ai/plan-context";
import { saveGeneratedCandidatePlans } from "@/lib/db-services/plan-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";
import { authorizeAndConsumeAiAccess } from "@/lib/security/ai-access";

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const { tripId } = await context.params;

  try {
    await authorizeAndConsumeAiAccess({ request, tripId });
    const planContext = await buildPlanAgentContext(request, tripId);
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
