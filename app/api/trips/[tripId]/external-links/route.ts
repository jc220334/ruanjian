import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { authorizeMapAccess } from "@/lib/maps/map-access";
import { handleRouteError } from "@/lib/route-error";
import {
  externalLinkCategories,
  listExternalQueryLinks,
} from "@/lib/services/external-links";

const CategorySchema = z.enum(externalLinkCategories);

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    await authorizeMapAccess({ request, tripId });
    const categoryValue = new URL(request.url).searchParams.get("category");
    if (categoryValue && !CategorySchema.safeParse(categoryValue).success) {
      return apiError(
        400,
        "INVALID_REQUEST",
        "不支持的外部链接分类",
        "category",
      );
    }
    const category = categoryValue
      ? CategorySchema.parse(categoryValue)
      : undefined;

    return apiSuccess({
      tripId,
      links: listExternalQueryLinks(category),
      noTransactionBoundary:
        "链接仅用于官方查询；软件不购票、不支付、不退订。",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
