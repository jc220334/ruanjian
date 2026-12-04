# A 角色验收报告：B-003 / B-006 / B-007 / B-008

## 二轮复验结论（2026-12-02，基线 `main` @ `03a1c92` + `feature/ai-contracts` 契约收口）

> 复验人：A（产品与 AI 编排负责人）  
> 复验基线：`main` @ `03a1c92`（合入 `ab79dec` / `5b1af66` / `90de516` / `eb644ad`）+ `feature/ai-contracts`  
> 自动化复验门禁：[tests/unit/ai-b006-b007-reacceptance.test.ts](tests/unit/ai-b006-b007-reacceptance.test.ts) + 全仓 `vitest run`  
> 复验结论：**B-003 复验通过；B-006 复验通过；B-007 复验通过；B-008 代码与本地 `db` 门禁条件通过（待有 Docker 环境完成真实镜像构建冒烟）。**

| 任务 | 初验（`58d41bd`） | 二轮复验（`03a1c92`） | 关键闭环证据 |
|---|---|---|---|
| B-003 权限与冲突 | 观察项（未提交） | **复验通过** | `eb644ad` 已合入 `main`：发起人改他人硬约束返回 `403`；任一成员 `decline` 不可被他人 `accept` 覆盖且 `selectPlan` 返回 `409` |
| B-006 交通与打车 | 不通过 | **复验通过** | `5b1af66`/`90de516` 已补 4/5/7/9 人运力过滤、两车分组与 `adjust_plan` 选项、公交空深链、`quotedAt`/`quoteExpiresAt`/`quoteSource`、确认前复价与 `matching` 落账；配合 `feature/ai-contracts` 中 `CreateRideOrderDraftInputSchema` 强制必填非重复 `passengerIds`，缺省乘客静默代填问题已收口为 `400` |
| B-007 变更与通知 | 不通过 | **复验通过** | `ab79dec`/`5b1af66` 已在服务端校验 `impactedSegmentIds`/`impactedMemberIds` 完整性、事务内检查 `confirmed` 状态与 `record.baseVersion === trip.currentVersion`、阻断重复发布与发布后改票、并校验未解决 `blocking` 冲突；已在 SQLite `TRIP_DATA_MODE=db` 实测通过 |
| B-008 测试/CI/部署 | 阻塞公开部署 | **条件通过** | `scripts/start-production.mjs` 启动执行 `prisma generate`；`/api/health` 在 `db` 模式执行 `SELECT 1`；生产缺 `CONFIRMATION_TOKEN_SECRET` 或用占位符立即 fail-fast；`docker-compose.yml` 默认 `SESSION_COOKIE_SECURE=true` 与 `TRIP_DATA_MODE=db`。**上线前保留两项注意**：① 本机未装 `docker` CLI，需在 CI 或宿主机执行一次真实 `docker build` 冒烟（建议将 `prisma generate` 前移至镜像构建阶段）；② `TRIP_DATA_MODE=mock` 下 `lib/mock-services/store.ts` 仍读取 `x-demo-member-id`，公开部署必须保持 `TRIP_DATA_MODE=db`。 |

> 下文保留初验基线（`58d41bd`）完整记录，供审计追溯。

---

# 初验报告（历史基线 `58d41bd`）

> 验收人：A（产品与 AI 编排负责人）
> 验收时间：2026-12-02
> 验收基线：`feature/backend-core` @ `58d41bd`（feat(b-007,b-008): add live changes notifications and deployment）
> 验收方式：文档规则 → 代码静态核对 → 自动化测试 → 临时探针复现（探针文件已删除，未留在仓库）
> 结论：**B-006 不通过；B-007 不通过；B-008 方向可用但阻塞公开部署。**

---

## 0. 结论摘要

| 任务 | 结论 | 阻断项 |
|---|---|---|
| B-006 交通与打车适配器 | **不通过** | 3 个 P0：多人运力过滤错误、确认价不落账、乘客身份/容量不校验 |
| B-007 旅行变更与通知 | **不通过** | 1 个 P0：受影响成员集合由客户端任意指定；3 个 P1：发布状态机、发布后确认、阻塞冲突校验 |
| B-008 测试/CI/部署 | **方向可用，阻塞公开部署** | 运行镜像缺 Prisma Client（静态证据，需构建确认）；弱确认密钥；Cookie Secure 不可开启；默认 mock 与 B-007 互斥 |
| B-003 信号/冲突（工作区未提交修复） | 观察项，暂不计入 | 修复方向符合 A 规则，但未提交、未复验 |

一句话：**主流程和代码骨架成立，但 A 的三条硬规则——多人运力必须真实可用、用户确认必须留痕、变更只能影响并征得真实受影响成员——目前都可以被绕开或未实现。**

---

## 1. 验收基线与环境

- 仓库：`https://github.com/jc220334/ruanjian.git`
- 分支：`feature/backend-core`，HEAD `58d41bd`
- B-006 相关文件自 `128bb55` 后未改动（`git log 128bb55..58d41bd -- lib/providers lib/services/travel-options-service.ts app/api/trips/[tripId]/rides app/api/trips/[tripId]/transport tests/integration/b006-travel-options.test.ts` 为空），因此探针结论对当前 HEAD 仍有效。
- 工作区另有 4 个未提交改动（`signal-service.ts`、`conflict-service.ts`、`travel-app.tsx`、`api-contract.test.ts`），属于 B-003 权限/冲突修复。**本报告不把它计入 B 的基线交付**，单列第 6 节观察。
- 验证命令（pnpm 不在 PATH，使用托管 pnpm）：
  - `pnpm run lint`：通过
  - `pnpm run typecheck`：通过
  - `pnpm run test`：16 个测试文件、80 个测试全部通过
  - `pnpm run build`：通过，31 条路由
  - 注意：`pnpm run verify` 在 `package.json:24` 内部再次调用 `pnpm`，当前环境会失败；应逐条执行或在 CI/容器内执行。
- 构建/测试通过 ≠ 业务规则通过。本报告的判定以 README/TASKS/ROLE_A 规则和可复现行为为准。

---

## 2. 验收依据与判定口径

**A 的硬规则（本次重点）**

1. 普通五座网约车最大 4 名乘客；多人打车必须**依次比较**：六/七座全员同车 → 两辆普通车（明确分组与各车费用）→ 部分打车+公交 → 全员公交 → 调整地点/集合时间（`README.md:380-386`）。
2. 所有交通/住宿/打车价格绑定**来源标识与时间口径**（`README.md:76`）；进入订单确认前**重新执行复价校验**（`README.md:353`）。
3. 分别保存**估价、用户确认价、最终结算价**（`README.md:386`）；涉及正式叫车等外部操作必须用户明确确认，且决策与动作可追溯（`README.md:71,77`）。
4. 变更只影响受影响对象，只通知受影响成员，所有受影响成员确认后才能发布（`B007_CHANGE_NOTIFICATIONS.md:11-17,133-138`）。
5. 接口以 `API_CONTRACT.md` 为唯一准绳；任务完成必须“与共享契约一致、文档同步更新”（`TASKS.md:59,143`）。

**判定等级**

- **P0**：违反 A 的硬规则，或导致越权/无法审计，**阻断验收**。
- **P1**：不阻断主流程但会产生错误业务结果或安全风险，**联调前必须修复**。
- **P2**：文档、测试、可维护性问题，可排期。

---

## 3. B-006 交通与打车适配器

### 3.1 规则逐条核对

| # | A 规则 | 实现情况 | 判定 | 证据 |
|---|---|---|---|---|
| 1 | 五座 ≤ 4 人；多人按五选项比较 | `passengerCount > 4` 时只排除五座，固定返回七座(max6)/两车(max8)/公交；不按人数过滤，无“调整地点/集合时间”选项 | **不符合 P0** | `lib/providers/ride-provider.ts:57-102` |
| 2 | 两辆车必须明确分组与各车费用 | “两辆标准轿车组合”只是一条报价，maxPassengers=8、总价 8000，无车辆分配、无各车费用、无每组乘客 | **不符合 P1** | `ride-provider.ts:76-88` |
| 3 | 全员公交 | 返回“公共交通组合”1500 分、confidence=estimated | 形式符合 | `ride-provider.ts:89-101` |
| 4 | 综合行李/儿童座椅/行动能力 | 未建模、未返回能力字段 | 未实现 P2（首版可接受，但需在契约/文档写明限制） | — |
| 5 | 价格来源标识 + 时间口径 | 无 `quoteSource`、无 `quotedAt`、无 `quoteExpiresAt` | **不符合 P1** | `ride-provider.ts:62-101`；`ai/schemas/trip-plan.ts:111-125` |
| 6 | 确认前重新复价 | confirm 只校验令牌里的价格与内存订单估价，不重新报价、不检查过期 | **不符合 P1** | `lib/services/travel-options-service.ts:181-213` |
| 7 | 分别保存估价/确认价/结算价 | 确认后订单仍是 `draft`，`userConfirmedPriceCents=null`，不写确认时间，不标记 token 已用 | **不符合 P0** | `travel-options-service.ts:199-213`；探针 confirm-ok |
| 8 | 订单草稿乘客实名/容量校验 | 未校验乘客是否旅行成员；不传乘客时默认全部 5 名 demo 成员；容量超限抛普通 Error → 500 | **不符合 P0** | `travel-options-service.ts:131-137`；`ride-provider.ts:144-153`；`lib/route-error.ts:19-20` |
| 9 | 外部操作确认可审计 | 一次性 HMAC 令牌（5 分钟）方向正确，但订单无持久化、无确认状态、无审计记录 | **部分 P0** | `ai/rules/confirmation-token.ts`；`travel-options-service.ts:138-145,199-213` |
| 10 | 统一错误信封 | 信封本身符合；业务错误（超载）被兜底成 500 INTERNAL_ERROR | **部分 P1** | 探针 draft-over-capacity；`route-error.ts:19-20` |
| 11 | 契约同步 | `API_CONTRACT.md` 与 `API_CONTRACT_V0_4_DRAFT.md` 均无 transport/rides 端点 | **不符合 P1** | grep 无匹配；`TASKS.md:59,143` |
| 12 | 测试覆盖 | 4 个用例仅覆盖三模式交通、5 人不出五座、草稿+确认+重放、4 人可五座 | **不足 P1** | `tests/integration/b006-travel-options.test.ts` |

### 3.2 P0 详情与复现

**B6-P0-1：多人运力过滤错误，7/9 人仍返回不可用车辆**

`ride-provider.ts:57-102` 只有“>4 排除五座”这一条规则，没有 `maxPassengers >= passengerCount` 过滤。探针结果：

- 9 人请求 → 返回七座 max6 7200 分、两车 max8 8000 分、公交 1500 分，三个都是 `availability: available`；excluded 只有一条五座。
- 7 人请求 → 同样返回七座 max6 和两车 max8。用户选七座后 `createOrderDraft` 才因“7 > 6”报错（且是 500）。

期望：按人数逐项过滤；>6 时七座不可用；两车仅在 ≤8 且能给出两组分配时可用；超过两车容量应继续增加车辆或明确不可用；公交始终可用；必须有“调整地点/集合时间”选项。

**B6-P0-2：确认不落账，无法证明用户确认过**

`travel-options-service.ts:199-213` 在令牌校验通过后只返回内存订单，未修改订单。探针 confirm-ok 返回：

```json
{ "order": { "status": "draft", "userConfirmedPriceCents": null, "finalSettledPriceCents": null }, "confirmationAccepted": true }
```

这直接违反“分别保存估价、用户确认价、最终结算价”。没有确认价、确认时间、订单状态迁移，所谓“确认成功”没有审计意义。应至少写入 `userConfirmedPriceCents`、`confirmedAt`、`status=confirmed/waiting_dispatch`，并保证后续查询能读到。

**B6-P0-3：乘客身份、容量、分组均不校验**

- 探针 draft-non-members：`passengerIds=["ghost-1".."ghost-5"]` → 200 创建成功，订单原样保存 ghost ID。
- 探针 draft-default-passengers：不传 `passengerIds` → 静默使用全部 5 名 demo 成员（`travel-options-service.ts:131-132`）。
- 探针 draft-over-capacity：7 人使用七座(max6) → 500 INTERNAL_ERROR，非 400/409 业务错误。
- `RideOrderDraftRequest.tripId` 传入后未被 provider 使用（`ride-provider.ts:18-22,144-169`），订单不绑定 trip、不持久化。

期望：乘客 ID 必须来自该 trip 的成员；多人/多车必须显式分组并校验每组容量；未知乘客、重复分组、超载返回 400/409 业务码；草稿记录 tripId、操作者、报价快照与时间。

### 3.3 P1 详情

- **报价无时间/来源口径**：`RideQuoteSchema`（`ai/schemas/trip-plan.ts:111-125`）只有 `confidence`，没有 `quoteSource/quotedAt`；provider 也不填 `quoteExpiresAt`。README 要求绑定来源与时间口径。注意：`ToolQuoteAttributionSchema`（`ai/schemas/tools.ts:123-128`）虽然定义了 `quotedAt`，但全仓库无引用——A 侧契约也要补，见第 7 节。
- **确认前不复价**：确认只比对令牌内价格与订单估价；若外部价格已变，没有重新查询动作，无法满足“进入订单确认前重新执行复价校验”。
- **深链接语义错误**：`getBookingUrl` 对所有报价（含公共交通、两车组合）返回同一个 `https://example.invalid/mock-ride?quoteId=...`（`ride-provider.ts:174-176`）。公交不应给打车深链；两车组合应有两辆车各自链接/分配；且应显式标注“模拟、不产生真实订单”。
- **超载错误码**：provider 抛普通 `Error`，被 `route-error.ts:19-20` 统一转 500。业务错误应使用 `MockServiceError(409, "CAPACITY_EXCEEDED", ...)` 之类，前端才能提示。
- **契约缺失**：B-006 新增 4 个端点（transport/search、rides/quote、rides/order-draft、rides/order-confirm）未写入任何契约文件；B-006 提交也未改 `API_CONTRACT.md`。按 `TASKS.md:59,143`，这本身不满足“完成”的定义。
- **测试缺口**：未覆盖 6/7/8/9 人、两车分组、非成员乘客、默认乘客、超载错误码、确认持久化、报价过期、公交深链接。

---

## 4. B-007 旅行变更与通知

### 4.1 规则逐条核对

| # | A / B 文档规则 | 实现情况 | 判定 | 证据 |
|---|---|---|---|---|
| 1 | 任何成员可查看变更 | `listChanges` 按 trip + 当前成员上下文 | 符合 | `lib/services/change-service.ts:362-371` |
| 2 | 只有受影响成员可确认 | 只校验调用者在 `impactedMemberIds` 内 | 形式符合，边界不成立 | `change-service.ts:397-403` |
| 3 | 受影响集合真实、完整 | 直接采用客户端传入的 `impactedMemberIds/impactedSegmentIds/impactedBranchIds`，不与 trip 成员/方案段/分支比对 | **不符合 P0** | `change-service.ts:42-44,116-124` |
| 4 | 所有受影响成员接受后才能发布 | 遍历事件里的 impacted 集合要求 accept | 形式符合，集合可伪造 | `change-service.ts:488-498` |
| 5 | 任一拒绝不能发布 | 任一 decline → 状态 declined，publish 被状态检查挡住 | 符合 | `change-service.ts:428-442,499-505` |
| 6 | 只有发起人可发布 | organizer 校验 | 符合 | `change-service.ts:460-466` |
| 7 | 发布生成新版本、旧版 superseded、currentVersion+1 | 事务内 updateMany + create + trip update | 符合 | `change-service.ts:581-611` |
| 8 | baseVersion 不一致 409 | 只比较**客户端输入**与 `trip.currentVersion`，从不比较 `record.baseVersion` | **不符合 P1** | `change-service.ts:514-521` |
| 9 | 同一变更不得重复发布 | 允许 `status === "published"` 再次进入发布 | **不符合 P1** | `change-service.ts:499-505` |
| 10 | 发布后确认应冻结 | confirm 无 status 检查，发布后仍可 accept/decline | **不符合 P1** | `change-service.ts:383-450` |
| 11 | 阻塞冲突或未确认拒绝发布 | 未查询任何冲突；仅检查确认、版本、预算、局部补丁 | **不符合 P1**（与文档 156 行冲突） | `B007_CHANGE_NOTIFICATIONS.md:156`；`change-service.ts:452-637` |
| 12 | 只通知受影响成员 | create/publish 都只写 `event.impactedMemberIds`，但集合来自客户端 | 形式符合，边界不成立 | `change-service.ts:345-354,620-629` |
| 13 | 费用重算、预算超支拒绝 | 合并 incrementalCostItems、重算 ledger、failOnBudgetOverrun | 符合 | `ai/rules/live-change.ts:228-254` |
| 14 | 决策可追溯 | 确认用 upsert 覆盖，只有 updatedAt，无历史；Notification/ChangeConfirmation.memberId 无外键 | 部分 P2 | `prisma/schema.prisma:177-206` |
| 15 | 测试覆盖 | 仅 2 个用例 | **不足 P1** | `tests/integration/b007-change-notifications.test.ts` |

### 4.2 P0 详情：受影响成员集合是客户端自证的

`createChangeSchema`（`change-service.ts:24-45`）允许客户端传 `impactedMemberIds/impactedSegmentIds/impactedBranchIds`；`buildEvent`（`:106-129`）原样写入，只有为空时才回退到 segment 参与者（`:121-124`）。之后：

- 确认权限（`:397-403`）、发布条件（`:488-498`）、通知名单（`:345-354,620-629`）全部信任这个集合。
- `impactedSegmentIds` 也不校验是否属于当前方案；不存在的 ID 会进入事件审计数据。

**可被利用的两条路径**

1. **绕过同意**：创建人只填自己为受影响成员 → 自己 accept 即满足“全部受影响成员已确认”，其他人未被通知、也未被要求确认。若创建人就是 organizer（organizer 也有权发布），可一人完成创建→确认→发布，受影响成员全程不知情；若创建人是普通成员，organizer 看到的是“全部确认”，同样会被误导。
2. **拒绝服务/脏数据**：填 ghost ID 或非成员 ID → 该成员永远无法 accept，变更永远不能发布；同时生成指向不存在成员的通知。

期望：服务端从事件类型 + 方案段参与者 + trip 成员推导受影响集合；客户端最多只能“收窄到自己的分支”且必须被服务端校验；对传入的段/分支/成员必须验证存在且属于当前 trip/plan，否则 400/409。

### 4.3 P1 详情

**B7-P1-1：发布状态机与版本基准错误**

- `:499-505` 允许 `record.status === "published"` 继续发布，只要客户端把 `baseVersion` 传成当前版本，就能对同一变更再生成 v3，重复计费、重复通知。
- `:514-521` 只比较 `input.baseVersion` 与 `trip.currentVersion`，**从不校验 `record.baseVersion`**。变更创建于 v1，若 v2 已发布，只要客户端传 `baseVersion=2`，就能把 v1 的变更直接应用到 v2，跳过“基于新版本重新评估”的语义。
- 期望：`record.status` 只能从 `confirmed` 进入发布（`published` 拒绝）；`record.baseVersion` 必须等于 `trip.currentVersion`；重复发布返回 409 或幂等返回原版本。

**B7-P1-2：发布后仍可改票**

`confirmChange`（`:383-450`）没有“已发布禁止再确认”的检查。发布 v2 后，受影响成员仍可把自己的 accept 改为 decline，变更记录状态变成 declined，但 trip 已经运行在 v2 上，审计状态与实际方案矛盾。期望：status 进入 published 后确认冻结，返回 409 CHANGE_ALREADY_PUBLISHED。

**B7-P1-3：发布不校验阻塞冲突，与 B 文档承诺不符**

`B007_CHANGE_NOTIFICATIONS.md:156` 明确写“阻塞冲突或未确认状态拒绝发布”，但 `publishChange` 从未查询 conflict；`applyApprovedLiveChangeOption` 只做局部补丁校验、费用重算和预算检查（`ai/rules/live-change.ts:182-262`）。如果发布后产生了新的阻塞冲突，变更发布会绕过 A 的“阻塞冲突未解决不能发布方案”规则。要么补校验，要么修改文档并由 A 重新确认降级。

### 4.4 其他问题

- **预算口径**：`failOnBudgetOverrun` 检查的是合并后整个账本的 `overBudgetMemberIds`（`live-change.ts:239-243`）。即使超支成员与本次变更无关，也会阻止发布；409 文案还会带出成员 ID。A 需要明确这是“整案预算闸门”还是“仅受影响成员闸门”，B 不应自行决定。
- **数据完整性**：`ChangeConfirmation.memberId`、`Notification.memberId` 均无 Member 外键（`prisma/schema.prisma:177-206`），任意字符串可入库；`Notification.readAt` 无查询索引。
- **留痕不足**：确认决策覆盖式 upsert，只能看到最终值，看不到“谁在何时从 accept 改为 decline”；不满足“决策可追溯”的产品原则。
- **部署互斥**：B-007 要求 `TRIP_DATA_MODE=db`（`B007_CHANGE_NOTIFICATIONS.md:5`），`docker-compose.yml:14` 与 `DEPLOYMENT.md:34` 默认却是 `mock`，按官方部署路径 B-007 全部 503。
- **无前端接入**：`app/`、`components/` 未调用 changes/notifications；C-007 未完成（文档已声明），本次只能做 API 级验收，无法验证“用户看到影响范围并确认”的完整体验。

---

## 5. B-008 测试、CI 与部署

### 5.1 通过/认可项

- 多阶段 Dockerfile、`.dockerignore` 排除 `.env*` 与本地 DB、非 root 之外的基本隔离方向正确。
- CI（`.github/workflows/ci.yml:12-56`）覆盖 install → prisma generate/validate → db push → lint → typecheck → test → build，顺序合理。
- `/api/health` 存在，容器健康检查已配置（`Dockerfile:42-43`）。
- 未发现密钥进入镜像；错误响应对外统一 500，未泄漏内部堆栈（`lib/route-error.ts:19-20`）。
- 预算隐私的服务端脱敏逻辑存在（`ai/rules/cost-ledger.ts:225-242`）。

### 5.2 P0/P1

**B8-P0-1：运行镜像很可能没有 Prisma Client**

- `Dockerfile:10-11` 在 dependencies 阶段只复制 package 文件并安装依赖，未复制 `prisma/schema.prisma`；`Dockerfile:20` 的 `db:generate` 只发生在 builder 阶段。
- `Dockerfile:34` 运行镜像却从 **dependencies** 阶段复制 `node_modules`，没有复制 builder 生成的 Prisma Client（`node_modules/.prisma/client`）。
- 结果：任何走 Prisma 的请求在容器内会报“Prisma Client 未生成”。健康检查只返回静态 JSON（`lib/health.ts:8-15`），不会发现该问题，容器显示 healthy。
- 这是静态可判定的高风险；`DEPLOYMENT.md:9` 也承认镜像尚未实际构建。请在修复后跑一次真实 `docker build` + `/api/trips` 冒烟确认。
- 修复：把 `prisma generate` 放到 dependencies 阶段（复制 schema 后执行并设 `PRISMA_SKIP_POSTINSTALL_GENERATE`），或从 builder 复制生成产物；健康检查增加数据库 `SELECT 1`。

**B8-P1-1：确认令牌弱密钥/默认值**

- `lib/confirmations.ts:15-16` 在缺少 `CONFIRMATION_TOKEN_SECRET` 时回退到固定字符串 `local-development-confirmation-secret`。
- `docker-compose.yml:13` 默认 `replace-this-in-production`；`.env.example:27` 为 `change-this-in-production`。
- 该密钥用于叫车确认 HMAC（`ai/rules/confirmation-token.ts`）。生产漏配即可伪造用户确认。要求：`NODE_ENV=production` 且未配置 secret 时启动失败；compose 使用 `${CONFIRMATION_TOKEN_SECRET:?must set}`。

**B8-P1-2：Session Cookie 的 Secure 无法开启**

`docker-compose.yml:12` 硬编码 `SESSION_COOKIE_SECURE: "false"`，覆盖不了；而 `DEPLOYMENT.md:47-51` 要求 HTTPS 生产设为 true。按此 compose 部署，会话 Cookie 永远没有 Secure。要求改为可注入，生产默认 true。

**B8-P1-3：默认 mock 与 B-007 冲突**

`docker-compose.yml:14` 默认 `TRIP_DATA_MODE=mock`，而 `change-service.ts:74-81` 在非 db 模式直接 503；`DEPLOYMENT.md:34` 的快速启动示例也设 mock。结果是官方部署路径无法演示 B-007。要求在部署文档明确“完整体验需 db”，或 compose 用 profile 区分 demo/完整模式。

**B8-P1-4：Demo 身份默认可冒充（mock 模式下）**

`lib/mock-services/store.ts:58-60`：无请求头时默认 `member-a`，并信任 `X-Demo-Member-Id`。配合 `TRIP_DATA_MODE=mock` 默认值和 `cost-ledger-service` 的 demo 身份读取（`lib/services/cost-ledger-service.ts:266`），任何访问者都能冒充任一 demo 成员读取其预算视图。当前数据是演示数据，严重度低于真实用户数据，但若部署到公网且后续混入真实数据，就是越权。要求：demo 身份仅在 `NODE_ENV!==production` 或显式 `DEMO_MODE=1` 时启用；生产禁止 header 身份。

### 5.3 P2

- 运行镜像以 root 运行且包含 devDependencies（`Dockerfile:23-45`、`:34`），攻击面偏大。
- 启动只执行 `prisma db push`，无迁移目录（`prisma/migrations` 不存在）、无种子、无就绪等待；`package.json:23` 只有 `migrate dev`（`scripts/start-production.mjs:14-20`）。演示可接受，正式环境需迁移方案。
- CI 没有 Docker build、compose 校验或生产启动冒烟；`DEPLOYMENT.md:9` 已承认未构建。
- `NEXT_PUBLIC_APP_URL` 固定为 `http://localhost:3000`（`docker-compose.yml:10`），当前代码未使用，影响待定。
- SQLite 单文件、单实例；文档已注明正式建议 Postgres（`DEPLOYMENT.md:85-89`）。

---

## 6. 工作区未提交的 B-003 修复（观察项）

当前工作区有 4 个未提交改动，方向符合 A 的规则：

1. `lib/mock-services/signal-service.ts:43` 起：去掉 organizer 例外，发起人改他人信号/硬约束返回 403。
2. `lib/mock-services/conflict-service.ts:55-90`：任一 decline 不再被后续 accept 覆盖；全部 accept 才 resolved。
3. `components/travel-app.tsx:724`：只显示本人信号的编辑按钮。
4. `tests/integration/api-contract.test.ts` 新增两个用例覆盖上述行为，并验证冲突 declined 时 selectPlan 409、拒绝者改 accept 后恢复 resolved。

**但这些改动未提交，不能计入 B 的交付**。如果这是 B 针对 A 反馈的修复，请提交并单独说明；A 会在新 commit 上复验 B-003 的八条规则。若与 B-006/B-007 验收混在同一分支，请在 PR 中拆分，避免验收对象不清。

---

## 7. A 侧自身待补（避免把 A 的契约缺口算成 B 的 bug）

1. `RideQuoteSchema` 需要增加 `quoteSource`（live/cached/estimated/mock）与 `quotedAt`；或在 v0.4 契约中明确“RideQuote 用 confidence 代替 quoteSource”的例外，并给出理由。
2. `ToolQuoteAttributionSchema` 已定义但全仓库未使用；需要决定是接入 transport/ride 报价，还是删除，避免“有契约无实现”。
3. 定义网约车订单状态机：`draft → waiting_for_user_confirmation → confirmed → dispatching → completed/failed`，明确确认时写哪些字段、何时算“已确认”、报价 TTL 与复价失败的产品文案。
4. 明确 B-007 的预算闸门口径：任一成员超支即拒绝，还是仅受影响成员超支拒绝；明确后写入 `B007_CHANGE_NOTIFICATIONS.md` 与测试。
5. `API_CONTRACT.md` 升级到 v0.4，纳入 B-006/B-007 端点、错误码、幂等语义；A 审核后再允许 B 标记完成（`TASKS.md:59,143`）。
6. 明确“阻塞冲突”在发布后的定义：发布后新产生的冲突是否阻塞下一次变更发布，避免文档与实现各说各话。

---

## 8. 整改清单与复验门禁

### 8.1 必须修复（P0）

| ID | 要求 | Owner | 复验证据 |
|---|---|---|---|
| B6-P0-1 | 按人数过滤所有运力；>6 七座不可用；两车分组；补“调整计划”选项 | B | 5/6/7/8/9 人接口快照 + 单测 |
| B6-P0-2 | 确认后持久化确认价/时间/状态，可查询，token 单次使用后不可重放 | B | confirm 后 GET 订单状态断言 |
| B6-P0-3 | 乘客必须属于 trip；容量/分组校验；业务错误 400/409 | B | ghost/超载/默认乘客用例 |
| B7-P0-1 | 受影响成员/段/分支由服务端校验或推导，禁止客户端自证 | B | 伪造 impacted 集合必须 400/409 |
| B8-P0-1 | 修复运行镜像 Prisma Client；健康检查含 DB | B | 真实 docker build + 启动 + DB 请求冒烟 |

### 8.2 联调前修复（P1）

- B6：报价 `quotedAt/quoteSource`、确认前复价、两车/公交深链接语义、业务错误码、API 契约、测试补齐。
- B7：publish 只允许 confirmed、校验 `record.baseVersion`、拒绝重复发布、发布后冻结确认、阻塞冲突校验（或改文档经 A 确认）。
- B8：secret 生产 fail-fast、Cookie Secure 可注入且生产 true、mock/db 模式说明、demo 身份生产禁用。
- B-003：提交未提交的权限/冲突修复并补测试。

### 8.3 复验门禁（全部满足才可标记完成）

1. `lint / typecheck / test / build` 全部通过，且测试数量覆盖第 8.1/8.2 的场景。
2. `API_CONTRACT.md` v0.4 已合入，B-006/B-007 端点、错误码、幂等语义、报价时间字段齐全。
3. 探针复验通过：
   - 5/6/7/8/9 人运力矩阵正确；
   - 非成员/ghost 乘客被拒绝；
   - 确认后订单状态、确认价、确认时间可查；
   - 客户端伪造 impacted 集合被拒绝；
   - 同一变更重复发布被拒绝、跨版本发布被拒绝；
   - 发布后再确认被拒绝；
   - 生产缺 secret 启动失败。
4. `docker build` 成功，容器内 `/api/health` 包含 DB 检查，`TRIP_DATA_MODE=db` 下完成一次变更创建→确认→发布冒烟。
5. B-003 修复已提交且 A 复验通过。

---

## 9. 签署意见

- **B-006：不通过。** 骨架可用，但多人运力规则、确认留痕、乘客校验三项 P0 未满足，不能进入 C 侧联调，更不能对外声称“支持 5 人比较七座/两车/公交”。
- **B-007：不通过。** 变更主流程可运行，但“受影响成员”这一授权边界由客户端决定，同意链可被绕过；发布状态机与文档承诺不一致，需修复后复验。
- **B-008：方向可用，阻塞公开部署。** 先修运行镜像 Prisma Client 与生产配置 fail-fast，再谈演示环境上线。
- 下次验收基线：包含上述 P0/P1 修复的新 commit；A 只认提交后的代码与测试，不认工作区改动或口头说明。

---

## 附录 A：临时探针记录（2026-12-02，基线 128bb55，B-006 文件至 58d41bd 未变）

| 探针 | 请求 | 结果 |
|---|---|---|
| quote-9 | 9 人 quote | 七座 max6、两车 max8、公交三条均 available；excluded 仅五座 |
| quote-7 | 7 人 quote | 同上，七座 max6 仍 available |
| draft-ghost | passengerIds=ghost-1..5 | 200，订单保存 ghost ID |
| draft-default | 不传 passengerIds | 200，静默使用全部 5 名 demo 成员 |
| draft-over-capacity | 7 人用七座(max6) | 500 INTERNAL_ERROR |
| confirm-ok | 正确 token + 正确价格 | 200，但 order 仍 draft、确认价 null |
| confirm-wrong-price | 确认价 1 分 | 409 USER_CONFIRMATION_REQUIRED |
| confirm-replay | 同 token 第二次 | 409，单次使用生效 |
| transport-all | mode=all | rail 30000/人、flight 33000/人、drive 22000/车 |

探针为临时测试文件，运行后已删除，未污染仓库。

## 附录 B：验证命令

```powershell
node C:\Users\HP\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs run lint
node C:\Users\HP\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs run typecheck
node C:\Users\HP\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs run test
node C:\Users\HP\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs run build
```

结果：lint 0 error；tsc 0 error；vitest 16 文件 80 测试通过；next build 成功（31 routes）。
