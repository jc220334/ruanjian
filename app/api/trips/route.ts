import { apiError, apiSuccess } from "@/lib/api-response";
import {
  createDemoTrip,
  createTripSchema,
} from "@/lib/mock-services/trip-service";

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = createTripSchema.safeParse(body);

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "请求字段不合法",
      issue?.path.join("."),
    );
  }

  return apiSuccess(createDemoTrip(), 201);
}
