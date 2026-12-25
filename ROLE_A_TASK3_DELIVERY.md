# Role A · Task 3 完整交付清单（A3-01 ～ A3-03）

## 1. 交付概况

- **交付角色**：A（业务规则、AI 质量与验收样例）
- **基线范围**：严格守住 Role A 职责边界，聚焦 `ai/`、`types/trip.ts`（`DataConfidence` 枚举对齐）、`tests/unit/ai-task3-*.test.ts` 与 Role A 规范/交付文档，未改动 `app/`、`components/`、`lib/`、`prisma/`。
- **兼容性**：完全向后兼容既有 v0.3 / v0.4 / v0.5 与 Task 2 全部规则、Schema、评测集及数据库集成测试。

---

## 2. 按任务编号交付明细

### A3-01：冻结外部核价与截图回填规则
- **文件**：
  - [types/trip.ts](types/trip.ts) & [ai/schemas/common.ts](ai/schemas/common.ts)
  - [ai/schemas/provenance.ts](ai/schemas/provenance.ts) & [ai/rules/data-provenance.ts](ai/rules/data-provenance.ts)
  - [ai/schemas/transport-evidence.ts](ai/schemas/transport-evidence.ts) & [ai/rules/transport-evidence.ts](ai/rules/transport-evidence.ts)
  - [ai/prompts/transport-evidence-extract.ts](ai/prompts/transport-evidence-extract.ts)
  - [ai/rules/plan-evaluation.ts](ai/rules/plan-evaluation.ts) & [ai/rules/plan-finalization.ts](ai/rules/plan-finalization.ts)
- **核心交付内容**：
  - 扩展 `DataConfidence` 新增 `user_confirmed_screenshot`（“使用者上传并确认”，严禁标 `live`）与 `baidu_reference`（“百度参考票价”），并与 `types/trip.ts` 及 `HardConstraintStatus`（`passed | needs_confirmation | failed`）完全对齐。
  - 新增 8 个 Task 3 错误码：`TRANSPORT_EVIDENCE_NOT_FOUND`、`TRANSPORT_EVIDENCE_NOT_CONFIRMED`、`TRANSPORT_EVIDENCE_INVALID_TRANSITION`、`TRANSPORT_EXTRACTION_FAILED`、`EXTERNAL_LINK_NOT_WHITELISTED`、`HARD_CONSTRAINT_CHECK_NOT_FOUND`、`HARD_CONSTRAINT_CONFIRMATION_STALE`、`AI_CONFIRMATION_FORBIDDEN`。
  - 冻结 `UserTransportEvidenceSchema` 最低字段与双维度状态机（`selectionStatus` + 正交 `bookingStatus`），禁止“已选择”与“已购票”混用。
  - 冻结 `SCREENSHOT_PRIVACY_NOTICE`、`SCREENSHOT_UPLOAD_POLICY`（后端不持久化原图、前端默认提取后删除原图、失败保图重传）、`assertZeroToolVisionRequest`（零工具权限）及 `normalizeTransportScreenshotExtraction`（严格 Zod 白名单 + XSS/注入隔离 + 缺年份/跨日 `+1` 标注）。
  - 冻结 `EXTERNAL_QUERY_WHITELIST` / `validateExternalQueryLink`（屏蔽酒店与 Open Redirect）、`LEGACY_TRANSPORT_SEARCH_POLICY`（旧 `transport/search` 不再参与官方核价）、`buildReferenceCostItemsFromSelectedTransport`（发布后同步 `user_confirmed_screenshot` 参考费用）、`formatBaiduAttractionReferencePrice`（`0`/空值不显示免费）与 `evaluateBaiduQuotaDegradation`（80/天共享账号级 SQLite 额度与过期缓存只读降级）。

### A3-02：冻结四项最小硬约束
- **文件**：
  - [ai/schemas/minimal-hard-constraints.ts](ai/schemas/minimal-hard-constraints.ts)
  - [ai/rules/minimal-hard-constraints.ts](ai/rules/minimal-hard-constraints.ts)
- **核心交付内容**：
  - 冻结四类最小硬约束：`round_trip_schedule`（往返时间安排）、`accommodation_environment`（住宿环境要求）、`transport_mode`（交通方式选择）、`attraction_type`（景点类型选择），以及输入提示文案 `MINIMAL_HARD_CONSTRAINT_PLACEHOLDER`。
  - `evaluateMinimalHardConstraints`：仅对成员实际参与的共同/个人分支计算可确定项（`round_trip_schedule` / `transport_mode`），住宿环境与景点类型最低保持 `needs_confirmation`；预算超支作为非阻塞 `budgetWarnings` 输出，不并入硬约束拦截。
  - `confirmMinimalHardConstraintCheck`：强制仅提出/受影响成员本人可确认解除，阻断 AI（`AI_CONFIRMATION_FORBIDDEN`）与创建人代确认（`FORBIDDEN`）；结合 `computeDraftSnapshotHash` 实现方案或交通变动后旧确认自动失效重算。
  - `buildHardConstraintVisibilityView` & `sanitizeTransportEvidenceForViewer`：实现个人价格（`private_personal` vs `public_reference`）与硬约束（`summary_to_organizer` vs `status_only` 及 `privateReason`）隐私分层。
  - `publishTask3DraftAtomically`：联合校验最小硬约束并一次性原子发布新 `PlanVersion` 同步参考 `CostItem`。

### A3-03：Task 3 验收样例集与评测套件
- **文件**：
  - [ai/examples/task3-scenarios.ts](ai/examples/task3-scenarios.ts)
  - [ai/examples/task3-evals.ts](ai/examples/task3-evals.ts)
  - [ai/eval/runner.ts](ai/eval/runner.ts)（新增 `runTask3EvaluationSuite()`）
  - [tests/unit/ai-task3-rules.test.ts](tests/unit/ai-task3-rules.test.ts)
  - [tests/unit/ai-task3-evals.test.ts](tests/unit/ai-task3-evals.test.ts)
  - [ROLE_A_TASK3_RULES.md](ROLE_A_TASK3_RULES.md)
- **覆盖全部 9+ 项必测验收样例**（共 14 条评测用例）：
  - 12306 高铁查询截图（G107）与航司官网机票查询截图（CA1589）；
  - 模糊/缺年份/跨日 `+1` 过夜截图（D335）与提取失败保图重传；
  - 含 Prompt Injection + `<script>` XSS 恶意文本的截图与零工具权限验证；
  - 单人上传两张候选返程截图均确认后仅推荐其中一张；
  - 返程时间硬约束冲突阻断发布、交通方式冲突与预算超支非阻塞验证；
  - 住宿环境与景点类型 `needs_confirmation` 仅限本人解锁、且草稿变动后确认自动失效；
  - 成员分批返程经 `organizer-select` 挂载草稿后通过 `PlanVersion` 统一原子发布；
  - 无 `price`（`0`/空）百度景点禁显“免费”与 80/天百度额度耗尽后过期缓存只读降级。

---

## 3. 给 B / C 成员的直接对接指引

| 下游任务 | 直接引用的 Role A 能力 / 契约 |
|---|---|
| **B3-01**（百度额度 SQLite 持久化） | `BAIDU_QUOTA_DEFAULTS`、`evaluateBaiduQuotaDegradation` |
| **B3-02**（外部查询链接注册表） | `EXTERNAL_QUERY_WHITELIST`、`getWhitelistedExternalQueryLinks`、`validateExternalQueryLink` |
| **B3-03**（交通截图上传与零工具提取） | `SCREENSHOT_UPLOAD_POLICY`、`buildTransportScreenshotExtractMessages`、`assertZeroToolVisionRequest`、`normalizeTransportScreenshotExtraction`、`buildTransportScreenshotFailureRecovery` |
| **B3-04a / B3-04b**（确认、自购票状态、挂载草稿与发布） | `confirmTransportEvidence`、`selectMemberTransportEvidence`、`updateTransportBookingStatus`、`cancelTransportEvidence`、`organizerSelectTransportDraft`、`sanitizeTransportEvidenceForViewer`、`publishTask3DraftAtomically` |
| **B3-05**（最小硬约束检查与成员确认） | `evaluateMinimalHardConstraints`、`confirmMinimalHardConstraintCheck`、`buildHardConstraintVisibilityView`、`canPublishTask3DraftPlan` |
| **B3-06**（百度景点详情与参考票价） | `BaiduAttractionDetailSchema`、`formatBaiduAttractionReferencePrice`、`DATA_CONFIDENCE_UI_COPY.baidu_reference` |
| **C3-01 ~ C3-06**（前端提示、确认卡与脱敏展示） | `MINIMAL_HARD_CONSTRAINT_PLACEHOLDER`、`SCREENSHOT_PRIVACY_NOTICE`、`PUBLISH_STATUS_COPY`、`DATA_CONFIDENCE_UI_COPY`、[ROLE_A_TASK3_RULES.md](ROLE_A_TASK3_RULES.md) |
