import { recalculateDayTransits } from "@/lib/geo-utils";
import { matchLocalPlacePhoto, splitScheduleTitle } from "@/lib/place-photos";
import { ACCENT_PALETTES, resolveDestinationAccent } from "@/lib/theme-accents";
import type {
  DaySchedule,
  ItineraryItem,
  TripPlan,
} from "@/types/editorial-trip";
import type { FinalTripPlan, TripWorkspace } from "@/types/trip";

export const CITY_CENTER_COORDS: Record<string, [number, number]> = {
  青岛: [120.33, 36.068],
  成都: [104.066, 30.572],
  杭州: [120.148, 30.242],
  西安: [108.948, 34.263],
  重庆: [106.578, 29.563],
  苏州: [120.618, 31.318],
  厦门: [118.068, 24.446],
  桂林: [110.425, 24.855],
  南京: [118.79, 32.025],
  洛阳: [112.473, 34.557],
  秦皇岛: [119.512, 39.826],
  北京: [116.407, 39.904],
  古镇: [116.865, 40.382],
};

export const CITY_COVER_MAP: Record<string, string> = {
  青岛: "/images/china/qingdao-zhanqiao.jpg",
  杭州: "/images/china/hangzhou-westlake-hd.jpg",
  西安: "/images/china/xian-ancient-city.jpg",
  重庆: "/images/china/chongqing-hongyadong.jpg",
  苏州: "/images/china/suzhou-water-town.jpg",
  厦门: "/images/china/xiamen-gulangyu.jpg",
  桂林: "/images/china/guilin-li-river.jpg",
  南京: "/images/china/nanjing-qinhuai.jpg",
  洛阳: "/images/china/luoyang-longmen.jpg",
  秦皇岛: "/images/china/qinhuangdao-beidaihe.jpg",
  北京: "/images/china/xian-city-wall.jpg",
  古镇: "/images/china/suzhou-water-town.jpg",
};

function withTransits(days: DaySchedule[]): DaySchedule[] {
  return days.map((day) => ({
    ...day,
    items: recalculateDayTransits(day.items),
  }));
}

export const CURATED_TRIP_PLANS: TripPlan[] = [
  {
    id: "qingdao-weekend",
    title: "红瓦绿树间的冬日看海周末",
    subtitle: "栈桥海鸥、八大关梧桐光影与精酿海鲜夜谈",
    region: "山东省 · 青岛",
    coverUrl: "/images/china/qingdao-xiaoyushan.jpg",
    accentKey: "cobalt",
    destination: {
      name: "青岛",
      themeAccent: ACCENT_PALETTES.cobalt.hex,
      center: [120.335, 36.066],
    },
    dateRange: { start: "2026-12-05", end: "2026-12-06" },
    pace: "balanced",
    estimatedBudgetYuan: 680,
    likes: 128,
    isCoastal: true,
    themes: ["coastal", "food", "indoor"],
    recommendedOrigins: [
      { city: "北京", travelHint: "高铁约 3h" },
      { city: "上海", travelHint: "高铁约 4.5h" },
      { city: "武汉·郑州", travelHint: "高铁约 4.5h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "12月5日 周六",
        summary: "老城区海岸漫步 · 栈桥海鸥、大学路转角与小鱼山落日",
        items: [
          {
            id: "qd-1",
            name: "栈桥回澜阁看海鸥",
            category: "sight",
            coordinates: [120.3198, 36.0604],
            coverUrl: "/images/china/qingdao-zhanqiao.jpg",
            blurhash: "linear-gradient(135deg, #5d8aa8 0%, #c9dbe5 100%)",
            startTime: "09:30",
            durationMin: 75,
            tags: ["海滨地标", "免费开放", "适合拍照"],
            aiNote: "上午顺光拍摄栈桥飞檐与海鸥群最通透，海风温和不刺骨。",
            address: "市南区太平路12号",
            openHours: "全天开放 · 回澜阁 08:30–17:00",
            tips: ["自备小包装原味面包屑即可，无需景区高价购买", "礁石湿滑注意防滑"],
            estimatedCostYuan: 0,
          },
          {
            id: "qd-2",
            name: "大学路与龙江路漫画墙",
            category: "cafe",
            coordinates: [120.3302, 36.0642],
            coverUrl: "/images/china/qingdao-daxue-road.jpg",
            blurhash: "linear-gradient(135deg, #8b6f5c 0%, #d9c8bc 100%)",
            startTime: "11:15",
            durationMin: 90,
            tags: ["文艺街区", "独立咖啡", "红墙转角"],
            aiNote: "避开正午转角排队人群，走进旁边黄县路独立咖啡馆享早午餐。",
            address: "市南区大学路与黄县路交汇处",
            openHours: "街区全天 · 咖啡馆 09:30–20:00",
            tips: ["大学路红墙建议错峰拍摄，黄县路人少且出片"],
            estimatedCostYuan: 68,
          },
          {
            id: "qd-3",
            name: "小鱼山公园俯瞰红瓦绿树",
            category: "sight",
            coordinates: [120.3358, 36.0631],
            coverUrl: "/images/china/qingdao-xiaoyushan.jpg",
            blurhash: "linear-gradient(135deg, #2a6f97 0%, #e0b99c 100%)",
            startTime: "15:40",
            durationMin: 80,
            tags: ["全景机位", "日落", "低爬升"],
            aiNote: "仅需步行 5 分钟温和石阶即可登顶览潮阁，360° 收入第一海水浴场。",
            address: "市南区福山支路24号",
            openHours: "06:00–19:30",
            openAlert: "冬季 16:45 左右日落，建议 15:40 前上山占机位",
            tips: ["山顶风大建议带防风外套"],
            estimatedCostYuan: 0,
          },
          {
            id: "qd-4",
            name: "台东海鲜大排档与鲜啤",
            category: "food",
            coordinates: [120.3652, 36.0825],
            coverUrl: "/images/china/qingdao-seafood-market.jpg",
            blurhash: "linear-gradient(135deg, #b8563c 0%, #f1c69c 100%)",
            startTime: "18:30",
            durationMin: 110,
            tags: ["海鲜", "青岛原浆", "朋友聚餐"],
            aiNote: "明码标价海鲜市场加工，搭配当日冷链原浆一厂鲜啤。",
            address: "市北区营口路海鲜一条街",
            openHours: "11:00–23:30",
            tips: ["先问清加工费再称重，推荐清蒸海蛎子与辣炒蛤蜊"],
            estimatedCostYuan: 135,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "12月6日 周日",
        summary: "洋房建筑与海上夕照 · 八大关、燕儿岛山公园与室内备选",
        items: [
          {
            id: "qd-5",
            name: "八大关落叶大道与花石楼",
            category: "sight",
            coordinates: [120.3526, 36.0548],
            coverUrl: "/images/china/qingdao-badaguan.jpg",
            blurhash: "linear-gradient(135deg, #c47d4e 0%, #e9dac8 100%)",
            startTime: "09:30",
            durationMin: 110,
            tags: ["历史建筑", "漫步", "林荫道"],
            aiNote: "嘉峪关路与居庸关路交织的冬日梧桐，人少景静适合慢拍。",
            address: "市南区山海关路19号",
            openHours: "街区全天 · 花石楼 08:30–17:00",
            tips: ["可从第二海水浴场木栈道一路走到太平角"],
            estimatedCostYuan: 15,
          },
          {
            id: "qd-6",
            name: "青岛啤酒博物馆（室内备选）",
            category: "sight",
            coordinates: [120.3478, 36.0772],
            coverUrl: "/images/china/qingdao-beer-museum.jpg",
            blurhash: "linear-gradient(135deg, #6d4c3d 0%, #e4c07a 100%)",
            startTime: "13:30",
            durationMin: 95,
            tags: ["避雨室内", "工业遗产", "品鉴原浆"],
            aiNote: "百年前老厂房恒温室内动线，遇海风或阵雨时最稳妥的替代站。",
            address: "市北区登州路56号",
            openHours: "08:30–17:30（16:30 停止入馆）",
            tips: ["普通门票即含两杯原浆与啤酒豆，无需盲目买高价套票"],
            estimatedCostYuan: 60,
          },
          {
            id: "qd-7",
            name: "小麦岛公园草坪听海",
            category: "sight",
            coordinates: [120.4275, 36.0558],
            coverUrl: "/images/china/qingdao-xiaomaidao.jpg",
            blurhash: "linear-gradient(135deg, #2a6f97 0%, #8fc1d4 100%)",
            startTime: "16:00",
            durationMin: 80,
            tags: ["海岛草坪", "蓝调时刻", "治愈"],
            aiNote: "环岛木栈道 25 分钟轻徒步，日落前海面变成温柔金蓝色。",
            address: "崂山区麦岛路西50米",
            openHours: "全天开放",
            tips: ["回程打车建议走到麦岛地铁站方向避免岛口拥堵"],
            estimatedCostYuan: 0,
          },
        ],
      },
    ]),
    nearbyPois: [
      {
        id: "qd-poi-1",
        name: "琴屿路海边日落咖啡",
        category: "cafe",
        coordinates: [120.3264, 36.0582],
        coverUrl: "/images/china/qingdao-xiaomaidao.jpg",
        durationMin: 60,
        tags: ["临海窗景", "S弯机位"],
        aiNote: "就在小青岛公园对面，正对白色灯塔与S形海滨步道。",
        openHours: "10:00–21:00",
        tips: ["下午四点阳光斜照进窗台，拍照几乎不用滤镜"],
        estimatedCostYuan: 52,
        address: "市南区琴屿路11号",
      },
      {
        id: "qd-poi-2",
        name: "信号山旋转观景台",
        category: "sight",
        coordinates: [120.3282, 36.0662],
        coverUrl: "/images/china/qingdao-xiaoyushan.jpg",
        durationMin: 65,
        tags: ["老城制高点", "省力"],
        aiNote: "三幢红色蘑菇楼俯瞰基督教堂与老城区天际线。",
        openHours: "07:30–19:00",
        tips: ["步行登顶不到 10 分钟，比小鱼山视野更靠西"],
        estimatedCostYuan: 10,
        address: "市南区齐东路17号",
      },
      {
        id: "qd-poi-3",
        name: "青岛美术馆红墙庭院",
        category: "sight",
        coordinates: [120.3315, 36.0652],
        coverUrl: "/images/china/qingdao-art-museum.jpg",
        durationMin: 55,
        tags: ["避雨室内", "免费预约", "中西合璧"],
        aiNote: "罗马柱廊与中式歇山顶共处一院，阴雨天静谧好拍。",
        openHours: "09:00–17:00（周一闭馆）",
        openAlert: "周一闭馆，需在公众号提前免费预约",
        tips: ["紧邻大学路，步行 2 分钟即达"],
        estimatedCostYuan: 0,
        address: "市南区大学路7号",
      },
    ],
  },
  {
    id: "hangzhou-westlake",
    title: "西湖晨雾与茶山慢走",
    subtitle: "杨公堤骑行、龙井问茶与雷峰塔落日余晖",
    region: "浙江省 · 杭州",
    coverUrl: "/images/china/hangzhou-westlake-hd.jpg",
    accentKey: "aurora",
    destination: {
      name: "杭州",
      themeAccent: ACCENT_PALETTES.aurora.hex,
      center: [120.145, 30.238],
    },
    dateRange: { start: "2026-12-12", end: "2026-12-13" },
    pace: "relaxed",
    estimatedBudgetYuan: 740,
    likes: 164,
    isCoastal: true,
    themes: ["coastal", "food", "indoor"],
    recommendedOrigins: [
      { city: "上海", travelHint: "高铁约 1h" },
      { city: "北京", travelHint: "高铁约 4.5h" },
      { city: "武汉·郑州", travelHint: "高铁约 4h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "12月12日 周六",
        summary: "湖岸线与夕照 · 曲院风荷、杨公堤单车与南山路美术馆",
        items: [
          {
            id: "hz-1",
            name: "曲院风荷晨步至郭庄",
            category: "sight",
            coordinates: [120.1306, 30.2512],
            coverUrl: "/images/china/hangzhou-westlake-hd.jpg",
            blurhash: "linear-gradient(135deg, #2e8b8b 0%, #c8dedb 100%)",
            startTime: "09:00",
            durationMin: 90,
            tags: ["西湖秘境", "园林", "低人群"],
            aiNote: "从曲院风荷南口步行进入郭庄，一窗借景西湖与苏堤。",
            address: "西湖区杨公堤28号",
            openHours: "08:00–17:00",
            tips: ["郭庄门票仅需 10 元，早上光线柔和水面倒影极佳"],
            estimatedCostYuan: 10,
          },
          {
            id: "hz-2",
            name: "茅家埠茶室本帮午茶",
            category: "food",
            coordinates: [120.1235, 30.2368],
            coverUrl: "/images/china/hangzhou-longjing-tea.jpg",
            blurhash: "linear-gradient(135deg, #5d7a64 0%, #e5dfd1 100%)",
            startTime: "12:00",
            durationMin: 95,
            tags: ["杭帮菜", "芦苇荡", "静谧"],
            aiNote: "避开湖滨商圈排队，在茅家埠芦苇畔慢吃龙井虾仁与片儿川。",
            address: "西湖区三台山路茅家埠",
            openHours: "10:30–20:30",
            tips: ["周末建议提前 30 分钟线上取号"],
            estimatedCostYuan: 110,
          },
          {
            id: "hz-3",
            name: "长桥公园远眺雷峰夕照",
            category: "sight",
            coordinates: [120.1518, 30.2305],
            coverUrl: "/images/china/hangzhou-westlake-hd.jpg",
            blurhash: "linear-gradient(135deg, #c47d4e 0%, #2e8b8b 100%)",
            startTime: "16:20",
            durationMin: 75,
            tags: ["雷峰夕照", "经典机位", "免费"],
            aiNote: "不用登塔人挤人，长桥水榭木栏正对雷峰塔与南屏晚钟落日。",
            address: "上城区南山路长桥公园",
            openHours: "全天开放",
            tips: ["带长焦或用手机 3x 焦段拍塔影与归舟最有杂志感"],
            estimatedCostYuan: 0,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "12月13日 周日",
        summary: "茶山氧吧 · 九溪十八涧轻徒步、法喜寺素斋与咖啡收尾",
        items: [
          {
            id: "hz-4",
            name: "九溪烟树至龙井村轻徒步",
            category: "sight",
            coordinates: [120.1142, 30.2055],
            coverUrl: "/images/china/hangzhou-longjing-tea.jpg",
            blurhash: "linear-gradient(135deg, #3b6e5c 0%, #d8e5df 100%)",
            startTime: "09:30",
            durationMin: 120,
            tags: ["茶园", "溪流", "平坦步道"],
            aiNote: "全程平缓柏油与石板路，红枫与茶垄交错，几乎无陡坡。",
            address: "西湖区龙井路九溪风景区",
            openHours: "全天开放",
            tips: ["建议从龙井村自上而下走到九溪公交站更省力"],
            estimatedCostYuan: 0,
          },
          {
            id: "hz-5",
            name: "中国茶叶博物馆双峰馆区",
            category: "cafe",
            coordinates: [120.1232, 30.2271],
            coverUrl: "/images/china/hangzhou-longjing-tea.jpg",
            blurhash: "linear-gradient(135deg, #2e8b8b 0%, #ebe5d8 100%)",
            startTime: "14:00",
            durationMin: 80,
            tags: ["避雨室内", "茶文化", "免费"],
            aiNote: "茅草茶室与室内展厅相结合，歇脚品一壶九曲红梅正合适。",
            address: "西湖区龙井路88号",
            openHours: "09:00–16:30（周二闭馆）",
            openAlert: "周二例行闭馆，注意避开",
            tips: ["馆外茶园坡道很适合拍人像"],
            estimatedCostYuan: 45,
          },
        ],
      },
    ]),
    nearbyPois: [
      {
        id: "hz-poi-1",
        name: "浙江美术馆（避雨推荐）",
        category: "sight",
        coordinates: [120.1492, 30.2268],
        coverUrl: "/images/china/hangzhou-westlake-hd.jpg",
        durationMin: 85,
        tags: ["避雨室内", "建筑美学", "免费"],
        aiNote: "白色几何中庭与水景露台紧邻万松岭，下雨天首选室内艺廊。",
        openHours: "09:00–17:00（周一闭馆）",
        tips: ["地下文创店与临窗茶座视野开阔"],
        estimatedCostYuan: 0,
        address: "上城区南山路138号",
      },
      {
        id: "hz-poi-2",
        name: "大马弄烟火早市",
        category: "food",
        coordinates: [120.1695, 30.2368],
        coverUrl: "/images/china/hangzhou-west-lake.jpg",
        durationMin: 60,
        tags: ["地道小吃", "吴山脚下"],
        aiNote: "葱包烩、酥鱼与油墩儿现炸现吃，感受最鲜活的老杭州早晨。",
        openHours: "07:00–13:00",
        tips: ["现金和移动支付都方便，早九点前品种最全"],
        estimatedCostYuan: 35,
        address: "上城区大马弄",
      },
    ],
  },
  {
    id: "xian-changan",
    title: "长安十二时辰的城墙余温",
    subtitle: "碑林拓片、明城墙日落骑行与永兴坊非遗夜食",
    region: "陕西省 · 西安",
    coverUrl: "/images/china/xian-ancient-city.jpg",
    accentKey: "sand",
    destination: {
      name: "西安",
      themeAccent: ACCENT_PALETTES.sand.hex,
      center: [108.948, 34.258],
    },
    dateRange: { start: "2026-12-19", end: "2026-12-20" },
    pace: "balanced",
    estimatedBudgetYuan: 820,
    likes: 192,
    isCoastal: false,
    themes: ["ancient", "food", "indoor"],
    recommendedOrigins: [
      { city: "北京", travelHint: "高铁约 4.5h" },
      { city: "成都·重庆", travelHint: "高铁约 3.5h" },
      { city: "武汉·郑州", travelHint: "高铁约 2h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "12月19日 周六",
        summary: "古城中轴 · 钟楼、碑林博物馆与南门城墙日落骑行",
        items: [
          {
            id: "xa-1",
            name: "开元商城观景露台拍钟楼",
            category: "sight",
            coordinates: [108.9472, 34.2598],
            coverUrl: "/images/china/xian-ancient-city.jpg",
            blurhash: "linear-gradient(135deg, #c47d4e 0%, #5c4333 100%)",
            startTime: "10:00",
            durationMin: 45,
            tags: ["钟楼机位", "免费", "中轴线"],
            aiNote: "5楼露台平视钟楼飞檐，顺带点一杯本地茶饮开启旅程。",
            address: "碑林区东大街解放市场6号",
            openHours: "10:00–22:00",
            tips: ["避开逆光时段，上午 10 点前或亮灯蓝调时刻最佳"],
            estimatedCostYuan: 22,
          },
          {
            id: "xa-2",
            name: "西安碑林博物馆",
            category: "sight",
            coordinates: [108.9515, 34.2528],
            coverUrl: "/images/china/xian-ancient-city.jpg",
            blurhash: "linear-gradient(135deg, #8b6a4b 0%, #d8c8b0 100%)",
            startTime: "11:15",
            durationMin: 100,
            tags: ["书法石刻", "避雨室内", "文化厚重"],
            aiNote: "颜真卿、柳公权真迹石碑静立庭院，紧邻城墙文昌门。",
            address: "碑林区三学街15号",
            openHours: "08:00–18:00",
            tips: ["门口书院门文化街可以顺路看手写春联与拓片"],
            estimatedCostYuan: 65,
          },
          {
            id: "xa-3",
            name: "永宁门登城墙骑行迎暮色",
            category: "sight",
            coordinates: [108.9467, 34.2504],
            coverUrl: "/images/china/xian-city-wall.jpg",
            blurhash: "linear-gradient(135deg, #c47d4e 0%, #3d2c24 100%)",
            startTime: "16:00",
            durationMin: 110,
            tags: ["明城墙", "骑行", "古今同框"],
            aiNote: "南门上城墙租单车向西骑往安定门，夕阳余晖洒满青砖垛口。",
            address: "碑林区南大街2号永宁门",
            openHours: "08:00–22:00",
            tips: ["自行车押金现场扫码退还，西南城角最出片"],
            estimatedCostYuan: 99,
          },
          {
            id: "xa-4",
            name: "洒金桥碳水夜市扫街",
            category: "food",
            coordinates: [108.9325, 34.2652],
            coverUrl: "/images/china/xian-ancient-city.jpg",
            blurhash: "linear-gradient(135deg, #a64b2a 0%, #e6b88a 100%)",
            startTime: "19:00",
            durationMin: 90,
            tags: ["地道美食", "肉夹馍", "夜市"],
            aiNote: "本地人更常去的洒金桥：刘信牛羊肉泡馍小炒配花奶奶酸梅汤。",
            address: "莲湖区洒金桥街",
            openHours: "07:00–23:30",
            tips: ["两人分食一碗小炒泡馍，留肚子尝甄糕和糊辣汤"],
            estimatedCostYuan: 65,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "12月20日 周日",
        summary: "盛唐气象 · 陕西历史博物馆、大雁塔南广场与曲江书城",
        items: [
          {
            id: "xa-5",
            name: "陕西历史博物馆（或大唐西市馆）",
            category: "sight",
            coordinates: [108.9548, 34.2248],
            coverUrl: "/images/china/xian-ancient-city.jpg",
            blurhash: "linear-gradient(135deg, #965730 0%, #dfd2c0 100%)",
            startTime: "09:30",
            durationMin: 130,
            tags: ["国宝重器", "避雨室内", "必去"],
            aiNote: "唐代壁画与何家村窖藏金银器一次看足，室内恒温体验极佳。",
            address: "雁塔区小寨东路91号",
            openHours: "08:30–18:00（周一闭馆）",
            openAlert: "门票需提前 3 天 17:00 整点预约；周一闭馆",
            tips: ["未抢到本馆票可无缝切换至陕历博秦汉馆或西安博物院"],
            estimatedCostYuan: 30,
          },
          {
            id: "xa-6",
            name: "大慈恩寺遗址公园看红墙",
            category: "sight",
            coordinates: [108.9652, 34.2175],
            coverUrl: "/images/china/xian-ancient-city.jpg",
            blurhash: "linear-gradient(135deg, #b84a39 0%, #ebd6c4 100%)",
            startTime: "14:00",
            durationMin: 75,
            tags: ["大雁塔", "静谧公园", "免费"],
            aiNote: "藏在大雁塔东侧的园林角落，大佛殿前仰拍千年古塔最干净。",
            address: "雁塔区慈恩东路",
            openHours: "全天开放",
            tips: ["比北广场游人少七成"],
            estimatedCostYuan: 0,
          },
        ],
      },
      {
        dayIndex: 3,
        date: "12月21日 周一",
        summary: "小雁塔晨钟与老菜场天台慢游",
        items: [
          {
            id: "xa-7",
            name: "西安博物院 & 小雁塔",
            category: "sight",
            coordinates: [108.9382, 34.2401],
            coverUrl: "/images/china/xian-ancient-city.jpg",
            blurhash: "linear-gradient(135deg, #965730 0%, #dfd2c0 100%)",
            startTime: "09:30",
            durationMin: 100,
            tags: ["唐代古塔", "避雨室内", "免费"],
            aiNote: "院内古树成荫，小雁塔与藏品都清幽好逛。",
            address: "碑林区友谊西路72号",
            openHours: "09:00–17:30（周二闭馆）",
            tips: ["适合作为返程前的轻松上午安排"],
            estimatedCostYuan: 0,
          },
          {
            id: "xa-8",
            name: "建国门老菜场街区午餐",
            category: "food",
            coordinates: [108.9635, 34.2535],
            coverUrl: "/images/china/xian-city-wall.jpg",
            blurhash: "linear-gradient(135deg, #c47d4e 0%, #e5d2c0 100%)",
            startTime: "12:00",
            durationMin: 90,
            tags: ["天台咖啡", "本地市井", "美食"],
            aiNote: "逛完传统市集去楼上喝一杯茶饮看城墙，再从容赶高铁。",
            address: "碑林区信义巷5号",
            openHours: "08:00–22:00",
            tips: ["离地铁站步行约 8 分钟"],
            estimatedCostYuan: 52,
          },
        ],
      },
    ]),
    nearbyPois: [
      {
        id: "xa-poi-1",
        name: "西安博物院 & 小雁塔",
        category: "sight",
        coordinates: [108.9382, 34.2401],
        coverUrl: "/images/china/xian-ancient-city.jpg",
        durationMin: 90,
        tags: ["人少免费", "唐塔", "避雨室内"],
        aiNote: "小雁塔晨钟清幽，馆藏三彩腾空马同样精彩且更好预约。",
        openHours: "09:00–17:30（周二闭馆）",
        tips: ["可作为陕历博约满时的极佳替代"],
        estimatedCostYuan: 0,
        address: "碑林区友谊西路72号",
      },
      {
        id: "xa-poi-2",
        name: "建国门老菜场市井文化街区",
        category: "cafe",
        coordinates: [108.9635, 34.2535],
        coverUrl: "/images/china/xian-city-wall.jpg",
        durationMin: 75,
        tags: ["天台咖啡", "老城更新"],
        aiNote: "楼下是烟火菜场，楼上是看城墙的网红天台书店与精酿馆。",
        openHours: "08:00–22:00",
        tips: ["顺城巷步行过来仅 8 分钟"],
        estimatedCostYuan: 48,
        address: "碑林区信义巷5号",
      },
    ],
  },
  {
    id: "chongqing-8d",
    title: "山城立体夜行与江岸索道",
    subtitle: "十八梯梯坎、长江索道过江与南滨路夜景",
    region: "直辖市 · 重庆",
    coverUrl: "/images/china/chongqing-hongyadong.jpg",
    accentKey: "maple",
    destination: {
      name: "重庆",
      themeAccent: ACCENT_PALETTES.maple.hex,
      center: [106.578, 29.558],
    },
    dateRange: { start: "2026-12-26", end: "2026-12-27" },
    pace: "balanced",
    estimatedBudgetYuan: 760,
    likes: 215,
    isCoastal: false,
    themes: ["food", "indoor"],
    recommendedOrigins: [
      { city: "成都·重庆", travelHint: "高铁约 1h" },
      { city: "武汉·郑州", travelHint: "高铁约 4.5h" },
      { city: "广州·深圳", travelHint: "直飞约 2h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "12月26日 周六",
        summary: "母城立体折叠 · 戴家巷崖壁步道、湖广会馆与洪崖洞对岸夜色",
        items: [
          {
            id: "cq-1",
            name: "山城巷仁爱堂与悬崖栈道",
            category: "sight",
            coordinates: [106.5648, 29.5515],
            coverUrl: "/images/china/chongqing-hongyadong.jpg",
            blurhash: "linear-gradient(135deg, #543d3b 0%, #d4b0a2 100%)",
            startTime: "10:00",
            durationMin: 95,
            tags: ["老巷子", "江景栈道", "梯坎"],
            aiNote: "沿着长江边悬空木栈道下行，几乎每拐一个弯都是过江大桥画框。",
            address: "渝中区中兴路234号",
            openHours: "全天开放",
            tips: ["建议从领事巷入口自上而下逛，少爬坡省膝盖"],
            estimatedCostYuan: 15,
          },
          {
            id: "cq-2",
            name: "戴家巷崖壁咖啡与猫咪墙",
            category: "cafe",
            coordinates: [106.5762, 29.5614],
            coverUrl: "/images/china/chongqing-hongyadong.jpg",
            blurhash: "linear-gradient(135deg, #873124 0%, #dfbeaf 100%)",
            startTime: "13:30",
            durationMin: 75,
            tags: ["崖壁咖啡", "嘉陵江", "午后"],
            aiNote: "坐在嘉陵江峭壁露台俯瞰千厮门大桥列车穿过，不必挤进洪崖洞内部。",
            address: "渝中区戴家巷",
            openHours: "10:00–22:30",
            tips: ["顺崖壁楼梯走到底层就是洪崖洞 1 楼江边"],
            estimatedCostYuan: 48,
          },
          {
            id: "cq-3",
            name: "大剧院江滩远拍洪崖洞亮灯",
            category: "sight",
            coordinates: [106.5795, 29.5698],
            coverUrl: "/images/china/chongqing-hongyadong.jpg",
            blurhash: "linear-gradient(135deg, #b84a39 0%, #1d263b 100%)",
            startTime: "18:30",
            durationMin: 80,
            tags: ["夜景全景", "江滩", "黄金蓝调"],
            aiNote: "洪崖洞 18:30 亮灯，从千厮门大桥北岸江滩回望才能收全 11 层吊脚楼。",
            address: "江北区江北嘴大剧院江滩",
            openHours: "全天 · 亮灯 18:30–23:00",
            tips: ["地铁 6 号线大剧院站出站步行 6 分钟即到江滩"],
            estimatedCostYuan: 0,
          },
          {
            id: "cq-4",
            name: "居民楼老火锅与冰汤圆",
            category: "food",
            coordinates: [106.5831, 29.5572],
            coverUrl: "/images/china/chongqing-hongyadong.jpg",
            blurhash: "linear-gradient(135deg, #873124 0%, #c47d4e 100%)",
            startTime: "20:15",
            durationMin: 100,
            tags: ["地道美食", "九宫格", "深夜食堂"],
            aiNote: "避开景区天价店，钻进白象居旁巷子吃一顿牛油老火锅配手搓冰粉。",
            address: "渝中区白象街社区",
            openHours: "11:00–02:00",
            tips: ["微辣已是常规辣度，吃不了辣选微微辣或鸳鸯锅"],
            estimatedCostYuan: 98,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "12月27日 周日",
        summary: "过江视角 · 长江索道、龙门浩老街与交通茶馆",
        items: [
          {
            id: "cq-5",
            name: "龙门浩老街看东水门大桥",
            category: "sight",
            coordinates: [106.5924, 29.5535],
            coverUrl: "/images/china/chongqing-hongyadong.jpg",
            blurhash: "linear-gradient(135deg, #6b382f 0%, #d4b9ab 100%)",
            startTime: "10:00",
            durationMin: 90,
            tags: ["南滨路", "开埠建筑", "清静"],
            aiNote: "青砖老洋房与双层大桥同框，上午游人寥寥非常出片。",
            address: "南岸区南滨路105号",
            openHours: "全天开放",
            tips: ["可从南岸端乘坐长江索道回渝中，排队常比对岸短一半"],
            estimatedCostYuan: 20,
          },
          {
            id: "cq-6",
            name: "罗中立美术馆彩色外墙与室内展",
            category: "sight",
            coordinates: [106.4325, 29.5968],
            coverUrl: "/images/china/chongqing-hongyadong.jpg",
            blurhash: "linear-gradient(135deg, #b84a39 0%, #2e8b8b 100%)",
            startTime: "14:00",
            durationMin: 100,
            tags: ["避雨室内", "当代艺术", "免费"],
            aiNote: "碎瓷砖拼贴巨幅壁画外立面 + 恒温大展厅，雨雾天最值得前往。",
            address: "沙坪坝区大学城熙街川美",
            openHours: "09:30–17:00（周一闭馆）",
            openAlert: "周一闭馆",
            tips: ["地铁 1 号线直达大学城站"],
            estimatedCostYuan: 0,
          },
        ],
      },
    ]),
    nearbyPois: [
      {
        id: "cq-poi-1",
        name: "下浩里老街",
        category: "cafe",
        coordinates: [106.5938, 29.5549],
        coverUrl: "/images/china/chongqing-hongyadong.jpg",
        durationMin: 75,
        tags: ["隐秘巷弄", "手作小店"],
        aiNote: "紧挨龙门浩老街，藏着许多山城文创与竹编书店。",
        openHours: "10:00–22:00",
        tips: ["台阶较多穿防滑平底鞋"],
        estimatedCostYuan: 40,
        address: "南岸区下浩里",
      },
      {
        id: "cq-poi-2",
        name: "三峡博物馆（人民大礼堂对面）",
        category: "sight",
        coordinates: [106.5504, 29.5618],
        coverUrl: "/images/china/chongqing-hongyadong.jpg",
        durationMin: 100,
        tags: ["避雨室内", "免费预约"],
        aiNote: "出门台阶即是重庆人民大礼堂对称全景机位。",
        openHours: "09:00–17:00（周一闭馆）",
        tips: ["馆内《壮丽三峡》展厅非常推荐"],
        estimatedCostYuan: 0,
        address: "渝中区人民路236号",
      },
    ],
  },
  {
    id: "suzhou-canal",
    title: "姑苏水巷与园林借景",
    subtitle: "山塘清晨运河、耦园听评弹与平江路茶食",
    region: "江苏省 · 苏州",
    coverUrl: "/images/china/suzhou-water-town.jpg",
    accentKey: "aurora",
    destination: {
      name: "苏州",
      themeAccent: ACCENT_PALETTES.aurora.hex,
      center: [120.62, 31.318],
    },
    dateRange: { start: "2026-12-12", end: "2026-12-13" },
    pace: "relaxed",
    estimatedBudgetYuan: 710,
    likes: 151,
    isCoastal: true,
    themes: ["ancient", "food", "indoor"],
    recommendedOrigins: [
      { city: "上海", travelHint: "高铁约 0.5h" },
      { city: "北京", travelHint: "高铁约 4.5h" },
      { city: "武汉·郑州", travelHint: "高铁约 4h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "12月12日 周六",
        summary: "白墙黛瓦 · 艺圃喝茶、山塘水岸与平江路评弹夜色",
        items: [
          {
            id: "sz-1",
            name: "艺圃延光阁临水喝早茶",
            category: "sight",
            coordinates: [120.6062, 31.3136],
            coverUrl: "/images/china/suzhou-garden.jpg",
            blurhash: "linear-gradient(135deg, #2e8b8b 0%, #dcdad0 100%)",
            startTime: "09:00",
            durationMin: 85,
            tags: ["小众园林", "临水茶室", "静谧"],
            aiNote: "不到拙政园一半人流，明代水榭茶座直面一池碧水与太湖石。",
            address: "姑苏区文衙弄5号",
            openHours: "07:30–17:30",
            tips: ["门票仅 10 元，早八点半前茶位最多"],
            estimatedCostYuan: 38,
          },
          {
            id: "sz-2",
            name: "山塘街西段原生水巷漫步",
            category: "sight",
            coordinates: [120.5985, 31.3198],
            coverUrl: "/images/china/suzhou-water-town.jpg",
            blurhash: "linear-gradient(135deg, #4f726f 0%, #c8d3cf 100%)",
            startTime: "11:15",
            durationMin: 80,
            tags: ["江南水乡", "乌篷船", "烟火气"],
            aiNote: "绕开商业最密集的东段，从新民桥往西走看真正的水岸居民生活。",
            address: "姑苏区山塘街",
            openHours: "全天开放",
            tips: ["新民桥头向下俯拍山塘河弯道是最经典封面构图"],
            estimatedCostYuan: 0,
          },
          {
            id: "sz-3",
            name: "平江路菉葭巷苏面与评弹",
            category: "food",
            coordinates: [120.6335, 31.3156],
            coverUrl: "/images/china/suzhou-water-town.jpg",
            blurhash: "linear-gradient(135deg, #8a6c50 0%, #efe6d7 100%)",
            startTime: "14:30",
            durationMin: 110,
            tags: ["避雨室内", "吴侬软语", "苏式茶点"],
            aiNote: "午后在百年老茶馆听一段《声声慢》评弹，配一壶碧螺春。",
            address: "姑苏区平江路菉葭巷",
            openHours: "10:00–21:30",
            tips: ["评弹演出 14:00 场次性价比最高，需提前半小时到店"],
            estimatedCostYuan: 88,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "12月13日 周日",
        summary: "贝聿铭建筑诗意 · 苏州博物馆、耦园与金鸡湖畔",
        items: [
          {
            id: "sz-4",
            name: "苏州博物馆本馆",
            category: "sight",
            coordinates: [120.6291, 31.3236],
            coverUrl: "/images/china/suzhou-garden.jpg",
            blurhash: "linear-gradient(135deg, #2e8b8b 0%, #f1f0eb 100%)",
            startTime: "09:30",
            durationMin: 115,
            tags: ["贝聿铭设计", "避雨室内", "几何光影"],
            aiNote: "片石假山与紫藤园把传统园林写进了现代几何建筑里。",
            address: "姑苏区东北街204号",
            openHours: "09:00–17:00（周一闭馆）",
            openAlert: "务必提前 7 天在官方小程序免费预约，周一闭馆",
            tips: ["上午阳光照进主庭院百叶顶时几何投影最清晰"],
            estimatedCostYuan: 0,
          },
          {
            id: "sz-5",
            name: "十全街独立咖啡与双塔市集",
            category: "food",
            coordinates: [120.6312, 31.3038],
            coverUrl: "/images/china/suzhou-water-town.jpg",
            blurhash: "linear-gradient(135deg, #c47d4e 0%, #dce7e3 100%)",
            startTime: "13:00",
            durationMin: 95,
            tags: ["双塔市集", "海棠糕", "咖啡"],
            aiNote: "干净明亮的宝藏市集，蛋饼、酒酿和豆花一站尝遍。",
            address: "姑苏区定慧寺巷双塔市集",
            openHours: "07:30–20:30",
            tips: ["旁边的十全街一侧是乌桕树荫和买手咖啡店"],
            estimatedCostYuan: 55,
          },
        ],
      },
    ]),
    nearbyPois: [
      {
        id: "sz-poi-1",
        name: "耦园东花园游船",
        category: "sight",
        coordinates: [120.6384, 31.3144],
        coverUrl: "/images/china/suzhou-garden.jpg",
        durationMin: 80,
        tags: ["三面临水", "爱情名园"],
        aiNote: "坐摇橹船从城河直接摇到耦园水门，仪式感十足。",
        openHours: "07:30–17:00",
        tips: ["就在平江路东口附近"],
        estimatedCostYuan: 45,
        address: "姑苏区仓街小新桥巷6号",
      },
    ],
  },
  {
    id: "xiamen-island",
    title: "鼓浪屿琴声与环岛海岸线",
    subtitle: "沙坡尾落日、鼓浪屿老别墅与黄厝看海",
    region: "福建省 · 厦门",
    coverUrl: "/images/china/xiamen-gulangyu.jpg",
    accentKey: "cobalt",
    destination: {
      name: "厦门",
      themeAccent: ACCENT_PALETTES.cobalt.hex,
      center: [118.082, 24.448],
    },
    dateRange: { start: "2026-12-19", end: "2026-12-20" },
    pace: "relaxed",
    estimatedBudgetYuan: 890,
    likes: 183,
    isCoastal: true,
    themes: ["coastal", "food", "indoor"],
    recommendedOrigins: [
      { city: "广州·深圳", travelHint: "动车约 3h" },
      { city: "上海", travelHint: "直飞约 1.5h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "12月19日 周六",
        summary: "海岛慢行 · 鼓浪屿日光岩、转角巷弄与沙坡尾避风坞",
        items: [
          {
            id: "xm-1",
            name: "乘轮渡登鼓浪屿内厝澳漫步",
            category: "sight",
            coordinates: [118.0622, 24.4465],
            coverUrl: "/images/china/xiamen-gulangyu.jpg",
            blurhash: "linear-gradient(135deg, #2a6f97 0%, #e8d5c4 100%)",
            startTime: "09:30",
            durationMin: 150,
            tags: ["海岛无车", "百年洋楼", "慢游"],
            aiNote: "从内厝澳码头避开商业主街，穿行鸡山路与鼓新路花墙老别墅。",
            address: "思明区鼓浪屿内厝澳码头",
            openHours: "轮渡 07:10–18:30",
            openAlert: "轮渡船票需提前在「屿见厦门」小程序实名购票",
            tips: ["岛上全程步行，请穿最舒适的鞋"],
            estimatedCostYuan: 35,
          },
          {
            id: "xm-2",
            name: "菽庄花园十二洞天听涛",
            category: "sight",
            coordinates: [118.0642, 24.4408],
            coverUrl: "/images/china/xiamen-gulangyu.jpg",
            blurhash: "linear-gradient(135deg, #2a6f97 0%, #86b8cf 100%)",
            startTime: "13:30",
            durationMin: 80,
            tags: ["海滨园林", "钢琴博物馆", "避雨室内"],
            aiNote: "把大海藏进园林的奇思构景，园内钢琴博物馆可作室内避风停靠点。",
            address: "思明区鼓浪屿港仔后路7号",
            openHours: "08:00–17:30",
            tips: ["四十四桥涨潮时海水就在脚下翻涌"],
            estimatedCostYuan: 30,
          },
          {
            id: "xm-3",
            name: "沙坡尾避风坞落日与沙茶面",
            category: "food",
            coordinates: [118.0865, 24.4375],
            coverUrl: "/images/china/xiamen-shapowei.jpg",
            blurhash: "linear-gradient(135deg, #c47d4e 0%, #2a6f97 100%)",
            startTime: "17:00",
            durationMin: 100,
            tags: ["渔港倒影", "地道小吃", "艺术西区"],
            aiNote: "旧渔船停泊在双子塔倒影下，巷子里一碗热腾腾加料沙茶面最治愈。",
            address: "思明区沙坡尾",
            openHours: "全天开放",
            tips: ["推荐民族路老牌沙茶面配炸五香"],
            estimatedCostYuan: 62,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "12月20日 周日",
        summary: "环岛路蓝海 · 植物园雨林雾森与黄厝海滨骑行",
        items: [
          {
            id: "xm-4",
            name: "黄厝海滩至音乐广场海岸慢骑",
            category: "sight",
            coordinates: [118.1482, 24.4426],
            coverUrl: "/images/china/xiamen-shapowei.jpg",
            blurhash: "linear-gradient(135deg, #2a6f97 0%, #c6e0eb 100%)",
            startTime: "09:30",
            durationMin: 100,
            tags: ["环岛路", "蔚蓝海岸", "骑行"],
            aiNote: "比白城沙滩干净人少的海段，海边木栈道一路伴随棕榈与海风。",
            address: "思明区环岛南路黄厝海滨",
            openHours: "全天开放",
            tips: ["上午顺光海水呈现最饱和的钴蓝色"],
            estimatedCostYuan: 20,
          },
          {
            id: "xm-5",
            name: "十里长堤集美学村看海上地铁",
            category: "sight",
            coordinates: [118.0958, 24.5742],
            coverUrl: "/images/china/xiamen-gulangyu.jpg",
            blurhash: "linear-gradient(135deg, #2a6f97 0%, #e0997e 100%)",
            startTime: "15:00",
            durationMin: 85,
            tags: ["千与千寻地铁", "落日草坪", "嘉庚建筑"],
            aiNote: "地铁 1 号线跨海驶过，在长堤听一场海边草坪吉他弹唱。",
            address: "集美区集美学村十里长堤",
            openHours: "全天开放",
            tips: ["返程前往厦门北站非常近，适合作为周日尾声"],
            estimatedCostYuan: 0,
          },
        ],
      },
      {
        dayIndex: 3,
        date: "12月21日 周一",
        summary: "山海健康步道与八市早茶收尾",
        items: [
          {
            id: "xm-6",
            name: "八市海鲜早市与古早味花生汤",
            category: "food",
            coordinates: [118.0748, 24.4558],
            coverUrl: "/images/china/xiamen-gulangyu.jpg",
            blurhash: "linear-gradient(135deg, #c47d4e 0%, #2a6f97 100%)",
            startTime: "09:30",
            durationMin: 90,
            tags: ["地道小吃", "海鲜早市", "烟火气"],
            aiNote: "顺手打包手撕鸡、满煎糕和阿吉仔饼当伴手礼。",
            address: "思明区开禾路第八市场",
            openHours: "07:00–19:00",
            tips: ["早上去品种最全，海鲜新鲜且人还不算挤"],
            estimatedCostYuan: 58,
          },
          {
            id: "xm-7",
            name: "厦门园林植物园雨林区",
            category: "sight",
            coordinates: [118.1008, 24.4502],
            coverUrl: "/images/china/xiamen-gulangyu.jpg",
            blurhash: "linear-gradient(135deg, #2e8b8b 0%, #d5e4df 100%)",
            startTime: "12:00",
            durationMin: 110,
            tags: ["热带雨林", "多肉植物", "看海俯瞰"],
            aiNote: "西门进南门出下坡最省力，雨林雾森上午阳光照下来非常好看。",
            address: "思明区虎园路25号",
            openHours: "06:30–18:00",
            tips: ["雨林雾森定时开启，进园先看当天时间表"],
            estimatedCostYuan: 30,
          },
        ],
      },
    ]),
    nearbyPois: [
      {
        id: "xm-poi-1",
        name: "故宫鼓浪屿外国文物馆",
        category: "sight",
        coordinates: [118.0615, 24.4488],
        coverUrl: "/images/china/xiamen-gulangyu.jpg",
        durationMin: 75,
        tags: ["避雨室内", "珍宝馆藏"],
        aiNote: "人极少的宝藏分馆，室内空调恒温且可静看西洋钟表与瓷器。",
        openHours: "09:00–17:00（周一闭馆）",
        tips: ["就在内厝澳方向步行 5 分钟"],
        estimatedCostYuan: 50,
        address: "思明区鼓浪屿鼓新路80号",
      },
    ],
  },
  {
    id: "guilin-karst",
    title: "漓江水墨画卷与遇龙河竹筏",
    subtitle: "兴坪二十元背景、遇龙河漂流与十里画廊",
    region: "广西 · 桂林阳朔",
    coverUrl: "/images/china/guilin-li-river.jpg",
    accentKey: "aurora",
    destination: {
      name: "桂林",
      themeAccent: ACCENT_PALETTES.aurora.hex,
      center: [110.46, 24.85],
    },
    dateRange: { start: "2026-12-12", end: "2026-12-13" },
    pace: "relaxed",
    estimatedBudgetYuan: 850,
    likes: 174,
    isCoastal: true,
    themes: ["coastal", "indoor"],
    recommendedOrigins: [
      { city: "广州·深圳", travelHint: "高铁约 2.5h" },
      { city: "成都·重庆", travelHint: "高铁约 4.5h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "12月12日 周六",
        summary: "喀斯特晨光 · 兴坪古镇、20元观景台与老寨山俯瞰大转弯",
        items: [
          {
            id: "gl-1",
            name: "兴坪古镇至20元人民币背景观景台",
            category: "sight",
            coordinates: [110.5256, 24.9228],
            coverUrl: "/images/china/guilin-li-river.jpg",
            blurhash: "linear-gradient(135deg, #2e8b8b 0%, #c6dad6 100%)",
            startTime: "09:30",
            durationMin: 95,
            tags: ["漓江水墨", "喀斯特", "免费"],
            aiNote: "晨雾未散时元宝山群峰层叠如青绿山水，站在江边砾石滩构图最稳。",
            address: "阳朔县兴坪镇漓江畔",
            openHours: "全天开放",
            tips: ["古镇里选一家小店来碗正宗桂林卤粉再沿江走"],
            estimatedCostYuan: 15,
          },
          {
            id: "gl-2",
            name: "老寨山半山亭看漓江第一湾",
            category: "sight",
            coordinates: [110.5298, 24.9284],
            coverUrl: "/images/china/guilin-li-river.jpg",
            blurhash: "linear-gradient(135deg, #226666 0%, #d4e3e0 100%)",
            startTime: "15:30",
            durationMin: 100,
            tags: ["群峰全景", "日落", "轻登山"],
            aiNote: "约 25 分钟石阶上山即可揽尽兴坪大河湾全景，视野震撼。",
            address: "阳朔县兴坪码头旁",
            openHours: "06:00–18:30",
            openAlert: "山顶最后一段较陡，穿防滑鞋并在天黑前下山",
            tips: ["如果同行体力一般，到半山友好亭视野也已极美"],
            estimatedCostYuan: 0,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "12月13日 周日",
        summary: "田园慢漂 · 遇龙河金龙桥竹筏与十里画廊骑行",
        items: [
          {
            id: "gl-3",
            name: "遇龙河水厄底—万景段双人竹筏",
            category: "sight",
            coordinates: [110.4538, 24.7875],
            coverUrl: "/images/china/guilin-yulong-bamboo.jpg",
            blurhash: "linear-gradient(135deg, #2e8b8b 0%, #a5cfc9 100%)",
            startTime: "09:30",
            durationMin: 80,
            tags: ["人工撑筏", "田园倒影", "治愈"],
            aiNote: "纯人工撑竹筏安静无马达声，过堤坝时的微浪是旅程高光。",
            address: "阳朔县遇龙河水厄底码头",
            openHours: "08:00–16:30",
            tips: ["提前一日在景区公众号抢票，穿鞋套防脚面湿水"],
            estimatedCostYuan: 160,
          },
          {
            id: "gl-4",
            name: "十里画廊稻田咖啡歇脚",
            category: "cafe",
            coordinates: [110.4712, 24.7568],
            coverUrl: "/images/china/guilin-yulong-bamboo.jpg",
            blurhash: "linear-gradient(135deg, #5e7f63 0%, #eae5d8 100%)",
            startTime: "13:00",
            durationMin: 85,
            tags: ["避雨室内", "稻田窗景", "电驴漫游"],
            aiNote: "面对喀斯特孤峰群喝冰美式，遇阴雨也能安稳观山色。",
            address: "阳朔县工农桥西侧",
            openHours: "09:30–20:00",
            tips: ["骑电动小车比步行更从容，注意电量"],
            estimatedCostYuan: 48,
          },
        ],
      },
      {
        dayIndex: 3,
        date: "12月14日 周一",
        summary: "象鼻山与东西巷米粉收尾",
        items: [
          {
            id: "gl-5",
            name: "相公山看漓江晨雾弯道",
            category: "sight",
            coordinates: [110.4892, 24.9438],
            coverUrl: "/images/china/guilin-li-river.jpg",
            blurhash: "linear-gradient(135deg, #2e8b8b 0%, #c6dad6 100%)",
            startTime: "08:30",
            durationMin: 90,
            tags: ["山水全景", "轻松登顶"],
            aiNote: "阶梯规整只需 15 分钟登顶，俯瞰漓江经典弯道。",
            address: "阳朔县兴坪镇荷苞山",
            openHours: "05:30–18:30",
            tips: ["比老寨山更好走，带件薄外套"],
            estimatedCostYuan: 60,
          },
          {
            id: "gl-6",
            name: "桂林市区老东江米粉与东西巷",
            category: "food",
            coordinates: [110.2952, 25.2768],
            coverUrl: "/images/china/guilin-li-river.jpg",
            blurhash: "linear-gradient(135deg, #5e7f63 0%, #eae5d8 100%)",
            startTime: "12:30",
            durationMin: 80,
            tags: ["地道卤粉", "老街漫步"],
            aiNote: "二两锅烧牛肉卤粉加酸豆角，吃完逛逛东西巷去桂林站刚好顺路。",
            address: "秀峰区正阳路东西巷",
            openHours: "全天开放",
            tips: ["正宗吃法是先干拌再喝骨头汤"],
            estimatedCostYuan: 28,
          },
        ],
      },
    ]),
    nearbyPois: [
      {
        id: "gl-poi-1",
        name: "相公山观景台",
        category: "sight",
        coordinates: [110.4892, 24.9438],
        coverUrl: "/images/china/guilin-li-river.jpg",
        durationMin: 90,
        tags: ["云海日出", "易登顶"],
        aiNote: "阶梯规整只需 15 分钟登顶，俯瞰漓江甲天下级弯道。",
        openHours: "05:30–18:30",
        tips: ["比老寨山更平坦友好"],
        estimatedCostYuan: 60,
        address: "阳朔县兴坪镇荷苞山",
      },
    ],
  },
  {
    id: "nanjing-qinhuai",
    title: "金陵城墙与秦淮梧桐诗意",
    subtitle: "明城墙落叶、先锋书店与老门东灯火",
    region: "江苏省 · 南京",
    coverUrl: "/images/china/nanjing-qinhuai.jpg",
    accentKey: "maple",
    destination: {
      name: "南京",
      themeAccent: ACCENT_PALETTES.maple.hex,
      center: [118.795, 32.035],
    },
    dateRange: { start: "2026-12-05", end: "2026-12-06" },
    pace: "balanced",
    estimatedBudgetYuan: 690,
    likes: 147,
    isCoastal: true,
    themes: ["ancient", "food", "indoor"],
    recommendedOrigins: [
      { city: "上海", travelHint: "高铁约 1h" },
      { city: "北京", travelHint: "高铁约 3.5h" },
      { city: "武汉·郑州", travelHint: "高铁约 3h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "12月5日 周六",
        summary: "城南烟火 · 老门东青砖巷、中华门城堡与外秦淮河落日",
        items: [
          {
            id: "nj-1",
            name: "中华门瓮城与明城墙南段",
            category: "sight",
            coordinates: [118.7815, 32.0128],
            coverUrl: "/images/china/nanjing-qinhuai.jpg",
            blurhash: "linear-gradient(135deg, #7d4c3e 0%, #d8c8bc 100%)",
            startTime: "10:00",
            durationMin: 90,
            tags: ["世界遗产级城墙", "历史厚重", "藏兵洞"],
            aiNote: "600 年砖铭铭文清晰可见，城墙上俯瞰秦淮河画舫穿行极美。",
            address: "秦淮区中华门城堡",
            openHours: "08:30–20:30",
            tips: ["从中华门走到集庆门段人少且树影斑驳"],
            estimatedCostYuan: 50,
          },
          {
            id: "nj-2",
            name: "老门东梅花糕与鸭血粉丝",
            category: "food",
            coordinates: [118.7892, 32.0138],
            coverUrl: "/images/china/nanjing-qinhuai.jpg",
            blurhash: "linear-gradient(135deg, #b84a39 0%, #f0d7c7 100%)",
            startTime: "12:30",
            durationMin: 95,
            tags: ["老城美食", "木构街巷", "先锋骏惠书屋"],
            aiNote: "边逛明清徽派木雕老宅边打卡先锋书店骏惠书屋分号。",
            address: "秦淮区剪子巷老门东",
            openHours: "全天开放",
            tips: ["去金陵美术馆旁边的小巷喝烤鸭汤包不排队"],
            estimatedCostYuan: 68,
          },
          {
            id: "nj-3",
            name: "外秦淮河水上游船夜航",
            category: "sight",
            coordinates: [118.7915, 32.0196],
            coverUrl: "/images/china/nanjing-qinhuai.jpg",
            blurhash: "linear-gradient(135deg, #2d3e50 0%, #c47d4e 100%)",
            startTime: "18:00",
            durationMin: 60,
            tags: ["秦淮灯影", "水上视角", "夜景"],
            aiNote: "比内秦淮更开阔的城墙倒影航线，晚风轻拂看灯笼映水。",
            address: "秦淮区夫子庙泮池码头",
            openHours: "09:00–21:30",
            tips: ["选外秦淮航线视野更有城墙纵深感"],
            estimatedCostYuan: 80,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "12月6日 周日",
        summary: "梧桐大道 · 博物院、颐和路公馆区与先锋书店总店",
        items: [
          {
            id: "nj-4",
            name: "南京博物院（避雨文化主线）",
            category: "sight",
            coordinates: [118.8245, 32.0402],
            coverUrl: "/images/china/nanjing-qinhuai.jpg",
            blurhash: "linear-gradient(135deg, #965730 0%, #d8d0c5 100%)",
            startTime: "09:30",
            durationMin: 130,
            tags: ["避雨室内", "民国馆", "三大博物馆之一"],
            aiNote: "历史馆、特展馆与地下民国街无缝串联，值得留足两小时。",
            address: "玄武区中山东路321号",
            openHours: "09:00–17:00（周一闭馆）",
            openAlert: "免费但须提前 7 天 18:00 放票时预约，周一闭馆",
            tips: ["地下民国馆记得抬头看复刻老火车站与邮局"],
            estimatedCostYuan: 0,
          },
          {
            id: "nj-5",
            name: "颐和路梧桐与先锋书店五台山店",
            category: "cafe",
            coordinates: [118.7695, 32.0628],
            coverUrl: "/images/china/nanjing-qinhuai.jpg",
            blurhash: "linear-gradient(135deg, #b84a39 0%, #e4d8ca 100%)",
            startTime: "14:00",
            durationMin: 95,
            tags: ["避雨室内", "最美书店", "民国洋房"],
            aiNote: "防空洞改造的十字走廊书店，适合寄出此次周末的明信片。",
            address: "鼓楼区广州路173号",
            openHours: "10:00–21:00",
            tips: ["第 11 届、12 届公馆区片区顺路步行 10 分钟可达"],
            estimatedCostYuan: 45,
          },
        ],
      },
    ]),
    nearbyPois: [
      {
        id: "nj-poi-1",
        name: "玄武湖台城段环湖步道",
        category: "sight",
        coordinates: [118.7975, 32.0672],
        coverUrl: "/images/china/nanjing-qinhuai.jpg",
        durationMin: 70,
        tags: ["湖城相依", "鸡鸣寺旁", "免费"],
        aiNote: "紫金山、鸡鸣寺药师塔与玄武湖同框的经典视角。",
        openHours: "全天开放",
        tips: ["解放门登城口就在旁边"],
        estimatedCostYuan: 0,
        address: "玄武区玄武巷1号",
      },
    ],
  },
  {
    id: "luoyang-grottoes",
    title: "盛唐龙门石窟与洛阳水席慢行",
    subtitle: "卢舍那大佛、白马寺殿堂与洛邑古城夜色",
    region: "河南省 · 洛阳",
    coverUrl: "/images/china/luoyang-longmen.jpg",
    accentKey: "sand",
    destination: {
      name: "洛阳",
      themeAccent: ACCENT_PALETTES.sand.hex,
      center: [112.46, 34.61],
    },
    dateRange: { start: "2026-12-12", end: "2026-12-13" },
    pace: "balanced",
    estimatedBudgetYuan: 640,
    likes: 139,
    isCoastal: false,
    themes: ["ancient", "food", "indoor"],
    recommendedOrigins: [
      { city: "北京", travelHint: "高铁约 3.5h" },
      { city: "武汉·郑州", travelHint: "高铁约 1h" },
      { city: "西安·成都", travelHint: "高铁约 1.5h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "12月12日 周六",
        summary: "伊阙佛光 · 龙门西山石窟、香山寺眺望与牛肉汤暖胃",
        items: [
          {
            id: "ly-1",
            name: "龙门石窟西山石窟与奉先寺",
            category: "sight",
            coordinates: [112.4712, 34.5568],
            coverUrl: "/images/china/luoyang-longmen.jpg",
            blurhash: "linear-gradient(135deg, #8e7861 0%, #dcd4c6 100%)",
            startTime: "09:30",
            durationMin: 140,
            tags: ["世界文化遗产", "卢舍那大佛", "震撼"],
            aiNote: "上午顺光清晰仰望 17 米卢舍那大佛微笑面容，伊水两岸风物绝佳。",
            address: "洛龙区龙门中街13号",
            openHours: "08:00–17:30",
            tips: ["务必请讲解或租电子导览；西山看完过漫水桥到东山看全景"],
            estimatedCostYuan: 90,
          },
          {
            id: "ly-2",
            name: "老城十字街喝热汤与不翻汤",
            category: "food",
            coordinates: [112.4685, 34.6775],
            coverUrl: "/images/china/luoyang-longmen.jpg",
            blurhash: "linear-gradient(135deg, #c47d4e 0%, #f0dfc8 100%)",
            startTime: "13:30",
            durationMin: 80,
            tags: ["洛阳味道", "暖胃", "平价"],
            aiNote: "午后避开晚市喧嚣，来碗连汤肉片或浆面条暖透身心。",
            address: "老城区西大街",
            openHours: "07:00–22:00",
            tips: ["洛阳人喝汤通常在上午，午后也有招牌老店持续供应"],
            estimatedCostYuan: 42,
          },
          {
            id: "ly-3",
            name: "洛邑古城文峰塔夜景",
            category: "sight",
            coordinates: [112.4738, 34.6752],
            coverUrl: "/images/china/luoyang-longmen.jpg",
            blurhash: "linear-gradient(135deg, #873124 0%, #d4a678 100%)",
            startTime: "18:00",
            durationMin: 90,
            tags: ["免费预约", "古风灯影", "夜景"],
            aiNote: "新潭水影映衬宋代文峰塔与古戏台，灯火层次丰富。",
            address: "老城区九都东路",
            openHours: "09:00–22:30",
            tips: ["提前一天免费线上预约入园二维码"],
            estimatedCostYuan: 0,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "12月13日 周日",
        summary: "大河文明 · 洛阳博物馆与古墓博物馆（全室内恒温）",
        items: [
          {
            id: "ly-4",
            name: "洛阳博物馆看曹魏白玉杯",
            category: "sight",
            coordinates: [112.4445, 34.6425],
            coverUrl: "/images/china/luoyang-longmen.jpg",
            blurhash: "linear-gradient(135deg, #965730 0%, #e5dcd0 100%)",
            startTime: "09:30",
            durationMin: 120,
            tags: ["避雨室内", "唐三彩", "免费预约"],
            aiNote: "十三朝古都精华浓缩于此，二楼珍宝馆唐三彩黑釉马极其惊艳。",
            address: "洛龙区聂泰路",
            openHours: "09:00–17:00（周一闭馆）",
            openAlert: "周一闭馆，提前在微信预约免费门票",
            tips: ["博物馆旁就是隋唐城遗址植物园，顺路很近"],
            estimatedCostYuan: 0,
          },
        ],
      },
    ]),
    nearbyPois: [
      {
        id: "ly-poi-1",
        name: "白马寺国际佛殿苑",
        category: "sight",
        coordinates: [112.6012, 34.7235],
        coverUrl: "/images/china/luoyang-longmen.jpg",
        durationMin: 110,
        tags: ["中国第一古刹", "多国风格"],
        aiNote: "中国第一座官办寺院，一次看齐中、印、泰、缅四国佛殿建筑。",
        openHours: "07:40–18:00",
        tips: ["可坐地铁 1 号线转专线公交前往"],
        estimatedCostYuan: 35,
        address: "洛龙区洛白路6号",
      },
    ],
  },
  {
    id: "qinhuangdao-coast",
    title: "北戴河极简建筑与冬日海浪",
    subtitle: "阿那亚孤独图书馆、鸽子窝日出与蔚蓝海岸",
    region: "河北省 · 秦皇岛",
    coverUrl: "/images/china/qinhuangdao-beidaihe.jpg",
    accentKey: "cobalt",
    destination: {
      name: "秦皇岛",
      themeAccent: ACCENT_PALETTES.cobalt.hex,
      center: [119.455, 39.775],
    },
    dateRange: { start: "2026-12-05", end: "2026-12-06" },
    pace: "relaxed",
    estimatedBudgetYuan: 580,
    likes: 158,
    isCoastal: true,
    themes: ["coastal", "indoor"],
    recommendedOrigins: [
      { city: "北京", travelHint: "高铁约 2h" },
      { city: "天津·石家庄", travelHint: "高铁约 2h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "12月5日 周六",
        summary: "京津冀 2h 直达看海 · 蔚蓝海岸猫的天空之城与鸽子窝退潮",
        items: [
          {
            id: "qhd-1",
            name: "鸽子窝公园滩涂与大潮坪",
            category: "sight",
            coordinates: [119.5182, 39.8406],
            coverUrl: "/images/china/qinhuangdao-beidaihe.jpg",
            blurhash: "linear-gradient(135deg, #2a6f97 0%, #d4e6f1 100%)",
            startTime: "10:30",
            durationMin: 90,
            tags: ["滩涂海鸥", "退潮赶海", "轻松"],
            aiNote: "冬日北戴河几乎没有喧嚣游客，大潮坪栈道与红嘴鸥共处静谧海域。",
            address: "北戴河区鸽赤路25号",
            openHours: "05:30–18:00",
            tips: ["退潮时段可在湿地滩涂拍天空之镜倒影"],
            estimatedCostYuan: 25,
          },
          {
            id: "qhd-2",
            name: "老虎石海上公园与海鲜饺子",
            category: "food",
            coordinates: [119.4985, 39.8195],
            coverUrl: "/images/china/qinhuangdao-beidaihe.jpg",
            blurhash: "linear-gradient(135deg, #215b7d 0%, #e7d8c9 100%)",
            startTime: "13:00",
            durationMin: 95,
            tags: ["皮皮虾饺子", "礁石海岸", "高性价比"],
            aiNote: "热腾腾皮皮虾与鲅鱼水饺配紫菜蛋花汤，海边午饭人均不到 60 元。",
            address: "北戴河区保二路",
            openHours: "10:00–21:00",
            tips: ["淡季部分季节性店铺休息，优先找常年营业老店"],
            estimatedCostYuan: 58,
          },
          {
            id: "qhd-3",
            name: "蔚蓝海岸海边书店与灯塔",
            category: "cafe",
            coordinates: [119.3965, 39.7392],
            coverUrl: "/images/china/qinhuangdao-beidaihe.jpg",
            blurhash: "linear-gradient(135deg, #2a6f97 0%, #b8d8e6 100%)",
            startTime: "15:30",
            durationMin: 100,
            tags: ["避雨室内", "落地窗看海", "免费进园"],
            aiNote: "落地玻璃正对金色沙滩与白色栈桥，室内壁炉与热拿铁治愈寒意。",
            address: "北戴河新区蔚蓝海岸",
            openHours: "09:30–20:00",
            tips: ["猫的天空之城免预约入园，对非住客同样友好"],
            estimatedCostYuan: 46,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "12月6日 周日",
        summary: "建筑美学 · 孤独图书馆、沙丘美术馆与早班返程衔接",
        items: [
          {
            id: "qhd-4",
            name: "阿那亚孤独图书馆与海边礼堂",
            category: "sight",
            coordinates: [119.3735, 39.7118],
            coverUrl: "/images/china/qinhuangdao-beidaihe.jpg",
            blurhash: "linear-gradient(135deg, #3c586b 0%, #e4ded4 100%)",
            startTime: "09:30",
            durationMin: 120,
            tags: ["极简建筑", "避雨室内", "海浪"],
            aiNote: "清水混凝土建筑与北戴河清冷海岸线天衣无缝，适合沉浸阅读。",
            address: "昌黎县黄金海岸阿那亚社区",
            openHours: "09:00–17:30（周一闭馆）",
            openAlert: "需提前在阿那亚 App 预约图书馆或沙丘美术馆门票进入社区",
            tips: ["周日 16:00 前从社区出发前往北戴河站，可稳妥接驳晚前高铁"],
            estimatedCostYuan: 80,
          },
        ],
      },
    ]),
    nearbyPois: [
      {
        id: "qhd-poi-1",
        name: "UCCA 沙丘美术馆",
        category: "sight",
        coordinates: [119.3742, 39.7135],
        coverUrl: "/images/china/qinhuangdao-beidaihe.jpg",
        durationMin: 75,
        tags: ["避雨室内", "地下洞穴建筑"],
        aiNote: "埋藏在沙丘之下的洞穴式美术馆，天窗将海光引入展厅。",
        openHours: "09:30–17:00（周一闭馆）",
        tips: ["凭美术馆预约票即可免社区入住进入"],
        estimatedCostYuan: 60,
        address: "昌黎县阿那亚海滩北侧",
      },
    ],
  },
  {
    id: "hangzhou-wuzhen-3d",
    title: "西湖龙井与乌镇水乡三日慢游",
    subtitle: "环湖漫步、茶园品茗、乌镇夜游与水乡早茶",
    region: "浙江省 · 杭州 / 乌镇",
    coverUrl: "/images/china/hangzhou-westlake-hd.jpg",
    accentKey: "aurora",
    destination: {
      name: "杭州·乌镇",
      themeAccent: ACCENT_PALETTES.aurora.hex,
      center: [120.155, 30.274],
    },
    dateRange: { start: "2027-01-01", end: "2027-01-03" },
    pace: "balanced",
    estimatedBudgetYuan: 1980,
    likes: 186,
    themes: ["ancient", "food", "indoor"],
    recommendedOrigins: [
      { city: "北京", travelHint: "高铁约 4.5h" },
      { city: "上海", travelHint: "高铁约 1h" },
      { city: "广州·深圳", travelHint: "航班约 2h" },
      { city: "成都·重庆", travelHint: "航班约 2.5h" },
      { city: "武汉·郑州", travelHint: "高铁约 4h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "1月1日 周五",
        summary: "西湖经典环线 · 断桥、龙井茶田与河坊街夜宴",
        items: [
          {
            id: "hzwz-1",
            name: "断桥残雪与白堤漫步",
            category: "sight",
            coordinates: [120.151, 30.257],
            coverUrl: "/images/china/hangzhou-westlake-hd.jpg",
            blurhash: "linear-gradient(135deg, #507b77 0%, #d7e5d8 100%)",
            startTime: "09:00",
            durationMin: 90,
            tags: ["西湖经典", "湖景", "轻松步行"],
            aiNote: "从北山街进入断桥，沿白堤走到孤山，上午光线柔和且人流相对分散。",
            address: "杭州市西湖区白堤",
            openHours: "全天开放",
            tips: ["湖边风大，冬季建议带防风外套"],
            estimatedCostYuan: 0,
          },
          {
            id: "hzwz-2",
            name: "龙井村茶田与炒茶体验",
            category: "cafe",
            coordinates: [120.123, 30.221],
            coverUrl: "/images/china/hangzhou-longjing-tea.jpg",
            blurhash: "linear-gradient(135deg, #537a4d 0%, #e4ddb4 100%)",
            startTime: "11:10",
            durationMin: 105,
            tags: ["龙井茶", "茶田", "慢体验"],
            aiNote: "沿九溪方向进入龙井村，避开主路旅行团，在茶农小院体验当季炒茶。",
            address: "杭州市西湖区龙井村",
            openHours: "茶院约 09:00–18:00",
            tips: ["先确认品茶与炒茶体验价格，再选择茶院"],
            estimatedCostYuan: 88,
          },
          {
            id: "hzwz-3",
            name: "河坊街与南宋御街晚餐",
            category: "food",
            coordinates: [120.169, 30.242],
            coverUrl: "/images/china/hangzhou-west-lake.jpg",
            blurhash: "linear-gradient(135deg, #9a573d 0%, #efd3a5 100%)",
            startTime: "18:00",
            durationMin: 95,
            tags: ["杭帮菜", "历史街区", "夜游"],
            aiNote: "先吃东坡肉、龙井虾仁与片儿川，再沿南宋御街步行消食。",
            address: "杭州市上城区河坊街",
            openHours: "街区全天 · 餐馆约 10:30–22:00",
            tips: ["主街小吃价格偏高，可转进高银街选择本地餐馆"],
            estimatedCostYuan: 120,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "1月2日 周六",
        summary: "湖西人文与湿地 · 灵隐、西溪、湖滨夜色",
        items: [
          {
            id: "hzwz-4",
            name: "灵隐飞来峰与古寺建筑",
            category: "sight",
            coordinates: [120.102, 30.241],
            coverUrl: "/images/china/hangzhou-longjing-tea.jpg",
            blurhash: "linear-gradient(135deg, #3e5d49 0%, #d8d2b5 100%)",
            startTime: "08:30",
            durationMin: 125,
            tags: ["古寺", "石窟造像", "文化"],
            aiNote: "先看飞来峰石刻，再进入灵隐寺，上午人少且更适合安静游览。",
            address: "杭州市西湖区法云弄1号",
            openHours: "飞来峰 07:30–17:30",
            tips: ["飞来峰景区与灵隐寺需分别购票"],
            estimatedCostYuan: 75,
          },
          {
            id: "hzwz-5",
            name: "西溪湿地芦荡与摇橹船",
            category: "sight",
            coordinates: [120.063, 30.271],
            coverUrl: "/images/china/hangzhou-west-lake.jpg",
            blurhash: "linear-gradient(135deg, #6f8870 0%, #dfe5cf 100%)",
            startTime: "13:30",
            durationMin: 135,
            tags: ["湿地", "摇橹船", "自然"],
            aiNote: "选择周家村入口，乘摇橹船穿过芦苇水道，比步行更省体力。",
            address: "杭州市西湖区天目山路518号",
            openHours: "08:00–17:30",
            tips: ["船票另计，提前确认返程码头"],
            estimatedCostYuan: 100,
          },
          {
            id: "hzwz-6",
            name: "湖滨银泰与西湖音乐喷泉",
            category: "food",
            coordinates: [120.162, 30.25],
            coverUrl: "/images/china/hangzhou-westlake-hd.jpg",
            blurhash: "linear-gradient(135deg, #546a75 0%, #e9d6c4 100%)",
            startTime: "19:00",
            durationMin: 90,
            tags: ["湖滨夜景", "商圈", "夜宵"],
            aiNote: "晚餐后步行到湖滨，观看夜间灯光与音乐喷泉，再回酒店休息。",
            address: "杭州市上城区湖滨步行街",
            openHours: "商圈约 10:00–22:00",
            tips: ["音乐喷泉场次以当日公告为准"],
            estimatedCostYuan: 110,
          },
        ],
      },
      {
        dayIndex: 3,
        date: "1月3日 周日",
        summary: "乌镇水乡一整天 · 东栅晨景、西栅慢游与水乡晚宴",
        items: [
          {
            id: "hzwz-7",
            name: "乌镇东栅晨间水巷",
            category: "sight",
            coordinates: [120.487, 30.746],
            coverUrl: "/images/china/suzhou-water-town.jpg",
            blurhash: "linear-gradient(135deg, #5c7772 0%, #e7dfca 100%)",
            startTime: "09:00",
            durationMin: 115,
            tags: ["江南水乡", "晨景", "古桥"],
            aiNote: "先逛东栅，旅行团尚未集中，能看清临水木屋和传统作坊。",
            address: "嘉兴市桐乡市乌镇东栅景区",
            openHours: "约 08:00–17:30",
            tips: ["东西栅联票更划算，保留纸质票便于核验"],
            estimatedCostYuan: 110,
          },
          {
            id: "hzwz-8",
            name: "乌镇西栅摇橹船与夜色",
            category: "sight",
            coordinates: [120.483, 30.744],
            coverUrl: "/images/china/suzhou-water-town.jpg",
            blurhash: "linear-gradient(135deg, #304f5b 0%, #d8c9a8 100%)",
            startTime: "13:30",
            durationMin: 165,
            tags: ["西栅", "摇橹船", "夜景"],
            aiNote: "下午入西栅慢逛书院与染坊，傍晚乘船看两岸灯火亮起。",
            address: "嘉兴市桐乡市乌镇西栅景区",
            openHours: "约 09:00–22:00",
            tips: ["返程时间较晚，建议提前确认末班高铁或安排住宿"],
            estimatedCostYuan: 150,
          },
          {
            id: "hzwz-9",
            name: "水乡糟卤与白水鱼晚餐",
            category: "food",
            coordinates: [120.484, 30.745],
            coverUrl: "/images/china/suzhou-garden.jpg",
            blurhash: "linear-gradient(135deg, #835d43 0%, #ead8b8 100%)",
            startTime: "18:30",
            durationMin: 90,
            tags: ["水乡菜", "白水鱼", "家庭聚餐"],
            aiNote: "选择临河小馆，点清蒸白水鱼、酱鸭和时令青菜，口味清淡。",
            address: "乌镇西栅景区内临河餐馆",
            openHours: "约 11:00–21:30",
            tips: ["景区内餐饮价格较高，先确认菜单标价"],
            estimatedCostYuan: 130,
          },
        ],
      },
    ]),
  },
  {
    id: "xian-huashan-3d",
    title: "西安城墙与华山云海三日行",
    subtitle: "长安夜色、兵马俑深度讲解与华山索道登顶",
    region: "陕西省 · 西安 / 华山",
    coverUrl: "/images/china/xian-ancient-city.jpg",
    accentKey: "sand",
    destination: {
      name: "西安·华山",
      themeAccent: ACCENT_PALETTES.sand.hex,
      center: [108.948, 34.263],
    },
    dateRange: { start: "2027-01-09", end: "2027-01-11" },
    pace: "packed",
    estimatedBudgetYuan: 1760,
    likes: 172,
    themes: ["ancient", "food", "indoor"],
    recommendedOrigins: [
      { city: "北京", travelHint: "高铁约 4.5h" },
      { city: "上海", travelHint: "高铁约 6h / 航班约 2.5h" },
      { city: "广州·深圳", travelHint: "航班约 3h" },
      { city: "成都·重庆", travelHint: "高铁约 4h" },
      { city: "武汉·郑州", travelHint: "高铁约 2–4h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "1月9日 周六",
        summary: "长安古城中轴 · 城墙骑行、回民街与大唐夜色",
        items: [
          {
            id: "xahs-1",
            name: "西安城墙永宁门骑行",
            category: "sight",
            coordinates: [108.943, 34.262],
            coverUrl: "/images/china/xian-city-wall.jpg",
            blurhash: "linear-gradient(135deg, #7a5b47 0%, #e5d0b2 100%)",
            startTime: "09:00",
            durationMin: 120,
            tags: ["城墙", "骑行", "城市全景"],
            aiNote: "从永宁门登城租车，骑行半圈后原门归还，既能看全景又不必暴晒。",
            address: "西安市碑林区南大街2号",
            openHours: "08:00–22:00",
            tips: ["冬季城墙上风大，手套和防风衣很有用"],
            estimatedCostYuan: 54,
          },
          {
            id: "xahs-2",
            name: "回民街与洒金桥小吃",
            category: "food",
            coordinates: [108.94, 34.264],
            coverUrl: "/images/china/xian-ancient-city.jpg",
            blurhash: "linear-gradient(135deg, #9d4f32 0%, #efd19d 100%)",
            startTime: "12:00",
            durationMin: 100,
            tags: ["肉夹馍", "泡馍", "小吃"],
            aiNote: "避开主街最拥挤摊位，转到洒金桥找本地人常去的小店。",
            address: "西安市莲湖区洒金桥",
            openHours: "约 09:00–22:00",
            tips: ["先少量尝试再决定，不要一次在多家店点主食"],
            estimatedCostYuan: 95,
          },
          {
            id: "xahs-3",
            name: "大雁塔与大唐不夜城",
            category: "sight",
            coordinates: [108.964, 34.2],
            coverUrl: "/images/china/xian-ancient-city.jpg",
            blurhash: "linear-gradient(135deg, #8c432e 0%, #edc77f 100%)",
            startTime: "18:00",
            durationMin: 120,
            tags: ["夜游", "唐风建筑", "灯光"],
            aiNote: "傍晚看大雁塔，天黑后沿不夜城步行，灯亮后的氛围更完整。",
            address: "西安市雁塔区慈恩路",
            openHours: "街区全天 · 夜间演出以公告为准",
            tips: ["周末夜间人流大，提前约定集合点"],
            estimatedCostYuan: 80,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "1月10日 周日",
        summary: "临潼秦唐历史线 · 兵马俑、华清宫与临潼晚餐",
        items: [
          {
            id: "xahs-4",
            name: "秦始皇帝陵博物院兵马俑",
            category: "sight",
            coordinates: [109.278, 34.385],
            coverUrl: "/images/china/xian-ancient-city.jpg",
            blurhash: "linear-gradient(135deg, #5a5344 0%, #d8c8a7 100%)",
            startTime: "08:30",
            durationMin: 160,
            tags: ["兵马俑", "世界遗产", "深度讲解"],
            aiNote: "先看一号坑再按铜车马与二三号坑顺序游览，预约讲解更容易理解。",
            address: "西安市临潼区秦陵北路",
            openHours: "08:30–17:00",
            tips: ["提前实名预约，拒绝景区外揽客的“快速通道”"],
            estimatedCostYuan: 120,
          },
          {
            id: "xahs-5",
            name: "华清宫与骊山脚下",
            category: "sight",
            coordinates: [109.214, 34.364],
            coverUrl: "/images/china/xian-city-wall.jpg",
            blurhash: "linear-gradient(135deg, #7c5946 0%, #e3ccb0 100%)",
            startTime: "13:30",
            durationMin: 115,
            tags: ["唐宫", "历史", "园林"],
            aiNote: "重点看海棠汤与五间厅，骊山部分量力而行，给返程留余量。",
            address: "西安市临潼区华清路38号",
            openHours: "07:00–18:00",
            tips: ["园区讲解与《长恨歌》演出需单独预约"],
            estimatedCostYuan: 120,
          },
          {
            id: "xahs-6",
            name: "临潼石榴园与关中晚餐",
            category: "food",
            coordinates: [109.21, 34.36],
            coverUrl: "/images/china/xian-ancient-city.jpg",
            blurhash: "linear-gradient(135deg, #8d5a39 0%, #edd2a3 100%)",
            startTime: "18:00",
            durationMin: 95,
            tags: ["关中菜", "石榴", "本地风味"],
            aiNote: "品尝葫芦鸡、甑糕和时令石榴饮品，饭后回西安市区。",
            address: "西安市临潼区秦唐大道",
            openHours: "餐馆约 10:30–21:00",
            tips: ["返回市区车程约一小时，注意末班公共交通"],
            estimatedCostYuan: 100,
          },
        ],
      },
      {
        dayIndex: 3,
        date: "1月11日 周一",
        summary: "西岳华山大环线 · 西峰索道、主峰与山脚温泉晚餐",
        items: [
          {
            id: "xahs-7",
            name: "华山游客中心与西峰索道",
            category: "transit",
            coordinates: [110.083, 34.475],
            coverUrl: "/images/china/xian-ancient-city.jpg",
            blurhash: "linear-gradient(135deg, #56656b 0%, #d6d8d0 100%)",
            startTime: "07:30",
            durationMin: 75,
            tags: ["索道", "华山", "省力上山"],
            aiNote: "选择西上西下可节省体力，提前查看索道检修和天气公告。",
            address: "渭南市华阴市华山游客中心",
            openHours: "索道约 07:00–18:00",
            tips: ["冬季根据结冰情况准备防滑鞋套"],
            estimatedCostYuan: 140,
          },
          {
            id: "xahs-8",
            name: "华山主峰与长空栈道观景",
            category: "sight",
            coordinates: [110.087, 34.472],
            coverUrl: "/images/china/guilin-li-river.jpg",
            blurhash: "linear-gradient(135deg, #687783 0%, #e3ddd0 100%)",
            startTime: "09:00",
            durationMin: 190,
            tags: ["云海", "主峰", "冬日山景"],
            aiNote: "体力一般时不挑战险道，只走西峰、南峰和东峰观景即可。",
            address: "渭南市华阴市华山风景名胜区",
            openHours: "景区约 07:00–18:00",
            tips: ["山上餐饮选择少，自备热水和高热量零食"],
            estimatedCostYuan: 0,
          },
          {
            id: "xahs-9",
            name: "华山脚下温泉与关中家宴",
            category: "food",
            coordinates: [110.088, 34.495],
            coverUrl: "/images/china/xian-city-wall.jpg",
            blurhash: "linear-gradient(135deg, #9a5f43 0%, #ecd0a9 100%)",
            startTime: "16:00",
            durationMin: 120,
            tags: ["温泉", "关中家宴", "返程补给"],
            aiNote: "下山后吃饭泡温泉缓解疲劳，再乘傍晚高铁返程。",
            address: "华阴市华山景区游客中心周边",
            openHours: "温泉约 10:00–22:00",
            tips: ["如果返程时间紧，优先保证晚餐和去高铁站的车程"],
            estimatedCostYuan: 160,
          },
        ],
      },
    ]),
  },
  {
    id: "guilin-yangshuo-3d",
    title: "漓江竹筏与阳朔田园三日度假",
    subtitle: "兴坪山水、遇龙河骑行、银子岩与桂花宴",
    region: "广西 · 桂林 / 阳朔",
    coverUrl: "/images/china/guilin-li-river.jpg",
    accentKey: "aurora",
    destination: {
      name: "桂林·阳朔",
      themeAccent: ACCENT_PALETTES.aurora.hex,
      center: [110.29, 25.27],
    },
    dateRange: { start: "2027-01-16", end: "2027-01-18" },
    pace: "relaxed",
    estimatedBudgetYuan: 1820,
    likes: 164,
    themes: ["food", "indoor", "ancient"],
    recommendedOrigins: [
      { city: "北京", travelHint: "航班约 3.5h" },
      { city: "上海", travelHint: "航班约 2.5h" },
      { city: "广州·深圳", travelHint: "高铁约 3h" },
      { city: "成都·重庆", travelHint: "高铁约 4h" },
      { city: "武汉·郑州", travelHint: "高铁约 4h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "1月16日 周六",
        summary: "桂林城徽与两江四湖 · 象鼻山、东西巷和夜游",
        items: [
          {
            id: "glyj-1",
            name: "象鼻山与漓江江畔",
            category: "sight",
            coordinates: [110.296, 25.267],
            coverUrl: "/images/china/guilin-li-river.jpg",
            blurhash: "linear-gradient(135deg, #3f7a70 0%, #d6e6d5 100%)",
            startTime: "09:00",
            durationMin: 80,
            tags: ["桂林城徽", "江景", "轻松"],
            aiNote: "从景区正门进入后直接到观景台，冬季水位较低但远山层次更清晰。",
            address: "桂林市象山区滨江路1号",
            openHours: "约 06:30–21:30",
            tips: ["不必额外购买园内高价拍照服务"],
            estimatedCostYuan: 0,
          },
          {
            id: "glyj-2",
            name: "东西巷与靖江王城街区",
            category: "cafe",
            coordinates: [110.297, 25.283],
            coverUrl: "/images/china/guilin-yulong-bamboo.jpg",
            blurhash: "linear-gradient(135deg, #68704d 0%, #e8dfc7 100%)",
            startTime: "11:00",
            durationMin: 105,
            tags: ["历史街区", "桂花糕", "咖啡"],
            aiNote: "在东西巷慢逛老建筑，找一家桂花主题小店歇脚，不必赶景点。",
            address: "桂林市秀峰区东西巷",
            openHours: "街区全天 · 店铺约 10:00–22:00",
            tips: ["正餐可去附近居民区餐馆，价格更友好"],
            estimatedCostYuan: 80,
          },
          {
            id: "glyj-3",
            name: "两江四湖夜游与日月双塔",
            category: "sight",
            coordinates: [110.29, 25.28],
            coverUrl: "/images/china/guilin-li-river.jpg",
            blurhash: "linear-gradient(135deg, #264f61 0%, #e1c98b 100%)",
            startTime: "18:30",
            durationMin: 100,
            tags: ["夜游", "灯光", "双塔"],
            aiNote: "乘船或沿湖步行均可，夜间灯光映水是桂林最轻松的夜景体验。",
            address: "桂林市秀峰区杉湖北路",
            openHours: "夜游约 18:30–21:30",
            tips: ["船票提前预订，临水步行免费但注意保暖"],
            estimatedCostYuan: 210,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "1月17日 周日",
        summary: "漓江精华与兴坪古镇 · 竹筏、古街和啤酒鱼",
        items: [
          {
            id: "glyj-4",
            name: "漓江兴坪段竹筏看九马画山",
            category: "sight",
            coordinates: [110.657, 24.918],
            coverUrl: "/images/china/guilin-li-river.jpg",
            blurhash: "linear-gradient(135deg, #427d7d 0%, #d6e6da 100%)",
            startTime: "08:30",
            durationMin: 150,
            tags: ["漓江精华", "竹筏", "山水"],
            aiNote: "选择正规码头和官方竹筏线路，上午江面逆光较弱，山形层次最清楚。",
            address: "桂林市阳朔县兴坪镇漓江码头",
            openHours: "竹筏约 08:00–17:00",
            tips: ["冬季江面湿冷，准备防水外套和保暖手套"],
            estimatedCostYuan: 215,
          },
          {
            id: "glyj-5",
            name: "兴坪古镇与二十元背景观景台",
            category: "sight",
            coordinates: [110.656, 24.916],
            coverUrl: "/images/china/guilin-yulong-bamboo.jpg",
            blurhash: "linear-gradient(135deg, #6e7150 0%, #e6ddc8 100%)",
            startTime: "11:30",
            durationMin: 100,
            tags: ["古镇", "二十元背景", "摄影"],
            aiNote: "从古镇步行到观景台约二十分钟，沿途田园和江湾都值得慢慢拍。",
            address: "桂林市阳朔县兴坪古镇",
            openHours: "古镇全天 · 观景台日落前开放",
            tips: ["观景台附近拉客拍照点较多，自行取景即可"],
            estimatedCostYuan: 0,
          },
          {
            id: "glyj-6",
            name: "阳朔西街啤酒鱼晚餐",
            category: "food",
            coordinates: [110.655, 24.919],
            coverUrl: "/images/china/guilin-li-river.jpg",
            blurhash: "linear-gradient(135deg, #9f5d3c 0%, #edd2a2 100%)",
            startTime: "18:00",
            durationMin: 95,
            tags: ["啤酒鱼", "桂林米粉", "夜街"],
            aiNote: "选明码标价的本地餐馆，点啤酒鱼、田螺酿和炒时蔬，饭后逛西街。",
            address: "桂林市阳朔县西街",
            openHours: "餐馆约 10:00–22:30",
            tips: ["先确认鱼的重量和单价，避免结账争议"],
            estimatedCostYuan: 120,
          },
        ],
      },
      {
        dayIndex: 3,
        date: "1月18日 周一",
        summary: "遇龙河田园慢游 · 骑行、十里画廊与银子岩",
        items: [
          {
            id: "glyj-7",
            name: "遇龙河畔骑行与竹筏漂流",
            category: "sight",
            coordinates: [110.429, 24.775],
            coverUrl: "/images/china/guilin-yulong-bamboo.jpg",
            blurhash: "linear-gradient(135deg, #4c8063 0%, #dce7ca 100%)",
            startTime: "09:00",
            durationMin: 150,
            tags: ["遇龙河", "骑行", "田园"],
            aiNote: "选正规租车点并佩戴头盔，沿步道慢骑，在旧县码头附近还车最顺路。",
            address: "阳朔县遇龙河景区",
            openHours: "约 08:00–17:30",
            tips: ["冬季骑行注意保暖，雨后路面湿滑时改乘景区接驳车"],
            estimatedCostYuan: 180,
          },
          {
            id: "glyj-8",
            name: "十里画廊与稻田咖啡",
            category: "cafe",
            coordinates: [110.406, 24.768],
            coverUrl: "/images/china/guilin-li-river.jpg",
            blurhash: "linear-gradient(135deg, #557d5c 0%, #e5d9b8 100%)",
            startTime: "12:00",
            durationMin: 100,
            tags: ["十里画廊", "田园", "咖啡"],
            aiNote: "沿十里画廊慢走，找视野开阔的稻田咖啡馆休息，避开正午赶路。",
            address: "阳朔县十里画廊景区",
            openHours: "街区全天 · 咖啡馆约 09:30–20:00",
            tips: ["景区内部分路段限行机动车，以接驳车或骑行为主"],
            estimatedCostYuan: 80,
          },
          {
            id: "glyj-9",
            name: "银子岩溶洞与返程补给",
            category: "sight",
            coordinates: [110.442, 24.648],
            coverUrl: "/images/china/guilin-yulong-bamboo.jpg",
            blurhash: "linear-gradient(135deg, #4f5e6c 0%, #d8d7c9 100%)",
            startTime: "14:30",
            durationMin: 100,
            tags: ["溶洞", "避雨室内", "喀斯特"],
            aiNote: "银子岩室内恒温，遇雨或降温时很适合作为离阳朔前的最后一站。",
            address: "桂林市荔浦市马岭镇银子岩景区",
            openHours: "约 08:30–17:00",
            tips: ["洞内台阶多，穿防滑鞋并预留返回桂林市区时间"],
            estimatedCostYuan: 65,
          },
        ],
      },
    ]),
  },
  {
    id: "xiamen-gulangyu-3d",
    title: "鼓浪屿海风与厦门环岛三日假期",
    subtitle: "鼓浪屿建筑漫步、沙坡尾日落、环岛路与闽南小吃",
    region: "福建省 · 厦门",
    coverUrl: "/images/china/xiamen-gulangyu.jpg",
    accentKey: "cobalt",
    destination: {
      name: "厦门·鼓浪屿",
      themeAccent: ACCENT_PALETTES.cobalt.hex,
      center: [118.068, 24.446],
    },
    dateRange: { start: "2027-01-22", end: "2027-01-24" },
    pace: "balanced",
    estimatedBudgetYuan: 1720,
    likes: 190,
    isCoastal: true,
    themes: ["coastal", "food", "indoor"],
    recommendedOrigins: [
      { city: "北京", travelHint: "航班约 3h" },
      { city: "上海", travelHint: "高铁约 5.5h" },
      { city: "广州·深圳", travelHint: "高铁约 3h" },
      { city: "成都·重庆", travelHint: "航班约 2.5h" },
      { city: "武汉·郑州", travelHint: "高铁约 5h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "1月22日 周五",
        summary: "老厦门烟火气 · 八市、中山路与沙坡尾日落",
        items: [
          {
            id: "xmgl-1",
            name: "八市与中山路闽南早午餐",
            category: "food",
            coordinates: [118.078, 24.455],
            coverUrl: "/images/china/xiamen-shapowei.jpg",
            blurhash: "linear-gradient(135deg, #4f7d80 0%, #ead9bf 100%)",
            startTime: "09:30",
            durationMin: 95,
            tags: ["八市", "沙茶面", "本地市场"],
            aiNote: "先逛八市看海鲜，再吃沙茶面、五香卷和花生汤，分量小份更适合分享。",
            address: "厦门市思明区开元路第八市场",
            openHours: "市场约 06:00–19:00",
            tips: ["海鲜加工先确认称重和加工费"],
            estimatedCostYuan: 70,
          },
          {
            id: "xmgl-2",
            name: "沙坡尾艺术街区与避风坞",
            category: "cafe",
            coordinates: [118.076, 24.437],
            coverUrl: "/images/china/xiamen-shapowei.jpg",
            blurhash: "linear-gradient(135deg, #527d88 0%, #ead7bf 100%)",
            startTime: "11:30",
            durationMin: 100,
            tags: ["避风坞", "艺术街区", "咖啡"],
            aiNote: "在避风坞边看老渔船和现代店铺交错，下午光线适合拍街景。",
            address: "厦门市思明区沙坡尾",
            openHours: "街区全天 · 店铺约 10:00–22:00",
            tips: ["周末人多，热门咖啡馆可先取号再去海边"],
            estimatedCostYuan: 60,
          },
          {
            id: "xmgl-3",
            name: "演武大桥观景平台看日落",
            category: "sight",
            coordinates: [118.08, 24.433],
            coverUrl: "/images/china/xiamen-gulangyu.jpg",
            blurhash: "linear-gradient(135deg, #44667a 0%, #e8c2a0 100%)",
            startTime: "16:30",
            durationMin: 80,
            tags: ["日落", "海景", "免费"],
            aiNote: "太阳落向鼓浪屿一侧时，桥面和海面会呈现柔和的暖色，风大但视野开阔。",
            address: "厦门市思明区演武大桥观景平台",
            openHours: "全天开放",
            tips: ["海边风大，带一件轻便防风外套"],
            estimatedCostYuan: 0,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "1月23日 周六",
        summary: "鼓浪屿一整天 · 万国建筑、日光岩与龙头路",
        items: [
          {
            id: "xmgl-4",
            name: "鼓浪屿轮渡与万国建筑漫步",
            category: "sight",
            coordinates: [118.07, 24.447],
            coverUrl: "/images/china/xiamen-gulangyu.jpg",
            blurhash: "linear-gradient(135deg, #4c7781 0%, #e8ddc5 100%)",
            startTime: "08:30",
            durationMin: 180,
            tags: ["鼓浪屿", "万国建筑", "世界遗产"],
            aiNote: "从三丘田码头上岛，避开龙头路主街，先走福建路和复兴路看老别墅。",
            address: "厦门市思明区鼓浪屿",
            openHours: "轮渡约 07:00–21:00",
            tips: ["提前实名购买船票，携带身份证原件"],
            estimatedCostYuan: 180,
          },
          {
            id: "xmgl-5",
            name: "日光岩俯瞰红瓦与海面",
            category: "sight",
            coordinates: [118.067, 24.443],
            coverUrl: "/images/china/xiamen-gulangyu.jpg",
            blurhash: "linear-gradient(135deg, #3d6d7e 0%, #e1d6bd 100%)",
            startTime: "12:10",
            durationMin: 90,
            tags: ["全岛全景", "登高", "历史建筑"],
            aiNote: "午后登顶逆光较强，但可看清鼓浪屿红瓦与厦门本岛天际线。",
            address: "厦门市思明区晃岩路62号",
            openHours: "约 08:00–17:30",
            tips: ["顶部台阶较窄，错峰上下更安全"],
            estimatedCostYuan: 50,
          },
          {
            id: "xmgl-6",
            name: "龙头路小吃与海堤夜色",
            category: "food",
            coordinates: [118.069, 24.445],
            coverUrl: "/images/china/xiamen-shapowei.jpg",
            blurhash: "linear-gradient(135deg, #9b6545 0%, #ecd1a7 100%)",
            startTime: "16:30",
            durationMin: 100,
            tags: ["海蛎煎", "鱼丸汤", "夜游"],
            aiNote: "下午先吃鱼丸汤和海蛎煎，傍晚到钢琴码头看海，避开最拥挤的饭点。",
            address: "厦门市思明区鼓浪屿龙头路",
            openHours: "约 09:00–22:00",
            tips: ["部分网红店排队较长，按口味选择即可"],
            estimatedCostYuan: 100,
          },
        ],
      },
      {
        dayIndex: 3,
        date: "1月24日 周日",
        summary: "环岛海岸线 · 骑行、曾厝垵与胡里山炮台",
        items: [
          {
            id: "xmgl-7",
            name: "环岛路海滨骑行",
            category: "sight",
            coordinates: [118.12, 24.43],
            coverUrl: "/images/china/xiamen-gulangyu.jpg",
            blurhash: "linear-gradient(135deg, #3f7584 0%, #d9e8df 100%)",
            startTime: "09:00",
            durationMin: 120,
            tags: ["环岛路", "骑行", "海风"],
            aiNote: "从曾厝垵段向黄厝方向骑行，沿海岸线一路都是开阔海景，注意防晒防风。",
            address: "厦门市思明区环岛南路",
            openHours: "全天开放",
            tips: ["骑行前检查刹车和电量，按指定区域还车"],
            estimatedCostYuan: 45,
          },
          {
            id: "xmgl-8",
            name: "曾厝垵与海边咖啡",
            category: "food",
            coordinates: [118.12, 24.43],
            coverUrl: "/images/china/xiamen-shapowei.jpg",
            blurhash: "linear-gradient(135deg, #697d76 0%, #ead8bb 100%)",
            startTime: "11:30",
            durationMin: 95,
            tags: ["闽南小吃", "文创街", "海边咖啡"],
            aiNote: "中午在曾厝垵吃姜母鸭和土笋冻，再找一间面向大海的咖啡馆休息。",
            address: "厦门市思明区曾厝垵社",
            openHours: "街区约 09:00–23:00",
            tips: ["主街价格偏高，可走进居民巷寻找老店"],
            estimatedCostYuan: 80,
          },
          {
            id: "xmgl-9",
            name: "胡里山炮台与五缘湾帆船",
            category: "sight",
            coordinates: [118.14, 24.45],
            coverUrl: "/images/china/xiamen-gulangyu.jpg",
            blurhash: "linear-gradient(135deg, #3f7480 0%, #d7e6df 100%)",
            startTime: "14:00",
            durationMin: 100,
            tags: ["海防遗址", "帆船", "日落"],
            aiNote: "先参观胡里山炮台了解厦门海防史，再根据天气选择五缘湾帆船体验。",
            address: "厦门市思明区曾厝垵路2号",
            openHours: "约 07:30–18:00",
            tips: ["帆船项目受风力影响，提前确认是否开放和退款规则"],
            estimatedCostYuan: 168,
          },
        ],
      },
    ]),
  },
  {
    id: "qingdao-seaside-2d",
    title: "青岛海景酒店与老城风味周末",
    subtitle: "小麦岛海岸、八大关、啤酒博物馆与海鲜晚餐",
    region: "山东省 · 青岛",
    coverUrl: "/images/china/qingdao-xiaomaidao.jpg",
    accentKey: "cobalt",
    destination: {
      name: "青岛",
      themeAccent: ACCENT_PALETTES.cobalt.hex,
      center: [120.335, 36.066],
    },
    dateRange: { start: "2027-02-06", end: "2027-02-07" },
    pace: "relaxed",
    estimatedBudgetYuan: 1680,
    likes: 202,
    isCoastal: true,
    themes: ["coastal", "food", "indoor"],
    recommendedOrigins: [
      { city: "北京", travelHint: "高铁约 3h" },
      { city: "上海", travelHint: "高铁约 4.5h" },
      { city: "武汉·郑州", travelHint: "高铁约 4.5h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "2月6日 周六",
        summary: "海景酒店与海岸线 · 小麦岛、八大关和海鲜晚餐",
        items: [
          {
            id: "qdres-1",
            name: "小麦岛海景下午茶",
            category: "cafe",
            coordinates: [120.3965, 36.0505],
            coverUrl: "/images/china/qingdao-xiaomaidao.jpg",
            blurhash: "linear-gradient(135deg, #537d8d 0%, #e5d5bd 100%)",
            startTime: "10:00",
            durationMin: 120,
            tags: ["海景咖啡", "慢周末", "海景酒店"],
            aiNote: "选择临海酒店寄存行李后到小麦岛，冬季海面清透，坐在窗边喝热饮最舒服。",
            address: "青岛市崂山区小麦岛公园",
            openHours: "公园全天 · 咖啡馆约 09:30–20:00",
            tips: ["海边风大，建议预约靠窗位置并带防风外套"],
            estimatedCostYuan: 168,
          },
          {
            id: "qdres-2",
            name: "八大关建筑与第二海水浴场",
            category: "sight",
            coordinates: [120.3526, 36.0548],
            coverUrl: "/images/china/qingdao-badaguan.jpg",
            blurhash: "linear-gradient(135deg, #92735a 0%, #eadbc7 100%)",
            startTime: "13:40",
            durationMin: 115,
            tags: ["历史建筑", "海岸步道", "拍照"],
            aiNote: "从嘉峪关路慢慢走到花石楼，再到第二海水浴场看浪，节奏轻松不赶路。",
            address: "青岛市市南区八大关风景区",
            openHours: "街区全天 · 花石楼约 08:30–17:00",
            tips: ["部分建筑内部不开放，以街景和海岸步道为主"],
            estimatedCostYuan: 15,
          },
          {
            id: "qdres-3",
            name: "营口路海鲜与精酿晚餐",
            category: "food",
            coordinates: [120.3652, 36.0825],
            coverUrl: "/images/china/qingdao-seafood-market.jpg",
            blurhash: "linear-gradient(135deg, #b8563c 0%, #f1c69c 100%)",
            startTime: "18:00",
            durationMin: 105,
            tags: ["海鲜", "精酿", "朋友聚餐"],
            aiNote: "选明码标价的海鲜餐馆，清蒸海蛎子、辣炒蛤蜊配一小杯原浆即可。",
            address: "青岛市市北区营口路",
            openHours: "约 11:00–23:00",
            tips: ["先确认海鲜重量与加工费，避免在路边拉客店消费"],
            estimatedCostYuan: 180,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "2月7日 周日",
        summary: "海景酒店早餐与城市漫游 · 啤酒博物馆、大学路和奥帆中心",
        items: [
          {
            id: "qdres-4",
            name: "青岛啤酒博物馆品鉴",
            category: "sight",
            coordinates: [120.3478, 36.0772],
            coverUrl: "/images/china/qingdao-beer-museum.jpg",
            blurhash: "linear-gradient(135deg, #6d4c3d 0%, #e4c07a 100%)",
            startTime: "09:30",
            durationMin: 100,
            tags: ["室内", "工业遗产", "原浆品鉴"],
            aiNote: "室内动线不受天气影响，普通门票包含原浆和啤酒豆，不必加购高价套票。",
            address: "青岛市市北区登州路56号",
            openHours: "08:30–17:30",
            tips: ["刚喝完酒不要立即骑车或开车"],
            estimatedCostYuan: 60,
          },
          {
            id: "qdres-5",
            name: "大学路红墙与独立咖啡馆",
            category: "cafe",
            coordinates: [120.3302, 36.0642],
            coverUrl: "/images/china/qingdao-daxue-road.jpg",
            blurhash: "linear-gradient(135deg, #8b6f5c 0%, #d9c8bc 100%)",
            startTime: "11:40",
            durationMin: 95,
            tags: ["大学路", "红墙", "咖啡馆"],
            aiNote: "午前打卡大学路红墙，随后在黄县路找咖啡馆吃简餐，避开最拥挤的下午。",
            address: "青岛市市南区大学路",
            openHours: "街区全天 · 咖啡馆约 09:30–20:00",
            tips: ["红墙拍照排队较长，可在斜对面取景"],
            estimatedCostYuan: 88,
          },
          {
            id: "qdres-6",
            name: "奥帆中心海景晚餐与灯光",
            category: "food",
            coordinates: [120.385, 36.064],
            coverUrl: "/images/china/qingdao-xiaomaidao.jpg",
            blurhash: "linear-gradient(135deg, #3d6478 0%, #e8c5a1 100%)",
            startTime: "16:30",
            durationMin: 100,
            tags: ["奥帆中心", "海景晚餐", "夜景"],
            aiNote: "提前预订靠海餐厅位置，看完傍晚灯光再前往车站返程。",
            address: "青岛市市南区燕儿岛路1号",
            openHours: "景区全天 · 餐馆约 11:00–22:00",
            tips: ["返程前预留至少四十分钟前往青岛站"],
            estimatedCostYuan: 220,
          },
        ],
      },
    ]),
  },
  {
    id: "wuzhen-stay-2d",
    title: "乌镇西栅临水民宿与江南慢周末",
    subtitle: "西栅夜游、晨间水巷、木心美术馆与江南私房菜",
    region: "浙江省 · 嘉兴 / 乌镇",
    coverUrl: "/images/china/suzhou-water-town.jpg",
    accentKey: "aurora",
    destination: {
      name: "乌镇",
      themeAccent: ACCENT_PALETTES.aurora.hex,
      center: [120.485, 30.745],
    },
    dateRange: { start: "2027-02-13", end: "2027-02-14" },
    pace: "relaxed",
    estimatedBudgetYuan: 1580,
    likes: 176,
    themes: ["ancient", "food", "indoor"],
    recommendedOrigins: [
      { city: "北京", travelHint: "高铁约 4.5h" },
      { city: "上海", travelHint: "高铁约 1h" },
      { city: "广州·深圳", travelHint: "航班约 2.5h" },
      { city: "成都·重庆", travelHint: "航班约 3h" },
      { city: "武汉·郑州", travelHint: "高铁约 4h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "2月13日 周六",
        summary: "入住临水民宿 · 东栅水巷、西栅摇橹船与夜宴",
        items: [
          {
            id: "wzstay-1",
            name: "乌镇东栅传统作坊与水巷",
            category: "sight",
            coordinates: [120.487, 30.746],
            coverUrl: "/images/china/suzhou-water-town.jpg",
            blurhash: "linear-gradient(135deg, #597772 0%, #e7dfca 100%)",
            startTime: "10:00",
            durationMin: 110,
            tags: ["东栅", "古桥", "水乡"],
            aiNote: "先游览东栅，午前游客较少，可看清染坊、酒坊和临水民居。",
            address: "嘉兴市桐乡市乌镇东栅景区",
            openHours: "约 08:00–17:30",
            tips: ["大件行李先寄存在民宿，轻装进景区"],
            estimatedCostYuan: 110,
          },
          {
            id: "wzstay-2",
            name: "西栅摇橹船与临水夜景",
            category: "sight",
            coordinates: [120.483, 30.744],
            coverUrl: "/images/china/suzhou-water-town.jpg",
            blurhash: "linear-gradient(135deg, #304f5b 0%, #d8c9a8 100%)",
            startTime: "13:30",
            durationMin: 170,
            tags: ["西栅", "摇橹船", "夜景"],
            aiNote: "下午办理住宿后慢慢逛染坊和书院，傍晚乘船看西栅灯火。",
            address: "嘉兴市桐乡市乌镇西栅景区",
            openHours: "约 09:00–22:00",
            tips: ["住景区内可多次出入，提前问清民宿接驳点"],
            estimatedCostYuan: 150,
          },
          {
            id: "wzstay-3",
            name: "临水民宿江南私房菜",
            category: "food",
            coordinates: [120.484, 30.745],
            coverUrl: "/images/china/suzhou-garden.jpg",
            blurhash: "linear-gradient(135deg, #835d43 0%, #ead8b8 100%)",
            startTime: "18:30",
            durationMin: 110,
            tags: ["江南菜", "临水晚餐", "慢周末"],
            aiNote: "选择临河小馆，点清蒸白水鱼、酱鸭、时蔬和桂花米酒。",
            address: "乌镇西栅景区内临河餐馆",
            openHours: "约 11:00–21:30",
            tips: ["景区内晚餐价格较高，入座前确认菜单"],
            estimatedCostYuan: 180,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "2月14日 周日",
        summary: "水乡清晨与艺术午后 · 水上集市、木心美术馆和私房菜",
        items: [
          {
            id: "wzstay-4",
            name: "乌镇水上集市与清晨水巷",
            category: "sight",
            coordinates: [120.484, 30.743],
            coverUrl: "/images/china/suzhou-water-town.jpg",
            blurhash: "linear-gradient(135deg, #617c77 0%, #e6dfcb 100%)",
            startTime: "08:30",
            durationMin: 90,
            tags: ["清晨", "水上集市", "摄影"],
            aiNote: "早起沿河散步看水上集市开张，晨雾和倒影最适合拍照。",
            address: "乌镇西栅水上集市",
            openHours: "集市约 07:30–10:30",
            tips: ["清晨石板路湿滑，穿防滑鞋"],
            estimatedCostYuan: 0,
          },
          {
            id: "wzstay-5",
            name: "木心美术馆与室内阅读",
            category: "sight",
            coordinates: [120.481, 30.742],
            coverUrl: "/images/china/suzhou-garden.jpg",
            blurhash: "linear-gradient(135deg, #536b6c 0%, #ded7c4 100%)",
            startTime: "10:30",
            durationMin: 100,
            tags: ["美术馆", "室内", "建筑"],
            aiNote: "美术馆建筑与文字作品都值得细看，遇到降温或下雨也完全不受影响。",
            address: "乌镇西栅景区木心美术馆",
            openHours: "约 09:00–17:00（周一闭馆）",
            tips: ["馆内部分区域不可拍照，按现场提示参观"],
            estimatedCostYuan: 40,
          },
          {
            id: "wzstay-6",
            name: "西栅江南私房菜与返程",
            category: "food",
            coordinates: [120.482, 30.744],
            coverUrl: "/images/china/suzhou-water-town.jpg",
            blurhash: "linear-gradient(135deg, #8a5e43 0%, #ead6b5 100%)",
            startTime: "13:00",
            durationMin: 90,
            tags: ["私房菜", "返程补给", "江南"],
            aiNote: "退房后吃一顿完整江南午餐，再预留时间前往桐乡站返程。",
            address: "乌镇西栅景区出口周边",
            openHours: "餐馆约 10:30–21:00",
            tips: ["提前确认民宿到景区门口摆渡车时间"],
            estimatedCostYuan: 150,
          },
        ],
      },
    ]),
  },
];

function buildDemoFivePersonTravelogue(): TripPlan {
  const qingdao = CURATED_TRIP_PLANS.find(
    (trip) => trip.id === "qingdao-weekend",
  );
  if (!qingdao) {
    throw new Error("Missing Qingdao template for the five-person demo");
  }
  const spots = new Map(
    qingdao.days.flatMap((day) => day.items.map((item) => [item.id, item])),
  );
  const spot = (
    id: string,
    overrides: Partial<ItineraryItem>,
  ): ItineraryItem => {
    const base = spots.get(id);
    if (!base) throw new Error(`Missing Qingdao spot: ${id}`);
    return { ...base, ...overrides };
  };
  const allFive = ["小张", "小王", "小李", "小陈", "小周"];
  const afternoonFour = ["小张", "小李", "小陈", "小周"];

  return {
    id: "demo-five-person",
    title: "五个人周末去青岛：分批返程也能一起看海",
    subtitle:
      "北京出发 · 5 人同行 · 共同主干 + 3 条返程分轨 · 时间冲突如何被解决",
    region: "山东省 · 青岛",
    coverUrl: "/images/china/qingdao-xiaoyushan.jpg",
    accentKey: "cobalt",
    destination: {
      name: "青岛",
      themeAccent: ACCENT_PALETTES.cobalt.hex,
      center: [120.335, 36.066],
    },
    dateRange: { start: "2026-12-05", end: "2026-12-06" },
    pace: "balanced",
    estimatedBudgetYuan: 680,
    likes: 286,
    isCoastal: true,
    themes: ["coastal", "food", "indoor"],
    recommendedOrigins: [
      { city: "北京", travelHint: "高铁约 3h20m" },
      { city: "上海", travelHint: "高铁约 4.5h" },
    ],
    days: withTransits([
      {
        dayIndex: 1,
        date: "12月5日 周六",
        summary:
          "北京南集结出发 · 青岛站抵达、五四广场酒店入住、台东海鲜晚餐与海边夜聊",
        items: [
          {
            id: "demo-qd-outbound",
            name: "北京南 → 青岛站 · 五人共同出发",
            category: "transit",
            coordinates: [120.312, 36.064],
            coverUrl: "/images/china/qingdao-zhanqiao.jpg",
            blurhash: "linear-gradient(135deg, #4f7182 0%, #e7d4ba 100%)",
            startTime: "14:35",
            durationMin: 147,
            tags: ["5人同行", "高铁二等座", "共同主干"],
            aiNote:
              "小张负责统一订票并提前 40 分钟集合；14:35 从北京南出发，17:02 抵达青岛站，二等座约 ¥180/人。车票以 12306 实际出票为准。",
            address: "北京南站 → 青岛站",
            openHours: "建议 13:50 前到达北京南站候车",
            tips: [
              "身份证、充电宝和薄外套放随身包",
              "五人座位尽量选同一车厢，便于确认到站与行李",
            ],
            estimatedCostYuan: 180,
            participants: allFive,
          },
          {
            id: "demo-qd-checkin",
            name: "五四广场海景酒店办理入住",
            category: "hotel",
            coordinates: [120.383, 36.062],
            coverUrl: "/images/china/qingdao-xiaomaidao.jpg",
            blurhash: "linear-gradient(135deg, #416979 0%, #dfd3bd 100%)",
            startTime: "17:20",
            durationMin: 40,
            tags: ["住宿", "两间海景房", "小张预订"],
            aiNote:
              "小张提前订好两间海景房：一间三人间、一间双人间。17:20 到店放行李并确认次日可寄存，五人住宿约 ¥450，折合人均 ¥90。",
            address: "青岛市市南区五四广场附近",
            openHours: "入住约 14:00 后 · 退房次日 12:00 前",
            tips: [
              "到店先确认暖气、热水和次日行李寄存",
              "把返程车票截图发到群里，统一核对时间",
            ],
            estimatedCostYuan: 90,
            participants: allFive,
          },
          spot("qd-4", {
            id: "demo-qd-dinner",
            name: "营口路海鲜市场共同晚餐",
            startTime: "18:20",
            durationMin: 95,
            estimatedCostYuan: 110,
            aiNote:
              "放下行李后打车到营口路，五个人点清蒸海蛎子、辣炒蛤蜊、鲅鱼水饺和一份原浆鲜啤。海鲜先问清单价与加工费，人均约 ¥110。",
            tips: [
              "小王和小陈负责选海鲜，小张统一记账",
              "五人点菜按人数加一份主食即可，避免点多浪费",
            ],
            participants: allFive,
          }),
          {
            id: "demo-qd-night",
            name: "五四广场灯光秀与海边散步",
            category: "sight",
            coordinates: [120.384, 36.062],
            coverUrl: "/images/china/qingdao-xiaomaidao.jpg",
            blurhash: "linear-gradient(135deg, #31536c 0%, #e4b98d 100%)",
            startTime: "20:05",
            durationMin: 70,
            tags: ["夜景", "海边散步", "免费", "住店附近"],
            aiNote:
              "饭后慢慢走回酒店，顺路看五四广场灯光与海面倒影。这里只安排轻松散步，不把第一天排满，给次日的早班返程成员留体力。",
            address: "青岛市市南区五四广场",
            openHours: "广场全天开放 · 灯光时间以现场为准",
            tips: [
              "海边体感比市区低，带围巾或防风外套",
              "22:30 前回酒店，次日 08:00 统一吃早餐",
            ],
            estimatedCostYuan: 0,
            participants: allFive,
          },
        ],
      },
      {
        dayIndex: 2,
        date: "12月6日 周日",
        summary:
          "共同早餐与老城拍照 · 午餐后小王提前返程，其余四人继续八大关与啤酒博物馆，再分两批回京",
        items: [
          {
            id: "demo-qd-breakfast",
            name: "酒店早餐与退房寄存",
            category: "food",
            coordinates: [120.383, 36.062],
            coverUrl: "/images/china/qingdao-xiaomaidao.jpg",
            blurhash: "linear-gradient(135deg, #688987 0%, #e9dfca 100%)",
            startTime: "08:00",
            durationMin: 45,
            tags: ["酒店早餐", "退房", "寄存行李"],
            aiNote:
              "酒店含早餐，08:45 前完成退房并把行李寄存在前台。小王确认自己的返程票，其余人仍按共同路线出发。",
            address: "五四广场附近酒店",
            openHours: "早餐约 07:00–09:30",
            tips: [
              "退房前检查充电器、身份证和耳机",
              "小张统一保管行李寄存单",
            ],
            estimatedCostYuan: 35,
            participants: allFive,
          },
          spot("qd-1", {
            id: "demo-qd-zhanqiao",
            name: "栈桥回澜阁看海鸥与五人合影",
            startTime: "09:10",
            durationMin: 85,
            aiNote:
              "冬季栈桥有成群海鸥。五个人先拍一张合照，再沿海岸走到回澜阁；小周负责拍照，小陈提醒大家不要走到湿滑礁石上。",
            tips: [
              "上午顺光，适合拍五人合照",
              "海鸥食物少量购买即可，不要追逐或投喂加工食品",
            ],
            participants: allFive,
          }),
          spot("qd-2", {
            id: "demo-qd-university",
            name: "大学路红墙与黄县路咖啡小憩",
            startTime: "10:45",
            durationMin: 90,
            estimatedCostYuan: 60,
            aiNote:
              "沿大学路拍红墙转角，再转进人少的黄县路喝咖啡。小王想早点返程，所以只安排一小时左右的小憩，11:45 前集合前往午餐。",
            tips: [
              "红墙拍照排队时可由小周找斜侧机位",
              "咖啡和简餐分开结算，方便 AA",
            ],
            participants: allFive,
          }),
          {
            id: "demo-qd-lunch",
            name: "中山路海鲜水饺共同午餐",
            category: "food",
            coordinates: [120.313, 36.066],
            coverUrl: "/images/china/qingdao-seafood-market.jpg",
            blurhash: "linear-gradient(135deg, #a55f43 0%, #eed0a1 100%)",
            startTime: "12:35",
            durationMin: 65,
            tags: ["共同午餐", "鲅鱼水饺", "返程前补给"],
            aiNote:
              "午餐选在青岛站与老城之间，方便小王饭后直接去车站。点鲅鱼水饺、海肠捞饭和两盘时蔬，人均约 ¥65。13:40 前结束，不拖堂。",
            address: "青岛市市南区中山路附近",
            openHours: "约 10:30–21:00",
            tips: [
              "小王 13:45 离队，先去车站取票和安检",
              "剩余四人继续下午路线，行李仍寄存在酒店",
            ],
            estimatedCostYuan: 65,
            participants: allFive,
          },
          {
            id: "demo-branch-wang-return",
            name: "小王提前返程｜20:00 前到家",
            category: "transit",
            coordinates: [120.312, 36.064],
            coverUrl: "/images/china/qingdao-zhanqiao.jpg",
            blurhash: "linear-gradient(135deg, #8f5b43 0%, #ead0ad 100%)",
            startTime: "13:45",
            durationMin: 315,
            tags: ["个人分支", "硬约束", "青岛站返京"],
            aiNote:
              "小王 13:45 从中山路前往青岛站，14:38 乘高铁回北京南，约 18:05 到站，再乘地铁回家，预计 19:00 前到家，满足“周日 20:00 前到家”的硬约束。二等座约 ¥180 自理。",
            address: "青岛站 → 北京南站",
            openHours: "建议提前 35 分钟到站",
            tips: [
              "离队前在群里发车次与到站时间",
              "到北京南站后报平安，其他人继续下午行程",
            ],
            estimatedCostYuan: 180,
            participants: ["小王"],
            isBranch: true,
          },
          spot("qd-5", {
            id: "demo-qd-badaguan",
            name: "八大关落叶大道与花石楼",
            startTime: "14:20",
            durationMin: 100,
            participants: afternoonFour,
            aiNote:
              "送别小王后，四人打车到八大关，从嘉峪关路走到花石楼，再去第二海水浴场看浪。下午若下雨，就把下一站啤酒博物馆提前，先走室内路线。",
            tips: [
              "四人分两辆网约车或一辆舒适型车，费用现场 AA",
              "海边段风大，拍照时间控制在 20 分钟内",
            ],
          }),
          spot("qd-6", {
            id: "demo-qd-beer-museum",
            name: "青岛啤酒博物馆（雨天室内备选）",
            startTime: "16:05",
            durationMin: 90,
            participants: afternoonFour,
            aiNote:
              "啤酒博物馆作为周日室内备选：无论降温还是小雨都能照常参观。四人看百年厂房、发酵工艺并品鉴原浆，约 17:35 结束，回酒店取行李。",
            tips: [
              "普通票已含品鉴，不必升级高价套票",
              "未成年人及需驾车成员不饮酒",
            ],
          }),
          {
            id: "demo-branch-regular-return",
            name: "小张、小陈、小周常规返程",
            category: "transit",
            coordinates: [120.312, 36.064],
            coverUrl: "/images/china/qingdao-zhanqiao.jpg",
            blurhash: "linear-gradient(135deg, #4d7182 0%, #e4d3bd 100%)",
            startTime: "17:35",
            durationMin: 310,
            tags: ["个人分支", "常规返程", "三人同行"],
            aiNote:
              "三人先回酒店取行李，再乘地铁到青岛站，18:45 乘高铁回北京南，约 22:05 到站，地铁后约 22:45 到家。二等座约 ¥180/人，各自承担。",
            address: "青岛站 → 北京南站",
            openHours: "17:35 取行李 · 18:45 发车",
            tips: [
              "取行李时核对三人的寄存牌",
              "到站后各自在群里报到，费用按各自车票结算",
            ],
            estimatedCostYuan: 180,
            participants: ["小张", "小陈", "小周"],
            isBranch: true,
          },
          {
            id: "demo-branch-li-wait",
            name: "小李晚餐、休息与候车",
            category: "food",
            coordinates: [120.326, 36.071],
            coverUrl: "/images/china/qingdao-beer-museum.jpg",
            blurhash: "linear-gradient(135deg, #735744 0%, #e4c391 100%)",
            startTime: "17:35",
            durationMin: 210,
            tags: ["个人分支", "弹性安排", "晚饭与候车"],
            aiNote:
              "小李周日下午还有安排，选择 21:05 后才去车站。这段时间她先在老城区吃简餐、取行李并休息，不跟随常规三人赶 18:45 的车。预计个人晚餐与市内交通约 ¥80。",
            address: "青岛老城区与青岛站周边",
            openHours: "餐馆与咖啡馆约营业至 21:00",
            tips: [
              "提前确认酒店行李可夜间领取",
              "独自行程中与群里共享位置和预计到站时间",
            ],
            estimatedCostYuan: 80,
            participants: ["小李"],
            isBranch: true,
          },
          {
            id: "demo-branch-li-return",
            name: "小李晚班高铁返程",
            category: "transit",
            coordinates: [120.312, 36.064],
            coverUrl: "/images/china/qingdao-zhanqiao.jpg",
            blurhash: "linear-gradient(135deg, #2e5269 0%, #e1bd8d 100%)",
            startTime: "21:05",
            durationMin: 260,
            tags: ["个人分支", "晚班返京", "费用自担"],
            aiNote:
              "小李 21:05 前往青岛站，21:55 乘晚班高铁回北京南，次日约 01:15 到站，打车约 01:55 到家。晚班二等座约 ¥200，加上夜间打车预计个人承担约 ¥270；这是尊重她“21:00 后才能返程”的结果。",
            address: "青岛站 → 北京南站",
            openHours: "建议 21:20 前完成安检候车",
            tips: [
              "夜间到站后使用正规出租车或网约车并分享行程",
              "提前和家里确认接站或开门时间",
            ],
            estimatedCostYuan: 200,
            participants: ["小李"],
            isBranch: true,
          },
        ],
      },
    ]),
    nearbyPois: qingdao.nearbyPois,
    sourceTripId: "demo-five-person",
    collaborativeUrl: "/trips/demo-five-person/collaborate",
    isDemo: true,
  };
}

export const DEMO_FIVE_PERSON_TRAVELOGUE = buildDemoFivePersonTravelogue();

export function getCuratedTripById(id: string): TripPlan | null {
  return CURATED_TRIP_PLANS.find((item) => item.id === id) ?? null;
}

function fallbackDestinationCover(destinationName: string): string {
  if (/古镇|水乡|古村/.test(destinationName)) {
    return "/images/china/suzhou-water-town.jpg";
  }
  if (/古城|古都|历史|书院/.test(destinationName)) {
    return "/images/china/xian-ancient-city.jpg";
  }
  if (/山|林|湿地|草原|峡谷|湖/.test(destinationName)) {
    return "/images/china/guilin-li-river.jpg";
  }
  if (/海边|看海|海岛|海滨|沙滩/.test(destinationName)) {
    return "/images/china/qingdao-xiaomaidao.jpg";
  }
  return "/images/china/hangzhou-west-lake.jpg";
}

/** 根据城市名推断核心坐标与封面。 */
export function inferCityProfile(destinationName: string): {
  center: [number, number];
  coverUrl: string;
  isCoastal: boolean;
} {
  const matchedCity = Object.keys(CITY_CENTER_COORDS).find((city) =>
    destinationName.includes(city),
  );
  if (matchedCity) {
    const coastalCities = new Set(["青岛", "厦门", "秦皇岛"]);
    return {
      center: CITY_CENTER_COORDS[matchedCity],
      coverUrl:
        CITY_COVER_MAP[matchedCity] ?? fallbackDestinationCover(destinationName),
      isCoastal:
        coastalCities.has(matchedCity) ||
        /海边|看海|海岛|海滨/.test(destinationName),
    };
  }
  return {
    center: CITY_CENTER_COORDS["青岛"],
    coverUrl: fallbackDestinationCover(destinationName),
    isCoastal: /海边|看海|海岛|海滨/.test(destinationName),
  };
}

function formatTimeHHMM(iso: string): string {
  const match = iso.match(/T(\d{2}:\d{2})/);
  if (match) return match[1];
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return "09:30";
  }
}

function formatDateLabel(iso: string): string {
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      month: "numeric",
      day: "numeric",
      weekday: "short",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function chinaDateKey(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function enumerateDateKeys(startIso: string, endIso: string): string[] {
  const start = Date.parse(`${chinaDateKey(startIso)}T00:00:00Z`);
  const end = Date.parse(`${chinaDateKey(endIso)}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return [chinaDateKey(startIso)];
  }
  const keys: string[] = [];
  for (
    let cursor = start;
    cursor <= end && keys.length < 31;
    cursor += 24 * 60 * 60 * 1000
  ) {
    keys.push(new Date(cursor).toISOString().slice(0, 10));
  }
  return keys.length > 0 ? keys : [chinaDateKey(startIso)];
}

function diffMinutes(startIso: string, endIso: string): number {
  const ms = Date.parse(endIso) - Date.parse(startIso);
  if (!Number.isFinite(ms) || ms <= 0) return 90;
  return Math.max(25, Math.min(360, Math.round(ms / 60000)));
}

/**
 * 将现有多人协作的 FinalTripPlan + TripWorkspace 转换为空间画布可用的 TripPlan。
 * 若匹配到内置目的地精选模板（如青岛），会融合真实经纬度与丰富景点；同时保留多人分支与成本信息。
 */
export function convertFinalPlanToEditorialTrip(
  finalPlan: FinalTripPlan,
  workspace?: TripWorkspace | null,
): TripPlan {
  const rawDest =
    workspace?.trip.destinationPreference ||
    finalPlan.title.replace(/周末|海边|省钱|方案/g, "").trim() ||
    "青岛";
  const accentKey = resolveDestinationAccent(rawDest);
  const profile = inferCityProfile(rawDest);

  const memberNameMap = new Map(
    (workspace?.members ?? []).map((m) => [m.id, m.name]),
  );
  const resolveNames = (ids: string[]) =>
    ids.map((id) => memberNameMap.get(id) ?? id);

  // 如果存在匹配的城市模板（例如演示中的青岛），借用其真实坐标点作为空间底盘
  const baseTemplate = CURATED_TRIP_PLANS.find((t) =>
    rawDest.includes(t.destination.name) || finalPlan.title.includes(t.destination.name),
  );
  const persistedCoordinates = finalPlan.sharedSegments
    .map((segment) => segment.coordinates)
    .filter(
      (coordinates): coordinates is [number, number] =>
        Array.isArray(coordinates) &&
        coordinates.length === 2 &&
        Number.isFinite(coordinates[0]) &&
        Number.isFinite(coordinates[1]),
    );
  const mapCenter: [number, number] | null =
    persistedCoordinates.length > 0
      ? [
          persistedCoordinates.reduce((sum, point) => sum + point[0], 0) /
            persistedCoordinates.length,
          persistedCoordinates.reduce((sum, point) => sum + point[1], 0) /
            persistedCoordinates.length,
        ]
      : null;
  const tripStartIso =
    workspace?.trip.startAt ??
    finalPlan.sharedSegments[0]?.startAt ??
    "2026-12-05T09:00:00+08:00";
  const tripEndIso =
    workspace?.trip.endAt ??
    finalPlan.sharedSegments.at(-1)?.endAt ??
    "2026-12-06T18:00:00+08:00";
  const dayKeys = enumerateDateKeys(tripStartIso, tripEndIso);
  const dayIndexFor = (iso: string) => {
    const key = chinaDateKey(iso);
    const index = dayKeys.indexOf(key);
    return index >= 0 ? index : 0;
  };

  const usedLocalUrls = new Set<string>();
  const sharedItems: ItineraryItem[] = finalPlan.sharedSegments.map(
    (seg, idx) => {
      const { displayName, scheduleTag } = splitScheduleTitle(seg.title);
      const templateDay =
        baseTemplate?.days[
          Math.min(dayIndexFor(seg.startAt), baseTemplate.days.length - 1)
        ];
      const templateSpot =
        templateDay?.items[
          idx % Math.max(1, templateDay.items.length)
        ];
      const localPhoto = matchLocalPlacePhoto({
        name: displayName,
        location: seg.location,
        city: rawDest,
        usedUrls: usedLocalUrls,
      });
      const lngOffset = (idx % 3) * 0.012 - 0.012;
      const latOffset = Math.floor(idx / 3) * 0.008 - 0.004;
      const persistedSegmentCoordinates = Array.isArray(seg.coordinates)
        ? seg.coordinates
        : null;
      return {
        id: seg.id,
        name: displayName,
        category: seg.title.includes("→") || seg.location.startsWith("G")
          ? "transit"
          : seg.title.includes("餐")
            ? "food"
            : "sight",
        coordinates: persistedSegmentCoordinates
          ? persistedSegmentCoordinates
          : templateSpot
            ? templateSpot.coordinates
            : [profile.center[0] + lngOffset, profile.center[1] + latOffset],
        coordSystem: persistedSegmentCoordinates
          ? seg.coordSystem ?? "bd09"
          : templateSpot?.coordSystem,
        coverUrl: localPhoto?.url ?? templateSpot?.coverUrl ?? profile.coverUrl,
        startTime: formatTimeHHMM(seg.startAt),
        durationMin: diffMinutes(seg.startAt, seg.endAt),
        tags: [
          "共同主干",
          ...(scheduleTag ? [scheduleTag] : []),
          seg.location || rawDest,
          ...(seg.participantIds.length ? [`${seg.participantIds.length}人同行`] : []),
        ],
        aiNote:
          templateSpot?.aiNote ??
          `共同行程节点 · 地点：${seg.location || rawDest}`,
        address: seg.location || rawDest,
        participants: resolveNames(seg.participantIds),
        isBranch: false,
      };
    },
  );

  const branchItems: ItineraryItem[] = finalPlan.branches.map((branch, idx) => {
    const templateDay =
      baseTemplate?.days[
        Math.min(dayIndexFor(branch.startAt), baseTemplate.days.length - 1)
      ];
    const templateSpot =
      templateDay?.items[
        idx % Math.max(1, templateDay.items.length)
      ];
    return {
      id: branch.id,
      name: branch.title,
      category:
        branch.kind.includes("transport")
          ? "transit"
          : branch.kind === "stay"
            ? "hotel"
            : "sight",
      coordinates: templateSpot
        ? [
            templateSpot.coordinates[0] + (idx + 1) * 0.006,
            templateSpot.coordinates[1] - idx * 0.004,
          ]
        : [
            profile.center[0] + 0.014 + idx * 0.008,
            profile.center[1] - 0.006 + idx * 0.005,
          ],
      coverUrl: profile.coverUrl,
      startTime: formatTimeHHMM(branch.startAt),
      durationMin: diffMinutes(branch.startAt, branch.endAt),
      tags: ["个人分支", ...resolveNames(branch.participantIds)],
      aiNote: branch.detail || "为满足成员各自时间底线保留的独立分支行程。",
      address: branch.detail,
      participants: resolveNames(branch.participantIds),
      isBranch: true,
    };
  });

  // 按每条共同行程或个人分支的真实开始日期归入对应日期。
  const groupedItems = new Map<
    string,
    Array<{ item: ItineraryItem; sortAt: number; isBranch: boolean }>
  >(dayKeys.map((key) => [key, []]));

  finalPlan.sharedSegments.forEach((segment, index) => {
    const item = sharedItems[index];
    if (!item) return;
    groupedItems
      .get(dayKeys[dayIndexFor(segment.startAt)])!
      .push({
        item,
        sortAt: Date.parse(segment.startAt),
        isBranch: false,
      });
  });
  finalPlan.branches.forEach((branch, index) => {
    const item = branchItems[index];
    if (!item) return;
    groupedItems
      .get(dayKeys[dayIndexFor(branch.startAt)])!
      .push({
        item,
        sortAt: Date.parse(branch.startAt),
        isBranch: true,
      });
  });

  const startDate = dayKeys[0]!;
  const endDate = dayKeys.at(-1)!;
  const days: DaySchedule[] = dayKeys.map((dateKey, index) => {
    const grouped = groupedItems.get(dateKey) ?? [];
    const hasBranch = grouped.some((entry) => entry.isBranch);
    const isFirst = index === 0;
    const isLast = index === dayKeys.length - 1;
    const summary =
      isFirst && isLast
        ? "共同活动与个人返程安排"
        : isFirst
          ? "共同集结出发 · 按开放时间安排首日行程"
          : isLast
            ? "后续共同活动 · 返程或个人分支"
            : hasBranch
              ? "共同活动与个人分支安排"
              : "当地行程与机动安排";
    return {
      dayIndex: index + 1,
      date: formatDateLabel(`${dateKey}T09:00:00+08:00`),
      summary,
      items: recalculateDayTransits(
        grouped
          .sort((left, right) => left.sortAt - right.sortAt)
          .map((entry) => entry.item),
      ),
    };
  });

  return {
    id: finalPlan.tripId,
    title: workspace?.trip.title ?? finalPlan.title,
    subtitle: `${workspace?.trip.origin ?? "出发地"}出发 · 共同主干 + ${finalPlan.branches.length} 条个人分轨`,
    region: rawDest,
    coverUrl: baseTemplate?.coverUrl ?? profile.coverUrl,
    accentKey,
    destination: {
      name: baseTemplate?.destination.name ?? rawDest,
      themeAccent: ACCENT_PALETTES[accentKey].hex,
      center:
        mapCenter ?? baseTemplate?.destination.center ?? profile.center,
      coordSystem: mapCenter ? "bd09" : baseTemplate?.destination.coordSystem,
    },
    dateRange: { start: startDate, end: endDate },
    pace: "balanced",
    days,
    nearbyPois: baseTemplate?.nearbyPois ?? CURATED_TRIP_PLANS[0].nearbyPois,
    estimatedBudgetYuan: Math.round(finalPlan.totals.teamTotalCents / 100),
    likes: 86,
    sourceTripId: finalPlan.tripId,
    collaborativeUrl: `/trips/${encodeURIComponent(finalPlan.tripId)}/collaborate`,
    isCoastal: baseTemplate?.isCoastal ?? profile.isCoastal,
    isDemo: finalPlan.isDemo,
  };
}

const LOCAL_DRAFTS_PREFIX = "wander-journal:trip-draft-v2:";

export function saveLocalTripDraft(plan: TripPlan): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${LOCAL_DRAFTS_PREFIX}${plan.id}`,
      JSON.stringify(plan),
    );
  } catch {
    // ignore quota errors
  }
}

export function loadLocalTripDraft(id: string): TripPlan | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_DRAFTS_PREFIX}${id}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TripPlan;
    if (parsed && Array.isArray(parsed.days)) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function loadAllLocalTripDrafts(): TripPlan[] {
  if (typeof window === "undefined") return [];
  const results: TripPlan[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(LOCAL_DRAFTS_PREFIX)) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as TripPlan;
      if (parsed && parsed.id && Array.isArray(parsed.days)) {
        results.push(parsed);
      }
    }
  } catch {
    return results;
  }
  return results;
}

export function deleteLocalTripDraft(id: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(`${LOCAL_DRAFTS_PREFIX}${id}`);
  } catch {
    // ignore storage errors
  }
}

export function cloneTripToLocal(plan: TripPlan): TripPlan {
  const newId = `custom-${plan.id.replace(/^custom-/, "").slice(0, 18)}-${Date.now().toString(36).slice(-4)}`;
  const cloned: TripPlan = {
    ...plan,
    id: newId,
    title: `${plan.title}（我的复刻版）`,
    sourceTripId: plan.sourceTripId ?? plan.id,
  };
  saveLocalTripDraft(cloned);
  return cloned;
}
