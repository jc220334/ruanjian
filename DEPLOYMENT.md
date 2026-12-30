# 国内云生产级部署指南

本项目已完成面向**国内云（阿里云 / 腾讯云 / 华为云）**的生产级架构升级，包含：

- **数据库**：PostgreSQL 16 + `pgvector` 扩展（Prisma Migrate 管理）
- **缓存 / 限流 / 事件总线 / 队列**：Redis 7 + BullMQ
- **多人实时共编画布**：Yjs CRDT + 独立 WebSocket 服务（`server/collab-server.ts`）+ Redis Pub/Sub
- **多渠道认证**：手机短信（阿里云/腾讯云）、邮箱验证码（SMTP）、密码注册登录、微信扫码/小程序、GitHub OAuth、游客无缝升级
- **对象存储**：S3 统一协议预签名直传（阿里云 OSS / 腾讯云 COS / 本地 MinIO）
- **AI 多模型容灾网关**：DeepSeek 主用 + 通义千问/豆包等备选自动切换 + 熔断器 + Langfuse 追踪
- **出行数据**：真实商业 OTA 插件化适配层（未签约或接口异常时自动降级为地图路网估价 + 精准外链）
- **可观测性**：Pino 脱敏结构化日志、Sentry 异常上报、Prometheus `/api/metrics`

---

## 1. 本地 Docker Compose 一键启动完整拓扑

```bash
cp .env.example .env
# 编辑 .env 设置独立随机密钥 CONFIRMATION_TOKEN_SECRET / COLLAB_TOKEN_SECRET / AUTH_TOKEN_PEPPER
docker compose up --build -d
docker compose ps
```

服务端口：
- Nginx 统一入口：`http://localhost/`（自动代理 `/api/trips/*/events` SSE 与 `/collab` WebSocket）
- 健康检查：`http://localhost/api/health`
- MinIO 控制台：`http://localhost:9001`

---

## 2. 阿里云 / 腾讯云生产服务映射表

| 组件 | 阿里云推荐 | 腾讯云推荐 | 环境变量 |
| :--- | :--- | :--- | :--- |
| 数据库 | RDS PostgreSQL 16（开启 `vector` 插件） | TencentDB for PostgreSQL 16（开启 `pgvector`） | `DATABASE_URL`、`DIRECT_URL` |
| 缓存与队列 | 云数据库 Tair / Redis | 云数据库 Redis | `REDIS_URL` |
| 对象存储 + CDN | OSS（开启 S3 兼容 Endpoint） | COS（开启 S3 兼容 Endpoint） | `STORAGE_PROVIDER`、`STORAGE_ENDPOINT`、`STORAGE_BUCKET`、`STORAGE_ACCESS_KEY_ID`、`STORAGE_SECRET_ACCESS_KEY`、`STORAGE_PUBLIC_BASE_URL` |
| 短信验证码 | 短信服务 Dysmsapi | 短信 SMS | `SMS_PROVIDER`、`ALIYUN_SMS_*` / `TENCENT_SMS_*` |
| 邮件验证码 | 邮件推送 DirectMail SMTP | 企业邮 / SES SMTP | `EMAIL_PROVIDER=smtp`、`SMTP_*` |
| 微信登录 | 微信开放平台网站应用 + 小程序 | 同左 | `WECHAT_OPEN_*`、`WECHAT_MINI_*` |
| 大模型 | DeepSeek + 阿里云百炼（通义千问） | DeepSeek + 混元/百炼 | `DEEPSEEK_*`、`QWEN_*`、`FALLBACK_LLM_*` |
| 地图/天气 | 百度地图 / 高德地图 / 和风天气 | 同左 | `MAP_API_KEY`、`AMAP_API_KEY`、`WEATHER_*` |
| 商业 OTA（可选） | 签约开放平台 API | 同左 | `OTA_HOTEL_*`、`OTA_TRANSPORT_*`、`OTA_RIDE_*` |

---

## 3. 多进程部署说明（一镜多用）

同一个 Docker 镜像通过 `PROCESS_ROLE` 环境变量启动三种独立角色：
- `PROCESS_ROLE=app`：Next.js 16 `standalone` 服务（端口 3000）；`RUN_MIGRATIONS_ON_START=true` 时在启动前自动运行 `prisma migrate deploy`
- `PROCESS_ROLE=collab`：Yjs CRDT WebSocket 实时协同服务（端口 `COLLAB_PORT=3001`）
- `PROCESS_ROLE=worker`：BullMQ 异步任务与定时清理 Worker

---

## 4. 知识库 `pgvector` 初始化

```bash
node scripts/seed-rag-pgvector.mjs ./your-knowledge.json
```
或通过管理员接口 `POST /api/admin/knowledge`（请求头携带 `Authorization: Bearer <ADMIN_API_TOKEN>`）批量热更新。

---

## 5. 上线前安全检查清单

1. `CONFIRMATION_TOKEN_SECRET`、`COLLAB_TOKEN_SECRET`、`AUTH_TOKEN_PEPPER` 均设为独立随机值（>= 32 字符）。
2. `SESSION_COOKIE_SECURE=true` 且前置 HTTPS（Nginx / SLB / WAF）。
3. `ADMIN_API_TOKEN` 与 `METRICS_BEARER_TOKEN` 已设置，防止未授权访问 `/api/admin/knowledge` 与 `/api/metrics`。
4. 对象存储开启私人 Bucket 防盗链/私有读，聊天截图与小票依赖 `UPLOAD_RETENTION_DAYS` 自动清理。
5. `ALLOW_WIKIMEDIA_FALLBACK=false`，确保国内网络环境不阻塞图片加载。
