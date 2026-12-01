# 软件基础雏形实施说明

> 目标：先完成一个可运行、可演示、可验证的 Web 旅行助手，不在一开始接入所有真实外部服务。
>
> 范围：本文定义第一版软件结构、页面规划、后续接口规划、数据模型、AI 流程、Mock 服务、开发阶段与验收标准。当前四页面 Mock 联调契约请以 [API_CONTRACT.md](API_CONTRACT.md) 为准，本地命令见 [DEVELOPMENT.md](DEVELOPMENT.md)，团队分工见 [TASKS.md](TASKS.md)。

## 1. 雏形目标

第一版围绕一条完整故事开发（对应固定演示 ID `demo-five-person`）：

> 5 个朋友周末出游。小张预算较低，小李希望住得舒服；小王必须周日 20:00 前到家，小陈/小李涉及不同返程安排；出发后下雨，5 个人需要临时打车。

系统需要连续完成：

```text
创建旅行 → 填写需求 → 邀请成员 → 导入群聊和截图 → AI 提取约束
  → 用户确认或纠正 → 生成三个候选方案 → 选择方案 → 展示共同主干与个人分支
  → 分别计算团队费用与个人费用 → 模拟旅途中变化 → 用户确认后更新计划
```

## 2. 第一版不做的事情（P2 明确延后）

- 不做真实支付与自动购票/退订；
- 不做真实网约车派单；
- 不直接读取个人微信，不从 12306 抓取网页数据；
- 不训练大模型；
- 不做复杂账号、短信、实名认证、大规模实时协同编辑、多城市复杂联程与完整订单履约系统。

真实能力通过明确标注的 Mock 数据、官方跳转链接或后续合作接口实现。

## 3. 推荐技术方案

| 部分 | 方案 | 说明 |
|---|---|---|
| 前端与后端 | Next.js + TypeScript | App Router 全栈骨架已就绪 |
| 页面样式 | Tailwind CSS + shadcn/ui | 响应式桌面端与移动端 |
| 数据库与 ORM | SQLite + Prisma | 当前骨架已落地基础连接与测试 |
| AI 与图像 | DeepSeek API + OCR/多模态 | 密钥仅存后端环境变量 |
| 地图与天气 | 高德/百度地图 + 天气服务 | 第一阶段优先 Mock |
| 部署 | 可访问的云服务器或托管平台 | 保持离线可降级演示能力 |

## 4. 总体架构

```mermaid
flowchart LR
    U[发起人与成员] --> FE[Web前端]
    FE --> API[后端API]

    API --> AIS[AI编排服务]
    AIS --> LLM[DeepSeek API]

    API --> OCR[OCR / 图像理解]
    API --> RULE[约束与费用规则]
    API --> EVENT[旅行变更服务]

    AIS --> TOOLS[工具适配层]
    TOOLS --> MOCK[Mock Provider]
    TOOLS --> MAP[地图与天气]
    TOOLS --> TRAFFIC[交通与住宿]
    TOOLS --> RIDE[打车或跳转]

    API --> DB[(SQLite / PostgreSQL)]
    API --> FILES[(截图与附件)]
```

调用边界：`AI 负责理解、选择和解释` / `后端负责校验、计算和保存` / `外部服务负责提供事实和订单能力` / `用户负责最终确认`。

## 5. 目标目录结构

```text
ruanjian/
  app/
    page.tsx
    trips/
      new/page.tsx
      [tripId]/
        page.tsx
        collaborate/page.tsx
        materials/page.tsx
        plans/page.tsx
        plan/page.tsx
        live/page.tsx
    api/
      health/route.ts
      trips/
        route.ts
        [tripId]/
          workspace/route.ts
          signals/[signalId]/route.ts
          plans/
            route.ts
            [planId]/select/route.ts
          final/route.ts
          members/route.ts         # 阶段扩展
          materials/route.ts       # 阶段扩展
          extract/route.ts         # 阶段扩展
          changes/route.ts         # 阶段扩展
      rides/                       # 阶段扩展
        quote/route.ts
        order-draft/route.ts
        order-confirm/route.ts
  components/                      # trip / plan / branch / cost / materials / common
  lib/                             # db / auth / ai / context-builder / schema-validator / cost-engine / mock-providers
  ai/                              # prompts / schemas / examples
  prisma/schema.prisma
  tests/                           # unit / integration / e2e
```

## 6. 页面与路由规划

| 路由 | 页面 | 核心能力 |
|---|---|---|
| `/` | 首页 | 产品定位、“创建/加入旅行”及演示入口 |
| `/trips/new` | 创建旅行 | 提交基础需求，生成 `Trip`、发起人 `Member` 与 `shareToken` |
| `/trips/[tripId]` | 旅行主页 | 基本信息、当前阶段、成员加入与材料导入状态 |
| `/trips/[tripId]/materials` | 材料与需求提取 | 粘贴群聊/上传截图，区分已确认、推测、冲突、未知，查看出处并纠错 |
| `/trips/[tripId]/collaborate` | 多人补充与共识板 | 分享链接免注册填写昵称加入，补充预算偏好，查看共识与冲突并确认约束 |
| `/trips/[tripId]/plans` | 三方案对比 | 对比稳妥型、体验型、预算型（明示演示估价，检查个人硬约束） |
| `/trips/[tripId]/plan` | 最终方案控制台 | 顶部概览 + 中间共同时间轴与个人分支 + 右侧待办风险 + 底部明细与版本（共享/我的行程/组织者三视图） |
| `/trips/[tripId]/live` | 旅行中变更 | 演示户外下雨导致 5 人临时打车：比较七座车/两辆车/公交，确认后生成新版本 |

## 7. 数据库对象

> 当前阶段 `prisma/schema.prisma` 已先行落地 `Trip` 与 `Member` 两张基础表，其余模型随契约冻结逐步扩展。

| 对象 | 作用 |
|---|---|
| `Trip` | 旅行基本信息和当前阶段（`draft` / `collecting` / `planning` / `confirmed` / `traveling` / `completed`） |
| `Member` | 成员、预算（`maxBudgetCents`）、角色（`organizer` / `member`）和邀请关系 |
| `Material` | 群聊文本、截图和收藏材料 |
| `Signal` | AI 提取或用户确认的偏好与约束 |
| `Plan` | 候选方案和版本 |
| `Branch` | 不同交通、返程、房型或活动分支 |
| `CostItem` | 共同（`shared`）、分支（`branch`）和个人（`personal`）费用 |
| `Task` | 订票、预约、集合和装备任务 |
| `OrderDraft` | 订单草稿和用户确认状态 |
| `ChangeEvent` | 天气、延误和预约变化 |
| `AiRun` | 每次 AI 输入、输出、版本和校验结果 |

金额在后端与数据库中统一以**整数“分”**保存。

## 8. API 规划与响应规范

- **当前第一阶段（四页面联调契约）**：严格以 [API_CONTRACT.md](API_CONTRACT.md) 为准（涵盖 `POST /api/trips`、`GET /api/trips/{tripId}/workspace`、`PATCH /api/trips/{tripId}/signals/{signalId}`、`GET /api/trips/{tripId}/plans`、`POST /api/trips/{tripId}/plans/{planId}/select`、`GET /api/trips/{tripId}/final`）。
- **后续阶段扩展接口（待按契约版本冻结后启用）**：
  - 成员与材料提取：`POST/PATCH /api/trips/{tripId}/members`、`POST /api/trips/{tripId}/materials`、`POST /api/trips/{tripId}/extract`（须返回 `signals`、`unknowns`、`conflicts`、`sources`、`aiRunId`）
  - 变更与费用：`POST /api/trips/{tripId}/changes`、`PATCH /api/trips/{tripId}/costs/{costId}`
  - 现场打车：`POST /api/rides/quote`、`POST /api/rides/order-draft`、`POST /api/rides/order-confirm`（`order-confirm` 必须来自用户明确点击，禁止由 AI 工具直接调用）

**统一响应信封**：

```json
// 成功
{
  "data": {},
  "meta": {
    "requestId": "req_123",
    "updatedAt": "2026-12-01T10:00:00+08:00"
  }
}

// 失败
{
  "error": {
    "code": "INVALID_CONSTRAINT",
    "message": "最晚返回时间不能早于出发时间",
    "field": "endAt"
  }
}
```

## 9. AI 接入规范

- **职责边界**：AI 负责需求提取、工具选择、方案比较、冲突选项生成、差异解释与变更草稿；**不负责**算账、生成实时价格、裁决谁放弃硬约束、自动执行外部订单或直连数据库。
- **上下文裁剪（`context-builder`）**：只发送当前阶段所需的最小结构化上下文，严禁发送身份证、银行卡、无关私聊与敏感联系方式。
- **四阶段与日志**：第一版划分为 `extract`、`plan`、`conflict`、`live-change` 四个阶段；所有 AI 输出必须经过 Zod 校验，并在脱敏后记录 `AiRun`（含 `validation: "passed" | "failed"` 与 `userCorrection`）。

## 10. Mock Provider 规范

第一版外部事实统一通过以下适配器接口由 Mock 提供（界面须明确标注“演示数据，仅用于功能展示，不代表实时价格或库存”）：

```ts
interface TransportProvider {
  search(request: TransportSearchRequest): Promise<TransportOffer[]>; // 含二等座、一等座、航班、自驾
}

interface HotelProvider {
  search(request: HotelSearchRequest): Promise<HotelOffer[]>; // 含普通房、高级房、同区不同价位及退改规则
}

interface RideProvider {
  quote(request: RideQuoteRequest): Promise<RideQuote[]>; // 五座(<=4人)、六/七座、两车组合、公交对照
  createOrderDraft(request: RideOrderRequest): Promise<RideOrderDraft>;
}

interface WeatherProvider {
  getForecast(request: WeatherRequest): Promise<WeatherForecast[]>; // 支持晴天、降雨影响及不可用降级
}
```

## 11. 费用、容量与确认规则引擎

所有数值与规则校验由后端确定性代码执行：
- **共同分摊**：`每位相关成员分摊额 = 共同费用 ÷ 分摊成员数`；
- **个人总费用**：`共同分摊 + 个人分支费用 + 个人费用`；
- **双层预算校验**：`个人总费用 ≤ 个人预算`，且`团队总费用 ≤ 团队预算（如设）`；
- **打车容量**：`passengerCount ≤ maxPassengers`（司机不计入乘客数）；
- **确认底线**：无用户确认不产生订单/支付/退订/叫车；无真实来源不标实时价；未解决硬约束冲突不允许发布最终方案。

## 12. 分享与权限雏形

第一版使用分享令牌 `/trips/{tripId}?invite={shareToken}`（免复杂登录，后续版本补齐账号与安全策略）：
- **发起人**：修改基础条件、发布方案、查看待确认项；
- **普通成员**：填写偏好、评价方案、查看与自己有关的行程；
- **付款人**：确认订单草稿与支付入口。

## 13. 开发阶段里程碑

1. **阶段一（静态页面）**：跑通创建、需求表、多人补充、共识板、三方案、最终行程、现场变更导航；
2. **阶段二（数据持久化）**：连接数据库，保证刷新保留与分享链接多端同步；
3. **阶段三（AI 提取）**：接入 DeepSeek 提取群聊信号、Zod 校验与原文纠错（不可编造成员/预算/时间）；
4. **阶段四（生成方案）**：结合 Mock 交通/住宿/天气生成三方案并逐人校验硬约束与预算；
5. **阶段五（分支与冲突）**：跑通不同返程时间、骑行/打车分支、不同房型及分别计费；
6. **阶段六（现场变化）**：下雨影响户外活动与 5 人打车局部重算、生成新版本并定向通知；
7. **阶段七（演示打磨）**：移动端适配、异常/空/加载态、一键重置演示数据与答辩准备。

> 三人并行职责与任务编号见 [TASKS.md](TASKS.md)，环境变量配置说明见 `.env.example` 与 [DEVELOPMENT.md](DEVELOPMENT.md)（密钥严禁提交仓库或暴露给浏览器）。

## 14. 测试与安全基线

- **单元测试**：金额计算、个人预算校验、共同分摊、打车容量、日期约束、Schema 校验；
- **集成测试**：创建旅行、成员加入、群聊提取、方案生成、方案确认、现场变更、打车草稿；
- **安全测试**：群聊文本不可触发工具；无用户确认不可叫车/支付；非发起人不可修改基础条件；个人预算与联系方式不越权共享；不可用时明确降级；
- **端到端测试**：完整演示链路自动化或固定检查表回归。

## 15. 验收场景与第一版完成标准

第一版完成时，必须能够在本地或公开地址**连续跑通以下验收闭环**，且主流程具备测试与可重复演示数据：

1. 创建 5 人周末旅行并通过分享链接邀请成员，填写各自时间与预算；
2. 粘贴群聊后提取可校验约束并展示来源，用户能纠正其中一项错误理解；
3. 生成稳妥型、体验型、预算型三套候选方案（所有非真实报价明确标注来源与降级状态）；
4. 支持共同主干与个人分支（不同返程时间、部分成员骑行/打车、不同房型）；
5. 严格验证 `团队总费用 === 所有个人费用之和`，且每人个人费用分别校验预算；
6. 模拟现场下雨导致 5 人临时打车，比较七座车、两辆车与公共交通后确认局部变更；
7. 未受影响的行程保持不变，共享行程与个人账本同步更新，且所有支付、退订和叫车操作停在用户确认步骤。

> 若开发时间受限，优先保证核心主干：`需求输入 → AI 结构化理解 → 三方案 → 共同主干与个人分支 → 个人费用 → 现场变更`。
