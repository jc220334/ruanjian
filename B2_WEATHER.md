# B2-06 百度真实天气

## 1. 接口

```text
GET /api/weather?tripId={tripId}&districtId=370200
GET /api/weather?tripId={tripId}&location=青岛&startDate=2026-12-12&endDate=2026-12-13
```

`districtId`为百度行政区编码。也支持常用城市名称自动映射，例如：

```text
北京 → 110100
青岛 → 370200
上海 → 310100
```

其他城市或区县建议直接传入百度`districtId`。

## 2. 环境变量

```env
WEATHER_PROVIDER_MODE=live
WEATHER_PROVIDER_NAME=baidu
WEATHER_API_KEY=
WEATHER_CACHE_TTL_SECONDS=1200
```

`WEATHER_API_KEY`为空时自动复用`MAP_API_KEY`。AK只在服务端读取。

## 3. 返回数据

接口统一返回：

- 当前天气、温度、体感温度、湿度、风力和AQI；
- 逐日最高/最低温度和昼夜天气；
- 逐小时温度和降水概率；
- 生活指数；
- 天气预警；
- 数据来源、获取时间和“预报非确定事实”的复核标记。

所选`startDate`和`endDate`会过滤逐日预报。

## 4. 鉴权、额度与缓存

- 使用与地图相同的旅行成员鉴权；
- 每个成员受分钟限流和每日额度限制；
- 结果默认缓存20分钟；
- 缓存命中不重复消耗百度额度；
- 无法识别地点时返回`WEATHER_DISTRICT_NOT_FOUND`。

## 5. AI工具

当同时满足以下条件时，AI的`get_weather`工具调用真实百度天气：

```text
DeepSeek Provider = live
WEATHER_PROVIDER_MODE = live
```

真实天气不可用或目的地无行政区映射时，工具明确降级为Mock天气，并在工具结果中标记`mock_adapter`。

## 6. 错误

| 状态 | 错误码 | 含义 |
|---|---|---|
| `400` | `INVALID_REQUEST` | 缺少旅行、日期或地点参数 |
| `400` | `WEATHER_DISTRICT_NOT_FOUND` | 无法转换为行政区编码 |
| `403` | `FORBIDDEN` | 当前成员不在旅行中 |
| `429` | `MAP_RATE_LIMITED` | 分钟请求过多 |
| `429` | `MAP_DAILY_QUOTA_EXHAUSTED` | 今日额度用完 |
| `502` | `WEATHER_PROVIDER_ERROR` | 百度天气查询失败 |
| `502` | `WEATHER_PROVIDER_TIMEOUT` | 百度天气请求超时 |
| `503` | `WEATHER_PROVIDER_CONFIG` | 天气Provider或AK未配置 |
| `503` | `WEATHER_PROVIDER_QUOTA_EXHAUSTED` | 百度平台额度不足 |
