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

const BaiduTransitVehicleDetailSchema = z
  .object({
    name: z.string().optional(),
    type: z.coerce.number().optional(),
    stop_num: z.coerce.number().int().nonnegative().optional(),
    on_station: z.string().optional(),
    off_station: z.string().optional(),
  })
  .passthrough();

const BaiduVehicleInfoSchema = z
  .object({
    type: z.coerce.number().optional(),
    detail: z
      .union([
        BaiduTransitVehicleDetailSchema,
        z.array(BaiduTransitVehicleDetailSchema),
      ])
      .optional(),
  })
  .passthrough();

const BaiduRouteStepSchema = z
  .object({
    distance: z.coerce.number().nonnegative().default(0),
    duration: z.coerce.number().nonnegative().default(0),
    instruction: z.string().optional(),
    path: z.string().optional(),
    start_location: BaiduRouteLocationSchema.optional(),
    end_location: BaiduRouteLocationSchema.optional(),
    vehicle_info: BaiduVehicleInfoSchema.optional(),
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

const BaiduTaxiDetailSchema = z
  .object({
    desc: z.string().optional(),
    km_price: z.coerce.number().nonnegative().optional(),
    start_price: z.coerce.number().nonnegative().optional(),
    total_price: z.coerce.number().nonnegative().optional(),
    distance: z.coerce.number().nonnegative().optional(),
    duration: z.coerce.number().nonnegative().optional(),
    remark: z.string().optional(),
  })
  .passthrough();

const BaiduTaxiSchema = z
  .object({
    detail: z
      .union([
        BaiduTaxiDetailSchema,
        z.array(z.union([BaiduTaxiDetailSchema, z.string()])),
      ])
      .optional(),
    total: z.coerce.number().int().nonnegative().optional(),
    distance: z.coerce.number().nonnegative().optional(),
    duration: z.coerce.number().nonnegative().optional(),
    remark: z.string().optional(),
  })
  .passthrough();

const BaiduRouteResponseSchema = z
  .object({
    status: z.number(),
    message: z.string().optional(),
    result: z
      .object({
        routes: z.array(BaiduRouteSchema).default([]),
        taxi: BaiduTaxiSchema.optional(),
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

export const BaiduStaticRouteInputSchema = z.object({
  points: z
    .array(
      z.object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      }),
    )
    .min(2)
    .max(2_000),
  width: z.coerce.number().int().min(320).max(1_280).default(720),
  height: z.coerce.number().int().min(180).max(720).default(380),
  withPath: z.boolean().default(true),
});

export type BaiduPlaceSearchInput = z.infer<
  typeof BaiduPlaceSearchInputSchema
>;
export type BaiduGeocodeInput = z.infer<typeof BaiduGeocodeInputSchema>;
export type BaiduRouteInput = z.infer<typeof BaiduRouteInputSchema>;
export type BaiduStaticRouteInput = z.infer<
  typeof BaiduStaticRouteInputSchema
>;

export type BaiduStaticRouteImage = {
  bytes: ArrayBuffer;
  contentType: string;
};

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
  transit: MapTransitSegment | null;
};

export type MapTransitSegment = {
  kind: "walking" | "bus" | "subway" | "rail" | "other";
  label: string;
  lineName: string | null;
  fromName: string | null;
  toName: string | null;
  stopCount: number | null;
  instruction: string;
  distanceMeters: number;
  durationMinutes: number;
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
  transitSegments?: MapTransitSegment[];
  transferCount?: number;
};

export type MapTaxiEstimate = {
  totalPriceCents: number;
  minPriceCents: number;
  maxPriceCents: number;
  durationMinutes: number;
  distanceMeters: number;
  description: string | null;
  remark: string | null;
};

export type MapRouteSearchResult = {
  mode: BaiduRouteInput["mode"];
  origin: BaiduRouteInput["origin"];
  destination: BaiduRouteInput["destination"];
  routes: MapRouteOption[];
  metadata: MapQueryMetadata;
  taxiEstimate?: MapTaxiEstimate;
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

function transitVehicleDetail(
  step: z.infer<typeof BaiduRouteStepSchema>,
): z.infer<typeof BaiduTransitVehicleDetailSchema> | null {
  const detail = step.vehicle_info?.detail;
  if (!detail) return null;
  if (Array.isArray(detail)) return detail[0] ?? null;
  return detail;
}

function inferTransitSegment(
  step: z.infer<typeof BaiduRouteStepSchema>,
  instruction: string,
): MapTransitSegment | null {
  if (!instruction) return null;
  const detail = transitVehicleDetail(step);
  const vehicleType = step.vehicle_info?.type;
  const detailType = detail?.type;
  const lineMatch = instruction.match(
    /(?:乘|换乘)\s*((?:地铁|轻轨)\s*[0-9一二三四五六七八九十百]+号线|[A-Za-z0-9\u4e00-\u9fa5]+路)/,
  );
  const lineName = detail?.name ?? lineMatch?.[1] ?? null;
  const rawFrom = detail?.on_station?.trim() || null;
  const rawTo = detail?.off_station?.trim() || null;
  const fromFallback =
    instruction.match(/^(.+?)乘/)?.[1]?.trim() ||
    instruction.match(/从(.+?站)(?:出发|开始)/)?.[1]?.trim() ||
    null;
  const toFallback =
    instruction.match(/经过\d+站到([^；;，,]+?站)/)?.[1]?.trim() ||
    instruction.match(/到([^；;，,]+?站)$/)?.[1]?.trim() ||
    null;
  const stopCount =
    detail?.stop_num ??
    (instruction.match(/经过(\d+)站/)?.[1]
      ? Number(instruction.match(/经过(\d+)站/)![1])
      : null);

  let kind: MapTransitSegment["kind"] = "other";
  if (/^步行|步行\d/.test(instruction)) {
    kind = "walking";
  } else if (
    detailType === 1 ||
    /地铁|轻轨|轨道交通|号线/.test(instruction)
  ) {
    kind = "subway";
  } else if (
    vehicleType === 3 ||
    detailType !== undefined ||
    /乘\d+路|公交|巴士|BRT/i.test(instruction)
  ) {
    kind = "bus";
  } else if (
    vehicleType === 1 ||
    /[GDCZTK]\d+|动车|高铁|火车|列车/.test(instruction)
  ) {
    kind = "rail";
  }

  const label =
    kind === "walking"
      ? "步行"
      : kind === "subway"
        ? lineName?.includes("地铁") || lineName?.includes("轻轨")
          ? lineName
          : lineName?.includes("号线")
            ? `地铁${lineName}`
            : lineName ?? "地铁"
        : kind === "bus"
          ? lineName
            ? lineName.includes("公交") || lineName.endsWith("线")
              ? lineName
              : `${lineName}公交`
            : "公交"
          : kind === "rail"
            ? lineName ?? "铁路"
            : lineName ?? "公共交通";

  return {
    kind,
    label,
    lineName,
    fromName: rawFrom ?? fromFallback,
    toName: rawTo ?? toFallback,
    stopCount: Number.isFinite(stopCount) ? stopCount : null,
    instruction,
    distanceMeters: step.distance,
    durationMinutes: Math.max(1, Math.ceil(step.duration / 60)),
  };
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

function sampleRoutePoints(
  points: BaiduStaticRouteInput["points"],
  maxPoints = 160,
): BaiduStaticRouteInput["points"] {
  if (points.length <= maxPoints) return points;
  const step = Math.ceil(points.length / maxPoints);
  const sampled = points.filter((_, index) => index % step === 0);
  const last = points.at(-1);
  if (last && sampled.at(-1) !== last) sampled.push(last);
  return sampled;
}

export async function fetchBaiduStaticRouteImage(
  rawInput: z.input<typeof BaiduStaticRouteInputSchema>,
  options: BaiduMapOptions = {},
): Promise<BaiduStaticRouteImage> {
  const input = BaiduStaticRouteInputSchema.parse(rawInput);
  const points = sampleRoutePoints(input.points);
  const latitudes = points.map((point) => point.latitude);
  const longitudes = points.map((point) => point.longitude);
  const minLatitude = Math.min(...latitudes);
  const maxLatitude = Math.max(...latitudes);
  const minLongitude = Math.min(...longitudes);
  const maxLongitude = Math.max(...longitudes);
  const centerLongitude = (minLongitude + maxLongitude) / 2;
  const centerLatitude = (minLatitude + maxLatitude) / 2;
  const span = Math.max(
    0.01,
    maxLongitude - minLongitude,
    maxLatitude - minLatitude,
  );
  const zoom = Math.max(
    5,
    Math.min(
      17,
      Math.floor(Math.log2((input.width * 1.25) / span)),
    ),
  );
  const path = points
    .map(
      (point) =>
        `${point.longitude.toFixed(6)},${point.latitude.toFixed(6)}`,
    )
    .join(";");
  const apiKey = resolveApiKey(options.apiKey);
  const query = [
    `center=${centerLongitude},${centerLatitude}`,
    `zoom=${zoom}`,
    `width=${input.width}`,
    `height=${input.height}`,
    ...(input.withPath
      ? [`paths=${path}`, "pathStyles=0x0f766e,7,1"]
      : []),
    "scale=1",
    `ak=${encodeURIComponent(apiKey)}`,
  ].join("&");
  const url = `${BAIDU_MAP_BASE_URL}/staticimage/v2?${query}`;

  let response: Response;
  try {
    response = await (options.fetchFn ?? fetch)(url, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new MapProviderError(
      error instanceof Error && error.name === "TimeoutError"
        ? "MAP_PROVIDER_TIMEOUT"
        : "MAP_PROVIDER_ERROR",
      error instanceof Error && error.name === "TimeoutError"
        ? "百度地图静态路线图请求超时"
        : "百度地图静态路线图连接失败",
    );
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!response.ok || !contentType.startsWith("image/")) {
    let providerMessage = "";
    try {
      const payload = (await response.json()) as {
        message?: string;
        msg?: string;
      };
      providerMessage = payload.message ?? payload.msg ?? "";
    } catch {
      // Non-JSON provider failures use the stable fallback message.
    }
    throw new MapProviderError(
      response.status === 403
        ? "MAP_PROVIDER_CONFIG"
        : "MAP_PROVIDER_ERROR",
      providerMessage ||
        "百度地图静态路线图暂不可用，请确认AK已开通静态图服务",
    );
  }

  return {
    bytes: await response.arrayBuffer(),
    contentType,
  };
}

function parseTaxiEstimate(
  taxi: z.infer<typeof BaiduTaxiSchema> | undefined,
): MapTaxiEstimate | undefined {
  if (!taxi?.detail) return undefined;
  const details = Array.isArray(taxi.detail)
    ? taxi.detail.filter(
        (
          item,
        ): item is z.infer<typeof BaiduTaxiDetailSchema> =>
          typeof item === "object",
      )
    : [taxi.detail];
  if (details.length === 0) return undefined;
  const prices = details
    .map((item) => item.total_price)
    .filter((item): item is number => item != null)
    .map((item) => Math.round(item * 100));
  const duration = Math.max(
    taxi.duration ?? 0,
    ...details.map((item) => item.duration ?? 0),
  );
  const distance = Math.max(
    taxi.distance ?? 0,
    ...details.map((item) => item.distance ?? 0),
  );
  const durationMinutes =
    duration > 120 ? Math.ceil(duration / 60) : Math.round(duration);
  const descriptions = details
    .map((item) => item.desc?.trim())
    .filter((item): item is string => Boolean(item));
  const minPriceCents =
    prices.length > 0 ? Math.min(...prices) : 0;
  const maxPriceCents =
    prices.length > 1
      ? Math.max(...prices)
      : prices.length === 1
        ? Math.round(minPriceCents * 1.1)
        : 0;
  const lowerRangeCents =
    prices.length === 1
      ? Math.round(minPriceCents * 0.9)
      : minPriceCents;
  return {
    totalPriceCents:
      prices.length > 0
        ? Math.round((lowerRangeCents + maxPriceCents) / 2)
        : 0,
    minPriceCents: lowerRangeCents,
    maxPriceCents,
    durationMinutes: Math.max(1, durationMinutes || 1),
    distanceMeters: Math.round(distance),
    description: descriptions.length ? descriptions.join("；") : null,
    remark:
      [
        taxi.remark?.trim(),
        ...details.map((item) => item.remark?.trim()),
      ]
        .filter((item): item is string => Boolean(item))
        .join("；") || null,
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
    params.tactics_incity = "5";
    params.page_size = "10";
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
    const steps: MapRouteStep[] = flatSteps.map((step) => {
      const instruction =
        normalizeInstruction(step.instruction) || "按路线继续行进";
      return {
        instruction,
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
        transit:
          input.mode === "transit"
            ? inferTransitSegment(step, instruction)
            : null,
      };
    });
    const transitSegments = steps.flatMap((step) =>
      step.transit ? [step.transit] : [],
    );
    const transferCount = Math.max(
      0,
      transitSegments.filter((segment) => segment.kind !== "walking").length -
        1,
    );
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
      summary:
        input.mode === "transit"
          ? transitSegments.map((segment) => segment.instruction).join("；")
          : steps
              .map((step) => step.instruction)
              .slice(0, 3)
              .join("；"),
      steps,
      polyline,
      transitSegments,
      transferCount,
    } satisfies MapRouteOption;
  });

  return {
    mode: input.mode,
    origin: input.origin,
    destination: input.destination,
    routes,
    ...(input.mode === "transit"
      ? { taxiEstimate: parseTaxiEstimate(parsed.data.result?.taxi) }
      : {}),
    metadata: {
      provider: "baidu",
      source: "verified_live_api",
      fetchedAt: new Date().toISOString(),
    },
  };
}
