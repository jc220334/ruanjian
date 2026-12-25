# 百度地图接入

## 环境变量

服务端AK仅写入本地或部署环境的 `.env`：

```env
MAP_API_KEY=服务端AK
NEXT_PUBLIC_BAIDU_MAP_AK=浏览器端AK
MAP_RATE_LIMIT_PER_MINUTE=20
MAP_DAILY_QUOTA=300
MAP_PROVIDER_DAILY_QUOTA=300
MAP_ROUTE_CACHE_TTL_SECONDS=900
MAP_STALE_CACHE_TTL_SECONDS=86400
```

服务端接口只使用 `MAP_API_KEY`；浏览器端 `NEXT_PUBLIC_BAIDU_MAP_AK` 仅用于前端 `BMapGL` 加载杂志手账风交互矢量底图，并在控制台配置 Referer 白名单。

## 地点搜索

```text
GET /api/maps/places?tripId=trip-id&query=景点&region=青岛&page=0&pageSize=10
```

响应中的每个地点包含名称、地址、经纬度和分类。结果标记为
`source=verified_live_api`，表示来自百度地图实时接口。

## 地址转坐标

```text
GET /api/maps/geocode?tripId=trip-id&address=北京市海淀区&city=北京市
```

Provider 还支持坐标转行政区：

```text
reverseGeocodeBaiduLocation({ latitude, longitude })
```

返回百度逆地理编码中的`adcode`，用于天气等需要行政区编码的服务。

## 路线规划

```text
POST /api/maps/routes
POST /api/maps/day-routes
```

支持驾车、步行、骑行和公交；`/api/maps/day-routes` 支持批量解析当日相邻站点间的真实路网 `polyline` 与通勤耗时，并按起终点坐标跨行程共享缓存。详细请求、响应、鉴权和额度规则见
[B2_MAP_ROUTES.md](B2_MAP_ROUTES.md)。

## 天气

```text
GET /api/weather?tripId=trip-id&districtId=370200
```

百度天气需要行政区编码，也可以传常用城市名称。详细配置和字段见
[B2_WEATHER.md](B2_WEATHER.md)。

## 安全边界

- AK不出现在响应和日志中；
- 前端不得直接请求百度地图服务端接口；
- 超时时间为15秒；
- 所有地图接口均校验旅行成员身份；
- 按成员执行分钟限流和每日查询额度；
- 账号级总查询额度默认每天300次，避免多人分别计数后突破百度免费额度；
- 路线结果缓存默认15分钟；
- 额度耗尽时最多复用24小时内的过期路线缓存，并标记为只读降级；
- 百度错误统一为`MAP_PROVIDER_ERROR`；
- 未配置AK时返回`503 MAP_PROVIDER_CONFIG`；
- 参数错误返回`400 INVALID_REQUEST`。

当前接入地点搜索、正向地理编码、逆地理编码、路线规划和天气。周边检索和
静态地图可在同一Provider中继续扩展。
