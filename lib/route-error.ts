import type { NextResponse } from "next/server";

import { apiError } from "@/lib/api-response";
import { MockServiceError } from "@/lib/mock-services/errors";
import type { ApiError } from "@/types/trip";

export function handleRouteError(
  error: unknown,
): NextResponse<ApiError> {
  if (error instanceof MockServiceError) {
    return apiError(
      error.status,
      error.code,
      error.message,
      error.field,
    );
  }

  console.error(error);
  return apiError(500, "INTERNAL_ERROR", "服务暂时不可用");
}
