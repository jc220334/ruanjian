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

export type BaiduPlaceSearchInput = z.infer<
  typeof BaiduPlaceSearchInputSchema
>;
export type BaiduGeocodeInput = z.infer<typeof BaiduGeocodeInputSchema>;

export type MapPlace = {
  id: string;
  name: string;
  address: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  telephone: string | null;
  category: string | null;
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
  latitude: number;
  longitude: number;
  precision: number | null;
  confidence: number | null;
  level: string | null;
  metadata: MapQueryMetadata;
};

export class MapProviderError extends Error {
  constructor(
    public readonly code:
      | "MAP_PROVIDER_CONFIG"
      | "MAP_PROVIDER_ERROR"
      | "MAP_INVALID_RESPONSE",
    message: string,
  ) {
    super(message);
    this.name = "MapProviderError";
  }
}

type BaiduMapOptions = {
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
  } catch {
    throw new MapProviderError(
      "MAP_PROVIDER_ERROR",
      "百度地图服务连接失败，请稍后重试",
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
    city: input.city ?? null,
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
