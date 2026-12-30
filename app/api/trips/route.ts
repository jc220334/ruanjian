import {
  apiError,
  apiSuccess,
  appendSetCookies,
} from "@/lib/api-response";
import {
  buildMiniProgramSessionPayload,
  buildSessionSetCookies,
} from "@/lib/auth/session";
import { listTripsForRequest } from "@/lib/db-services/member-service";
import {
  createTripInDatabase,
  isDatabaseMode,
} from "@/lib/db-services/trip-service";
import {
  createDemoTrip,
  createTripSchema,
} from "@/lib/mock-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

export async function GET(request: Request) {
  if (!isDatabaseMode()) {
    return apiSuccess({ isDemo: true, trips: [] });
  }

  try {
    const trips = await listTripsForRequest(request);
    return apiSuccess({ isDemo: false, trips });
  } catch (error) {
    return handleRouteError(error);
  }
}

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

  if (!isDatabaseMode()) {
    return apiSuccess(createDemoTrip(), 201);
  }

  try {
    const created = await createTripInDatabase(parsed.data);
    const response = apiSuccess(
      {
        tripId: created.tripId,
        title: parsed.data.title,
        status: "collecting" as const,
        isDemo: false,
        shareToken: created.shareToken,
        recoveryCode: created.recoveryCode,
        nextPage: `/trips/${created.tripId}/collaborate`,
        ...buildMiniProgramSessionPayload(
          request,
          created.sessionToken,
          created.sessionExpiresAt,
        ),
      },
      201,
    );

    return appendSetCookies(
      response,
      buildSessionSetCookies(
        request,
        created.tripId,
        created.sessionToken,
        created.sessionExpiresAt,
      ),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
