import { z } from "zod";

const BAIDU_MAP_BASE_URL = "https://api.map.baidu.com";

const BaiduLocationSchema = z.object({
  lat: z.number(),
  lng: z.number(),
});

const BaiduPlaceSchema = z
  .object({
    uid: z.string().min(1),
    name: z.string().min(1),
    location: BaiduLocationSchema,
    address: z.string().optional(),
    province: z.string().optional(),
    city: z.string().optional(),
    area: z.string().optional(),
    telephone: z.string().optional(),
    detail_info: z
      .object({
        tag: z.string().optional(),
        type: z.string().optional(),
        shop_hours: z.union([z.string(), z.number()]).optional(),
        opentime: z.union([z.string(), z.number()]).optional(),
        price: z.union([z.string(), z.number()]).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const BaiduPlaceResponseSchema = z
  .object({
    status: z.number(),
    message: z.string().optional(),
    results: z.array(BaiduPlaceSchema).default([]),
  })
  .passthrough();

const BaiduGeocodeResponseSchema = z
  .object({
    status: z.number(),
    message: z.string().optional(),
    result: z
      .object({
        location: BaiduLocationSchema,
        precise: z.number().optional(),
        confidence: z.number().optional(),
        comprehension: z.number().optional(),
        level: z.string().optional(),
        ad_info: z
          .object({
            adcode: z.string().optional(),
            province: z.string().optional(),
            city: z.string().optional(),
            district: z.string().optional(),
          })
          .passthrough()
          .optional(),
      })
      .optional(),
  })
  .passthrough();

const BaiduReverseGeocodeResponseSchema = z
  .object({
    status: z.number(),
    message: z.string().optional(),
    result: z
      .object({
        formatted_address: z.string().optional(),
        addressComponent: z
          .object({
            country: z.string().optional(),
            province: z.string().optional(),
            city: z.string().optional(),
            district: z.string().optional(),
            town: z.string().optional(),
            adcode: z.string().optional(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const BaiduRouteLocationSchema = z.object({
  lat: z.coerce.number(),
  lng: z.coerce.number(),
});

const OptionalBaiduNumberSchema = z.preprocess(
  (value) => (value === "" || value == null ? undefined : value),
  z.coerce.number().nonnegative().optional(),
);

const OptionalBaiduLinePriceSchema = z.preprocess(
  (value) => (value === "" || value == null ? undefined : value),
  z
    .union([
      z.coerce.number().nonnegative(),
      z.array(
        z
          .object({
            line_price: z.coerce.number().nonnegative(),
          })
          .passthrough(),
      ),
    ])
    .optional(),
);

const BaiduRouteStepSchema = z
  .object({
    distance: z.coerce.number().nonnegative().default(0),
    duration: z.coerce.number().nonnegative().default(0),
    instruction: z.string().optional(),
    path: z.string().optional(),
    start_location: BaiduRouteLocationSchema.optional(),
    end_location: BaiduRouteLocationSchema.optional(),
  })
  .passthrough();

const BaiduRouteSchema = z
  .object({
    route_md5: z.string().optional(),
    distance: z.coerce.number().nonnegative(),
    duration: z.coerce.number().nonnegative(),
    traffic_condition: OptionalBaiduNumberSchema,
    toll: OptionalBaiduNumberSchema,
    price: OptionalBaiduNumberSchema,
    line_price: OptionalBaiduLinePriceSchema,
    steps: z
      .array(
        z.union([
          BaiduRouteStepSchema,
          z.array(BaiduRouteStepSchema),
        ]),
      )
      .default([]),
  })
  .passthrough();

const BaiduRouteResponseSchema = z
  .object({
    status: z.number(),
    message: z.string().optional(),
    result: z
      .object({
        routes: z.array(BaiduRouteSchema).default([]),
      })
      .optional(),
  })
  .passthrough();

export const BaiduPlaceSearchInputSchema = z.object({
  query: z.string().trim().min(1, "请输入地点关键词").max(80),
  region: z.string().trim().min(1, "请输入城市或地区").max(40),
  page: z.coerce.number().int().min(0).max(20).default(0),
  pageSize: z.coerce.number().int().min(1).max(20).default(10),
});

export const BaiduGeocodeInputSchema = z.object({
  address: z.string().trim().min(1, "请输入地址").max(120),
  city: z.string().trim().max(40).optional(),
});

export const BaiduCoordinateInputSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export const BaiduRouteModeSchema = z.enum([
  "driving",
  "walking",
  "riding",
  "transit",
]);

export const BaiduRouteInputSchema = z
  .object({
    mode: BaiduRouteModeSchema,
    origin: BaiduCoordinateInputSchema,
    destination: BaiduCoordinateInputSchema,
    city: z.string().trim().min(1).max(40).optional(),
    originCity: z.string().trim().min(1).max(40).optional(),
    destinationCity: z.string().trim().min(1).max(40).optional(),
  })
  .superRefine((input, ctx) => {
    if (
      input.mode === "transit" &&
      !(input.city || (input.originCity && input.destinationCity))
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["city"],
        message: "公交路线必须提供city，或同时提供originCity和destinationCity",
      });
    }
  });

export type BaiduPlaceSearchInput = z.infer<
  typeof BaiduPlaceSearchInputSchema
>;
export type BaiduGeocodeInput = z.infer<typeof BaiduGeocodeInputSchema>;
export type BaiduRouteInput = z.infer<typeof BaiduRouteInputSchema>;

export type MapPlace = {
  id: string;
  name: string;
  address: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  telephone: string | null;
  category: string | null;
  openingHours: string | null;
  ticketPriceCents: number | null;
  latitude: number;
  longitude: number;
};

export type MapQueryMetadata = {
  provider: "baidu";
  source: "verified_live_api";
  fetchedAt: string;
};

export type MapPlaceSearchResult = {
  places: MapPlace[];
  metadata: MapQueryMetadata;
};

export type MapGeocodeResult = {
  address: string;
  city: string | null;
  districtId: string | null;
  province: string | null;
  district: string | null;
  latitude: number;
  longitude: number;
  precision: number | null;
  confidence: number | null;
  level: string | null;
  metadata: MapQueryMetadata;
};

export type MapReverseGeocodeResult = {
  formattedAddress: string | null;
  districtId: string | null;
  country: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  town: string | null;
  latitude: number;
  longitude: number;
  metadata: MapQueryMetadata;
};

export type MapRouteStep = {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  start: { latitude: number; longitude: number } | null;
  end: { latitude: number; longitude: number } | null;
};

export type MapRouteOption = {
  id: string;
  distanceMeters: number;
  durationSeconds: number;
  durationMinutes: number;
  trafficCondition: number | null;
  tollCents: number;
  fareCents: number;
  summary: string;
  steps: MapRouteStep[];
  polyline: Array<{ latitude: number; longitude: number }>;
};

export type MapRouteSearchResult = {
  mode: BaiduRouteInput["mode"];
  origin: BaiduRouteInput["origin"];
  destination: BaiduRouteInput["destination"];
  routes: MapRouteOption[];
  metadata: MapQueryMetadata;
  stale?: boolean;
};

export class MapProviderError extends Error {
  constructor(
    public readonly code:
      | "MAP_PROVIDER_CONFIG"
      | "MAP_PROVIDER_ERROR"
      | "MAP_PROVIDER_QUOTA_EXHAUSTED"
      | "MAP_PROVIDER_TIMEOUT"
      | "MAP_INVALID_RESPONSE",
    message: string,
  ) {
    super(message);
    this.name = "MapProviderError";
  }
}

function normalizeInstruction(value: string | undefined): string {
  return (value ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeOpeningHours(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  return text ? text.slice(0, 300) : null;
}

function normalizeTicketPriceCents(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0
      ? Math.min(100_000_000, Math.round(value * 100))
      : null;
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  if (/免费|免票/.test(text)) return 0;
  const matched = text.replaceAll(",", "").match(/\d+(?:\.\d+)?/);
  if (!matched) return null;
  const yuan = Number(matched[0]);
  return Number.isFinite(yuan) && yuan >= 0
    ? Math.min(100_000_000, Math.round(yuan * 100))
    : null;
}

function parsePath(
  path: string | undefined,
): Array<{ latitude: number; longitude: number }> {
  if (!path) return [];
  return path
    .split(";")
    .map((pair) => pair.split(","))
    .filter((parts) => parts.length === 2)
    .map(([lng, lat]) => ({
      latitude: Number(lat),
      longitude: Number(lng),
    }))
    .filter(
      (point) =>
        Number.isFinite(point.latitude) &&
        Number.isFinite(point.longitude),
    );
}

export type BaiduMapOptions = {
  apiKey?: string;
  fetchFn?: typeof fetch;
};

function resolveApiKey(override: string | undefined): string {
  const key = (override ?? process.env.MAP_API_KEY ?? "").trim();
  if (!key) {
    throw new MapProviderError(
      "MAP_PROVIDER_CONFIG",
      "百度地图服务端AK未配置",
    );
  }
  return key;
}

async function requestBaiduMap(
  path: string,
  params: Record<string, string>,
  options: BaiduMapOptions,
): Promise<unknown> {
  const apiKey = resolveApiKey(options.apiKey);
  const url = new URL(path, BAIDU_MAP_BASE_URL);
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, value);
  }
  url.searchParams.set("output", "json");
  url.searchParams.set("ak", apiKey);

  let response: Response;
  try {
    response = await (options.fetchFn ?? fetch)(url, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new MapProviderError(
      error instanceof Error && error.name === "TimeoutError"
        ? "MAP_PROVIDER_TIMEOUT"
        : "MAP_PROVIDER_ERROR",
      error instanceof Error && error.name === "TimeoutError"
        ? "百度地图服务请求超时"
        : "百度地图服务连接失败，请稍后重试",
    );
  }

  if (!response.ok) {
    throw new MapProviderError(
      "MAP_PROVIDER_ERROR",
      `百度地图服务返回HTTP ${response.status}`,
    );
  }

  try {
    return await response.json();
  } catch {
    throw new MapProviderError(
      "MAP_INVALID_RESPONSE",
      "百度地图返回了无法解析的数据",
    );
  }
}

export async function searchBaiduPlaces(
  rawInput: BaiduPlaceSearchInput,
  options: BaiduMapOptions = {},
): Promise<MapPlaceSearchResult> {
  const input = BaiduPlaceSearchInputSchema.parse(rawInput);
  const payload = await requestBaiduMap(
    "/place/v2/search",
    {
      query: input.query,
      region: input.region,
      page_num: String(input.page),
      page_size: String(input.pageSize),
      scope: "2",
    },
    options,
  );
  const parsed = BaiduPlaceResponseSchema.safeParse(payload);

  if (!parsed.success) {
    throw new MapProviderError(
      "MAP_INVALID_RESPONSE",
      "百度地图地点搜索结果格式异常",
    );
  }
  if (parsed.data.status !== 0) {
    throw new MapProviderError(
      "MAP_PROVIDER_ERROR",
      parsed.data.message || "百度地图地点搜索失败",
    );
  }

  return {
    places: parsed.data.results.map((place) => ({
      id: place.uid,
      name: place.name,
      address: place.address ?? null,
      province: place.province ?? null,
      city: place.city ?? null,
      district: place.area ?? null,
      telephone: place.telephone ?? null,
      category:
        place.detail_info?.tag ?? place.detail_info?.type ?? null,
      openingHours: normalizeOpeningHours(
        place.detail_info?.shop_hours ?? place.detail_info?.opentime,
      ),
      ticketPriceCents: normalizeTicketPriceCents(
        place.detail_info?.price,
      ),
      latitude: place.location.lat,
      longitude: place.location.lng,
    })),
    metadata: {
      provider: "baidu",
      source: "verified_live_api",
      fetchedAt: new Date().toISOString(),
    },
  };
}

export async function geocodeBaiduAddress(
  rawInput: BaiduGeocodeInput,
  options: BaiduMapOptions = {},
): Promise<MapGeocodeResult> {
  const input = BaiduGeocodeInputSchema.parse(rawInput);
  const payload = await requestBaiduMap(
    "/geocoding/v3/",
    {
      address: input.address,
      ...(input.city ? { city: input.city } : {}),
    },
    options,
  );
  const parsed = BaiduGeocodeResponseSchema.safeParse(payload);

  if (!parsed.success || !parsed.data.result) {
    throw new MapProviderError(
      "MAP_INVALID_RESPONSE",
      "百度地图地址解析结果格式异常",
    );
  }
  if (parsed.data.status !== 0) {
    throw new MapProviderError(
      "MAP_PROVIDER_ERROR",
      parsed.data.message || "百度地图地址解析失败",
    );
  }

  return {
    address: input.address,
    city: parsed.data.result.ad_info?.city ?? input.city ?? null,
    districtId: parsed.data.result.ad_info?.adcode ?? null,
    province: parsed.data.result.ad_info?.province ?? null,
    district: parsed.data.result.ad_info?.district ?? null,
    latitude: parsed.data.result.location.lat,
    longitude: parsed.data.result.location.lng,
    precision: parsed.data.result.precise ?? null,
    confidence: parsed.data.result.confidence ?? null,
    level: parsed.data.result.level ?? null,
    metadata: {
      provider: "baidu",
      source: "verified_live_api",
      fetchedAt: new Date().toISOString(),
    },
  };
}

export const BaiduReverseGeocodeInputSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export type BaiduReverseGeocodeInput = z.infer<
  typeof BaiduReverseGeocodeInputSchema
>;

export async function reverseGeocodeBaiduLocation(
  rawInput: BaiduReverseGeocodeInput,
  options: BaiduMapOptions = {},
): Promise<MapReverseGeocodeResult> {
  const input = BaiduReverseGeocodeInputSchema.parse(rawInput);
  const payload = await requestBaiduMap(
    "/reverse_geocoding/v3/",
    {
      location: `${input.latitude},${input.longitude}`,
    },
    options,
  );
  const parsed = BaiduReverseGeocodeResponseSchema.safeParse(payload);

  if (!parsed.success || !parsed.data.result) {
    throw new MapProviderError(
      "MAP_INVALID_RESPONSE",
      "百度地图逆地理编码结果格式异常",
    );
  }
  if (parsed.data.status !== 0) {
    throw new MapProviderError(
      "MAP_PROVIDER_ERROR",
      parsed.data.message || "百度地图逆地理编码失败",
    );
  }

  const components = parsed.data.result.addressComponent;
  return {
    formattedAddress: parsed.data.result.formatted_address ?? null,
    districtId: components?.adcode?.trim() || null,
    country: components?.country ?? null,
    province: components?.province ?? null,
    city: components?.city ?? null,
    district: components?.district ?? null,
    town: components?.town ?? null,
    latitude: input.latitude,
    longitude: input.longitude,
    metadata: {
      provider: "baidu",
      source: "verified_live_api",
      fetchedAt: new Date().toISOString(),
    },
  };
}

export async function searchBaiduRoutes(
  rawInput: BaiduRouteInput,
  options: BaiduMapOptions = {},
): Promise<MapRouteSearchResult> {
  const input = BaiduRouteInputSchema.parse(rawInput);
  const params: Record<string, string> = {
    origin: `${input.origin.latitude},${input.origin.longitude}`,
    destination: `${input.destination.latitude},${input.destination.longitude}`,
  };

  if (input.mode === "transit") {
    const originCity = input.originCity ?? input.city!;
    const destinationCity = input.destinationCity ?? input.city!;
    params.city1 = originCity;
    params.city2 = destinationCity;
  }

  const payload = await requestBaiduMap(
    `/directionlite/v1/${input.mode}`,
    params,
    options,
  );
  const parsed = BaiduRouteResponseSchema.safeParse(payload);

  if (!parsed.success) {
    throw new MapProviderError(
      "MAP_INVALID_RESPONSE",
      "百度地图路线结果格式异常",
    );
  }
  if (parsed.data.status === 4) {
    throw new MapProviderError(
      "MAP_PROVIDER_QUOTA_EXHAUSTED",
      parsed.data.message || "百度地图接口额度不足",
    );
  }
  if (parsed.data.status !== 0) {
    throw new MapProviderError(
      "MAP_PROVIDER_ERROR",
      parsed.data.message || "百度地图路线查询失败",
    );
  }

  const routes = (parsed.data.result?.routes ?? []).map((route, index) => {
    const flatSteps = route.steps.flatMap((step) =>
      Array.isArray(step) ? step : [step],
    );
    const steps: MapRouteStep[] = flatSteps.map((step) => ({
      instruction:
        normalizeInstruction(step.instruction) || "按路线继续行进",
      distanceMeters: step.distance,
      durationSeconds: step.duration,
      start: step.start_location
        ? {
            latitude: step.start_location.lat,
            longitude: step.start_location.lng,
          }
        : null,
      end: step.end_location
        ? {
            latitude: step.end_location.lat,
            longitude: step.end_location.lng,
          }
        : null,
    }));
    const polyline = flatSteps.flatMap((step) => parsePath(step.path));
    const linePrice = Array.isArray(route.line_price)
      ? route.line_price.reduce(
          (sum, item) => sum + item.line_price,
          0,
        )
      : route.line_price;
    return {
      id: route.route_md5 ?? `baidu-${input.mode}-${index + 1}`,
      distanceMeters: route.distance,
      durationSeconds: route.duration,
      durationMinutes: Math.max(1, Math.ceil(route.duration / 60)),
      trafficCondition: route.traffic_condition ?? null,
      tollCents: route.toll == null ? 0 : Math.round(route.toll * 100),
      fareCents:
        route.price == null
          ? linePrice == null
            ? 0
            : Math.round(linePrice * 100)
          : Math.round(route.price * 100),
      summary: steps.map((step) => step.instruction).slice(0, 3).join("；"),
      steps,
      polyline,
    } satisfies MapRouteOption;
  });

  return {
    mode: input.mode,
    origin: input.origin,
    destination: input.destination,
    routes,
    metadata: {
      provider: "baidu",
      source: "verified_live_api",
      fetchedAt: new Date().toISOString(),
    },
  };
}
