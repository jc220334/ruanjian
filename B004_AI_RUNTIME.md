# B-004 AI工具调用运行时

> 状态：B-004核心链路已实现
>
> 分支：`feature/backend-core`
>
> 默认模式：Mock，无需API密钥

## 1. 已实现流程

```text
读取当前旅行共享状态
  → 构造脱敏上下文
  → 注册只读/草稿工具
  → DeepSeek返回tool_calls或Mock工具序列
  → B校验工具名和参数
  → 执行Mock交通、住宿、天气和打车工具
  → 将结果交回模型
  → 生成三套DraftPlan
  → Zod Schema校验
  → 保存AiRun记录
  → 返回方案和工具观察
```

## 2. 新增接口

```text
POST /api/trips/{tripId}/ai/plans/generate
```

默认可使用演示旅行：

```text
POST /api/trips/demo-five-person/ai/plans/generate
```

响应包含：

- `plans`：safe、experience、budget三套方案；
- `toolObservations`：工具调用与结果；
- `warnings`：Mock或降级提示；
- `aiRun`：工具调用、校验和可信度记录；
- `execution`：provider、模型、尝试次数、耗时和是否降级。

## 3. 工具注册

模型可调用：

```text
search_transport
quote_transport
search_hotels
get_weather
check_attraction
create_booking_draft
quote_ride
create_ride_order_draft
```

模型不可调用：

```text
confirm_ride_order
cancel_ride_order
confirm_booking_payment
cancel_booking
refund_order
share_sensitive_profile
broadcast_member_notification
```

这些操作只能由用户在前端明确确认后触发。

## 4. 安全与限制

- DeepSeek密钥只读取服务端环境变量；
- 工具名使用白名单；
- 工具参数使用A的Zod Schema校验；
- 模型最多3轮、8次工具调用；
- 普通五座车不得分配超过4名乘客；
- 不允许模型创建支付或真实叫车；
- 最终方案必须通过A的`DraftPlan` Schema；
- Live失败时降级为Mock，并在响应中标记；
- 不把API密钥、Cookie或完整个人材料发给模型。

## 5. Mock模式

默认配置：

```env
DEEPSEEK_PROVIDER_MODE=mock
DEEPSEEK_MODEL=deepseek-chat
```

不需要API密钥。Mock工具会返回：

- 模拟高铁报价；
- 模拟住宿；
- 可能下雨的天气；
- 五人七座车估价；
- 三套演示方案。

所有价格标记为`mock`。

## 6. Live模式

真实DeepSeek联调需要：

```env
DEEPSEEK_PROVIDER_MODE=live
DEEPSEEK_PROVIDER_NAME=deepseek-openai-compat
DEEPSEEK_API_BASE_URL=https://api.deepseek.com/v1
DEEPSEEK_API_KEY=请配置服务端密钥
DEEPSEEK_MODEL=deepseek-chat
```

提供密钥前：

- Mock链路可以完整运行；
- Live工具循环使用单元测试中的模拟HTTP响应验证；
- 尚不能确认真实账号的模型能力、额度和返回格式。

密钥不能提交到Git，也不能传递给前端。

## 7. AI运行记录

新增Prisma对象：

```text
AiRunRecord
```

记录：

- tripId；
- stage；
- provider模式；
- model；
- promptVersion；
- 工具调用和拦截；
- Schema校验结果；
- 是否降级；
- 耗时。

数据库不可用时，AI主流程仍可返回结果，但运行记录可能只存在响应中。

## 8. 测试覆盖

- Mock模式生成三套Schema合法方案；
- Mock工具观察进入结果；
- Live模式下模型调用天气工具后继续生成；
- 模型调用人工确认专属工具被拒绝；
- Live不可用时降级到Mock；
- 方案生成HTTP接口返回成功；
- 全项目Lint、类型、测试和构建通过。
