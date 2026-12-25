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

export function listExternalQueryLinks(
  category?: ExternalLinkCategory,
): ExternalQueryLink[] {
  return EXTERNAL_QUERY_LINKS.filter(
    (item) => !category || item.category === category,
  ).map((item) => ({ ...item }));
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
