import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { recommendDestinations } from "@/lib/services/destination-recommendation-service";

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json(
        {
          error: {
            code: "INVALID_REQUEST",
            message: "请求体必须是合法 JSON",
          },
        },
        { status: 400 },
      );
    }
    return apiSuccess(
      await recommendDestinations({
        request,
        body,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
