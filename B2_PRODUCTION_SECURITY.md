# B2-09 生产安全、额度与部署

## AI额度

```env
AI_RATE_LIMIT_PER_MINUTE=10
AI_DAILY_QUOTA=100
```

应用于：

- 材料提取；
- AI候选方案生成；
- 旅行变更AI分析。

超额返回`429 AI_RATE_LIMITED`或`429 AI_DAILY_QUOTA_EXHAUSTED`。

## 地图与天气额度

```env
MAP_RATE_LIMIT_PER_MINUTE=20
MAP_DAILY_QUOTA=200
MAP_ROUTE_CACHE_TTL_SECONDS=300
WEATHER_CACHE_TTL_SECONDS=1200
```

当前限额和缓存在单进程内存中。多实例部署需要迁移到Redis或共享数据库。

## 安全响应头

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy`
- HTTPS环境启用HSTS

## 生产启动检查

`scripts/start-production.mjs`启动前验证：

- `TRIP_DATA_MODE=db`
- `SESSION_COOKIE_SECURE=true`
- `NEXT_PUBLIC_APP_URL`使用HTTPS
- `DATABASE_URL`存在
- `MAP_API_KEY`存在
- Live天气存在天气或地图Key
- Live DeepSeek存在API Key
- 所有限流和每日额度为正整数

本地HTTP生产演练可以显式设置：

```env
ALLOW_INSECURE_HTTP=true
SESSION_COOKIE_SECURE=false
```

该设置不能用于公网生产环境。

## 密钥

- 真实Key只进入`.env`或部署平台Secret；
- 不提交`.env`；
- 不在响应、日志和前端包中输出Key；
- 开发、测试和生产使用不同Key；
- 泄露后立即撤销并轮换。

## 数据库与备份

当前单实例比赛部署使用SQLite持久卷。该模式不适合多实例并发。正式扩展时应：

- 迁移PostgreSQL；
- 定时备份；
- 监控连接与慢查询；
- 使用共享任务队列和通知存储。

百度AK上线前必须把`0.0.0.0/0`白名单替换为服务器公网出口IP。
