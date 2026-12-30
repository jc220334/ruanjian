import { z } from "zod";

import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import {
  issuePersonalMcpToken,
  revokePersonalMcpTokens,
} from "@/lib/services/account-recipe-service";

const issueSchema = z.object({
  label: z.string().trim().max(60).optional(),
});

export async function POST(request: Request) {
  let body: unknown = {};
  try {
    const raw = await request.text();
    body = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    body = {};
  }
  const parsed = issueSchema.safeParse(body);
  try {
    return apiSuccess(
      await issuePersonalMcpToken({
        request,
        label: parsed.success ? parsed.data.label : undefined,
      }),
      201,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(request: Request) {
  const tokenId = new URL(request.url).searchParams.get("tokenId") ?? undefined;
  try {
    return apiSuccess(await revokePersonalMcpTokens(request, tokenId));
  } catch (error) {
    return handleRouteError(error);
  }
}
