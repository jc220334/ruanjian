const GENERIC_SCHEDULE_REASONS = new Set([
  "先排早闭馆与顺路景点",
  "兼顾开放时间与路程",
]);

export function splitScheduleTitle(rawTitle: string): {
  displayName: string;
  scheduleTag: string | null;
  isGenericReason: boolean;
} {
  const trimmed = rawTitle.trim();
  const sepIndex = trimmed.indexOf(" · ");
  if (sepIndex === -1) {
    return {
      displayName: trimmed,
      scheduleTag: null,
      isGenericReason: false,
    };
  }
  const displayName = trimmed.slice(0, sepIndex).trim();
  const suffix = trimmed.slice(sepIndex + 3).trim();
  if (!displayName) {
    return {
      displayName: trimmed,
      scheduleTag: null,
      isGenericReason: false,
    };
  }
  if (!suffix || GENERIC_SCHEDULE_REASONS.has(suffix)) {
    return {
      displayName,
      scheduleTag: null,
      isGenericReason: Boolean(suffix),
    };
  }
  return {
    displayName,
    scheduleTag: suffix,
    isGenericReason: false,
  };
}

export type LocalPlacePhotoEntry = {
  id: string;
  url: string;
  city: string;
  title: string;
  keywords: readonly string[];
};

export const LOCAL_PLACE_PHOTO_CATALOG: readonly LocalPlacePhotoEntry[] = [
  // 青岛（8 张）
  {
    id: "qingdao-zhanqiao",
    url: "/images/china/qingdao-zhanqiao.jpg",
    city: "青岛",
    title: "青岛栈桥海滨风光",
    keywords: ["栈桥"],
  },
  {
    id: "qingdao-badaguan",
    url: "/images/china/qingdao-badaguan.jpg",
    city: "青岛",
    title: "青岛八大关",
    keywords: ["八大关", "花石楼", "公主楼", "第二海水浴场"],
  },
  {
    id: "qingdao-beer-museum",
    url: "/images/china/qingdao-beer-museum.jpg",
    city: "青岛",
    title: "青岛啤酒博物馆",
    keywords: ["啤酒博物馆", "青岛啤酒", "登州路"],
  },
  {
    id: "qingdao-art-museum",
    url: "/images/china/qingdao-art-museum.jpg",
    city: "青岛",
    title: "青岛美术馆",
    keywords: ["美术馆", "鱼山路"],
  },
  {
    id: "qingdao-daxue-road",
    url: "/images/china/qingdao-daxue-road.jpg",
    city: "青岛",
    title: "青岛大学路",
    keywords: ["大学路", "龙江路", "网红墙"],
  },
  {
    id: "qingdao-seafood-market",
    url: "/images/china/qingdao-seafood-market.jpg",
    city: "青岛",
    title: "青岛海鲜市场",
    keywords: ["海鲜市场", "营口路", "团岛", "台东", "劈柴院", "啤酒街"],
  },
  {
    id: "qingdao-xiaomaidao",
    url: "/images/china/qingdao-xiaomaidao.jpg",
    city: "青岛",
    title: "青岛小麦岛与海滨风光",
    keywords: [
      "小麦岛",
      "第三海水浴场",
      "第一海水浴场",
      "石老人",
      "海滨风景区",
      "五四广场",
      "奥帆中心",
      "海水浴场",
      "海滨",
    ],
  },
  {
    id: "qingdao-xiaoyushan",
    url: "/images/china/qingdao-xiaoyushan.jpg",
    city: "青岛",
    title: "青岛小鱼山",
    keywords: ["小鱼山", "信号山", "小青岛", "鲁迅公园"],
  },

  // 其他城市（15 张）
  {
    id: "hangzhou-west-lake",
    url: "/images/china/hangzhou-west-lake.jpg",
    city: "杭州",
    title: "杭州西湖雷峰夕照",
    keywords: ["雷峰塔", "西湖", "断桥", "苏堤", "白堤"],
  },
  {
    id: "hangzhou-westlake-hd",
    url: "/images/china/hangzhou-westlake-hd.jpg",
    city: "杭州",
    title: "杭州西湖晨雾",
    keywords: ["西湖晨雾", "孤山", "曲院风荷", "西湖游船"],
  },
  {
    id: "hangzhou-longjing-tea",
    url: "/images/china/hangzhou-longjing-tea.jpg",
    city: "杭州",
    title: "杭州龙井茶园",
    keywords: ["龙井", "茶园", "九溪", "灵隐", "梅家坞"],
  },
  {
    id: "xian-city-wall",
    url: "/images/china/xian-city-wall.jpg",
    city: "西安",
    title: "西安古城墙",
    keywords: ["城墙", "永宁门", "南门", "西安城墙"],
  },
  {
    id: "xian-ancient-city",
    url: "/images/china/xian-ancient-city.jpg",
    city: "西安",
    title: "西安钟楼与古城风貌",
    keywords: ["钟楼", "鼓楼", "回民街", "大雁塔", "大唐不夜城", "长安"],
  },
  {
    id: "suzhou-garden",
    url: "/images/china/suzhou-garden.jpg",
    city: "苏州",
    title: "苏州古典园林",
    keywords: ["拙政园", "留园", "狮子林", "网师园", "沧浪亭", "园林"],
  },
  {
    id: "suzhou-water-town",
    url: "/images/china/suzhou-water-town.jpg",
    city: "苏州",
    title: "苏州江南水乡",
    keywords: ["山塘街", "平江路", "周庄", "同里", "木渎", "古运河", "水乡"],
  },
  {
    id: "xiamen-gulangyu",
    url: "/images/china/xiamen-gulangyu.jpg",
    city: "厦门",
    title: "厦门鼓浪屿",
    keywords: ["鼓浪屿", "日光岩", "菽庄花园"],
  },
  {
    id: "xiamen-shapowei",
    url: "/images/china/xiamen-shapowei.jpg",
    city: "厦门",
    title: "厦门沙坡尾",
    keywords: ["沙坡尾", "曾厝垵", "环岛路", "演武大桥", "厦门大学"],
  },
  {
    id: "guilin-li-river",
    url: "/images/china/guilin-li-river.jpg",
    city: "桂林",
    title: "桂林漓江山水",
    keywords: ["漓江", "象鼻山", "兴坪", "两江四湖"],
  },
  {
    id: "guilin-yulong-bamboo",
    url: "/images/china/guilin-yulong-bamboo.jpg",
    city: "桂林",
    title: "桂林遇龙河",
    keywords: ["遇龙河", "阳朔", "十里画廊", "西街", "竹筏"],
  },
  {
    id: "chongqing-hongyadong",
    url: "/images/china/chongqing-hongyadong.jpg",
    city: "重庆",
    title: "重庆洪崖洞",
    keywords: ["洪崖洞", "解放碑", "千厮门", "朝天门", "李子坝", "十八梯"],
  },
  {
    id: "nanjing-qinhuai",
    url: "/images/china/nanjing-qinhuai.jpg",
    city: "南京",
    title: "南京秦淮河与明城墙",
    keywords: ["秦淮河", "夫子庙", "老门东", "明城墙", "中华门", "玄武湖"],
  },
  {
    id: "luoyang-longmen",
    url: "/images/china/luoyang-longmen.jpg",
    city: "洛阳",
    title: "洛阳龙门石窟",
    keywords: ["龙门石窟", "白马寺", "洛邑古城", "应天门"],
  },
  {
    id: "qinhuangdao-beidaihe",
    url: "/images/china/qinhuangdao-beidaihe.jpg",
    city: "秦皇岛",
    title: "秦皇岛北戴河",
    keywords: ["北戴河", "阿那亚", "鸽子窝", "山海关", "老虎石"],
  },
];

export function matchLocalPlacePhoto(params: {
  name: string;
  location?: string;
  city?: string;
  usedUrls?: Set<string>;
}): { url: string; title: string; city: string } | null {
  const cleanName = splitScheduleTitle(params.name).displayName;
  const searchText = `${cleanName} ${params.location ?? ""}`.trim();
  if (!searchText) return null;

  const cleanCity = params.city?.trim() ?? "";

  let best: { entry: LocalPlacePhotoEntry; score: number } | null = null;
  for (const entry of LOCAL_PLACE_PHOTO_CATALOG) {
    if (
      cleanCity &&
      !cleanCity.includes(entry.city) &&
      !entry.city.includes(cleanCity)
    ) {
      continue;
    }
    if (params.usedUrls?.has(entry.url)) {
      continue;
    }

    let entryBestScore = 0;
    for (const kw of entry.keywords) {
      if (cleanName.includes(kw)) {
        entryBestScore = Math.max(entryBestScore, kw.length * 10 + 5);
      } else if (searchText.includes(kw)) {
        entryBestScore = Math.max(entryBestScore, kw.length * 10);
      }
    }
    if (entryBestScore > 0 && (!best || entryBestScore > best.score)) {
      best = { entry, score: entryBestScore };
    }
  }

  if (!best) return null;
  params.usedUrls?.add(best.entry.url);
  return {
    url: best.entry.url,
    title: best.entry.title,
    city: best.entry.city,
  };
}

export type PlaceVisualKind =
  | "coastal"
  | "heritage"
  | "museum"
  | "park"
  | "dining"
  | "lodging"
  | "transit"
  | "district";

export function classifyPlaceVisual(
  name: string,
  detail?: string,
): { kind: PlaceVisualKind; label: string; shortLabel: string } {
  const text = `${splitScheduleTitle(name).displayName} ${detail ?? ""}`.trim();

  if (/高铁|火车|车站|机场|航站楼|地铁|动车|→/.test(text)) {
    return { kind: "transit", label: "交通接驳", shortLabel: "交通" };
  }
  if (/酒店|民宿|客栈|青旅|住宿|度假村/.test(text)) {
    return { kind: "lodging", label: "住宿歇脚", shortLabel: "住宿" };
  }
  if (/餐|饭店|美食|小吃|夜市|市场|水饺|海鲜|咖啡|茶馆|火锅|烧烤|啤酒街|酒馆/.test(text)) {
    return { kind: "dining", label: "餐饮美食", shortLabel: "美食" };
  }
  if (/博物馆|美术馆|纪念馆|展览馆|科技馆|海洋馆|水族馆|海底世界|文化馆|书店|剧场|艺术中心/.test(text)) {
    return { kind: "museum", label: "室内展馆", shortLabel: "展馆" };
  }
  if (/海水浴场|海滨|沙滩|栈桥|海湾|海岛|码头|灯塔|礁|海岸|海边|岛/.test(text)) {
    return { kind: "coastal", label: "海滨风光", shortLabel: "海滨" };
  }
  if (/古城|古镇|城墙|故居|遗址|寺|庙|塔|石窟|老街|胡同|巷|牌坊|祠堂|大教堂|八大关|钟楼|鼓楼/.test(text)) {
    return { kind: "heritage", label: "历史人文", shortLabel: "人文" };
  }
  if (/公园|运动|植物园|森林|湿地|山|湖|河|谷|风景区|园林|绿道|草原|瀑布|植物/.test(text)) {
    return { kind: "park", label: "自然公园", shortLabel: "公园" };
  }
  return { kind: "district", label: "城市漫步", shortLabel: "漫步" };
}
