# 开发与运行

## 环境要求

- Node.js 22 或更高版本
- pnpm 11

## 首次启动

```bash
pnpm install
cp .env.example .env
pnpm db:generate
pnpm db:push
pnpm dev
```

Windows PowerShell 可使用：

```powershell
Copy-Item .env.example .env
```

启动后访问：

- 应用首页：http://localhost:3000
- 健康检查：http://localhost:3000/api/health

## 常用命令

```bash
pnpm dev          # 启动开发服务器
pnpm lint         # ESLint 检查
pnpm typecheck    # TypeScript 类型检查
pnpm test         # 运行单元测试
pnpm build        # 构建生产版本
pnpm verify       # 依次执行lint、类型检查、测试和构建
pnpm db:generate  # 生成Prisma Client
pnpm db:ensure    # 确保本地SQLite文件存在
pnpm db:push      # 确保文件存在并同步Prisma Schema
pnpm db:migrate   # 确保文件存在并创建开发数据库迁移
```

## 当前数据库

开发默认使用 SQLite：

```env
DATABASE_URL=file:./dev.db
```

第一阶段只包含 `Trip` 和 `Member` 两个基础模型。后续API契约冻结后再增加材料、信号、方案、分支、费用和变更模型。

## 当前能力

- Next.js App Router 应用骨架
- TypeScript 严格模式
- 共享旅行领域类型
- Tailwind CSS
- Prisma + SQLite 基础配置
- 健康检查接口
- 固定五人旅行Mock数据
- 四个页面所需的七个业务Mock接口
- 基于`X-Demo-Member-Id`的演示成员权限
- Vitest 单元测试
- ESLint 和 CI

## Mock业务接口

```text
POST  /api/trips
GET   /api/trips/demo-five-person/workspace
PATCH /api/trips/demo-five-person/signals/{signalId}
POST  /api/trips/demo-five-person/conflicts/{conflictId}/confirm
GET   /api/trips/demo-five-person/plans
POST  /api/trips/demo-five-person/plans/{planId}/select
GET   /api/trips/demo-five-person/final
```

发起人演示身份：

```text
X-Demo-Member-Id: member-a
```

普通成员可以传入`member-b`至`member-e`。Mock状态保存在服务进程内存中，重启服务后恢复初始数据。

## 数据库模式与成员会话

正式数据库模式使用：

```env
TRIP_DATA_MODE=db
DATABASE_URL=file:./dev.db
SESSION_COOKIE_SECURE=false
```

本地HTTP演示保持`SESSION_COOKIE_SECURE=false`；HTTPS生产环境必须配置为`true`。

数据库模式已实现：

```text
GET    /api/trips/{tripId}/invitations/{shareToken}
POST   /api/trips/{tripId}/members
GET    /api/session?tripId={tripId}
DELETE /api/session
GET    /api/trips/{tripId}/versions
```

同时扩展了：

```text
GET  /api/trips/{tripId}/workspace   # 增加sharedState
POST /api/trips/{tripId}/plans/{planId}/select
                                     # 增加baseVersion
GET  /api/trips/{tripId}/final       # 读取当前发布版本
```

数据库模式要求：

- 创建旅行后通过HttpOnly Cookie保存发起人身份；
- 分享链接仅用于加入，不作为成员身份；
- 普通成员只能修改自己的信号；
- 阻塞冲突未解决时不能发布方案；
- 发布版本由`Trip.currentVersion`和`PlanVersion`共同维护。

## 环境变量

复制 `.env.example` 创建 `.env`。不要在仓库中提交真实密钥。

- 多模态截图理解（方案一）默认启用 `VISION_PROVIDER_MODE=mock`；接入真实云端视觉大模型（如通义千问 VL、智谱 GLM-4V、豆包视觉或 OpenAI 兼容网关）时，设置 `VISION_PROVIDER_MODE=live` 并补齐 `VISION_API_BASE_URL`、`VISION_API_KEY`、`VISION_MODEL`，后端提取接口为 `POST /api/trips/{tripId}/extract`。

## Android 移动端 APP 与 PWA

- **移动端专属入口**：`/share-target`（跨应用分享口令 / 出票短信本地脱敏速贴）、`/mobile`（Android 端侧中心：离线快照、TTS 耳机播报、PWA 安装引导、服务端地址设置）。
- **Android 引导与校验**：
  - `pnpm android:doctor`：检查 JDK / Gradle / adb / Android SDK 环境
  - `pnpm android:verify`：校验 `android/` 工程完整性、`AndroidManifest.xml`、JS Bridge 契约一致性与 `public/manifest.webmanifest`
  - `pnpm android:build:debug`：构建 Debug APK（需本机安装 Gradle/JDK 17 与 Android SDK API 35，或直接用 Android Studio 打开 `android/` 目录）
- 详见 [android/README.md](android/README.md)。
