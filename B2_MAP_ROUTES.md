# B2-05 百度地图路线、鉴权与额度

## 1. 路线接口

```text
POST /api/maps/routes
```

请求：

```json
{
  "tripId": "trip-id",
  "mode": "driving",
  "origin": {
    "name": "五四广场",
    "latitude": 36.068902,
    "longitude": 120.390970
  },
  "destination": {
    "name": "栈桥景区",
    "latitude": 36.062000,
    "longitude": 120.384000
  },
  "city": "青岛市"
}
```

支持模式：

- `driving`
- `walking`
- `riding`
- `transit`

`transit`必须提供`city`，跨城公交也可以分别提供`originCity`和
`destinationCity`。

## 2. 响应

```json
{
  "mode": "driving",
  "origin": {},
  "destination": {},
  "routes": [
    {
      "id": "route-id",
      "distanceMeters": 1900,
      "durationSeconds": 277,
      "durationMinutes": 5,
      "trafficCondition": 1,
      "tollCents": 0,
      "fareCents": 0,
      "summary": "行驶路线摘要",
      "steps": [],
      "polyline": []
    }
  ],
  "metadata": {
    "provider": "baidu",
    "source": "verified_live_api",
    "fetchedAt": "2026-12-10T10:00:00+08:00"
  },
  "cached": false
}
```

公交路线中的嵌套换乘步骤会被压平为统一步骤列表。HTML高亮标签会在返回前移除。

## 3. 成员鉴权

所有地图接口要求携带`tripId`：

- 数据库模式：通过HttpOnly Cookie恢复成员；
- Mock模式：通过`X-Demo-Member-Id`指定演示成员；
- 非旅行成员返回`403`；
- 不存在的旅行返回`404`。

地点搜索和地理编码也使用同一鉴权与额度：

```text
GET /api/maps/places?tripId=...&query=景点&region=青岛
GET /api/maps/geocode?tripId=...&address=五四广场&city=青岛市
```

## 4. 限流、每日额度与缓存

```env
MAP_RATE_LIMIT_PER_MINUTE=20
MAP_DAILY_QUOTA=80
MAP_PROVIDER_DAILY_QUOTA=80
MAP_ROUTE_CACHE_TTL_SECONDS=900
MAP_STALE_CACHE_TTL_SECONDS=86400
```

- 每个旅行成员单独计算分钟限流和每日额度；
- 所有成员共享百度账号级每日总额度，默认80次；
- 相同路线的缓存命中不消耗新的供应商额度；
- 缓存键包含旅行、模式、坐标和城市；
- 路线结果默认缓存15分钟，减少重复查询；
- 额度耗尽时允许复用24小时内的过期缓存并明确标注；
- 运行期状态保存在进程内，重启后重置；
- 多实例部署时应把计数和缓存迁移到Redis或数据库。

## 5. 错误

| 状态 | 错误码 | 含义 |
|---|---|---|
| `400` | `INVALID_REQUEST` | 坐标、路线模式或城市参数错误 |
| `403` | `FORBIDDEN` | 当前成员不在旅行中 |
| `404` | `TRIP_NOT_FOUND` | 旅行不存在 |
| `429` | `MAP_RATE_LIMITED` | 每分钟请求过多 |
| `429` | `MAP_DAILY_QUOTA_EXHAUSTED` | 今日查询额度用完 |
| `502` | `MAP_PROVIDER_ERROR` | 百度地图查询失败 |
| `502` | `MAP_PROVIDER_TIMEOUT` | 百度地图请求超时 |
| `503` | `MAP_PROVIDER_CONFIG` | 服务端AK未配置 |
| `503` | `MAP_PROVIDER_QUOTA_EXHAUSTED` | 百度地图平台额度不足 |

AK不会出现在响应、错误或日志中。
