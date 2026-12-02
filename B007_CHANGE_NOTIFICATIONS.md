# B-007 旅行变更与通知服务

> 状态：第一版核心流程完成
>
> 模式：需要`TRIP_DATA_MODE=db`

## 1. 已实现

- 创建旅行中变更事件；
- 生成两个局部修复选项；
- 受影响成员分别确认；
- 只有发起人可以发布；
- 发布时生成新的方案版本；
- 未受影响行程保持稳定；
- 只向受影响成员生成通知；
- 通知已读状态；
- 版本冲突和确认状态校验；
- 复用A的局部变更和费用规则。

## 2. 数据模型

新增：

```text
ChangeEventRecord
ChangeConfirmation
Notification
```

`ChangeEventRecord`保存：

- 当前方案和版本；
- 事件类型与紧急程度；
- 受影响行程段、分支和成员；
- 变更方案；
- 确认和发布状态。

## 3. 接口

### 创建变更

```text
POST /api/trips/{tripId}/changes
```

```json
{
  "type": "weather_rain",
  "urgency": "within_2h",
  "title": "户外活动遇到降雨",
  "description": "原户外活动需要调整",
  "occurredAt": "2026-12-13T08:30:00+08:00",
  "impactedSegmentIds": [
    "segment-sunday"
  ],
  "impactedMemberIds": [
    "member-a",
    "member-b"
  ]
}
```

系统生成：

- 室内备选；
- 保留安排并顺延30分钟。

### 变更列表与详情

```text
GET /api/trips/{tripId}/changes
GET /api/trips/{tripId}/changes/{changeId}
```

### 受影响成员确认

```text
POST /api/trips/{tripId}/changes/{changeId}/confirm
```

```json
{
  "optionId": "change-option-indoor",
  "decision": "accept",
  "comment": "同意室内备选"
}
```

确认必须绑定具体`optionId`。只有所有受影响成员对同一选项接受后，变更才进入`confirmed`。

状态：

```text
pending
partially_confirmed
confirmed
declined
published
```

发布约束：

- 只有`confirmed`状态可以发布；
- 已发布事件再次发布返回`409 CHANGE_ALREADY_PUBLISHED`；
- 发布后不能再修改确认状态；
- `baseVersion`校验在数据库事务内执行；
- 旅行已处于`traveling`时，变更发布后保留`traveling`状态。

### 发起人发布新版本

```text
POST /api/trips/{tripId}/changes/{changeId}/publish
```

```json
{
  "optionId": "change-option-indoor",
  "baseVersion": 1,
  "userConfirmed": true
}
```

发布后：

- 生成新的`PlanVersion`；
- 旧版本标记为`superseded`；
- `Trip.currentVersion`递增；
- 所选局部调整写入新行程；
- 费用重新计算；
- 只向受影响成员发送发布通知。

### 通知

```text
GET /api/trips/{tripId}/notifications
POST /api/trips/{tripId}/notifications/{notificationId}/read
```

成员只能看到和标记自己的通知。

## 4. 权限

- 任何旅行成员可以查看变更；
- 只有事件受影响成员可以确认；
- 普通成员不能发布变更；
- 只有发起人可以发布；
- 所有受影响成员接受后才能发布；
- 任一成员拒绝时不能发布；
- 发布基准版本不一致时返回`409 VERSION_CONFLICT`。

## 5. 局部修复

第一版示例：

```text
事件：户外活动遇到降雨
选项1：改到附近室内活动点
选项2：保留安排并顺延30分钟
```

规则：

- 只修改事件列出的受影响行程段；
- `impactedSegmentIds`和`impactedBranchIds`必须真实存在于当前方案；
- `impactedMemberIds`必须属于当前旅行并去重；
- 受影响成员必须覆盖受影响行程段和分支的全部参与人；
- 已完成旅行不能创建变更；
- `occurredAt`必须包含合法时区偏移；
- 顺延等变更不得与受影响成员的返程分支时间重叠；
- 未受影响的共同行程保持不变；
- 新增费用只归属受影响成员；
- 发布产生的新增费用同时写入`PlanVersion`快照和费用账本；
- 个人预算超支时拒绝发布；
- 阻塞冲突或未确认状态拒绝发布。

## 6. 通知范围

创建变更时：

```text
change_proposed
```

只通知`impactedMemberIds`。

发布变更时：

```text
change_published
```

只通知同一组受影响成员。

其他成员不会收到无关通知。

## 7. 第一版限制

- 只在`TRIP_DATA_MODE=db`下提供；
- 变更选项由确定性Mock规则生成；
- 尚未接入实时天气、交通和订单取消；
- 未实现短信、邮件或WebSocket推送；
- C页面当前仍使用本地演练，后续可接这些接口。

## 8. 测试

已覆盖：

- 发布方案后创建变更；
- 受影响成员逐个确认；
- 未全部确认时禁止发布；
- 确认完成后发起人发布v2；
- 普通成员禁止发布；
- 通知只发给对应成员；
- 通知已读。

额外覆盖：

- 三人旅行中仅两人受影响时，第三人无通知且不能确认；
- 不存在行程段被拒绝；
- 重复成员和重复行程段被去重；
- 重复发布被拒绝；
- 发布后确认被拒绝；
- `traveling`状态在变更发布后保持。
