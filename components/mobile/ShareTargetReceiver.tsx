"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  IconArrowRight,
  IconClipboard,
  IconCompass,
  IconShield,
  IconSparkles,
  IconUsers,
} from "@/components/ui-icons";
import { readClipboardSmart, triggerHaptic } from "@/lib/android/bridge";
import { parseSharePassphraseText, type SharePlatform } from "@/lib/share-text-parser";
import { parseDesensitizedTicketSms } from "@/lib/transport-sms-parser";
import { request } from "@/lib/web-client";
import type { MyTripListItem, MyTripListResponse } from "@/types/trip";

const PLATFORM_LABELS: Record<SharePlatform, string> = {
  xiaohongshu: "小红书",
  dianping: "大众点评",
  gaode: "高德地图",
  meituan: "美团",
  douyin: "抖音",
  generic: "外部分享",
};

export function ShareTargetReceiver({
  initialTitle = "",
  initialText = "",
  initialUrl = "",
}: {
  initialTitle?: string;
  initialText?: string;
  initialUrl?: string;
}) {
  const seed = [initialTitle, initialText, initialUrl]
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n");

  const [rawText, setRawText] = useState(seed);
  const [trips, setTrips] = useState<MyTripListItem[]>([]);
  const [selectedTripId, setSelectedTripId] = useState("demo-five-person");
  const [clipHint, setClipHint] = useState("");

  useEffect(() => {
    let active = true;
    void request<MyTripListResponse>("/api/trips", "")
      .then((res) => {
        if (!active) return;
        if (!res.isDemo && Array.isArray(res.trips) && res.trips.length > 0) {
          setTrips(res.trips);
          setSelectedTripId(res.trips[0].tripId);
        }
      })
      .catch(() => {
        // Fallback to demo trip silently
      });
    return () => {
      active = false;
    };
  }, []);

  const smsResult = useMemo(() => {
    if (!rawText.trim()) return null;
    const parsed = parseDesensitizedTicketSms(rawText);
    return parsed.ok ? parsed : null;
  }, [rawText]);

  const shareResult = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseSharePassphraseText(rawText);
  }, [rawText]);

  async function handleReadClipboard() {
    triggerHaptic("tick");
    setClipHint("");
    const clip = await readClipboardSmart();
    if (!clip.trim()) {
      setClipHint("未读取到剪贴板内容，请先复制分享口令或 12306/航司出票短信，或直接粘贴到输入框。");
      return;
    }
    setRawText(clip.trim());
    setClipHint("已读取剪贴板并自动完成本地隐私脱敏解析。");
    triggerHaptic("success");
  }

  const tripOptions = [
    ...trips.map((t) => ({ id: t.tripId, label: t.title })),
    { id: "demo-five-person", label: "五人青岛周末两日行（示例行程）" },
  ];

  const encodedTripId = encodeURIComponent(selectedTripId);
  const transportHref = `/trips/${encodedTripId}/transport?prefillSms=${encodeURIComponent(
    smsResult?.sanitizedSms ?? rawText.trim(),
  )}`;
  const materialsHref = `/trips/${encodedTripId}/materials?sharedText=${encodeURIComponent(
    shareResult?.formattedSignalLine || rawText.trim(),
  )}`;
  const createHref = shareResult?.cityHint
    ? `/trips/new?destination=${encodeURIComponent(shareResult.cityHint)}`
    : "/trips/new";

  return (
    <div className="mobile-page-stack">
      <section className="panel">
        <div className="section-title">
          <h2 className="inline-icon-heading">
            <IconClipboard size={18} />
            系统分享 / 剪贴板速贴导入
          </h2>
          <span className="pill">本地优先脱敏</span>
        </div>
        <p className="hint">
          支持从 Android「分享」面板直达，或一键读取手机剪贴板。自动区分 12306/航司出票短信与小红书、大众点评、高德、美团、抖音分享口令，先脱敏再写入行程。
        </p>

        <label className="field-spacer">
          分享文本 / 出票短信 / 地点口令
          <textarea
            value={rawText}
            rows={4}
            placeholder="例如：铁路12306通知，G1061次 北京南站08:15开 青岛站12:30到 检票口A3 二等座 05车06A号；或小红书/大众点评分享口令…"
            onChange={(e) => setRawText(e.target.value)}
          />
        </label>

        <div className="actions">
          <button
            type="button"
            className="primary"
            onClick={() => void handleReadClipboard()}
          >
            <IconClipboard size={15} />
            一键读取手机剪贴板
          </button>
          {rawText && (
            <button
              type="button"
              onClick={() => {
                setRawText("");
                setClipHint("");
              }}
            >
              清空
            </button>
          )}
        </div>

        {clipHint && (
          <p className="hint" role="status" style={{ marginTop: "0.5rem" }}>
            {clipHint}
          </p>
        )}
      </section>

      {smsResult && (
        <section className="panel" aria-label="脱敏出票凭证解析结果">
          <div className="section-title">
            <h2 className="inline-icon-heading">
              <IconShield size={18} />
              已识别：脱敏出票凭证
            </h2>
            <span className="pill">
              {smsResult.fields.category === "rail" ? "铁路 12306" : "民航航班"} · 已脱敏 {smsResult.piiRedactionCount} 项敏感信息
            </span>
          </div>

          <div className="mobile-parsed-card">
            <div className="mobile-parsed-head">
              <strong className="tabular-nums">{smsResult.fields.serviceNumber}</strong>
              {smsResult.fields.seatClass && (
                <span className="card-mini-tag">{smsResult.fields.seatClass}</span>
              )}
              {smsResult.fields.transferInfo && (
                <span className="card-mini-tag">{smsResult.fields.transferInfo}</span>
              )}
            </div>
            <p className="mobile-parsed-route tabular-nums">
              {smsResult.fields.originName} → {smsResult.fields.destinationName}
            </p>
            <p className="hint tabular-nums">
              出发：{smsResult.fields.departAt.slice(0, 16).replace("T", " ")} · 到达：{smsResult.fields.arriveAt.slice(0, 16).replace("T", " ")}
            </p>
            {smsResult.missingPriceNeedsBackfill && (
              <p className="hint">
                提示：标准出票短信未包含票价，跳转后可 1 秒补填实付金额。
              </p>
            )}
          </div>

          <label className="field-spacer">
            选择目标同行计划
            <select
              value={selectedTripId}
              onChange={(e) => setSelectedTripId(e.target.value)}
            >
              {tripOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="actions">
            <Link
              href={transportHref}
              className="button primary"
              onClick={() => {
                triggerHaptic("impact");
                try {
                  sessionStorage.setItem(
                    "wander:pending-ticket-sms",
                    smsResult.sanitizedSms,
                  );
                } catch {
                  // ignore storage errors
                }
              }}
            >
              导入交通证据链
              <IconArrowRight size={14} />
            </Link>
          </div>
        </section>
      )}

      {!smsResult && shareResult && shareResult.sanitizedText && (
        <section className="panel" aria-label="跨应用灵感解析结果">
          <div className="section-title">
            <h2 className="inline-icon-heading">
              <IconSparkles size={18} />
              {shareResult.matched ? "已识别：跨应用旅行灵感" : "已脱敏：旅行文本素材"}
            </h2>
            {shareResult.platform && (
              <span className="pill">
                来源：{PLATFORM_LABELS[shareResult.platform]}
              </span>
            )}
          </div>

          <div className="mobile-parsed-card">
            {shareResult.cityHint && (
              <p className="mobile-parsed-route">
                识别城市：<strong>{shareResult.cityHint}</strong>
              </p>
            )}
            {shareResult.placeHints.length > 0 && (
              <div className="detail-tags-row" style={{ marginBottom: "0.5rem" }}>
                {shareResult.placeHints.map((place) => (
                  <span key={place} className="card-mini-tag">
                    {place}
                  </span>
                ))}
              </div>
            )}
            <p className="hint">{shareResult.formattedSignalLine}</p>
          </div>

          <label className="field-spacer">
            导入已有同行计划
            <select
              value={selectedTripId}
              onChange={(e) => setSelectedTripId(e.target.value)}
            >
              {tripOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="actions">
            <Link
              href={createHref}
              className="button primary"
              onClick={() => {
                triggerHaptic("impact");
                try {
                  sessionStorage.setItem(
                    "wander:pending-shared-text",
                    shareResult.formattedSignalLine,
                  );
                } catch {
                  // ignore storage errors
                }
              }}
            >
              <IconCompass size={15} />
              以此目的地新建旅行
            </Link>
            <Link
              href={materialsHref}
              className="button"
              onClick={() => {
                triggerHaptic("tick");
                try {
                  sessionStorage.setItem(
                    "wander:pending-shared-text",
                    shareResult.formattedSignalLine,
                  );
                } catch {
                  // ignore storage errors
                }
              }}
            >
              <IconUsers size={15} />
              导入已有同行计划
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
