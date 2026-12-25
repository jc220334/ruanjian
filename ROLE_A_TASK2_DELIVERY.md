# Role A · Task 2 完整交付清单（A2-01 ~ A2-05 + A-1 扩展）

## 1. 交付概况

- **交付角色**：A（业务规则与 AI 质量）
- **仓库与分支**：`main`（已推送至 `origin/main`：`https://github.com/jc220334/ruanjian.git`）
- **基线提交**：`2a5c1d3`（`feat(ai,docs): complete Role A Task 2 rules, schemas, evals, and docs (A2-01..A2-05)`）
- **变更规模**：33 个文件变更，`+4764` 行 / `-12` 行
- **职责边界**：严格守住 Role A 边界，`app/`、`components/`、`lib/`、`prisma/`、`types/` 保持零改动；新增规则、Schema、Prompt 与评测集均向后兼容现有 v0.3 / v0.4 / v0.5 契约与测试。

---

## 2. 按任务编号交付明细

### A2-01：数据来源与可信度规则
- **文件**：
  - [ai/schemas/provenance.ts](ai/schemas/provenance.ts)
  - [ai/rules/data-provenance.ts](ai/rules/data-provenance.ts)
  - [ai/schemas/trip-plan.ts](ai/schemas/trip-plan.ts)
  - [ai/schemas/common.ts](ai/schemas/common.ts)
  - [ai/rules/plan-evaluation.ts](ai/rules/plan-evaluation.ts)
- **核心交付内容**：
  - `DataSourceKindSchema`（9 类来源：`verified_live_api`、`provider_cache`、`weather_forecast`、`official_deeplink`、`screenshot_ocr`、`user_oral`、`heuristic_estimate`、`mock_adapter`、`untrusted_text`）与 `ALLOWED_CONFIDENCE_BY_SOURCE_KIND` 强制可信度映射。
  - `DataProvenanceSchema` 与 `validateOfficialDeepLinkUrl`：校验 `confidence` 合法性、`requiresUserRecheck`、`isRealTimeInventory`、`expiresAt` 有效期，拦截占位/本地深链（如 `example.invalid`、`localhost`）和非 `https://` 链接。
  - `detectScreenshotLiveInventoryViolation`、`validateDataProvenance`：严禁截图/OCR、成员口述、估算与 Mock 宣称 `live` 或实时余票/实时库存，多日天气预报禁止表述为确定事实。
  - `DATA_CONFIDENCE_UI_COPY` 与 `formatDataProvenanceDisplay`：提供给前端 C 的标准中文徽章与过期提示文案。
  - `CostItemSchema` 新增可选字段：`quotedAt`、`provenance`、`bookingUrl`、`ledgerAdjustmentKind`。
  - `apiErrorCodes` 增量追加 6 个错误码：`QUOTE_EXPIRED`、`FINALIZATION_FAILED`、`PLAN_NOT_FINALIZED`、`INVITE_REVOKED`、`MATERIAL_APPLY_CONFLICT`、`CHANGE_CONFIRMATION_SCOPE_UNMET`。

### A2-02：材料“确认后写回”规则（含 A-1 隐私与成员治理扩展）
- **文件**：
  - [ai/schemas/material-apply.ts](ai/schemas/material-apply.ts)
  - [ai/rules/material-apply.ts](ai/rules/material-apply.ts)
  - [ai/schemas/ai-run.ts](ai/schemas/ai-run.ts)
  - [ai/providers/text-client.ts](ai/providers/text-client.ts)
  - [ai/vision/multimodal-extractor.ts](ai/vision/multimodal-extractor.ts)
  - [ai/schemas/trip-brief.ts](ai/schemas/trip-brief.ts)
  - [ai/rules/permissions.ts](ai/rules/permissions.ts)
- **核心交付内容**：
  - `classifySignalConfirmationRequirement`：明确硬约束、预算、时间窗、未归属成员（`memberId=null`）、低置信度（`<0.75`）、截图/OCR 与安全告警的强制人工复核标记。
  - `applyConfirmedMaterialsToWorkspace`：仅持久化用户显式 `confirm` / `edit` / `reject` 的条目（`skip` 不入库）；跨来源重复信号归并证据且不降级硬约束；普通成员越权返回 `FORBIDDEN`，发起人篡改他人硬约束返回 `UNRESOLVED_HARD_CONSTRAINT`、代改他人预算返回 `FORBIDDEN`；支持 `idempotencyKey` 幂等重放与 `expectedWorkspaceUpdatedAt` 并发保护（`MATERIAL_APPLY_CONFLICT`）。
  - `deleteMaterialSourceFromWorkspace`：支持按 `sourceId` 删除导入材料溯源证据，同时保护他人硬约束。
  - `buildMaterialExtractionFailureRecovery`：提取失败时保证 `preserveDraftInput: true` 与截图 `persistedOnServer: false`。
  - `AiRunSchema` 与文本/视觉提取器：由写死字段改为真实记录 `piiRedactionCount`、`piiRedactionTypes` 与 `rawMediaRetained: false`。
  - A-1 邀请与成员治理（向后兼容保留 v1 `ShareInviteLinkSchema`）：新增 `ExpirableShareInviteLinkSchema`、`buildExpirableShareLink`（默认 7 天）、`revokeShareLink`、`validateInviteLinkActive`（`INVITE_EXPIRED` / `INVITE_REVOKED`）、`canLeaveTrip` 与 `canRemoveTripMember`。

### A2-03：候选方案到最终行程规则
- **文件**：
  - [ai/schemas/plan-finalization.ts](ai/schemas/plan-finalization.ts)
  - [ai/rules/plan-finalization.ts](ai/rules/plan-finalization.ts)
  - [ai/prompts/finalize-plan.ts](ai/prompts/finalize-plan.ts)
- **核心交付内容**：
  - `canFinalizeCandidatePlan` & `finalizeCandidatePlan`：对 `completed`、`hardConstraintStatus="failed"`、报价过期（`QUOTE_EXPIRED`）或来源非法（`FINALIZATION_FAILED`）直接拦截生成；仅存在未解决阻塞冲突时允许生成预览，但固定返回 `publishable: false`、`autoPublished: false` 与阻塞冲突列表，引导回共识板解决后再发布。
  - `validateFinalPlanMinimumFields`：校验 `sharedSegments >= 1`、`costItems >= 1`（仅含当前真实成员）、`risks >= 1`、`tasks >= 1`，确保 `totals.teamTotalCents === sum(totals.memberTotals.costCents)`。
  - `FinalPlanPublishConfirmationSummary` & `canPublishFinalizedPlan`：产出发布前二次确认摘要（总费用、查看者个人费用、官方复核清单、`ledgerSyncOnPublish: true`、`noAutoChargeNotice`）并校验发起人二次确认。
  - `buildFinalizePlanMessages`（`a-finalize-plan-v2.0.0`）：绑定 `TripPlan` JSON Schema 的最终行程组装提示词。

### A2-04：真实行中变化处理规则与三类验收样例
- **文件**：
  - [ai/rules/live-change.ts](ai/rules/live-change.ts)
  - [ai/examples/task2-scenarios.ts](ai/examples/task2-scenarios.ts)
  - [ai/prompts/extract-signals.ts](ai/prompts/extract-signals.ts)
  - [ai/prompts/vision-extract.ts](ai/prompts/vision-extract.ts)
  - [ai/prompts/generate-plans.ts](ai/prompts/generate-plans.ts)
  - [ai/prompts/live-change.ts](ai/prompts/live-change.ts)
- **核心交付内容**：
  - `validateLocalizedLiveChangePatch`：同时锁死 `impactedSegmentIds` 与 `impactedBranchIds`，禁止越界改写未受影响的共同主干或他人分支。
  - `analyzeChangeImpact` & `determineChangeConfirmationScope`：按影响范围区分 `all_members`、`impacted_members_only` 与 `organizer_emergency_with_notice`，控制必须确认成员与定向通知名单 `directedNotifyMemberIds`。
  - `applyTask2LiveChangeWithPreservation`：校验确认范围（不满足抛出 `CHANGE_CONFIRMATION_SCOPE_UNMET`），生成不可变新版本（`supersededVersion -> newVersion`），完整保留历史费用及原订单状态（`preserved_pending_user_action` / `refund_pending_user_verification`，`autoCanceled: false`）。
  - `TASK2_CHANGE_SCENARIOS`：沉淀降雨（`weather_rain`）、列车晚点（`transport_delay`）、住宿预约取消（`booking_canceled`）三类完整验收样例。
  - 上游提示词升级至 `v2.0.0`，强化“禁标截图为实时库存”“确认后写回”“原单不删”等约束。

### A2-05：Task 2 评测集、回归测试与规范文档
- **文件**：
  - [ai/examples/task2-evals.ts](ai/examples/task2-evals.ts)
  - [ai/eval/runner.ts](ai/eval/runner.ts)
  - [tests/unit/ai-task2-rules.test.ts](tests/unit/ai-task2-rules.test.ts)
  - [tests/unit/ai-task2-evals.test.ts](tests/unit/ai-task2-evals.test.ts)
  - [ROLE_A_TASK2_RULES.md](ROLE_A_TASK2_RULES.md)
  - [ROLE_A_TASK2_EVAL_REPORT.md](ROLE_A_TASK2_EVAL_REPORT.md)
  - [ai/README.md](ai/README.md)
- **核心交付内容**：
  - `runTask2EvaluationSuite()`：共 **25 条**专项回归用例——材料提取与确认写回 **12 条**（要求 ≥10）、候选转最终行程 **6 条**（要求 ≥5）、真实行中变化 **3 条**（要求 ≥3）、幻觉与安全回归 **4 条**。
  - [ROLE_A_TASK2_RULES.md](ROLE_A_TASK2_RULES.md)：冻结给 B / C 成员联调复用的规则规范与错误码契约。
  - [ROLE_A_TASK2_EVAL_REPORT.md](ROLE_A_TASK2_EVAL_REPORT.md)：Task 2 评测集构成与实测通过报告。

---

## 3. 提交文件总表（33 个文件）

### 新增文件（13 个）
1. `ROLE_A_TASK2_RULES.md`
2. `ROLE_A_TASK2_EVAL_REPORT.md`
3. `ai/schemas/provenance.ts`
4. `ai/schemas/material-apply.ts`
5. `ai/schemas/plan-finalization.ts`
6. `ai/rules/data-provenance.ts`
7. `ai/rules/material-apply.ts`
8. `ai/rules/plan-finalization.ts`
9. `ai/prompts/finalize-plan.ts`
10. `ai/examples/task2-scenarios.ts`
11. `ai/examples/task2-evals.ts`
12. `tests/unit/ai-task2-rules.test.ts`
13. `tests/unit/ai-task2-evals.test.ts`

### 修改文件（20 个）
1. `ai/README.md`
2. `ai/eval/runner.ts`
3. `ai/examples/index.ts`
4. `ai/prompts/index.ts`
5. `ai/prompts/extract-signals.ts`
6. `ai/prompts/vision-extract.ts`
7. `ai/prompts/generate-plans.ts`
8. `ai/prompts/live-change.ts`
9. `ai/providers/text-client.ts`
10. `ai/vision/multimodal-extractor.ts`
11. `ai/rules/index.ts`
12. `ai/rules/live-change.ts`
13. `ai/rules/permissions.ts`
14. `ai/rules/plan-evaluation.ts`
15. `ai/schemas/index.ts`
16. `ai/schemas/json-schema.ts`
17. `ai/schemas/common.ts`
18. `ai/schemas/ai-run.ts`
19. `ai/schemas/trip-brief.ts`
20. `ai/schemas/trip-plan.ts`

---

## 4. 校验与测试实测结果

在提交前全部运行通过（退出码 `0`）：
- **TypeScript 类型检查**（`node .\node_modules\typescript\bin\tsc --noEmit`）：通过（0 错误）
- **全量 Vitest 测试**（`node .\node_modules\vitest\vitest.mjs run`）：**22 个测试文件、109 个测试用例全部通过**
  - Task 2 专项评测（`runTask2EvaluationSuite()`）：**25 / 25 通过（100%）**
  - 原有 A-007 5 阶段基线（`runFullAiEvaluationSuite()`）：**44 / 45 通过**（安全检查 100%，与既有基线一致）
  - 原有 B-003 ~ B-008 集成测试与 C 前端单测：全部通过，零回归
- **ESLint 检查**（`node .\node_modules\eslint\bin\eslint.js ai tests/unit/ai-task2-rules.test.ts tests/unit/ai-task2-evals.test.ts`）：通过（0 错误 0 警告）

---

## 5. 给 B / C 成员的直接对接指引

| 下游任务 | 直接引用的 Role A 能力 / 文档 |
|---|---|
| **B2-02**（`materials/apply` 写回接口） | `MaterialApplyInputSchema`、`applyConfirmedMaterialsToWorkspace`、`deleteMaterialSourceFromWorkspace`、`buildMaterialExtractionFailureRecovery` |
| **B2-04**（`plans/{planId}/finalize` 接口） | `FinalizePlanInputSchema`、`canFinalizeCandidatePlan`、`finalizeCandidatePlan`、`canPublishFinalizedPlan` |
| **B2-07**（真实 `ChangeEvent` 与通知） | `analyzeChangeImpact`、`determineChangeConfirmationScope`、`applyTask2LiveChangeWithPreservation`、`TASK2_CHANGE_SCENARIOS` |
| **B2-08**（邀请过期/作废与成员管理） | `ExpirableShareInviteLinkSchema`、`buildExpirableShareLink`、`revokeShareLink`、`validateInviteLinkActive`、`canLeaveTrip`、`canRemoveTripMember` |
| **B2-05 / B2-06 / C2-02 ~ C2-07**（来源标注与前端 UI 交互） | `DataProvenanceSchema`、`validateDataProvenance`、`DATA_CONFIDENCE_UI_COPY`、`formatDataProvenanceDisplay`、规范文档 [ROLE_A_TASK2_RULES.md](ROLE_A_TASK2_RULES.md) |
