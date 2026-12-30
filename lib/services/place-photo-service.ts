import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { matchLocalPlacePhoto, splitScheduleTitle } from "@/lib/place-photos";

export type PlacePhotoResult = {
  status: "found" | "none";
  url: string | null;
  source: "local_curated" | "wikimedia" | "amap" | "none";
  sourceLabel: string;
  attribution?: string | null;
  license?: string | null;
  cached: boolean;
};

type CacheEntry = {
  value: PlacePhotoResult;
  expiresAtMs: number;
};

const FOUND_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const FOUND_STALE_TTL_MS = 60 * 24 * 60 * 60 * 1000;
const MISS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 3800;

const globalPhotoCache = globalThis as typeof globalThis & {
  __weekendPlacePhotoCache?: Map<string, CacheEntry>;
  __weekendPlacePhotoInFlight?: Map<string, Promise<PlacePhotoResult>>;
};

function getMemoryCache(): Map<string, CacheEntry> {
  if (!globalPhotoCache.__weekendPlacePhotoCache) {
    globalPhotoCache.__weekendPlacePhotoCache = new Map();
  }
  return globalPhotoCache.__weekendPlacePhotoCache;
}

function getInFlight(): Map<string, Promise<PlacePhotoResult>> {
  if (!globalPhotoCache.__weekendPlacePhotoInFlight) {
    globalPhotoCache.__weekendPlacePhotoInFlight = new Map();
  }
  return globalPhotoCache.__weekendPlacePhotoInFlight;
}

export function resetPlacePhotoCacheForTests(): void {
  globalPhotoCache.__weekendPlacePhotoCache = new Map();
  globalPhotoCache.__weekendPlacePhotoInFlight = new Map();
}

function normalizeCacheKey(city: string, cleanName: string): string {
  const norm = (v: string) =>
    v.trim().toLocaleLowerCase("zh-CN").replace(/\s+/g, " ");
  return `place-photo:v1:${norm(city)}:${norm(cleanName)}`;
}

function stripGenericSuffix(text: string): string {
  return text
    .trim()
    .replace(
      /(国家湿地公园|国家森林公园|风景名胜区|风景区|旅游区|度假区|景区|公园|旧址|遗址)$/,
      "",
    )
    .trim();
}

function isCleanPhotoUrl(rawUrl: string): boolean {
  if (!rawUrl || !rawUrl.startsWith("https://upload.wikimedia.org/")) {
    return false;
  }
  const lower = rawUrl.toLowerCase();
  if (lower.endsWith(".svg") || lower.includes(".svg/")) return false;
  if (
    /(map|logo|flag|coat_of_arms|icon|locator|blank|diagram|chart|emblem|seal|stamp)/.test(
      lower,
    )
  ) {
    return false;
  }
  return true;
}

function stripHtml(text: string | undefined): string | null {
  if (!text) return null;
  const cleaned = text.replace(/<[^>]+>/g, "").trim();
  return cleaned || null;
}

type WikiPage = {
  pageid?: number;
  title?: string;
  index?: number;
  thumbnail?: { source?: string; width?: number; height?: number };
  imageinfo?: Array<{
    url?: string;
    thumburl?: string;
    mime?: string;
    extmetadata?: {
      Artist?: { value?: string };
      LicenseShortName?: { value?: string };
    };
  }>;
};

type WikiQueryResponse = {
  query?: {
    pages?: Record<string, WikiPage>;
  };
};

async function fetchJsonWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
): Promise<WikiQueryResponse | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      headers: {
        "User-Agent": "WeekendTripAssistant/0.1 (place-photo-lookup)",
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return (await response.json()) as WikiQueryResponse;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchWikimediaPlacePhoto(params: {
  name: string;
  city?: string;
  lat?: number;
  lng?: number;
  fetchImpl?: typeof fetch;
}): Promise<PlacePhotoResult> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const cleanName = splitScheduleTitle(params.name).displayName;
  const coreName = stripGenericSuffix(cleanName);
  const city = params.city?.trim() ?? "";
  const searchQuery = city && !cleanName.includes(city) ? `${city} ${cleanName}` : cleanName;

  // Step A: 中文维基百科词条精确匹配
  const wikiUrl =
    "https://zh.wikipedia.org/w/api.php?" +
    new URLSearchParams({
      action: "query",
      generator: "search",
      gsrsearch: searchQuery,
      gsrlimit: "5",
      prop: "pageimages",
      piprop: "thumbnail",
      pithumbsize: "480",
      pilicense: "any",
      format: "json",
      origin: "*",
    }).toString();

  const wikiData = await fetchJsonWithTimeout(wikiUrl, fetchImpl);
  const wikiPages = Object.values(wikiData?.query?.pages ?? {}).sort(
    (a, b) => (a.index ?? 999) - (b.index ?? 999),
  );

  for (const page of wikiPages) {
    const title = page.title?.trim() ?? "";
    const thumbUrl = page.thumbnail?.source ?? "";
    if (!title || !isCleanPhotoUrl(thumbUrl)) continue;
    const coreTitle = stripGenericSuffix(title);
    const matched =
      title.includes(cleanName) ||
      cleanName.includes(title) ||
      (coreName.length >= 2 &&
        (coreTitle.includes(coreName) ||
          (coreTitle.length >= 2 && coreName.includes(coreTitle))));
    if (!matched) continue;
    return {
      status: "found",
      url: thumbUrl,
      source: "wikimedia",
      sourceLabel: "Wikimedia 实景",
      attribution: `Wikipedia: ${title}`,
      license: "CC / Wikipedia",
      cached: false,
    };
  }

  // Step B: 若提供了合法经纬度，查 Wikimedia Commons 500m 地理邻近实景
  if (
    typeof params.lat === "number" &&
    typeof params.lng === "number" &&
    Number.isFinite(params.lat) &&
    Number.isFinite(params.lng) &&
    Math.abs(params.lat) <= 90 &&
    Math.abs(params.lng) <= 180
  ) {
    const commonsUrl =
      "https://commons.wikimedia.org/w/api.php?" +
      new URLSearchParams({
        action: "query",
        generator: "geosearch",
        ggscoord: `${params.lat}|${params.lng}`,
        ggsradius: "500",
        ggsnamespace: "6",
        ggslimit: "6",
        prop: "imageinfo",
        iiprop: "url|extmetadata|mime",
        iiurlwidth: "480",
        format: "json",
        origin: "*",
      }).toString();

    const commonsData = await fetchJsonWithTimeout(commonsUrl, fetchImpl);
    const commonsPages = Object.values(commonsData?.query?.pages ?? {}).sort(
      (a, b) => (a.index ?? 999) - (b.index ?? 999),
    );
    for (const page of commonsPages) {
      const info = page.imageinfo?.[0];
      if (!info) continue;
      const mime = (info.mime ?? "").toLowerCase();
      if (
        mime !== "image/jpeg" &&
        mime !== "image/webp" &&
        mime !== "image/png"
      ) {
        continue;
      }
      const imgUrl = info.thumburl || info.url || "";
      if (!isCleanPhotoUrl(imgUrl)) continue;
      return {
        status: "found",
        url: imgUrl,
        source: "wikimedia",
        sourceLabel: "Wikimedia 实景",
        attribution: stripHtml(info.extmetadata?.Artist?.value) ?? page.title ?? null,
        license: stripHtml(info.extmetadata?.LicenseShortName?.value) ?? "CC",
        cached: false,
      };
    }
  }

  return {
    status: "none",
    url: null,
    source: "none",
    sourceLabel: "暂无实景图",
    cached: false,
  };
}

async function readDbCache(key: string): Promise<PlacePhotoResult | null> {
  if (!isDatabaseMode()) return null;
  try {
    const row = await prisma.mapCacheEntry.findUnique({ where: { key } });
    if (!row || row.expiresAt.getTime() <= Date.now()) return null;
    const parsed = JSON.parse(row.valueJson) as PlacePhotoResult;
    return { ...parsed, cached: true };
  } catch {
    return null;
  }
}

async function writeDbCache(key: string, value: PlacePhotoResult): Promise<void> {
  if (!isDatabaseMode()) return;
  const now = Date.now();
  const ttlMs = value.status === "found" ? FOUND_CACHE_TTL_MS : MISS_CACHE_TTL_MS;
  const staleMs = value.status === "found" ? FOUND_STALE_TTL_MS : MISS_CACHE_TTL_MS;
  try {
    await prisma.mapCacheEntry.upsert({
      where: { key },
      create: {
        key,
        kind: "place_photo",
        valueJson: JSON.stringify(value),
        fetchedAt: new Date(now),
        expiresAt: new Date(now + ttlMs),
        staleUntil: new Date(now + staleMs),
      },
      update: {
        valueJson: JSON.stringify(value),
        fetchedAt: new Date(now),
        expiresAt: new Date(now + ttlMs),
        staleUntil: new Date(now + staleMs),
      },
    });
  } catch {
    // 缓存写入失败不影响主流程
  }
}

function isCleanAmapPhotoUrl(rawUrl: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  let normalized = rawUrl.trim();
  if (normalized.startsWith("http://store.is.autonavi.com/")) {
    normalized = `https://${normalized.slice("http://".length)}`;
  } else if (normalized.startsWith("http://aos-cdn-image.amap.com/")) {
    normalized = `https://${normalized.slice("http://".length)}`;
  }
  if (!normalized.startsWith("https://")) {
    return null;
  }
  const lower = normalized.toLowerCase();
  if (lower.endsWith(".svg") || lower.includes(".svg/")) return null;
  if (
    /(map|logo|flag|coat_of_arms|icon|locator|blank|diagram|chart|emblem|seal|stamp)/.test(
      lower,
    )
  ) {
    return null;
  }
  return normalized;
}

type AmapPhotoItem = {
  title?: string;
  url?: string;
};

type AmapPoiItem = {
  id?: string;
  name?: string;
  cityname?: string;
  photos?: AmapPhotoItem[];
};

type AmapPlaceSearchResponse = {
  status?: string;
  info?: string;
  pois?: AmapPoiItem[];
};

export async function fetchAmapPlacePhoto(params: {
  name: string;
  city?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<PlacePhotoResult | null> {
  const apiKey = (params.apiKey ?? process.env.AMAP_API_KEY ?? "").trim();
  if (!apiKey) return null;

  const cleanName = splitScheduleTitle(params.name).displayName;
  if (!cleanName) return null;
  const coreName = stripGenericSuffix(cleanName);
  const city = params.city?.trim() ?? "";

  const searchParams = new URLSearchParams({
    keywords: cleanName,
    page_size: "5",
    show_fields: "photos",
    key: apiKey,
  });
  if (city) {
    searchParams.set("region", city);
    searchParams.set("city_limit", "true");
  }

  const url = `https://restapi.amap.com/v5/place/text?${searchParams.toString()}`;
  const fetchImpl = params.fetchImpl ?? fetch;

  let data: AmapPlaceSearchResponse;
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    data = (await response.json()) as AmapPlaceSearchResponse;
  } catch {
    return null;
  }

  if (data.status !== "1" || !Array.isArray(data.pois) || data.pois.length === 0) {
    return null;
  }

  const pickPhotoFromPoi = (poi: AmapPoiItem): string | null => {
    if (!Array.isArray(poi.photos)) return null;
    for (const photo of poi.photos) {
      const cleaned = photo.url ? isCleanAmapPhotoUrl(photo.url) : null;
      if (cleaned) return cleaned;
    }
    return null;
  };

  let matchedPoi: AmapPoiItem | null = null;
  let matchedUrl: string | null = null;

  // Prefer exact/core-name match
  for (const poi of data.pois) {
    const title = poi.name?.trim() ?? "";
    if (!title) continue;
    const photoUrl = pickPhotoFromPoi(poi);
    if (!photoUrl) continue;
    const coreTitle = stripGenericSuffix(title);
    const isMatch =
      title.includes(cleanName) ||
      cleanName.includes(title) ||
      (coreName.length >= 2 &&
        (coreTitle.includes(coreName) ||
          (coreTitle.length >= 2 && coreName.includes(coreTitle))));
    if (isMatch) {
      matchedPoi = poi;
      matchedUrl = photoUrl;
      break;
    }
  }

  // Fallback to first valid photo in the requested city
  if (!matchedUrl && city) {
    for (const poi of data.pois) {
      const photoUrl = pickPhotoFromPoi(poi);
      if (photoUrl) {
        matchedPoi = poi;
        matchedUrl = photoUrl;
        break;
      }
    }
  }

  if (!matchedPoi || !matchedUrl) {
    return null;
  }

  return {
    status: "found",
    url: matchedUrl,
    source: "amap",
    sourceLabel: "高德实景",
    attribution: matchedPoi.name ? `高德地图 · ${matchedPoi.name}` : "高德地图",
    license: "AMap POI",
    cached: false,
  };
}

/**
 * 统一景点实景图解析（四级漏斗）：
 * L1: 本地内置图库精确匹配（零延迟）
 * L2: 内存缓存 + Prisma MapCacheEntry 持久化缓存（30 天有效 / 未命中 24 小时负缓存）
 * L3: 联网 Provider 链
 *     - 优先：高德 POI v5 photos（配置 AMAP_API_KEY 时自动启用）
 *     - 兜底：Wikimedia 中文维基词条 + Commons 500m 地理邻近检索（免 Key）
 * L4: 返回 status="none"，前端渲染手账场景圆章兜底
 */
export async function resolvePlacePhoto(params: {
  name: string;
  city?: string;
  location?: string;
  lat?: number;
  lng?: number;
  mode?: "live" | "local";
  amapApiKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<PlacePhotoResult> {
  const cleanName = splitScheduleTitle(params.name).displayName;
  if (!cleanName) {
    return {
      status: "none",
      url: null,
      source: "none",
      sourceLabel: "暂无实景图",
      cached: false,
    };
  }

  // L1: 本地精确匹配
  const local = matchLocalPlacePhoto({
    name: cleanName,
    location: params.location,
    city: params.city,
  });
  if (local) {
    return {
      status: "found",
      url: local.url,
      source: "local_curated",
      sourceLabel: local.title,
      attribution: "本地精选图库",
      license: "CC / Built-in",
      cached: true,
    };
  }

  const key = normalizeCacheKey(params.city ?? "", cleanName);
  const memCache = getMemoryCache();
  const memHit = memCache.get(key);
  if (memHit && memHit.expiresAtMs > Date.now()) {
    return { ...memHit.value, cached: true };
  }

  const dbHit = await readDbCache(key);
  if (dbHit) {
    memCache.set(key, {
      value: dbHit,
      expiresAtMs:
        Date.now() +
        (dbHit.status === "found" ? FOUND_CACHE_TTL_MS : MISS_CACHE_TTL_MS),
    });
    return dbHit;
  }

  const effectiveMode =
    params.mode ??
    (process.env.PLACE_PHOTO_PROVIDER_MODE === "local"
      ? "local"
      : process.env.PLACE_PHOTO_PROVIDER_MODE === "live"
        ? "live"
        : process.env.NODE_ENV === "test"
          ? "local"
          : "live");

  if (effectiveMode !== "live") {
    return {
      status: "none",
      url: null,
      source: "none",
      sourceLabel: "暂无实景图",
      cached: false,
    };
  }

  const inFlight = getInFlight();
  const existing = inFlight.get(key);
  if (existing) {
    return existing;
  }

  const effectiveAmapKey =
    params.amapApiKey !== undefined
      ? params.amapApiKey.trim()
      : process.env.VITEST === "true"
        ? ""
        : (process.env.AMAP_API_KEY ?? "").trim();

  const task = (async (): Promise<PlacePhotoResult> => {
    try {
      let result: PlacePhotoResult | null = null;
      if (effectiveAmapKey) {
        result = await fetchAmapPlacePhoto({
          name: cleanName,
          city: params.city,
          apiKey: effectiveAmapKey,
          fetchImpl: params.fetchImpl,
        });
      }
      const allowWikimedia =
        process.env.ALLOW_WIKIMEDIA_FALLBACK === "true" ||
        (process.env.NODE_ENV !== "production" &&
          process.env.ALLOW_WIKIMEDIA_FALLBACK !== "false");
      if ((!result || result.status !== "found") && allowWikimedia) {
        result = await fetchWikimediaPlacePhoto({
          name: cleanName,
          city: params.city,
          lat: params.lat,
          lng: params.lng,
          fetchImpl: params.fetchImpl,
        });
      }
      if (!result) {
        result = {
          status: "none",
          url: null,
          source: "none",
          sourceLabel: "无实景图",
          cached: false,
        };
      }
      memCache.set(key, {
        value: result,
        expiresAtMs:
          Date.now() +
          (result.status === "found" ? FOUND_CACHE_TTL_MS : MISS_CACHE_TTL_MS),
      });
      await writeDbCache(key, result);
      return result;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, task);
  return task;
}
