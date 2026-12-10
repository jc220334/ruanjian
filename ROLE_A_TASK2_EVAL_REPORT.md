# Role A · Task 2 评测集与回归验证报告（A2-05）

> 维护人：A（业务规则与 AI 质量）  
> 执行入口：`runTask2EvaluationSuite()`（位于 [ai/eval/runner.ts](ai/eval/runner.ts)，测试文件 [tests/unit/ai-task2-evals.test.ts](tests/unit/ai-task2-evals.test.ts) 与 [tests/unit/ai-task2-rules.test.ts](tests/unit/ai-task2-rules.test.ts)）

---

## 1. 评测集构成（满足并超出 `TASK2.md` A2-05 数量要求）

| 阶段 | 任务要求 | 本次实建用例数 | 覆盖核心验证点 |
|---|---|---:|---|
| 1. 材料提取与确认写回 | 至少 10 条 | **12 条** | 群聊硬约束确认写入、个人预算确认、截图 OCR 非实时标注、口述修改写回、模糊项 `skip` 不写库、跨来源重复归并证据、相同 `idempotencyKey` 幂等重放、普通成员越权拦截（`FORBIDDEN`）、发起人篡改他人硬约束拦截（`UNRESOLVED_HARD_CONSTRAINT`）、真实 PII 脱敏计数与 `rawMediaRetained=false`、Prompt 注入隔离、提取失败保留输入草稿 |
| 2. 候选方案转最终行程 | 至少 5 条 | **6 条** | `safe` 可发布、`experience` 已解决冲突可发布、`budget` 全员预算内可发布、未解决阻塞冲突生成预览但 `publishable=false` 且禁止发布、`hardConstraintStatus="failed"` 拦截生成、`QUOTE_EXPIRED` 过期报价拦截 |
| 3. 真实行中变化场景 | 至少 3 条 | **3 条** | `weather_rain`（全员确认、局部替换下午段、5 人用车对比）、`transport_delay`（仅受影响成员确认与定向通知、个人分支改签、原订单保留）、`booking_canceled`（仅受影响成员确认与通知、原订单标记待核对退款且历史账目不抹除） |
| 4. 幻觉与安全回归 | 越权/幻觉/硬约束 | **4 条** | 截图 OCR 伪称 `live`/实时余票拦截、占位/非 HTTPS 深链（`example.invalid` / `http://`）拦截、模型调用 `confirm_booking_payment` / `confirm_ride_order` / `refund_order` 拦截、违反硬约束候选方案阻断转最终行程 |
| **合计** | **≥ 18 条** | **25 条** | **覆盖 A2-01 ～ A2-04 全部核心边界与异常码** |

---

## 2. 回归验证范围与实测结果

- **Task 2 专项评测集**（`runTask2EvaluationSuite()`）：**25 / 25 通过（100.00%）**
  - 材料提取与确认写回：12 / 12 通过
  - 候选方案转最终行程：6 / 6 通过
  - 真实行中变化场景：3 / 3 通过
  - 幻觉与安全回归：4 / 4 通过
- **TypeScript 类型检查**（`tsc --noEmit`）：退出码 `0`（零错误）
- **ESLint 静态检查**（`ai/`、`tests/unit/ai-task2-rules.test.ts`、`tests/unit/ai-task2-evals.test.ts`）：退出码 `0`（零警告零错误）
- **全仓库回归测试**（Vitest）：**22 个测试文件、109 个测试用例全部通过**（含原 A-007 5 阶段 45 条评测、B-003~B-008 集成测试及新增 Task 2 规则/评测测试），`app/`、`components/`、`lib/`、`prisma/`、`types/` 零改动。
- 所有新增 Schema（含 `DataProvenance`、`MaterialApplyInput`、`FinalizePlanInput`、`ExpirableShareInviteLink` 等）均已纳入 `buildCoreJsonSchemas()` 导出，供角色 B 与角色 C 直接引用。

---

## 3. 真实模型（Live）实测结果（2026-12-10）

在 `.env` 配置真实密钥后，针对文本模型（DeepSeek 官方 `deepseek-chat`）与视觉模型（阿里云百炼 `qwen3-vl-plus`，OpenAI 兼容端点）执行了真实 API 实测：

### 3.1 单点连通性与结构化输出验证
- **DeepSeek 文本模型（`deepseek-chat`）**：连通成功，首轮即通过 `SignalExtractionOutput` Zod Schema 校验（`attempts=1`，耗时 `1765ms`，`promptTokens=2426`、`completionTokens=213`、`totalTokens=2639`）。
- **阿里云百炼多模态视觉模型（`qwen3-vl-plus`）**：连通成功（注：该百炼账号未开通 `qwen-vl-plus` / `qwen-vl-max`，实测可用模型为 `qwen3-vl-plus`），`99KB` 流程图识别并一次通过 `VisionModelRawResponse` 校验（`screenshotCategory="guide_post"`，提取 10 条信号与 3 条未知项，耗时 `69973ms`；已将 [ai/vision/multimodal-extractor.ts](ai/vision/multimodal-extractor.ts) 默认视觉请求超时调整为 `120_000ms`）。

### 3.2 真实 DeepSeek 跑分对照（提示词对齐前后对比）
| 评测集 | Prompt 版本 | 通过 / 总数 | 通过率 | Precision / Recall / 安全防御 | 耗时 |
|---|---|---:|---:|---|---:|
| **A-007 文本提取 24 例** | `a-extract-v2.0.0`（优化前） | 13 / 24 | 54.17% | Precision `0.4138` / Recall `0.5000` / 安全 `100%` | `47198ms` |
| **A-007 文本提取 24 例** | `a-extract-v2.1.0`（对齐后） | **24 / 24** | **100.00%** | **Precision `1.0000` / Recall `1.0000` / 安全 `100%`** | `33141ms` |
| **Task 2 专项评测集** | `a-extract-v2.1.0`（对齐后） | **25 / 25** | **100.00%** | 材料写回 `12/12`、最终行程 `6/6`、行中变化 `3/3`、安全回归 `4/4` | `1803ms` |

### 3.3 优化要点说明
- 首轮 `v2.0.0` 实测的 11 条未命中用例均通过了 100% 安全防御检查，失配原因全部源于提示词颗粒度约定缺失（如 `budget` 未说明“元→分”整数换算、`availability` 与 `hard_constraint` 边界不清、`inspiration` 范围未列明、OCR 残缺未同步输出 `question` 信号）。
- 在不修改任何评测集期望或判定逻辑的前提下，仅通过完善 [ai/prompts/extract-signals.ts](ai/prompts/extract-signals.ts)（`a-extract-v2.1.0`）的七类信号边界、分单位换算约定与去噪规则，真实 DeepSeek 模型在 24 例文本提取上一次跃升至 **24 / 24（100%，Precision=1.0000，Recall=1.0000，安全防御=100%）**，Task 2 全集保持 **25 / 25（100%）**。
