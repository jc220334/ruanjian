import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { resolveAuthenticatedUser } from "@/lib/auth/account-service";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  createPresignedUploadUrl,
  isStorageConfigured,
  MAX_UPLOAD_BYTES,
} from "@/lib/infra/storage";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

const presignSchema = z.object({
  purpose: z.enum([
    "extract_image",
    "receipt",
    "transport_evidence",
    "place_photo",
    "avatar",
  ]),
  mimeType: z.enum(ALLOWED_UPLOAD_MIME_TYPES),
  byteSize: z.number().int().positive().max(MAX_UPLOAD_BYTES).optional(),
  tripId: z.string().trim().min(1).optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = presignSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "上传参数不合法",
    );
  }

  if (!isStorageConfigured()) {
    return apiError(
      503,
      "INTERNAL_ERROR",
      "对象存储未配置，暂时无法生成预签名上传链接",
    );
  }

  try {
    const authUser = await resolveAuthenticatedUser(request);
    let uploadedByMemberId: string | undefined;

    if (parsed.data.tripId) {
      const memberCtx = await getActiveMemberContext(request, parsed.data.tripId);
      uploadedByMemberId = memberCtx.member.id;
    } else if (!authUser) {
      return apiError(401, "SESSION_INVALID", "请先登录或加入旅行后再上传文件");
    }

    const presigned = await createPresignedUploadUrl({
      purpose: parsed.data.purpose,
      mimeType: parsed.data.mimeType,
      byteSize: parsed.data.byteSize,
      tripId: parsed.data.tripId,
      uploadedByMemberId,
      uploadedByUserId: authUser?.id,
    });

    return apiSuccess(presigned, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
