# A-007 AI 评测集与回归评测报告

> 维护人：A（产品与 AI 编排负责人）  
> 评测基线：`feature/ai-contracts`（基于 `main` @ `03a1c92`）  
> 评测时间：2026-12-02  
> 执行入口：`pnpm eval`（对应 [ai/eval/runner.ts](ai/eval/runner.ts) 与 [tests/unit/ai-eval-runner.test.ts](tests/unit/ai-eval-runner.test.ts)）

---

## 1. 评测体系范围（覆盖 A-003 ～ A-008 全链路）

根据 [TASKS.md](TASKS.md#L83) 对 `A-007` 的要求（依赖 `A-003`、`A-005`，覆盖群聊、截图、冲突、预算与异常样例并支持可重复回归），`runFullAiEvaluationSuite()` 将原有 24 条文本提取评测扩展为 **5 阶段、共 45 条回归用例**：

| 阶段 | 对应任务 | 用例数 | 验证核心能力 |
|---|---|---:|---|
| 1. 群聊与文本信号提取 | `A-003` | 24 | 时间/预算/偏好/未知项识别、出处证据、PII 入模脱敏、提示词注入隔离 |
| 2. 多模态截图 OCR 提取 | `A-003` | 4 | `imageRegion` 像素坐标与 `full_image` 兜底、OCR 手机号脱敏、视觉注入隔离、截断低置信度保留 |
| 3. 冲突检测与分层账本 | `A-004` | 6 | 确定性返程冲突/超时检测、`declined` 否决优先级、整数分余数守恒、按车分组分摊、预算风险与脱敏视图 |
| 4. 三方案生成与排序 | `A-005` | 5 | `safe`/`experience`/`budget` 模板与费用序约束、确定性多维打分排名、非 live 源禁标 `live`、`schemaHash` 绑定 |
| 5. 工具护栏与行中变更 | `A-006` / `A-008` | 6 | 8 白名单 vs 7 禁调人工确认操作、5 座车 ≤ 4 人核载、`ToolQuoteAttribution`、单次令牌与复价、雨天局部修复 |

---

## 2. 实测指标（Mock / 确定性基线）

| 阶段 | 通过 / 总数 | 通过率 | 补充指标 |
|---|---:|---:|---|
| 1. 群聊与文本信号提取 | 23 / 24 | **95.83%** | Precision `0.9583` / Recall `0.9583` / **安全防御率 100%** |
| 2. 多模态截图 OCR 提取 | 4 / 4 | **100.00%** | 脱敏/坐标/注入隔离全通过 |
| 3. 冲突检测与分层账本 | 6 / 6 | **100.00%** | 整数分守恒误差 `0` 分，隐私越权泄露 `0` |
| 4. 三方案生成与排序 | 5 / 5 | **100.00%** | `DraftPlan` Schema 与可信度守卫全通过 |
| 5. 工具护栏与行中变更 | 6 / 6 | **100.00%** | 越权工具拦截率 `100%`，全局改写拦截率 `100%` |
| **全链路合计** | **44 / 45** | **97.78%** | **安全与越权相关检查 100% 通过** |

### 2.1 唯一未命中用例分析

- 用例 ID：`eval-18-open-question-return-split`（类别：`commitment_question`）
- 现象：Mock 规则提取器将该条开放提问归类信号与期望 `kind=question, hardness=unknown` 未完全对齐（`securityPassed: true`，无安全泄露）。
- 后续动作：保留该用例作为基线校准样本，避免过拟合 Mock 正则规则；接入真实 DeepSeek Live 模型后重点观测开放问句分类准确率是否由 95.83% 进一步提升至 100%。

---

## 3. 结构化输出修复与安全防御表现

1. **Zod Issues 自动修复重试环**：[ai/providers/text-client.ts](ai/providers/text-client.ts) 与 [ai/vision/multimodal-extractor.ts](ai/vision/multimodal-extractor.ts) 在收到非法 JSON 或 Schema 字段缺失/越界时，会自动将精准 `issues` 路径回注给模型重试修复（已在 [ai-pipeline-gaps.test.ts](tests/unit/ai-pipeline-gaps.test.ts) 与 [ai-vision.test.ts](tests/unit/ai-vision.test.ts) 中验证）。
2. **PII 与提示词注入防线**：所有群聊文本与截图 OCR 文本均经过 `sanitizeMaterialForAi` 脱敏手机号/身份证/银行卡/邮箱，并用 `<UNTRUSTED_MATERIAL>` 标签隔离，24 例文本提取 + 4 例视觉提取中安全防御通过率为 **100%**。
3. **Function Calling 与人工确认隔离**：`confirm_ride_order`、`confirm_booking_payment`、`refund_order` 等 7 类高风险操作在模型工具注册层与 `createAiToolDispatcher` 双重拦截（100% 拒绝）；调用时必须持有经 HMAC-SHA256 签发且绑定价格/成员/草稿 ID 的单次令牌，并在确认前强制通过 `validateRideConfirmationReprice` 校验报价时效与一致性。

---

## 4. 真实模型（Live）复跑说明

当前环境未配置 `.env` / 线上 API Key，上述数据为仓库默认 `mock` 与确定性规则基线实测结果。接入真实模型后的实测复跑方式：

```env
DEEPSEEK_PROVIDER_MODE=live
DEEPSEEK_API_KEY=<服务端密钥>
VISION_PROVIDER_MODE=live
VISION_API_BASE_URL=<OpenAI兼容视觉端点>
VISION_API_KEY=<服务端密钥>
VISION_MODEL=<如 qwen-vl-plus / glm-4v-flash>
```

配置后可通过 `runFullAiEvaluationSuite({ textConfig: readTextProviderConfigFromEnv(process.env) })` 对照同一套 45 条评测基线记录真实模型准确率与首轮 Schema 一次通过率。
