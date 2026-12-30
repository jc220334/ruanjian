import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { authorizeMapAccess } from "@/lib/maps/map-access";
import { handleRouteError } from "@/lib/route-error";
import {
  externalLinkCategories,
  listExternalQueryLinks,
  type ExternalQueryLinkContext,
} from "@/lib/services/external-links";

const CategorySchema = z.enum(externalLinkCategories);

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    await authorizeMapAccess({ request, tripId });
    const searchParams = new URL(request.url).searchParams;
    const categoryValue = searchParams.get("category");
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

    let linkContext: ExternalQueryLinkContext | undefined;
    const qOrigin = searchParams.get("origin")?.trim() || undefined;
    const qDestination = searchParams.get("destination")?.trim() || undefined;
    const qDate = searchParams.get("date")?.trim() || undefined;
    const qAttraction = searchParams.get("attraction")?.trim() || undefined;

    if (qOrigin || qDestination || qDate || qAttraction) {
      linkContext = {
        origin: qOrigin,
        destination: qDestination,
        departDate: qDate,
        attractionName: qAttraction,
      };
    } else if (isDatabaseMode()) {
      const trip = await prisma.trip.findUnique({
        where: { id: tripId },
        select: {
          origin: true,
          destination: true,
          destinationPreference: true,
          startAt: true,
        },
      });
      if (trip) {
        linkContext = {
          origin: trip.origin,
          destination: trip.destination ?? trip.destinationPreference ?? undefined,
          departDate: trip.startAt.toISOString().slice(0, 10),
        };
      }
    }

    return apiSuccess({
      tripId,
      links: listExternalQueryLinks(category, linkContext),
      noTransactionBoundary:
        "链接仅用于官方查询；软件不购票、不支付、不退订。",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
