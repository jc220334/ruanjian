"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTheme } from "@/components/theme-provider";
import {
  IconArrowRight,
  IconCheck,
  IconClipboard,
  IconDownload,
  IconRefresh,
  IconSmartphone,
  IconVolume,
} from "@/components/ui-icons";
import {
  detectAndroidEnvironment,
  openNativeServerSettings,
  speakLowSensitivityBriefing,
  stopLowSensitivityBriefing,
  triggerHaptic,
  type AndroidEnvironmentInfo,
} from "@/lib/android/bridge";
import {
  listAllCachedTripSnapshots,
  type OfflineTripSnapshot,
} from "@/lib/offline/trip-snapshot-db";
import { ACCENT_KEYS, ACCENT_PALETTES } from "@/lib/theme-accents";
import { dateTime } from "@/lib/web-client";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface AndroidConfigData {
  packageName: string;
  appName: string;
  versionName: string;
  deepLinkScheme: string;
  shareTargetPath: string;
  databaseMode: boolean;
  serverTime: string;
}

export function AndroidAppCenter() {
  const { theme, setTheme, accent, setAccent } = useTheme();
  const [env, setEnv] = useState<AndroidEnvironmentInfo | null>(null);
  const [online, setOnline] = useState(true);
  const [config, setConfig] = useState<AndroidConfigData | null>(null);
  const [configStatus, setConfigStatus] = useState<"idle" | "checking" | "ok" | "fail">("idle");
  const [snapshots, setSnapshots] = useState<OfflineTripSnapshot[]>([]);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [feedback, setFeedback] = useState("");
  const [speaking, setSpeaking] = useState(false);

  const checkBackend = async () => {
    setConfigStatus("checking");
    try {
      const res = await fetch("/api/android/config", { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const payload = (await res.json()) as { data?: AndroidConfigData };
      if (payload.data) {
        setConfig(payload.data);
        setConfigStatus("ok");
        return;
      }
      setConfigStatus("fail");
    } catch {
      setConfigStatus("fail");
    }
  };

  useEffect(() => {
    queueMicrotask(() => {
      setEnv(detectAndroidEnvironment());
      setOnline(navigator.onLine);
      void checkBackend();
      void listAllCachedTripSnapshots().then(setSnapshots);
    });

    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
    };
  }, []);

  const containerLabel = env?.isAndroidBridge
    ? "Android 原生壳层 WebView"
    : env?.isStandalonePwa
      ? "已安装独立桌面应用 (PWA)"
      : env?.isAndroidOs
        ? "Android 移动浏览器"
        : "桌面 / 标准浏览器";

  async function handleInstallPwa() {
    triggerHaptic("impact");
    if (!installPrompt) {
      setFeedback(
        "请在 Android Chrome 或 ColorOS 浏览器右上角菜单中选择「添加到主屏幕 / 安装应用」。",
      );
      return;
    }
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    setFeedback(
      choice.outcome === "accepted"
        ? "已添加到主屏幕，后续可离线快速打开行程。"
        : "已取消安装，你随时可以再次点击添加。",
    );
    setInstallPrompt(null);
  }

  function handleTestTts() {
    triggerHaptic("tick");
    if (speaking) {
      stopLowSensitivityBriefing();
      setSpeaking(false);
      setFeedback("已停止语音播报测试。");
      return;
    }
    const mode = speakLowSensitivityBriefing(
      "漫游志提醒您：低敏语音播报已就绪，仅播报公开行程节点与集合时间，不含个人预算与私密信息。",
      "android-center-test",
    );
    if (mode === "native" || mode === "web") {
      setSpeaking(true);
      setFeedback(
        mode === "native"
          ? "正在通过 Android 原生 TTS 引擎播报（适配蓝牙耳机）。"
          : "正在通过浏览器语音引擎播报。",
      );
      return;
    }
    setFeedback("当前环境不支持语音朗读，可在 Android APP 中体验原生 TTS 播报。");
  }

  return (
    <div className="mobile-page-stack">
      <section className="panel" aria-label="Android 运行环境与设备状态">
        <div className="section-title">
          <h2 className="inline-icon-heading">
            <IconSmartphone size={18} />
            运行环境与端侧能力
          </h2>
          <span className="pill">{online ? "在线" : "离线缓存中"}</span>
        </div>

        <dl className="detail-info-list mobile-kv-list">
          <div>
            <dt>当前容器</dt>
            <dd>{containerLabel}</dd>
          </div>
          <div>
            <dt>系统生态</dt>
            <dd>
              {env?.isColorOs
                ? "OPPO / ColorOS（支持系统日历、流体云与穿戴提醒）"
                : env?.isAndroidOs
                  ? "Android 生态（支持 Material 3、预测性返回与系统分享）"
                  : "Web 跨端预览"}
            </dd>
          </div>
          <div>
            <dt>包名 / 协议</dt>
            <dd className="tabular-nums">
              {env?.appInfo?.packageName ?? config?.packageName ?? "com.wanderjournal.app"} ·{" "}
              {config?.deepLinkScheme ?? "wanderjournal"}://
            </dd>
          </div>
          <div>
            <dt>后端连通</dt>
            <dd>
              {configStatus === "ok"
                ? `已连接（${config?.databaseMode ? "数据库模式" : "演示模式"}）`
                : configStatus === "checking"
                  ? "正在检测…"
                  : "连接失败或离线"}
            </dd>
          </div>
        </dl>

        <div className="actions">
          <button
            type="button"
            onClick={() => {
              triggerHaptic("tick");
              void checkBackend();
            }}
          >
            <IconRefresh size={14} />
            检测后端连通性
          </button>
          {env?.isAndroidBridge && (
            <button
              type="button"
              className="primary"
              onClick={() => {
                triggerHaptic("impact");
                openNativeServerSettings();
              }}
            >
              修改服务端地址
            </button>
          )}
        </div>
      </section>

      <section className="panel" aria-label="跨应用与外设快捷工具">
        <div className="section-title">
          <h2>跨应用与外设快捷工具</h2>
        </div>

        <div className="actions mobile-tool-actions">
          <Link
            href="/share-target"
            className="button primary"
            onClick={() => triggerHaptic("tick")}
          >
            <IconClipboard size={15} />
            口令 / 出票短信速贴
          </Link>
          <button type="button" onClick={() => void handleInstallPwa()}>
            <IconDownload size={15} />
            添加到主屏幕
          </button>
          <button type="button" onClick={handleTestTts}>
            <IconVolume size={15} />
            {speaking ? "停止耳机播报" : "测试低敏耳机播报"}
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic("success");
              setFeedback("已触发触感反馈（Android 原生 Vibrator / Web Vibration）。");
            }}
          >
            <IconCheck size={15} />
            测试触感反馈
          </button>
        </div>

        {feedback && (
          <p className="feedback" role="status" style={{ marginTop: "0.75rem" }}>
            {feedback}
          </p>
        )}
      </section>

      <section className="panel" aria-label="离线行程保险箱">
        <div className="section-title">
          <h2>离线行程快照（IndexedDB）</h2>
          <span className="pill tabular-nums">{snapshots.length} 个已缓存</span>
        </div>
        {snapshots.length === 0 ? (
          <p className="hint">
            打开任意已发布的共创行程页后，系统会自动将最新版本快照缓存到手机本地，供高铁隧道或海岛弱网时随时查看。
          </p>
        ) : (
          <ul className="task-board-list">
            {snapshots.map((snap) => (
              <li key={snap.tripId} className="task-board-item">
                <div className="task-item-body">
                  <span className="task-item-title">{snap.final.title}</span>
                  <small className="task-item-meta tabular-nums">
                    v{snap.final.version} · 缓存于 {dateTime(snap.savedAt)}
                  </small>
                </div>
                <Link
                  href={`/trips/${encodeURIComponent(snap.tripId)}/plan`}
                  className="mini-action-btn button"
                  onClick={() => triggerHaptic("tick")}
                >
                  打开
                  <IconArrowRight size={12} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel" aria-label="外观与状态栏配色">
        <div className="section-title">
          <h2>外观与系统栏配色</h2>
        </div>
        <div className="actions" style={{ marginTop: 0 }}>
          <button
            type="button"
            className={theme === "light" ? "primary" : ""}
            onClick={() => {
              triggerHaptic("tick");
              setTheme("light");
            }}
          >
            浅色日间模式
          </button>
          <button
            type="button"
            className={theme === "dark" ? "primary" : ""}
            onClick={() => {
              triggerHaptic("tick");
              setTheme("dark");
            }}
          >
            深色夜间模式
          </button>
        </div>

        <div className="accent-swatch-bar" style={{ marginTop: "0.85rem" }}>
          {ACCENT_KEYS.map((key) => {
            const item = ACCENT_PALETTES[key];
            return (
              <button
                key={key}
                type="button"
                className={accent === key ? "accent-chip active" : "accent-chip"}
                onClick={() => {
                  triggerHaptic("tick");
                  setAccent(key);
                }}
              >
                <span
                  className="accent-dot"
                  style={{ background: item.hex }}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
