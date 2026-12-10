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
