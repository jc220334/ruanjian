import { apiError, apiSuccess } from "@/lib/api-response";
import { getSafeMcpStatusSummary } from "@/lib/mcp";
import { RagQueryInputSchema, retrieveTravelKnowledge } from "@/lib/rag";
import { handleRouteError } from "@/lib/route-error";
import { consumeAiQuotaPersistent } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

function requestActor(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "local-knowledge-search"
  );
}

export async function POST(request: Request) {
  try {
    await consumeAiQuotaPersistent({
      tripId: "knowledge-search",
      memberId: requestActor(request),
    });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError(400, "INVALID_REQUEST", "请求体必须是合法 JSON");
    }

    const parsed = RagQueryInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        400,
        "INVALID_REQUEST",
        parsed.error.issues[0]?.message ?? "知识检索参数不合法",
        parsed.error.issues[0]?.path.join("."),
      );
    }

    const result = await retrieveTravelKnowledge(parsed.data);
    return apiSuccess({
      ...result,
      mcp: getSafeMcpStatusSummary(),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
