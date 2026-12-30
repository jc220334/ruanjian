import type { NextResponse } from "next/server";

import { apiError } from "@/lib/api-response";
import { logger } from "@/lib/infra/logger";
import { captureException } from "@/lib/infra/telemetry";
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

  logger.error({ err: error }, "Unhandled API route error");
  captureException(error, { source: "api_route" });
  return apiError(500, "INTERNAL_ERROR", "服务暂时不可用");
}
