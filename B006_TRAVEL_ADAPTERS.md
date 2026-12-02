# B-006 交通与打车适配器

> 状态：第一版完成
>
> 分支：`feature/backend-core`
>
> 默认模式：Mock，无需地图或打车平台密钥

## 1. 已实现

- 统一交通Provider；
- 统一打车Provider；
- 高铁、航班和自驾Mock报价；
- 打车报价和车型容量过滤；
- 五人出行七座车、两辆车及公共交通比较；
- 打车订单草稿；
- 用户单次确认令牌；
- 官方深链接预留；
- B-004工具调用复用同一Provider；
- Mock价格可信度标识。

## 2. 交通Provider

```ts
interface TransportProvider {
  search(input: SearchTransportInput): Promise<{
    offers: TransportOffer[];
    sourceKind: "verified_live_api" | "mock_adapter";
  }>;
  quote(offerId: string): Promise<TransportOffer | null>;
}
```

当前实现：

```text
mockTransportProvider
```

提供：

- `rail`；
- `flight`；
- `drive`。

## 3. 打车Provider

```ts
interface RideProvider {
  quote(input: QuoteRideInput): Promise<RideProviderResult>;
  createOrderDraft(
    request: RideOrderDraftRequest
  ): Promise<RideOrder>;
  getOrder(orderId: string): Promise<RideOrder | null>;
  getBookingUrl(quoteId: string): string | null;
}
```

当前实现：

```text
mockRideProvider
```

## 4. 五人容量规则

普通五座车最多4名乘客。

五名乘客查询时：

- 普通五座车进入`excludedOptions`；
- 返回七座商务车；
- 返回两辆标准车辆组合；
- 返回公共交通组合；
- 不允许任何普通五座车分配超过4人。

普通五座车只有乘客数不大于4时才返回。

其他人数：

```text
7人：七座车被过滤，保留两辆车组合和公共交通
9人：七座车与两辆车组合都被过滤，只保留公共交通
```

两辆车组合返回：

- 两辆车的明确乘客分组；
- 每辆车核载人数；
- 每辆车预计费用；
- 总费用和每人费用。

## 5. API

### 交通查询

```text
POST /api/trips/{tripId}/transport/search
```

请求：

```json
{
  "origin": "北京",
  "destination": "青岛",
  "departDate": "2026-12-05",
  "returnDate": "2026-12-06",
  "passengers": 5,
  "mode": "all"
}
```

### 打车估价

```text
POST /api/trips/{tripId}/rides/quote
```

```json
{
  "origin": "酒店",
  "destination": "景点",
  "passengerCount": 5,
  "departAt": "2026-12-05T18:20:00+08:00"
}
```

响应同时返回：

- `quotes`；
- `excludedOptions`；
- `bookingLinks`；
- `sourceKind`；
- `isDemo`。

每个报价包含`quotedAt`、`quoteExpiresAt`和`quoteSource`。公共交通返回空深链接，并提供“调整集合地点或时间”的替代建议。

### 打车订单草稿

```text
POST /api/trips/{tripId}/rides/order-draft
```

```json
{
  "quoteId": "quote-id",
  "passengerIds": [
    "member-a",
    "member-b",
    "member-c",
    "member-d",
    "member-e"
  ]
}
```

响应：

- 状态为`draft`的订单；
- `optionDetails`中的分车列表和单人费用；
- `confirmationToken`；
- `dispatchPerformed=false`。

创建草稿不会向打车平台派车。

### 用户确认叫车

```text
POST /api/trips/{tripId}/rides/order-confirm
```

```json
{
  "draftId": "order-id",
  "userConfirmationToken": "signed-token",
  "confirmedPriceCents": 7200
}
```

确认令牌绑定：

- tripId；
- 成员ID；
- `confirm_ride_order`动作；
- 草稿ID；
- 确认价格；
- 5分钟有效期；
- 单次使用。

第一版即使确认成功：

```json
{
  "confirmationAccepted": true,
  "dispatchPerformed": false,
  "message": "演示模式已校验用户确认，但未向真实打车平台派车。"
}
```

确认成功后，Mock订单会写入：

```text
userConfirmedPriceCents
confirmedAt
status=matching
```

但仍明确返回`dispatchPerformed=false`，不会真实派车。

确认前会重新查询报价并校验：

- 报价仍然存在；
- 报价没有过期；
- 当前价格与用户确认价格一致。

### 查询打车订单草稿

```text
GET /api/trips/{tripId}/rides/orders/{orderId}
```

## 6. Mock模式

```env
RIDE_PROVIDER_MODE=mock
```

不需要平台密钥。

所有交通和打车结果必须显示为演示数据。

## 7. 正式平台接入

下一步需要：

- 官方地图Web服务API；
- 打车平台企业或开放接口；
- 正式车型和估价；
- 订单状态回调；
- 支付确认；
- 退订规则；
- 平台深链接或SDK。

在获得正式授权前，不调用平台私有接口，也不自动派车。

## 8. 测试

已覆盖：

- 高铁、航班和自驾Mock查询；
- 五乘客过滤普通五座车；
- 七座车、两辆车和公共交通比较；
- 四乘客允许普通五座车；
- 订单草稿不派车；
- 价格和成员绑定确认；
- 一次性令牌防重放；
- B-004工具复用统一Provider。
