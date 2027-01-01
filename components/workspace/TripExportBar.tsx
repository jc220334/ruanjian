"use client";

import { useState } from "react";
import {
  IconCalendar,
  IconCopy,
  IconDownload,
  IconFileText,
  IconShare,
  IconVolume,
} from "@/components/ui-icons";
import {
  exportCalendarIcsNativeOrWeb,
  shareNativeOrCopy,
  speakLowSensitivityBriefing,
  stopLowSensitivityBriefing,
  triggerHaptic,
} from "@/lib/android/bridge";
import {
  generateLowSensitivityVoiceBriefing,
  generateTripIcs,
  generateWechatBroadcastText,
  renderTripPosterSvg,
} from "@/lib/trip-export";
import { copyText } from "@/lib/web-client";
import type {
  CostLedgerResponse,
  FinalTripPlan,
  TripTaskItem,
  TripWorkspaceV04,
} from "@/types/trip";

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function TripExportBar({
  final,
  workspace,
  viewerMemberId,
  tasks,
  ledger,
  weatherSummary,
}: {
  final: FinalTripPlan;
  workspace: TripWorkspaceV04 | null;
  viewerMemberId: string;
  tasks?: TripTaskItem[];
  ledger?: CostLedgerResponse | null;
  weatherSummary?: string | null;
}) {
  const [notice, setNotice] = useState("");
  const [posterBusy, setPosterBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  function handleExportIcs(personalOnly: boolean) {
    triggerHaptic("tick");
    const ics = generateTripIcs({
      final,
      workspace,
      personalOnly,
      viewerMemberId,
    });
    const suffix = personalOnly ? "mine" : "team";
    const filename = `${final.title.replace(/[^\w\u4e00-\u9fa5-]+/g, "-")}-${suffix}-v${final.version}.ics`;
    const mode = exportCalendarIcsNativeOrWeb(filename, ics);
    setNotice(
      mode === "native"
        ? "已唤起系统日历导入（含 ColorOS / OPPO Watch / Car+ 联动提醒）。"
        : personalOnly
          ? "已导出「我的行程」.ics 日历（含个人分支与出发前 30 分钟提醒）。"
          : "已导出「全员行程」.ics 日历，可直接导入手机或电脑日历。",
    );
  }

  async function handleSystemShare() {
    triggerHaptic("impact");
    const text = generateWechatBroadcastText({
      final,
      workspace,
      tasks,
      ledger,
      weatherSummary,
    });
    const shareUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}/share/${encodeURIComponent(final.tripId)}`
        : "";
    const result = await shareNativeOrCopy({
      title: final.title,
      text,
      url: shareUrl,
    });
    if (result === "native" || result === "web-share") {
      setNotice("已唤起系统分享面板，可一键转发给同行伙伴。");
    } else if (result === "clipboard") {
      setNotice("当前环境不支持系统分享，已为你复制到剪贴板。");
    } else {
      setNotice("当前浏览器不支持自动分享，请手动保存或导出海报。");
    }
  }

  async function handleCopyBroadcast() {
    const text = generateWechatBroadcastText({
      final,
      workspace,
      tasks,
      ledger,
      weatherSummary,
    });
    const ok = await copyText(text);
    setNotice(
      ok
        ? "微信群行前播报已复制，可直接粘贴发送！"
        : "当前浏览器不支持自动复制，请手动保存或导出海报。",
    );
  }

  async function handleDownloadPoster() {
    setPosterBusy(true);
    setNotice("");
    try {
      const svgText = renderTripPosterSvg({
        final,
        workspace,
        weatherSummary,
      });
      const baseName = `${final.title.replace(/[^\w\u4e00-\u9fa5-]+/g, "-")}-v${final.version}`;
      const svgBlob = new Blob([svgText], {
        type: "image/svg+xml;charset=utf-8",
      });
      const svgUrl = URL.createObjectURL(svgBlob);
      try {
        const img = new Image();
        const loaded = await new Promise<boolean>((resolve) => {
          img.onload = () => resolve(true);
          img.onerror = () => resolve(false);
          img.src = svgUrl;
        });
        if (loaded && img.naturalWidth > 0) {
          const canvas = document.createElement("canvas");
          const scale = 2;
          canvas.width = img.naturalWidth * scale;
          canvas.height = img.naturalHeight * scale;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.scale(scale, scale);
            ctx.drawImage(img, 0, 0);
            const pngBlob = await new Promise<Blob | null>((resolve) =>
              canvas.toBlob(resolve, "image/png"),
            );
            if (pngBlob) {
              triggerDownload(pngBlob, `${baseName}.png`);
              setNotice("长图行程单（PNG）已生成并开始下载。");
              return;
            }
          }
        }
        triggerDownload(svgBlob, `${baseName}.svg`);
        setNotice("已导出高清矢量行程单（SVG）。");
      } finally {
        URL.revokeObjectURL(svgUrl);
      }
    } finally {
      setPosterBusy(false);
    }
  }

  function handlePrintPdf() {
    window.print();
  }

  async function handleCopyWebCal() {
    setNotice("");
    try {
      const res = await fetch(
        `/api/trips/${encodeURIComponent(final.tripId)}/calendar-token`,
      );
      if (!res.ok) {
        setNotice("暂无法生成 WebCal 动态订阅链接，请先使用 .ics 文件导出。");
        return;
      }
      const payload = (await res.json()) as {
        data?: { mineWebcalUrl?: string; teamWebcalUrl?: string };
      };
      const url = payload.data?.mineWebcalUrl || payload.data?.teamWebcalUrl;
      if (!url) {
        setNotice("未获取到有效的订阅地址。");
        return;
      }
      const ok = await copyText(url);
      setNotice(
        ok
          ? "WebCal 动态订阅链接已复制，可在系统日历中「添加订阅日历」自动刷新！"
          : `订阅地址：${url}`,
      );
    } catch {
      setNotice("获取 WebCal 订阅链接失败，请稍后重试。");
    }
  }

  function handleVoiceBriefing() {
    triggerHaptic("tick");
    if (speaking) {
      stopLowSensitivityBriefing();
      setSpeaking(false);
      setNotice("已停止低敏语音播报。");
      return;
    }
    const text = generateLowSensitivityVoiceBriefing({
      final,
      workspace,
      weatherSummary,
    });
    const mode = speakLowSensitivityBriefing(text, `trip-${final.tripId}`);
    if (mode === "native" || mode === "web") {
      setSpeaking(true);
      setNotice(
        mode === "native"
          ? `正在通过 Android 原生语音引擎低敏播报（适配蓝牙耳机）：${text}`
          : `正在进行低敏语音播报（不含预算与私密信息）：${text}`,
      );
      return;
    }
    setNotice(`低敏播报内容（当前环境不支持朗读）：${text}`);
  }

  return (
    <section className="panel export-bar-panel no-print" aria-label="导出与行前播报">
      <div className="section-title">
        <h2 className="inline-icon-heading">
          <IconDownload size={18} />
          带出门：日历、微信播报与长图
        </h2>
      </div>
      <div className="actions export-bar-actions">
        <button type="button" onClick={() => handleExportIcs(false)}>
          <IconCalendar size={14} /> 导出全员日历 (.ics)
        </button>
        <button type="button" onClick={() => handleExportIcs(true)}>
          <IconCalendar size={14} /> 导出我的日历 (.ics)
        </button>
        <button type="button" onClick={() => void handleCopyWebCal()}>
          <IconCopy size={14} /> 复制 WebCal 订阅
        </button>
        <button type="button" onClick={handleVoiceBriefing}>
          <IconVolume size={14} /> {speaking ? "停止语音播报" : "低敏语音播报（耳机）"}
        </button>
        <button type="button" onClick={() => void handleSystemShare()}>
          <IconShare size={14} /> 系统分享
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => void handleCopyBroadcast()}
        >
          <IconCopy size={14} /> 复制微信群播报
        </button>
        <button
          type="button"
          disabled={posterBusy}
          onClick={() => void handleDownloadPoster()}
        >
          <IconDownload size={14} /> {posterBusy ? "生成中…" : "导出长图海报"}
        </button>
        <button type="button" onClick={handlePrintPdf}>
          <IconFileText size={14} /> 打印 / 存为 PDF
        </button>
      </div>
      {notice && (
        <p role="status" className="feedback" style={{ marginTop: "0.55rem" }}>
          {notice}
        </p>
      )}
    </section>
  );
}
