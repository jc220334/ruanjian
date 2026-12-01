import { NextResponse } from "next/server";

import {
  ExtractTripRequestBodySchema,
  extractTripMaterials,
  type ExtractTripResponseData,
} from "../../../../../lib/ai/vision-service";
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

  const result = await extractTripMaterials({
    tripId: tripId.trim(),
    body: parsed.data,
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
}
