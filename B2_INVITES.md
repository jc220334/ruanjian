# B2-08 真实成员与邀请治理

## 邀请生命周期

- 新旅行创建时生成32字节随机邀请令牌；
- 默认有效期7天；
- 链接可重复使用；
- 只有发起人可以获取、轮换或撤销；
- 令牌只用于加入旅行，不作为成员身份。

## 接口

```text
GET    /api/trips/{tripId}/invitation
POST   /api/trips/{tripId}/invitation
DELETE /api/trips/{tripId}/invitation
GET    /api/trips/{tripId}/invitations/{shareToken}
POST   /api/trips/{tripId}/members
GET    /api/session?tripId={tripId}
DELETE /api/session
```

`GET`返回令牌状态和过期时间。`POST`轮换新令牌，`DELETE`撤销当前令牌。
过期或撤销的邀请在预览和加入时分别返回`INVITE_EXPIRED`或
`INVITE_REVOKED`。

## 身份与会话

- 使用HttpOnly Cookie保存不透明会话令牌；
- 数据库只保存令牌哈希；
- 刷新后恢复成员身份；
- 不同浏览器代表不同成员；
- 邀请链接不返回成员预算、旅行方案或私有材料；
- 普通成员只能修改本人信息。

## 数据库字段

`Trip`新增：

```text
shareTokenCreatedAt
shareTokenExpiresAt
shareTokenRevokedAt
```

历史没有过期时间的邀请按兼容规则视为长期有效，新创建的邀请使用7天有效期。
