# AI 编排与业务契约模块（角色 A）

本目录沉淀角色 A 在工作分支 `feature/ai-contracts` 中交付的产品规则、结构化契约、提示词模板、安全护栏与评测样例，供角色 B（后端与 Tool Calling 运行时）及角色 C（前端交互与展示）直接引用。

## 目录结构与职责映射

| 路径 | 对应任务 | 内容说明 |
|---|---|---|
| `ai/schemas/common.ts` | `A-002` | 领域枚举、整数分（`Cents`）、带时区 ISO 8601、错误码与契约基础校验 |
| `ai/schemas/trip-brief.ts` | `A-002` | `CreateTripInput`、`TripBrief`、`ConstraintCard`、`Member` |
| `ai/schemas/group-signal.ts` | `A-002` | `ExtractedGroupSignal`、`WorkspaceSignal`、`ConsensusBoard`、`ConflictItem`、`SignalPatchInput` |
| `ai/schemas/trip-plan.ts` | `A-002` | `DestinationCandidate`、`TransportOffer`、`TransportSelection`、`RideQuote`、`RideOrder`、`DraftPlan`、`TripPlan`、`CostItem`、`ParticipantBudget` |
| `ai/schemas/change-event.ts` | `A-002` / `A-008` | `ChangeEvent`、`UrgencyLevel`、`RideOptionComparison`、`LiveChangeProposal`、`LivePlan` |
| `ai/schemas/tools.ts` | `A-006` | 只读与草稿工具输入校验，及人工确认专属操作隔离列表 |
| `ai/schemas/ai-run.ts` | `A-002` / `A-007` | 脱敏审计日志 `AiRun` Schema |
| `ai/schemas/json-schema.ts` | `A-002` | 基于 Zod 4 `z.toJSONSchema` 导出全部核心对象与工具的 JSON Schema |
| `ai/rules/signal-extraction.ts` | `A-003` | 手机号/身份证/银行卡/邮箱入模脱敏、提示词注入检测与信号证据归并去重 |
| `ai/rules/consensus.ts` | `A-004` | 硬约束并集、可用时间交集、少数意见保留、受影响成员分支确认及发起人发布校验（含 `completed` 锁定检查） |
| `ai/rules/permissions.ts` | `A-004` | 分享链接仅发起人生成/可复用/无过期、普通成员仅改本人及发起人保护他人硬约束权限规则 |
| `ai/rules/plan-versions.ts` | `A-005` / `A-008` | 方案发布后立即激活当前版本、历史版本只读保留及 `completed` 锁定流转规则 |
| `ai/rules/cost-ledger.ts` | `A-004` | `shared`/`branch`/`personal` 整数分均摊、双层预算校验、`within`/`at_risk`/`over` 风险分级及含发起人在内的预算金额隔离视图 |
| `ai/rules/plan-evaluation.ts` | `A-005` | 三方案完整性校验、`hardConstraintStatus` 推导与报价可信度防伪造守卫 |
| `ai/rules/tool-guardrails.ts` | `A-006` | 模型工具调用白名单/参数强校验、五座车核载 4 人硬上限检查 |
| `ai/rules/live-change.ts` | `A-008` | 事件紧急度策略、局部修复影响范围校验与不可变版本递增 |
| `ai/prompts/*.ts` | `A-003`/`A-004`/`A-005`/`A-008` | `extract`、`plan`、`conflict`、`live-change` 及方案一多模态 `vision-extract` 提示词构建器 |
| `ai/schemas/vision.ts` | `A-003` | 方案一（云端多模态视觉大模型 API）输入校验、图片 URI/SSRF 守卫与输出契约 |
| `ai/vision/multimodal-extractor.ts` | `A-003` | OpenAI 兼容多模态视觉适配器（兼容通义千问 VL / GLM-4V / 豆包视觉 / GPT-4o），支持 `mock`/`live`、整图坐标兜底、PII 脱敏与注入隔离 |
| `ai/examples/demo-five-person.ts` | `A-001` | 五人演示场景 `demo-five-person` 完整基线、三方案与雨天局部打车对比样例 |
| `ai/examples/chat-extraction-evals.ts` | `A-003`/`A-007` | 24 条覆盖可用时间、预算、偏好、截图 OCR、冲突、PII 脱敏与注入防御的评测样例集 |
| `ai/examples/vision-evals.ts` | `A-003`/`A-007` | 多模态截图识图 Mock 响应与异常/注入对照样例 |

## 方案一多模态视觉环境变量（供 B 后端代理与提取接口读取）

- `VISION_PROVIDER_MODE`：`mock`（默认）或 `live`
- `VISION_PROVIDER_NAME`：提供方标识，如 `qwen-vl` / `glm-4v` / `doubao-vision` / `openai-compatible-vision`
- `VISION_API_BASE_URL`：OpenAI 兼容 `/chat/completions` 基础地址
- `VISION_API_KEY`：后端服务密钥（禁止暴露给前端）
- `VISION_MODEL`：具体视觉模型名称（如 `qwen-vl-plus`、`glm-4v-flash`）

## 已接入与待联调边界

- **已接入的方案一后端提取接口**：`POST /api/trips/{tripId}/extract`（[route.ts](../app/api/trips/%5BtripId%5D/extract/route.ts) → [vision-service.ts](../lib/ai/vision-service.ts)），返回 `signals`、`unknowns`、`conflicts`、`sources`、`aiRunId` 等完整响应信封，环境变量模板见 [.env.example](../.env.example)。
- **依赖后续完成的联调项**：其余 Mock/SQLite API 服务（`B-002`~`B-007`）、DeepSeek 文本 Tool Calling 循环（`B-004`）与真实视觉密钥联调。
- **契约保持只读**：本模块全部校验严格兼容根目录 [API_CONTRACT.md](../API_CONTRACT.md) `v0.1` 稳定字段，并补充了 [ROLE_A_CONFIRMATION.md](../ROLE_A_CONFIRMATION.md) 确认的业务约束规则。
