# B3 交通截图证据与外部核价

## 范围

软件不查询实时余票、不购票、不支付、不退订。使用者从 12306、航空公司
或景点官方渠道查询后，可以上传截图，由视觉模型提取交通选择并写入待确认
草稿。

## 页面

```text
/trips/{tripId}/transport
```

页面支持：

- 白名单官方查询链接；
- 去程、返程、中转；
- 共同、分批分支、个人；
- 公开票面参考价或仅本人价格；
- 截图上传、提取、本人确认、推荐；
- “未购票 / 已自行购票”独立状态；
- 创建人将成员推荐交通挂载到待发布方案。

12306 操作说明：

```text
余票列表只显示车次和余票，不显示票价
→ 点击目标车次“预订”
→ 进入席别选择页查看席别与票价
→ 截图该席别/票价页面并上传
```

## 接口

```text
GET   /api/trips/{tripId}/external-links
GET   /api/trips/{tripId}/transport-evidence
POST  /api/trips/{tripId}/transport-evidence/extract
POST  /api/trips/{tripId}/transport-evidence/{evidenceId}/confirm
POST  /api/trips/{tripId}/transport-evidence/{evidenceId}/select
PATCH /api/trips/{tripId}/transport-evidence/{evidenceId}/booking-status
POST  /api/trips/{tripId}/transport-evidence/organizer-select
```

`organizer-select` 仅把交通挂载到待发布方案，不直接发布。最终发布仍使用
现有：

```text
POST /api/trips/{tripId}/plans/{planId}/select
```

## 状态

规划选择态：

```text
pending_confirmation
  → confirmed
  → member_selected
  → organizer_selected
```

线下购票态：

```text
unbooked ↔ self_booked
```

两者相互独立。“已选择”不代表已购票。

## 安全与隐私

- 截图请求不携带任何 Tool / Function Calling；
- 模型输出必须通过严格 Zod Schema；
- 原图不写入 SQLite、不落盘、不写日志；
- 页面提供默认勾选的“提取完成后删除原图”；
- `private_personal` 价格只返回给上传者；
- `public_reference` 公开票面参考价可对同行程成员展示；
- 只有上传者可以确认、推荐和更新自购票状态；
- 只有创建人可以把成员推荐交通挂载到待发布方案。
