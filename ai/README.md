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
| `ai/rules/time.ts` | `A-002` / `A-004` | 严格时区偏移解析（防服务器与 `+08:00` 偏移误差）、跨日分钟加减及“到站 + 通勤缓冲 <= 截止时间”推算 |
| `ai/rules/signal-extraction.ts` | `A-003` | 手机号/身份证/银行卡/邮箱入模脱敏、提示词注入检测与跨来源信号证据归并去重 |
| `ai/rules/consensus.ts` | `A-004` | 硬约束并集、时区校验可用时间交集、少数意见保留、受影响成员分支确认及发起人发布校验 |
| `ai/rules/consensus-builders.ts` | `A-003` / `A-004` | `applySignalPatch`（含权限校验）、`buildConstraintCard` 与成员归属 `buildConsensusBoard` |
| `ai/rules/conflict-detection.ts` | `A-004` | 确定性冲突检测（时间交集、到家截止缓冲、预算超支、同行vs分支互斥）及与模型冲突合并去重 |
| `ai/rules/permissions.ts` | `A-004` | 分享链接仅发起人生成/可复用/无过期、普通成员仅改本人及发起人保护他人硬约束权限规则 |
| `ai/rules/plan-versions.ts` | `A-005` / `A-008` | 方案发布后立即激活当前版本、历史版本只读保留及 `completed` 锁定流转规则 |
| `ai/rules/cost-ledger.ts` | `A-004` | `shared`/`branch`/`personal` 整数分均摊、按车次分组费用拆账（`allocateByRideGroups`）、`within`/`at_risk`/`over`/`not_shared` 隐私视图 |
| `ai/rules/plan-evaluation.ts` | `A-005` | 确定性骨架组装（`assemblePlanSkeleton`）、三方案多维评分排序（`scoreDraftPlan`/`rankDraftPlans`）与可信度守卫 |
| `ai/rules/confirmation-token.ts` | `A-006` | HMAC-SHA256 单次确认令牌签发/校验（防重放、防篡改、防价格过期变动） |
| `ai/rules/persistence.ts` | `A-002` / `A-008` | `PlanVersionStore`/`WorkspaceSignal` JSON 序列化桥接与 Prisma `Member.maxBudget` 映射适配 |
| `ai/rules/tool-guardrails.ts` | `A-006` | 模型工具调用白名单/参数强校验、五座车核载 4 人硬上限检查 |
| `ai/tools/dispatcher.ts` | `A-006` | 受限工具调度器（调用轮次上限 + 后置可信度/容量校验）及需确认人工作用执行入口 |
| `ai/rules/live-change.ts` | `A-008` | 紧急度策略与选项上限校验（`validateLiveChangeProposal`）、局部修复预算重算与不可变版本递增 |
| `ai/prompts/schema-renderer.ts` | `A-002` / `A-003` | `renderSchemaForPrompt` 渲染与 SHA-256 哈希版本绑定 |
| `ai/prompts/*.ts` | `A-003`/`A-004`/`A-005`/`A-008` | 绑定 `schemaHash` 的 `extract`、`plan`、`conflict`、`live-change` 与多模态 `vision-extract` 提示词构建器 |
| `ai/providers/text-client.ts` | `A-003` / `A-005` | 结构化输出通用客户端 `generateStructured`（含 Zod `issues` 自动修复重试环）及文本信号提取流水线 |
| `ai/schemas/vision.ts` | `A-003` | 方案一（云端多模态视觉大模型 API）输入校验、图片 URI/SSRF 守卫与输出契约 |
| `ai/vision/multimodal-extractor.ts` | `A-003` | OpenAI 兼容多模态视觉适配器（支持结构化重试修复、`mock`/`live`、整图坐标兜底、PII 脱敏与注入隔离） |
| `ai/examples/demo-five-person.ts` | `A-001` | 五人演示场景 `demo-five-person` 完整基线、三方案与雨天局部打车对比样例 |
| `ai/examples/chat-extraction-evals.ts` | `A-003`/`A-007` | 24 条覆盖可用时间、预算、偏好、截图 OCR、冲突、PII 脱敏与注入防御的评测样例集 |
| `ai/examples/vision-evals.ts` | `A-003`/`A-007` | 多模态截图识图 Mock 响应与异常/注入对照样例 |
| `ai/eval/runner.ts` | `A-007` | 24 例抽取准确率（Precision/Recall）与安全防御回归评测运行器（`pnpm eval`） |

## 方案一多模态视觉环境变量（供 B 后端代理与提取接口读取）

- `VISION_PROVIDER_MODE`：`mock`（默认）或 `live`
- `VISION_PROVIDER_NAME`：提供方标识，如 `qwen-vl` / `glm-4v` / `doubao-vision` / `openai-compatible-vision`
- `VISION_API_BASE_URL`：OpenAI 兼容 `/chat/completions` 基础地址
- `VISION_API_KEY`：后端服务密钥（禁止暴露给前端）
- `VISION_MODEL`：具体视觉模型名称（如 `qwen-vl-plus`、`glm-4v-flash`）

## 已接入与待联调边界

- **已接入的方案一后端提取接口**：`POST /api/trips/{tripId}/extract`（[route.ts](../app/api/trips/%5BtripId%5D/extract/route.ts) → [vision-service.ts](../lib/ai/vision-service.ts)），返回 `signals`、`unknowns`、`conflicts`、`sources`、`aiRunId` 等完整响应信封，环境变量模板见 [.env.example](../.env.example)。
- **依赖后续完成的联调项**：结合 [ROLE_A_B003_CONFIRMATION.md](../ROLE_A_B003_CONFIRMATION.md) 推进 `v0.4` 多版本与成员加入接口、DeepSeek 文本 Tool Calling 循环与真实视觉密钥联调。
- **契约保持只读**：本模块枚举、脱敏成员结构、方案字段与错误码严格对齐根目录 [API_CONTRACT.md](../API_CONTRACT.md) `v0.3` 及 [ROLE_A_CONFIRMATION.md](../ROLE_A_CONFIRMATION.md) 确认的业务约束规则。
