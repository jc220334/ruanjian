import { NextResponse } from "next/server";

import {
  ExtractTripRequestBodySchema,
  extractTripMaterials,
  type ExtractTripResponseData,
} from "../../../../../lib/ai/vision-service";
import {
  getDatabaseWorkspace,
  isDatabaseMode,
} from "../../../../../lib/db-services/trip-service";
import { handleRouteError } from "../../../../../lib/route-error";
import { authorizeAndConsumeAiAccess } from "../../../../../lib/security/ai-access";
import type { ApiError, ApiSuccess } from "../../../../../types/trip";

export const dynamic = "force-dynamic";

function errorResponse(
  status: number,
  error: ApiError["error"],
): NextResponse<ApiError> {
  return NextResponse.json(
    { error },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
): Promise<NextResponse<ApiSuccess<ExtractTripResponseData> | ApiError>> {
  const { tripId } = await context.params;
  if (!tripId || !tripId.trim()) {
    return errorResponse(400, {
      code: "INVALID_REQUEST",
      message: "tripId 不能为空",
      field: "tripId",
    });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return errorResponse(400, {
      code: "INVALID_REQUEST",
      message: "请求体必须是合法的 JSON",
    });
  }

  const parsed = ExtractTripRequestBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return errorResponse(400, {
      code: "INVALID_REQUEST",
      message: firstIssue?.message ?? "提取请求参数不合法",
      field: firstIssue?.path.join(".") || undefined,
    });
  }

  try {
    await authorizeAndConsumeAiAccess({
      request,
      tripId: tripId.trim(),
    });
    const body = isDatabaseMode()
      ? {
          ...parsed.data,
          knownMembers: (
            await getDatabaseWorkspace(request, tripId.trim())
          ).members.map((member) => ({
            id: member.id,
            name: member.name,
          })),
        }
      : parsed.data;
    const result = await extractTripMaterials({
      tripId: tripId.trim(),
      body,
    });

    if (!result.ok) {
      return errorResponse(result.status, {
        code: result.code,
        message: result.message,
        ...(result.field ? { field: result.field } : {}),
      });
    }

    return NextResponse.json(
      {
        data: result.data,
        meta: {
          requestId: `req_${crypto.randomUUID()}`,
          updatedAt: new Date().toISOString(),
        },
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
