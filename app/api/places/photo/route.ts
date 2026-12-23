import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { resolvePlacePhoto } from "@/lib/services/place-photo-service";

const querySchema = z.object({
  name: z.string().trim().min(1).max(80),
  city: z.string().trim().max(40).optional(),
  location: z.string().trim().max(120).optional(),
  lat: z
    .string()
    .optional()
    .transform((v) => (v !== undefined && v !== "" ? Number(v) : undefined))
    .refine(
      (v) => v === undefined || (Number.isFinite(v) && Math.abs(v) <= 90),
      "lat 不合法",
    ),
  lng: z
    .string()
    .optional()
    .transform((v) => (v !== undefined && v !== "" ? Number(v) : undefined))
    .refine(
      (v) => v === undefined || (Number.isFinite(v) && Math.abs(v) <= 180),
      "lng 不合法",
    ),
});

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    name: url.searchParams.get("name") ?? "",
    city: url.searchParams.get("city") ?? undefined,
    location: url.searchParams.get("location") ?? undefined,
    lat: url.searchParams.get("lat") ?? undefined,
    lng: url.searchParams.get("lng") ?? undefined,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "地点图片参数不合法",
      issue?.path.join("."),
    );
  }

  const result = await resolvePlacePhoto({
    name: parsed.data.name,
    city: parsed.data.city,
    location: parsed.data.location,
    lat: parsed.data.lat,
    lng: parsed.data.lng,
  });

  const response = apiSuccess(result);
  response.headers.set("Cache-Control", "public, max-age=3600");
  return response;
}
