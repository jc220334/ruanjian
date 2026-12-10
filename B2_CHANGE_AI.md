# B2-07 真实旅行变更与DeepSeek增强

## 流程

```text
真实天气/延误/取消事件
  → 确定性代码定位受影响行程段、分支和成员
  → DeepSeek生成LiveChangeProposal草稿
  → Schema与局部修复规则校验
  → 受影响成员分别确认
  → 发起人发布新版本
  → 定向通知
```

## API

```text
GET  /api/trips/{tripId}/changes
POST /api/trips/{tripId}/changes
GET  /api/trips/{tripId}/changes/{changeId}
POST /api/trips/{tripId}/changes/{changeId}/confirm
POST /api/trips/{tripId}/changes/{changeId}/publish
```

创建变更请求增加可选`source`：

```json
{
  "type": "weather_rain",
  "urgency": "within_2h",
  "title": "周日下午降雨",
  "description": "户外活动受影响",
  "occurredAt": "2026-12-10T10:00:00+08:00",
  "source": "estimated"
}
```

## DeepSeek

- `DEEPSEEK_PROVIDER_MODE=live`时调用DeepSeek生成替代方案；
- 输出必须通过`LiveChangeProposalSchema`和局部修复规则；
- 模型不能扩大影响范围、替成员确认或自动发布；
- DeepSeek不可用时使用确定性室内备选与顺延方案；
- 响应`generation.usedFallback`说明是否发生降级。

## 规则边界

- 只修改受影响行程段和分支；
- 原订单和原费用保留；
- 普通五座车最多4名乘客；
- 受影响成员确认后才能发布；
- 新版本递增，旧版本只读；
- 支付、退订、改签和派车只提示用户前往官方平台。
