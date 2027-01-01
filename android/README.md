# 漫游志 · Android 移动端 APP（`com.wanderjournal.app`）

本目录为「周末共创旅行助手 · 漫游志」的原生 Android Kotlin 壳层与生态集成工程（Gradle Kotlin DSL，Material 3 DayNight，`minSdk = 26`，`targetSdk = 35`）。

## 核心能力

- **Edge-to-Edge 沉浸式布局与系统栏同步**：注入 `--android-inset-top` / `--android-inset-bottom` / `--android-inset-ime`，与 Web 端 Material 3 底部导航栏及深浅主题无缝联动。
- **预测性返回手势（Predictive Back）**：通过 `wander:android-back` 事件优先收起弹窗、详情抽屉与半屏底栏，再执行页面后退。
- **系统分享接收器（`ShareReceiverActivity`）**：注册 `ACTION_SEND`（`text/plain`、`image/*`），支持从小红书、大众点评、高德、美团、抖音或 12306/航司短信一键分享直达 `/share-target` 进行本地脱敏解析。
- **原生 JS Bridge（`window.WanderAndroid`）**：
  - 触感反馈（`haptic`）
  - 系统分享面板（`shareText`）与剪贴板读取（`readClipboardText`）
  - Android 原生中文 TTS 低敏语音播报（`speakTts` / `stopTts`，适配蓝牙耳机）
  - `.ics` 日历直导系统/ColorOS 日历（`importCalendarIcs`）
  - 原生地图导航拉起（百度地图 / Geo URI，`openMapNavigation`）
  - 桌面卡片与后台提醒同步（`syncActiveTrip`）
- **桌面速览卡小组件（`TripActionCardWidgetProvider`）**：消费 `/api/trips/{tripId}/action-card`，在手机桌面展示下一站倒计时与集合点。
- **行中版本变更后台提醒（`TripLiveAlertWorker`）**：基于 `WorkManager` 周期轮询版本变更，触发高优先级通知（可镜像至 ColorOS 锁屏与 OPPO Watch）。
- **相机拍照与相册选择（`WebChromeClient`）**：支持小票 OCR 与聊天截图直接拍照上传。

## 快速构建与联调

1. 在仓库根目录启动 Next.js 服务：
   ```powershell
   pnpm dev
   ```
2. 运行结构与桥接契约自检（无需 Android SDK）：
   ```powershell
   pnpm android:doctor
   pnpm android:verify
   ```
3. 使用 **Android Studio** 打开 `android/` 目录（需安装 **JDK 17** 与 **Android SDK API 35**）：
   - **模拟器默认连接**：`http://10.0.2.2:3000`
   - **真机局域网联调**：在 APP 内打开「端侧中心 (`/mobile`) → 修改服务端地址」或在断网提示页点击「修改服务端地址」，填写 `http://<你的电脑局域网IP>:3000`。
   - 或在配置好 Gradle/JDK 后执行 `pnpm android:build:debug` 构建 Debug APK。

## 生产发布配置

- 在服务端 `.env` 中配置 `ANDROID_PACKAGE_NAME=com.wanderjournal.app` 与 `ANDROID_APP_SHA256_CERT_FINGERPRINTS`（逗号分隔的发布签名 SHA-256 指纹），`/.well-known/assetlinks.json` 将自动输出 Android App Links 验证文件。
- 将 `BuildConfig.DEFAULT_SERVER_URL` 修改为已备案的生产 HTTPS 域名并关闭 `network_security_config.xml` 的明文调试配置。
