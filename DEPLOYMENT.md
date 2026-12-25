# 部署与演示环境

## 1. 当前状态

- Next.js生产构建通过；
- Prisma数据库结构通过`db push`同步；
- `/api/health`健康检查可用；
- Dockerfile和Compose配置已提供；
- 当前开发机未安装Docker，因此尚未在本机执行镜像构建。

## 2. 本地生产启动

```powershell
pnpm install --frozen-lockfile
pnpm db:generate
pnpm db:push
pnpm build
node scripts/start-production.mjs
```

访问：

```text
http://localhost:3000
http://localhost:3000/api/health
```

## 3. Docker Compose

先在PowerShell中设置当前终端环境变量，或使用部署平台的Secret：

```powershell
$env:CONFIRMATION_TOKEN_SECRET="独立的随机密钥"
$env:SESSION_COOKIE_SECURE="true"
$env:TRIP_DATA_MODE="db"
$env:RIDE_PROVIDER_MODE="mock"
```

`CONFIRMATION_TOKEN_SECRET`没有默认值，未设置时Compose会拒绝启动。纯本地HTTP演示必须显式覆盖：

```powershell
$env:SESSION_COOKIE_SECURE="false"
$env:TRIP_DATA_MODE="mock"
```

启动：

```powershell
docker compose up --build -d
docker compose ps
```

数据库保存在Docker卷`app-data`中。

生产HTTPS环境必须设置：

```text
SESSION_COOKIE_SECURE=true
```

## 4. 环境变量

正式平台配置以下变量，不提交真实值：

```text
DATABASE_URL
NEXT_PUBLIC_APP_URL
CONFIRMATION_TOKEN_SECRET
SESSION_COOKIE_SECURE
TRIP_DATA_MODE
RIDE_PROVIDER_MODE
DEEPSEEK_PROVIDER_MODE
DEEPSEEK_API_BASE_URL
DEEPSEEK_API_KEY
DEEPSEEK_MODEL
VISION_PROVIDER_MODE
VISION_API_BASE_URL
VISION_API_KEY
VISION_MODEL
MAP_API_KEY
WEATHER_API_KEY
WEATHER_PROVIDER_MODE
WEATHER_PROVIDER_NAME
MAP_RATE_LIMIT_PER_MINUTE
MAP_DAILY_QUOTA
AI_RATE_LIMIT_PER_MINUTE
AI_DAILY_QUOTA
```

## 5. 建议部署结构

```text
HTTPS反向代理
  → Next.js应用
  → SQLite卷（当前演示）
  → 外部AI/地图/天气服务
```

正式多人产品建议把SQLite替换为PostgreSQL，并增加：

- 数据库迁移；
- 定期备份；
- 多实例共享数据库；
- 对象存储保存截图；
- 日志和错误监控；
- API限流和费用上限。

## 6. 演示前检查

```powershell
pnpm verify
Invoke-RestMethod http://localhost:3000/api/health
```

至少检查：

- 首页和四页原型；
- 创建旅行；
- 成员加入；
- 方案发布；
- 费用账本；
- AI方案生成Mock；
- 五人打车；
- 旅行变更和通知。

## 7. 密钥原则

- 仓库只保留`.env.example`；
- 真实密钥进入部署平台Secret或操作系统安全变量；
- 前端和移动端不读取AI密钥；
- 开发、测试和生产使用不同密钥；
- 上线前设置费用上限；
- 发现泄露后立即撤销并轮换。

## 8. 尚未自动完成

由于当前环境没有Docker和云端账号：

- 未执行Docker镜像构建；
- 未创建公网演示地址；
- 未配置域名和HTTPS；
- 未执行云平台数据库备份。

这些需要部署账号和主机信息后执行。

Docker运行阶段会在`node scripts/start-production.mjs`中重新执行Prisma Client生成，避免镜像复制依赖后缺少生成的Prisma Client。

健康检查在`TRIP_DATA_MODE=db`时会执行数据库查询；数据库不可用返回`503`和`database=unavailable`。生产环境缺少或使用占位`CONFIRMATION_TOKEN_SECRET`时，生产启动脚本会直接拒绝启动。
