# A 对 API 契约 v0.4 / v0.5 的审核与合入意见

> 审核人：A（产品与 AI 编排负责人）  
> 审核时间：2026-12-02  
> 审核对象：[API_CONTRACT.md](API_CONTRACT.md)（v0.5）、[API_CONTRACT_V0_4_DRAFT.md](API_CONTRACT_V0_4_DRAFT.md)、[B004_AI_RUNTIME.md](B004_AI_RUNTIME.md)、[B005_COST_LEDGER.md](B005_COST_LEDGER.md)、[B006_TRAVEL_ADAPTERS.md](B006_TRAVEL_ADAPTERS.md)、[B007_CHANGE_NOTIFICATIONS.md](B007_CHANGE_NOTIFICATIONS.md)，以及 `origin/codex/b-v04-bridge` 新增的第 19.4 节草案

---

## 1. 总体审定结论

**结论：核心语义与业务边界审核通过，准予作为联调与收口基线。**

A 已在 `ai/schemas/` 与 `ai/rules/` 同步补齐全部 12 个核心领域对象 JSON Schema、扩展错误码、`RideQuote` 时间与来源强制校验、`RideOrder` 状态机与复价校验、以及 `CreateRideOrderDraftInputSchema` 乘客必填约束（严禁静默代填全员）。

---

## 2. 对 `API_CONTRACT.md`（v0.5）与 v0.4 草案的审定清单

1. **已对齐并认可的部分**：
   - `v0.5` 第 19.1～19.3 节所列的账本（B-005）、交通与打车（B-006）、行中变更与定向通知（B-007）端点路径、核心请求体、一次性确认令牌及错误码。
   - [API_CONTRACT_V0_4_DRAFT.md](API_CONTRACT_V0_4_DRAFT.md) 中的邀请预览、免注册加入、HttpOnly Cookie 成员会话、`sharedState` 与 `baseVersion` 乐观并发控制（`409 VERSION_CONFLICT`）。
   - `origin/codex/b-v04-bridge` 新增的 `19.4` 节（`POST /api/trips/{tripId}/ai/plans/generate` 幂等保存候选方案并明确 `savedToCandidates` 不等于已发布版本；`GET /api/trips/{tripId}/invitation` 仅允许发起人 Cookie 读取邀请链接）。

2. **请 B 侧合入契约主文档时的文字修订建议（不改 A 边界外文件的前提下由 B 收口）**：
   - 清理 [API_CONTRACT.md](API_CONTRACT.md#L1-L28) 与第 15.2 节中仍保留的 `v0.3` 过时描述，将 `API_CONTRACT_V0_4_DRAFT.md` 中的 `/members`、`/invitations/{shareToken}`、`/session`、`/versions` 与 B-004 `/ai/plans/generate` 正式并入主文档目录总览（第 5 节）。
   - 在第 2.5 节错误码表中补充 A 侧 `ai/schemas/common.ts` 已对齐的 v0.4/v0.5 错误码：`SESSION_INVALID`、`VERSION_CONFLICT`、`TRIP_VERSION_LOCKED`、`RIDE_QUOTE_NOT_FOUND`、`RIDE_QUOTE_EXPIRED`、`RIDE_PRICE_CHANGED`、`RIDE_CAPACITY_EXCEEDED`、`RIDE_ORDER_NOT_FOUND`、`CHANGE_NOT_FOUND`、`CHANGE_NOT_CONFIRMED`、`CHANGE_ALREADY_PUBLISHED`、`CHANGE_OPTION_NOT_FOUND`、`CHANGE_OPTION_NOT_CONFIRMED`、`CHANGE_TIME_CONFLICT`、`UNRESOLVED_BLOCKING_CONFLICT`。
   - 在第 19.2 节明确 `POST /api/trips/{tripId}/rides/order-draft` 的 `passengerIds` 为**必填且不可重复**（A 已在 `CreateRideOrderDraftInputSchema` 强制校验），并标注 `quotes[]` 必填 `quotedAt`、`quoteExpiresAt`、`quoteSource`。
   - 在 [B007_CHANGE_NOTIFICATIONS.md](B007_CHANGE_NOTIFICATIONS.md#L173) 补充预算闸门说明：默认整案校验；当存在历史基线特例超支时，可按 `budgetGateScope="impacted_only"` 仅阻断受影响成员新超支（规范见 [ROLE_A_CONFIRMATION.md](ROLE_A_CONFIRMATION.md#L87-L115)）。

---

## 3. 对 B-004 运行时与 A 提示词接线的建议（供 B 后续 PR 跟进）

目前 B 侧 [lib/ai/plan-generation-service.ts](lib/ai/plan-generation-service.ts#L38-L69) 自行构造了 `buildPlanPrompt`，尚未调用 A 维护的：
- `buildGeneratePlansMessages`（`ai/prompts/generate-plans.ts`，绑定 `a-plan-v1.1.0+<schemaHash>` 与三套模板取舍约束）；
- `validateThreePlanLineup` 与 `rankDraftPlans`（`ai/rules/plan-evaluation.ts`，确定性校验三型完备性、预算型≤稳妥型费用序及多维排序打分）。

建议 B 在后续合并 PR 中统一收口调用上述 A 侧模块，确保 Prompt 版本审计与三方案确定性规则只有唯一事实源。
