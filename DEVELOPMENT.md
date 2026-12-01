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
- Vitest 单元测试
- ESLint 和 CI

## 环境变量

复制 `.env.example` 创建 `.env`。不要在仓库中提交真实密钥。

- 多模态截图理解（方案一）默认启用 `VISION_PROVIDER_MODE=mock`；接入真实云端视觉大模型（如通义千问 VL、智谱 GLM-4V、豆包视觉或 OpenAI 兼容网关）时，设置 `VISION_PROVIDER_MODE=live` 并补齐 `VISION_API_BASE_URL`、`VISION_API_KEY`、`VISION_MODEL`，后端提取接口为 `POST /api/trips/{tripId}/extract`。
