export const externalLinkCategories = [
  "rail",
  "flight",
  "attraction",
] as const;

export type ExternalLinkCategory =
  (typeof externalLinkCategories)[number];

export type ExternalQueryLink = {
  id: string;
  category: ExternalLinkCategory;
  label: string;
  description: string;
  url: string;
};

const EXTERNAL_QUERY_LINKS: readonly ExternalQueryLink[] = [
  {
    id: "rail-12306",
    category: "rail",
    label: "铁路 12306",
    description:
      "余票列表不显示票价。选择车次后点击“预订”，在席别页面查看票价；若账户提供空铁联运，也可查看相应产品。",
    url: "https://kyfw.12306.cn/otn/leftTicket/init",
  },
  {
    id: "flight-air-china",
    category: "flight",
    label: "中国国航",
    description: "在航空公司官方渠道查询航班与最终票价。",
    url: "https://www.airchina.com.cn/",
  },
  {
    id: "flight-china-eastern",
    category: "flight",
    label: "东方航空",
    description: "在航空公司官方渠道查询航班与最终票价。",
    url: "https://www.ceair.com/",
  },
  {
    id: "flight-china-southern",
    category: "flight",
    label: "南方航空",
    description: "在航空公司官方渠道查询航班与最终票价。",
    url: "https://www.csair.com/",
  },
  {
    id: "flight-hainan-airlines",
    category: "flight",
    label: "海南航空",
    description: "在航空公司官方渠道查询航班与最终票价。",
    url: "https://www.hnair.com/",
  },
  {
    id: "attraction-baidu-map",
    category: "attraction",
    label: "百度地图地点详情",
    description: "查看景点位置、电话和参考信息；门票由使用者自行购买。",
    url: "https://map.baidu.com/",
  },
] as const;

const ALLOWED_HOSTS = new Set(
  EXTERNAL_QUERY_LINKS.map((item) => new URL(item.url).hostname),
);

export type ExternalQueryLinkContext = {
  origin?: string;
  destination?: string;
  departDate?: string;
  attractionName?: string;
};

export function buildMapNavigationDeepLink(params: {
  origin: string;
  destination: string;
  city?: string;
  mode?: "driving" | "transit" | "walking" | "riding";
}): string {
  const mode = params.mode ?? "transit";
  const url = new URL("https://map.baidu.com/");
  url.searchParams.set("s", `nav&sn=2$$$$$$${params.origin}$$$$&en=2$$$$$$${params.destination}$$$$&t=${mode}`);
  if (params.city) {
    url.searchParams.set("c", params.city);
  }
  return url.toString();
}

export function listExternalQueryLinks(
  category?: ExternalLinkCategory,
  context?: ExternalQueryLinkContext,
): ExternalQueryLink[] {
  return EXTERNAL_QUERY_LINKS.filter(
    (item) => !category || item.category === category,
  ).map((item) => {
    const copy = { ...item };
    if (!context) return copy;

    if (item.id === "rail-12306") {
      const url = new URL(item.url);
      if (context.origin?.trim()) {
        url.searchParams.set("fs", context.origin.trim());
      }
      if (context.destination?.trim()) {
        url.searchParams.set("ts", context.destination.trim());
      }
      if (context.departDate && /^\d{4}-\d{2}-\d{2}$/.test(context.departDate)) {
        url.searchParams.set("date", context.departDate);
      }
      copy.url = url.toString();
    } else if (item.id === "attraction-baidu-map") {
      const query = context.attractionName?.trim() || context.destination?.trim();
      if (query) {
        copy.url = `https://map.baidu.com/search/${encodeURIComponent(query)}/`;
      }
    }
    return copy;
  });
}

export function getExternalQueryLink(
  id: string,
): ExternalQueryLink | null {
  const match = EXTERNAL_QUERY_LINKS.find((item) => item.id === id);
  return match ? { ...match } : null;
}

export function isAllowedExternalQueryUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:" && ALLOWED_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}
