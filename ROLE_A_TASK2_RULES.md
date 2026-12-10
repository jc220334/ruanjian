# Role A · Task 2 业务规则与契约冻结说明（A2-01 ~ A2-04 + A-1 扩展）

> 维护人：A（业务规则与 AI 质量）  
> 基线：`main` @ `c54382a`  
> 对齐目标：[TASK2.md](TASK2.md) 中 `A2-01` ～ `A2-05`，并向后兼容融合方案 A-1（真实决策助手）的隐私删除、实测脱敏计数与可过期/作废邀请链接规则。  
> 对应代码实现：[ai/](ai/README.md)

---

## 1. A2-01：数据来源与可信度规则（供 B2-05 / B2-06 / C2-02 / C2-04 / C2-07 复用）

代码实现：[ai/schemas/provenance.ts](ai/schemas/provenance.ts)、[ai/rules/data-provenance.ts](ai/rules/data-provenance.ts)。

### 1.1 `DataSourceKind` 与 `DataConfidence` 强制映射表

| `sourceKind` | 允许的 `confidence` | `requiresUserRecheck` | 允许声明实时库存 | 前端标准徽章（`DATA_CONFIDENCE_UI_COPY`） |
|---|---|---|---|---|
| `verified_live_api` | `live` / `cached` | 可为 `false` | 仅接入官方/合作实时接口时允许 | `实时数据` |
| `provider_cache` | `cached` | 强制 `true` | 禁止（`false`） | `缓存快照 · 需复核` |
| `weather_forecast` | `cached` / `estimated` | 强制 `true` | 禁止（`false`，多日预报非确定事实） | `气象预报 · 非确定事实` |
| `official_deeplink` | `estimated` / `cached` | 强制 `true` | 禁止（`false`，跳转官方页面核价） | `官方链接 · 需跳转核价` |
| `screenshot_ocr` | `estimated` | 强制 `true` | **严禁**（`false`） | `截图识别 · 待核对` |
| `user_oral` | `estimated` | 强制 `true` | **严禁**（`false`） | `成员口述 · 待核对` |
| `heuristic_estimate` | `estimated` | 强制 `true` | **严禁**（`false`） | `参考估算 · 待核对` |
| `mock_adapter` | `mock` | 强制 `true` | **严禁**（`false`） | `演示数据（Mock）` |
| `untrusted_text` | `estimated` | 强制 `true` | **严禁**（`false`） | `外部文本 · 待核对` |

### 1.2 硬性红线
1. **截图与口述禁标实时**：`screenshot_ocr`、`user_oral`、`untrusted_text` 无论文本中出现“实时余票/保证有票/官方实时价”，一律被 `DataProvenanceSchema` 与 `detectScreenshotLiveInventoryViolation` 拦截，不得标注为 `live` 或 `isRealTimeInventory=true`。
2. **官方深链白名单**：`deepLinkUrl` 必须为 `https://`，禁止出现 `example.invalid`、`example.com`、`localhost`、`127.0.0.1`。
3. **过期校验**：只要存在 `expiresAt`，当 `now >= expiresAt` 时，`validateDataProvenance` 返回 `expired=true`，`formatDataProvenanceDisplay` 自动切换为 `tone: "expired"`（`报价已过期 · 需重查`）。

---

## 2. A2-02：材料“确认后写回”规则与 A-1 隐私/成员治理扩展（供 B2-02 / B2-08 / C2-03 复用）

代码实现：[ai/schemas/material-apply.ts](ai/schemas/material-apply.ts)、[ai/rules/material-apply.ts](ai/rules/material-apply.ts)、[ai/rules/permissions.ts](ai/rules/permissions.ts)。

### 2.1 提取与写入两步边界
1. **默认不自动写入共识板**：文本/视觉提取接口输出的 `signals` 统一为 `status="pending"`，必须经用户逐条选择 `confirm` / `edit` / `reject` / `skip` 后通过写回规则合并入库（`applyConfirmedMaterialsToWorkspace`）。
2. **强制复核标签**：`classifySignalConfirmationRequirement` 对硬约束、预算、时间窗、未归属成员（`memberId=null`）、低置信度（`< 0.75`）、截图/OCR 及安全告警信号强制返回复核提示。
3. **成员归属与权限铁律**：
   - 普通成员只能确认、修改、否定或认领归属自己的信号，越权操作他人信号返回 `FORBIDDEN`。
   - 发起人可整理共享信号与软偏好，但**不得**代其他成员写入、放宽或否定硬约束（返回 `UNRESOLVED_HARD_CONSTRAINT`），亦不得代改他人个人预算上限（返回 `FORBIDDEN`）。
4. **去重、否定保留与幂等**：
   - 按 `(memberId ?? "shared") | kind | polarity | normalizedContent` 归并重复信号并保留全部 `evidence`；`hard` 信号不会被重复软信号静默降级。
   - 重复提交相同 `idempotencyKey` 时返回 `idempotentReplay: true`，不生成重复记录；传入过期的 `expectedWorkspaceUpdatedAt` 返回 `MATERIAL_APPLY_CONFLICT`。
5. **原始截图零留存、可删除来源与失败保稿**：
   - `MaterialApplyInputSchema` 强制 `retainRawMedia: false`；`AiRun` 真实记录 `piiRedactionCount`、`piiRedactionTypes` 与 `rawMediaRetained: false`（不再写死）。
   - `deleteMaterialSourceFromWorkspace` 支持按 `sourceId` 删除已导入材料溯源证据，同时保护他人硬约束。
   - 提取失败时通过 `buildMaterialExtractionFailureRecovery` 确保 `preserveDraftInput: true` 与 `persistedOnServer: false`。
6. **A-1 邀请链接与成员治理扩展**（向后兼容保留 v1 `ShareInviteLinkSchema`）：
   - `buildExpirableShareLink` 默认生成 **7 天有效期**的可复用邀请链接，支持 `revokeShareLink` 作废与 `validateInviteLinkActive` 返回 `INVITE_EXPIRED` / `INVITE_REVOKED`。
   - `canLeaveTrip` 与 `canRemoveTripMember` 明确：普通成员可自行退出；发起人可移除普通成员，不可移除自己或使旅行无发起人。

---

## 3. A2-03：候选方案转最终行程规则（供 B2-04 / C2-05 复用）

代码实现：[ai/schemas/plan-finalization.ts](ai/schemas/plan-finalization.ts)、[ai/rules/plan-finalization.ts](ai/rules/plan-finalization.ts)、[ai/prompts/finalize-plan.ts](ai/prompts/finalize-plan.ts)。

1. **生成闸门（生成允许、发布拦截）**：
   - 若旅行已 `completed`（`TRIP_COMPLETED_LOCKED`）、候选方案 `hardConstraintStatus === "failed"`（`UNRESOLVED_HARD_CONSTRAINT`）、或引用的实时/缓存报价已过期（`QUOTE_EXPIRED`）或来源非法（`FINALIZATION_FAILED`），**直接阻止生成最终行程**。
   - 若仅存在未解决的阻塞冲突（`needs_confirmation` / `blocking` 未全员确认），**允许生成最终行程预览**，但返回 `publishable: false` 与具体 `blockingConflictIds`，供 C2-05 展示行程并引导返回共识板解决后再发布。
2. **最终行程最低字段**：`sharedSegments >= 1`、`costItems >= 1`（全部 `participantIds` 仅包含当前真实旅行成员）、`risks >= 1`、`tasks >= 1`，且 `totals.teamTotalCents === sum(totals.memberTotals.costCents) === sum(costItems.amountCents)` 精确到“分”。
3. **禁止自动发布与二次确认摘要**：`finalizeCandidatePlan` 固定返回 `autoPublished: false`，并产出 `FinalPlanPublishConfirmationSummary`（列明总费用、查看者个人费用、需官方复核的条目与深链、`ledgerSyncOnPublish: true`、`noAutoChargeNotice`）。发布前须经 `canPublishFinalizedPlan` 校验发起人身份与 `userConfirmed === true`。

---

## 4. A2-04：真实行中变化处理规则（供 B2-07 / C2-06 复用）

代码实现：[ai/rules/live-change.ts](ai/rules/live-change.ts)、[ai/examples/task2-scenarios.ts](ai/examples/task2-scenarios.ts)。

1. **局部修复边界**：`validateLocalizedLiveChangePatch` 同时锁死 `impactedSegmentIds` 与 `impactedBranchIds`，禁止越界改写未受影响的共同主干或他人分支。
2. **确认范围与定向通知矩阵（`determineChangeConfirmationScope`）**：
   - `all_members`：涉及共同行程段或共同费用（如 `weather_rain` 下午户外改室内+5 人打车），须全员确认并通知全员。
   - `impacted_members_only`：仅影响局部个人分支（如 `transport_delay` 仅影响小王早返车次、`booking_canceled` 仅影响小李个人升级民宿），仅需受影响成员确认，且 `directedNotifyMemberIds` 仅包含受影响成员。
   - `organizer_emergency_with_notice`：`safety_critical` 紧急事件由发起人与受影响成员快速确认并通知全员。
3. **原订单、费用与版本保留（`applyTask2LiveChangeWithPreservation`）**：
   - 发布变化后生成不可变新版本（`supersededVersion -> newVersion`），历史版本保持只读。
   - **永不自动取消原订单或抹除原账本费用**：受影响原订单标记为 `preserved_pending_user_action` 或 `refund_pending_user_verification`（`autoCanceled: false`），原 `costItems` 完整保留并追加增量/待退款记录。
4. **3 类验收样例**：见 [ai/examples/task2-scenarios.ts](ai/examples/task2-scenarios.ts) 中 `TASK2_RAIN_CHANGE_SCENARIO`、`TASK2_DELAY_CHANGE_SCENARIO`、`TASK2_BOOKING_CANCELED_SCENARIO`。
