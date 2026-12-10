# C v0.4 接入交付

> Task 2 最新接入、已修复接口缺口与现有限制见 [C_TASK2_HANDOFF.md](C_TASK2_HANDOFF.md)。本文保留为 v0.4 阶段记录。

前端根据服务端 TRIP_DATA_MODE 选择页面：mock 沿用原演示；db 使用正式成员空间。未改变团队默认模式，未改动后端服务与共享类型。

## 接入范围

- 创建后接收HttpOnly Cookie，不读取或保存成员令牌；仅在sessionStorage保留发起人的邀请链接。
- 邀请预览、昵称加入、重复加入恢复，未加入前不请求成员私有数据。
- workspace、plans、final依赖服务端Cookie，不传演示成员请求头。
- 退出调用DELETE /api/session，清空身份、缓存和未提交操作。
- 只能操作本人信号，发起人也不提供修改他人信号的入口。
- 展示sharedState版本、发布者、发布时间、更新时间、待确认成员和阻塞冲突。
- 发布开始时捕获baseVersion，409保留输入，不自动重提。加载最新状态后必须重新确认。
- 版本历史只展示实际元信息，不伪造旧快照、差异或回滚。
- 401、403、404、邀请失效、无候选方案等状态明确提示。
- 正式材料导入先核对session，再发送材料；不混入演示身份。
- 首页和新建页采用动态渲染，避免构建时mock模式被固化到db运行环境。

## 联调启动

```powershell
pnpm db:generate
pnpm db:push
$env:TRIP_DATA_MODE='db'
pnpm exec next dev --webpack
```

生产构建使用 pnpm exec next build --webpack，运行时设置 TRIP_DATA_MODE=db。HTTPS Cookie配置沿用B部署说明。

## 尚待衔接

1. B生成接口返回预览但尚未保存到Plan.payloadJson与finalPayloadJson。新建旅行候选列表可能为空。前端不制造替代数据。发布UI验收使用明确命名的数据库测试夹具，不能宣称生成到保存再发布的业务链路已经打通。
2. 创建接口仅返回一次shareToken，没有重新获取邀请接口。当前同一标签页可重复复制，换设备或丢失浏览器数据需使用原邀请。建议B补发起人专用邀请读取接口。
3. 历史查询只有版本、方案ID、发布人和时间，没有历史快照或差异，页面只展示记录。
4. 本次仅接会话与发布版本；B-007真实变更与通知编辑链路尚待后续接入，原Mock雨天演练不冒充正式变更。

## 验证

静态检查、全量测试与Webpack生产构建。浏览器检查真实Cookie、刷新恢复、独立成员加入、重复加入、baseVersion冲突、显式刷新后发布新版本、版本历史、退出、无效邀请及手机布局。发布采用数据库测试夹具，不冒充真实生成链路。
