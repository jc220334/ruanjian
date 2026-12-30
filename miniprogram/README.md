# 漫游志 · 微信小程序端

本目录为「周末共创旅行助手 / 漫游志」的原生微信小程序客户端，采用 **零构建方案**，可直接导入微信开发者工具运行。

## 快速预览（无需 AppID）

1. 在项目根目录启动 Next.js 后端服务：
   ```powershell
   pnpm dev
   ```
2. 打开 **微信开发者工具** → 选择「导入项目」：
   - 目录选择本仓库的 `miniprogram/` 目录；
   - AppID 保持 `touristappid`（测试号/游客模式）或替换为你的真实 AppID。
3. 在开发者工具右上角「详情 → 本地设置」中勾选 **「不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书」**。
4. 小程序默认连接 `http://127.0.0.1:3000`，也可以在小程序内 **「行程 → 环境设置」** 动态修改后端地址并一键自检连通性。

## 已适配页面（10 个）

| 页面路径 | 功能 |
| --- | --- |
| `pages/home/index` | 灵感首页、多维筛选、搜索、五人演示入口 |
| `pages/my-trips/index` | 我的多人行程、剪贴板邀请识别、本地画布草稿 |
| `pages/trip-create/index` | 新建共创行程、AI 推荐 3 个目的地、隐私预算 |
| `pages/editorial/index` | 空间画布、原生 `<map>`（GCJ-02）、AI 随手调路线、顺路优化、转多人共创 |
| `pages/trip-join/index` | 邀请加入（兼容转发卡片/小程序码 `scene`）与 12 位恢复码找回 |
| `pages/trip-collaborate/index` | 共识板、群聊/截图提取写回、15 秒快决、住宿锚点、轮询同步 |
| `pages/trip-plans/index` | 候选方案对比、AI 生成、四态投票、定稿预览并二次确认发布 |
| `pages/trip-plan/index` | 最终共享行程、离线快照缓存、任务分工、小票 OCR 与 AA 清分、群播报 |
| `pages/trip-live/index` | 行中局部变更（降雨应急等）、备选确认发布、通知中心 |
| `pages/settings/index` | 后端地址配置、`/api/health` 自检、宝石主题切换、清理缓存 |

## 正式上线前待补配置

- 替换 `miniprogram/project.config.json` 中的 `appid`；
- 在服务端 `.env` 填写 `WECHAT_MINIPROGRAM_APP_ID`、`WECHAT_MINIPROGRAM_APP_SECRET`、`WECHAT_AUTH_MODE=live`；
- 在微信小程序后台配置已备案 HTTPS 域名为 `request` 合法域名，并在小程序内改为该 HTTPS 地址；
- 本地开发如需修改默认后端地址，可在小程序内「行程 → 环境设置」动态配置，或直接编辑 `miniprogram/config.js` 中的 `DEFAULT_API_BASE_URL`。
