# AI 编排与业务契约模块（角色 A）

本目录沉淀角色 A 在工作分支 `feature/ai-contracts` 中交付的产品规则、结构化契约、提示词模板、安全护栏与评测样例，供角色 B（后端与 Tool Calling 运行时）及角色 C（前端交互与展示）直接引用。

## 目录结构与职责映射

| 路径 | 对应任务 | 内容说明 |
|---|---|---|
| `ai/schemas/common.ts` | `A-002` | 领域枚举、整数分（`Cents`）、带时区 ISO 8601、v0.4/v0.5 错误码、订单状态与契约基础校验 |
| `ai/schemas/trip-brief.ts` | `A-002` | `CreateTripInput`、`TripBrief`、`ConstraintCard`、`Member` |
| `ai/schemas/group-signal.ts` | `A-002` | `ExtractedGroupSignal`、`WorkspaceSignal`、`ConsensusBoard`、`ConflictItem`、`SignalPatchInput` |
| `ai/schemas/trip-plan.ts` | `A-002` | `DestinationCandidate`、`TransportOffer`、`TransportSelection`、`RideQuote`、`RideOrder`、`DraftPlan`、`TravelBranch`、`TripPlan`、`CostItem`、`ParticipantBudget`、`Task` |
| `ai/schemas/change-event.ts` | `A-002` / `A-008` | `ChangeEvent`、`UrgencyLevel`、`RideOptionComparison`、`LiveChangeProposal`、`LivePlan` |
| `ai/schemas/tools.ts` | `A-006` | 只读与草稿工具输入校验（含 `passengerIds` 必填去重、`ToolQuoteAttribution`），及人工确认专属操作隔离列表 |
| `ai/schemas/ai-run.ts` | `A-002` / `A-007` | 脱敏审计日志 `AiRun` Schema |
| `ai/schemas/json-schema.ts` | `A-002` | 基于 Zod 4 `z.toJSONSchema` 导出全部 12 个核心领域对象与工具的 JSON Schema |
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
| `ai/rules/live-change.ts` | `A-008` | 紧急度策略与选项上限校验（`validateLiveChangeProposal`）、局部修复预算双口径闸门与阻塞冲突校验、不可变版本递增 |
| `ai/rules/ride-orders.ts` | `A-006` / `A-008` | 网约车状态机流转校验、`DEFAULT_RIDE_QUOTE_TTL_MS`（5 分钟）与确认前强制复价规则（`validateRideConfirmationReprice`） |
| `ai/prompts/schema-renderer.ts` | `A-002` / `A-003` | `renderSchemaForPrompt` 渲染与 SHA-256 哈希版本绑定 |
| `ai/prompts/*.ts` | `A-003`/`A-004`/`A-005`/`A-008` | 绑定 `schemaHash` 的 `extract`、`plan`、`conflict`、`live-change` 与多模态 `vision-extract` 提示词构建器 |
| `ai/providers/text-client.ts` | `A-003` / `A-005` | 结构化输出通用客户端 `generateStructured`（含 Zod `issues` 自动修复重试环）及文本信号提取流水线 |
| `ai/schemas/vision.ts` | `A-003` | 方案一（云端多模态视觉大模型 API）输入校验、图片 URI/SSRF 守卫与输出契约 |
| `ai/vision/multimodal-extractor.ts` | `A-003` | OpenAI 兼容多模态视觉适配器（支持结构化重试修复、`mock`/`live`、整图坐标兜底、PII 脱敏与注入隔离） |
| `ai/examples/demo-five-person.ts` | `A-001` | 五人演示场景 `demo-five-person` 完整基线、三方案与雨天局部打车对比样例 |
| `ai/examples/chat-extraction-evals.ts` | `A-003`/`A-007` | 24 条覆盖可用时间、预算、偏好、截图 OCR、冲突、PII 脱敏与注入防御的评测样例集 |
| `ai/examples/vision-evals.ts` | `A-003`/`A-007` | 多模态截图识图 Mock 响应与异常/注入对照样例 |
| `ai/eval/runner.ts` | `A-007` | 5 阶段 45 例全链路回归评测运行器（`pnpm eval`），覆盖文本提取、视觉识图、冲突账本、三方案与工具护栏/行中变更 |

## 方案一多模态视觉环境变量（供 B 后端代理与提取接口读取）

- `VISION_PROVIDER_MODE`：`mock`（默认）或 `live`
- `VISION_PROVIDER_NAME`：提供方标识，如 `qwen-vl` / `glm-4v` / `doubao-vision` / `openai-compatible-vision`
- `VISION_API_BASE_URL`：OpenAI 兼容 `/chat/completions` 基础地址
- `VISION_API_KEY`：后端服务密钥（禁止暴露给前端）
- `VISION_MODEL`：具体视觉模型名称（如 `qwen-vl-plus`、`glm-4v-flash`）

## 已接入与待联调边界

- **已接入接口**：`POST /api/trips/{tripId}/extract`（[route.ts](../app/api/trips/%5BtripId%5D/extract/route.ts) → [vision-service.ts](../lib/ai/vision-service.ts)）与 B-003～B-007 后端核心能力已合入 `main`，A 侧规则、评测与复验意见见 [ROLE_A_V05_CONTRACT_REVIEW.md](../ROLE_A_V05_CONTRACT_REVIEW.md)、[ROLE_A_AI_EVAL_REPORT.md](../ROLE_A_AI_EVAL_REPORT.md) 与 [ROLE_A_B006_B007_ACCEPTANCE_2026-12-02.md](../ROLE_A_B006_B007_ACCEPTANCE_2026-12-02.md)。
- **Task 2 新增交付（`A2-01` ～ `A2-05` + A-1 扩展）**：
  - `ai/schemas/provenance.ts` & `ai/rules/data-provenance.ts`：数据来源可信度矩阵、防截图实时库存误导校验与标准 UI 文案（[ROLE_A_TASK2_RULES.md](../ROLE_A_TASK2_RULES.md)）。
  - `ai/schemas/material-apply.ts` & `ai/rules/material-apply.ts`：材料确认后写回、跨来源合并、失败保稿与按 `sourceId` 删除溯源。
  - `ai/schemas/plan-finalization.ts` & `ai/rules/plan-finalization.ts` & `ai/prompts/finalize-plan.ts`：候选方案转最终行程闸门、最低字段校验、发布二次确认摘要。
  - `ai/rules/live-change.ts` & `ai/examples/task2-scenarios.ts`：降雨/延误/取消三类真实变化确认范围、定向通知与原订单保留规则。
  - `ai/examples/task2-evals.ts` & `runTask2EvaluationSuite()`（`ai/eval/runner.ts`）：25 条 Task 2 专项回归评测（见 [ROLE_A_TASK2_EVAL_REPORT.md](../ROLE_A_TASK2_EVAL_REPORT.md)）。
- **待 B 侧后续收口项**：将 [lib/ai/plan-generation-service.ts](../lib/ai/plan-generation-service.ts) 中的自建 `buildPlanPrompt` 统一收口到 A 侧 `buildGeneratePlansMessages`、`validateThreePlanLineup` 与 `rankDraftPlans`，按 [ROLE_A_TASK2_RULES.md](../ROLE_A_TASK2_RULES.md) 接入 `B2-02`、`B2-04`、`B2-07`、`B2-08`，并由管理员配置真实 `DEEPSEEK_API_KEY` / `VISION_API_KEY` 完成线上实测对照。
- **Task 3 新增交付（`A3-01` ～ `A3-03`）**：
  - `ai/schemas/transport-evidence.ts` & `ai/rules/transport-evidence.ts` & `ai/prompts/transport-evidence-extract.ts`：外部核价截图回填、双维度状态机（`selectionStatus` + `bookingStatus`）、零工具提示词与 XSS/注入隔离、白名单外链校验与参考 `CostItem` 同步（[ROLE_A_TASK3_RULES.md](../ROLE_A_TASK3_RULES.md)）。
  - `ai/schemas/minimal-hard-constraints.ts` & `ai/rules/minimal-hard-constraints.ts`：四类最小硬约束评估、草稿快照失效重算、仅本人确认解锁、隐私分层视图与原子版本发布闸门。
  - `ai/examples/task3-scenarios.ts` & `ai/examples/task3-evals.ts` & `runTask3EvaluationSuite()`（`ai/eval/runner.ts`）：14 条 Task 3 验收评测（覆盖 12306/航司截图、跨日缺年份、提取失败重传、Prompt Injection、多候选推荐、分批返程原子发布、百度 0 元景点与 80/天额度降级）。
- **契约基线**：本模块严格对齐 [API_CONTRACT.md](../API_CONTRACT.md)（v0.5）、[ROLE_A_CONFIRMATION.md](../ROLE_A_CONFIRMATION.md) 及 [ROLE_A_B003_CONFIRMATION.md](../ROLE_A_B003_CONFIRMATION.md) 确认的业务约束规则。
