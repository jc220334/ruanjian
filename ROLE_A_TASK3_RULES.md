# Role A · Task 3 业务规则与契约冻结说明（A3-01 ～ A3-03）

> 维护人：A（业务规则与 AI 质量）  
> 对齐目标：[TASK3.md](c:/Users/HP/Downloads/TASK3.md) 中 `A3-01`、`A3-02`、`A3-03`  
> 对应代码实现：[ai/](ai/README.md)、[types/trip.ts](types/trip.ts)

---

## 1. A3-01：外部核价、截图回填与双维度状态机（供 B3-02 / B3-03 / B3-04a / B3-04b / C3-02 ~ C3-04 复用）

代码实现：[ai/schemas/transport-evidence.ts](ai/schemas/transport-evidence.ts)、[ai/rules/transport-evidence.ts](ai/rules/transport-evidence.ts)、[ai/prompts/transport-evidence-extract.ts](ai/prompts/transport-evidence-extract.ts)。

### 1.1 `DataConfidence` 与 `HardConstraintStatus` 对齐规则

- **`DataConfidence`**（在 [types/trip.ts](types/trip.ts) 与 [ai/schemas/common.ts](ai/schemas/common.ts) 保持完全一致）：
  - 保留已有枚举：`live | cached | estimated | mock`
  - Task 3 新增枚举：
    - `user_confirmed_screenshot`：页面徽章固定展示 **“使用者上传并确认”**，**严禁**标注为 `live`；
    - `baidu_reference`：页面徽章固定展示 **“百度参考票价”**，**严禁**标注为实时库存或可预订价格。
- **`HardConstraintStatus`**（直接复用现有 [types/trip.ts](types/trip.ts) 与 [ai/schemas/common.ts](ai/schemas/common.ts)）：
  - `passed | needs_confirmation | failed`。

### 1.2 `UserTransportEvidence` 最低字段与隐私分级

完整 Zod Schema 见 `UserTransportEvidenceSchema`：
- 核心范围与归属字段：`direction`（`outbound | return | transfer`）、`scope`（`shared | branch | personal`）、`applicableMemberIds`（`personal` 仅允许 1 位成员，不允许重复）、`category`（`rail | flight`）、`channel`（`12306 | airline | other`）。
- 时刻与不确定项字段：`departAt`、`arriveAt`（均必须为带时区偏移的 ISO-8601 字符串，且 `arriveAt > departAt`）、`dateInferred`、`uncertainFields`（跨日 `+1`、缺年份、低置信度金额强制写入，确认修正前拦截直接 `confirm`）。
- 价格可见性分层（`priceVisibility`）：
  - `public_reference`：公共查询截图的公开票面参考价，同行程成员均可见；
  - `private_personal`：个人分支/私人截图价格，**严格仅上传者本人可见**（连创建人也不可见，见 `sanitizeTransportEvidenceForViewer`）。
- 来源与可信度：`source: "user_screenshot"`、`dataConfidence: "unconfirmed_screenshot" | "user_confirmed_screenshot"`。

### 1.3 双维度状态机（严禁混用“已选择”与“已购票”）

1. **规划选择态（`selectionStatus`）**：
   - `pending_extraction` → `extraction_failed`（前端保留原图供重试，或 `cancelled`） / `pending_confirmation`
   - `pending_confirmation` → `confirmed`（上传者本人逐项确认并修正；可确认多张候选）
   - `confirmed` → `member_selected`（上传者选定并推荐其中一张；切换推荐时同方向同范围原 `member_selected` 自动退回 `confirmed`）
   - `confirmed | member_selected` → `organizer_selected`（仅创建人可通过 `organizer-select` 挂载去程/返程/分批分支到待发布草稿；同方向重叠成员未入选候选自动转为 `not_selected`）
   - 发布前任意草稿状态可由上传者取消 → `cancelled`。
   - **铁律**：`pending_extraction`、`extraction_failed`、`pending_confirmation` 状态下的 `dataConfidence` 强制为 `unconfirmed_screenshot`，**严禁**写入已确认交通或草稿。
2. **线下购票态（`bookingStatus`，完全正交）**：
   - `unbooked ↔ self_booked`，仅受影响成员本人可切换（`updateTransportBookingStatus`），创建人不可代改；
   - `member_selected` / `organizer_selected` 仅表示规划选中，**不代表已经购票**。

### 1.4 截图隐私、零工具安全隔离与旧接口处置

- **零持久存原图**：后端默认仅内存校验并转发给视觉模型后立即释放；前端默认勾选“提取完成后删除原图”（`SCREENSHOT_UPLOAD_POLICY.defaultDeleteOriginalAfterExtract = true`），提取成功按用户设置清理本地 `ObjectURL`，失败通过 `buildTransportScreenshotFailureRecovery` 保留前端原图以便重试/取消（`persistedOnServer: false`）。
- **零工具权限与 XSS/注入隔离**：
  - `assertZeroToolVisionRequest` 与 `buildTransportScreenshotExtractMessages`（`tools: undefined`）强制提取请求不挂载任何 Tool / Function Calling；
  - `normalizeTransportScreenshotExtraction` 对所有文本执行 `detectTransportInjectionOrXss` + `TransportScreenshotRawExtractSchema` 白名单校验，剥离 `<script>`/HTML 标签，拦截伪造 `live` 宣称，未确认结果严格隔离在 `pending_confirmation`。
- **旧 `POST /api/trips/{tripId}/transport/search` 处置**（`LEGACY_TRANSPORT_SEARCH_POLICY`）：
  - 下线或仅降级为 AI 方向/预算估算参考（仅允许 `estimated | mock`），**禁止**用于实时余票查询或官方核价。
- **发布后同步参考 `CostItem`**：
  - 统一由创建人通过现有 `PlanVersion` 发布流（`publishTask3DraftAtomically`）一次性原子发布新版本，按需生成 `source: "user_confirmed_screenshot"`、`provenance.isRealTimeInventory: false` 的参考费用条目。

### 1.5 外部查询白名单与百度景点/额度规则

- **外部查询白名单**（`EXTERNAL_QUERY_WHITELIST` / `validateExternalQueryLink`）：
  - 仅放行 12306（`kyfw.12306.cn` / `www.12306.cn`）、主流航司官网与百度地图景点入口，必须为 `https://`、新标签页 `target="_blank"` + `rel="noopener noreferrer"`；
  - 显式拦截酒店官方查询/预订入口（`kind === "hotel"` → `EXTERNAL_LINK_NOT_WHITELISTED`）与 Open Redirect 参数。
- **百度参考票价与额度保护**（`BAIDU_QUOTA_DEFAULTS`、`formatBaiduAttractionReferencePrice`、`evaluateBaiduQuotaDegradation`）：
  - 缺失、`null` 或 `0` 票价严禁展示“免费”或 `¥0`，固定输出：`暂无参考票价，请以官方购票渠道为准`；
  - 有票价时展示 `参考票价：¥...`、`来源：百度地点信息`、`更新时间：...`、`说明：不是实时门票价格，门票由使用者自行购买`，标记为 `baidu_reference`；
  - 共享账号级每日总额度默认 `80` 次（`Asia/Shanghai` 自然日，持久化到 SQLite），路线缓存 `900s`、名称地址 `7` 天、电话/开放时间/票价 `24` 小时；额度耗尽停止远端请求，允许命中已过期缓存作只读降级（标注 `缓存已过期，仅供参考`），不阻塞核心行程编辑与发布。

---

## 2. A3-02：四项最小硬约束、解除闭环与隐私分层（供 B3-05 / C3-01 / C3-05 复用）

代码实现：[ai/schemas/minimal-hard-constraints.ts](ai/schemas/minimal-hard-constraints.ts)、[ai/rules/minimal-hard-constraints.ts](ai/rules/minimal-hard-constraints.ts)。

### 2.1 四类最小硬约束与创建提示

- 输入提示语（`MINIMAL_HARD_CONSTRAINT_PLACEHOLDER`）：
  `例如：往返时间安排、住宿环境要求、交通方式选择、景点类型选择`
- 四类允许类别及判定机制：

| 类别（`category`） | 中文名称 | 自动判定能力 | 判定结果规则 |
|---|---|---|---|
| `round_trip_schedule` | 往返时间安排 | 可自动计算 | 仅校验成员实际参与的共同/分支片段起降时间及到家缓冲，满足→`passed`，冲突→`failed`，缺少时间规则或交通段→`needs_confirmation` |
| `transport_mode` | 交通方式选择 | 可自动计算 | 校验成员实际参与交通段的 `category`（`rail`/`flight`），满足→`passed`，冲突→`failed` |
| `accommodation_environment` | 住宿环境要求 | 不可完全自动判定 | 至少为 `needs_confirmation`（绝不静默标为 `passed`） |
| `attraction_type` | 景点类型选择 | 不可完全自动判定 | 至少为 `needs_confirmation`（绝不静默标为 `passed`） |

- **预算边界**：个人/团队预算超支不并入四类最小硬约束发布拦截，继续沿用现有 `CostLedger` 与 `BudgetStatus`（`within | at_risk | over | not_shared`）作为非阻塞提醒（`budgetWarnings`）。

### 2.2 解除权限、防死锁与草稿失效重算

- **本人确认铁律**（`confirmMinimalHardConstraintCheck`）：
  - AI 尝试确认 → 拦截返回 `AI_CONFIRMATION_FORBIDDEN`（AI 仅可提供解释 `aiExplanation`）；
  - 创建人或其他成员代确认 → 拦截返回 `FORBIDDEN`；
  - `needs_confirmation`：须由提出该约束的成员本人提交 `decision: "accept"` 解锁为 `passed`；
  - `failed`：须调整方案或由受影响成员本人显式提交妥协确认（`waiverAccepted: true`）才可解除。
- **草稿快照绑定与失效重算**：
  - `computeDraftSnapshotHash` 对当前挂载交通、草稿版本与住宿/景点摘要生成 SHA-256 摘要；
  - 确认记录复用 `ConflictConfirmation` 模型并绑定 `draftSnapshotHash`，一旦挂载交通或草稿发生任何变更，旧确认自动标记为 `invalidated_by_draft_change` 并重算为待确认/失败。
- **发布闸门文案**（`PUBLISH_STATUS_COPY`）：
  - 可发布：`可以发布`
  - 阻止发布：`不能发布：存在未解决硬约束`（`UNRESOLVED_HARD_CONSTRAINT`）。

### 2.3 隐私分层矩阵（`buildHardConstraintVisibilityView`）

| 字段 | 成员本人 | 创建人（`summary_to_organizer`） | 创建人（`status_only`） | 其他普通成员 |
|---|---|---|---|---|
| 条件摘要（`summary`） | 完整可见 | 完整可见 | 脱敏为 `成员已设置仅告知冲突状态` | 同创建人脱敏规则 |
| 私人原因备注（`privateReason`） | 完整可见 | 隐藏（`null`） | 隐藏（`null`） | 隐藏（`null`） |
| 确认按钮（`canConfirmSelf`） | 待确认/失败时为 `true` | `false` | `false` | `false` |
