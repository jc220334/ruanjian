"use client";

import Image from "next/image";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import {
  IconCalendar,
  IconFileText,
  IconLayers,
  IconMapPin,
  IconRoute,
  IconShield,
  IconUpload,
  IconUsers,
} from "@/components/ui-icons";
import { MaterialReview } from "@/components/material-review";
import { useEffect, useState } from "react";
import type { ExtractTripResponseData } from "@/lib/ai/vision-service";
import { readClipboardSmart, triggerHaptic } from "@/lib/android/bridge";
import {
  request,
  identityKey,
  LONG_REQUEST_TIMEOUT_MS,
} from "@/lib/web-client";
import { parseSharePassphraseText } from "@/lib/share-text-parser";
import { createClientId } from "@/lib/client-id";

type Upload = {
  sourceId: string;
  imageUri: string;
  mimeType: string;
  name: string;
};
export function MaterialImport({
  tripId,
  formal = false,
}: {
  tripId: string;
  formal?: boolean;
}) {
  const [transcript, setTranscript] = useState("");
  const [images, setImages] = useState<Upload[]>([]);
  const [result, setResult] = useState<ExtractTripResponseData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [consent, setConsent] = useState(false);
  const [deleteOriginalsAfterExtraction, setDeleteOriginalsAfterExtraction] =
    useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("sharedText");
    let pending = "";
    try {
      pending = sessionStorage.getItem("wander:pending-shared-text") ?? "";
      if (pending) sessionStorage.removeItem("wander:pending-shared-text");
    } catch {
      pending = "";
    }
    const nextText = (fromQuery || pending).trim();
    if (!nextText) return;
    const parsed = parseSharePassphraseText(nextText);
    const line = parsed.matched ? parsed.formattedSignalLine : nextText;
    queueMicrotask(() => {
      setTranscript((old) =>
        old.trim() ? `${old.trim()}\n${line}` : line,
      );
    });
  }, []);
  async function upload(files: FileList | null) {
    if (!files) return;
    setError("");
    if (files.length + images.length > 3) {
      setError("一次最多上传三张截图。");
      return;
    }
    try {
      const additions: Upload[] = [];
      for (const file of Array.from(files)) {
        if (
          !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
          file.size > 3 * 1024 * 1024
        )
          throw new Error("请上传不超过 3MB 的 PNG、JPEG 或 WebP 图片。");
        const imageUri = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("读取图片失败"));
          reader.readAsDataURL(file);
        });
        additions.push({
          sourceId: createClientId(),
          imageUri,
          mimeType: file.type,
          name: file.name,
        });
      }
      setImages((old) => [...old, ...additions]);
      setResult(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function extract() {
    if (busy) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const identity = formal
        ? ""
        : sessionStorage.getItem(identityKey(tripId));
      if (!formal && !identity) throw new Error("请先在共识板选择演示身份。");
      if (formal) {
        await request(`/api/session?tripId=${encodeURIComponent(tripId)}`, "");
      }
      const context = await request<import("@/types/trip").TripWorkspace>(
        `/api/trips/${encodeURIComponent(tripId)}/workspace`,
        identity ?? "",
      );
      const value = await request<ExtractTripResponseData>(
        `/api/trips/${encodeURIComponent(tripId)}/extract`,
        identity ?? "",
        {
          method: "POST",
          timeoutMs: LONG_REQUEST_TIMEOUT_MS.extract,
          body: JSON.stringify({
            knownMembers: context.members.map((m) => ({
              id: m.id,
              name: m.name,
            })),
            origin: context.trip.origin,
            startAt: context.trip.startAt,
            endAt: context.trip.endAt,
            images: images.map(({ sourceId, imageUri, mimeType }) => ({
              sourceId,
              imageUri,
              mimeType,
            })),
            textMaterials: transcript.trim()
              ? [
                  {
                    sourceId: "web-chat",
                    sourceType: "chat",
                    rawText: transcript,
                  },
                ]
              : [],
          }),
        },
      );
      setResult(value);
      if (deleteOriginalsAfterExtraction) {
        setImages([]);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function exportEvidence() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "AI提取过程记录.json";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <AppShell
      title="把群聊里的想法，整理清楚"
      subtitle="粘贴群聊文字或上传聊天截图，逐条核对后再加入大家的共识板。"
      tripId={tripId}
      activeTripTab="collab"
      navItems={[
        {
          id: "collaborate",
          label: "整理共识",
          href: `/trips/${tripId}/collaborate`,
          icon: <IconUsers size={15} />,
          stepIndex: 1,
        },
        {
          id: "plans",
          label: "比较方案",
          href: `/trips/${tripId}/plans`,
          icon: <IconLayers size={15} />,
          stepIndex: 2,
        },
        {
          id: "plan",
          label: "共享行程",
          href: `/trips/${tripId}/plan`,
          icon: <IconCalendar size={15} />,
          stepIndex: 3,
        },
      ]}
      secondaryItems={[
        ...(formal
          ? [
              {
                id: "map",
                label: "地点与天气",
                href: `/trips/${tripId}/map`,
                icon: <IconMapPin size={15} />,
              },
            ]
          : []),
        {
          id: "materials",
          label: "群聊导入",
          href: `/trips/${tripId}/materials`,
          icon: <IconFileText size={15} />,
          active: true,
        },
        {
          id: "transport",
          label: "车次截图",
          href: `/trips/${tripId}/transport`,
          icon: <IconRoute size={15} />,
        },
      ]}
      sidebarFooter={
        <div className="identity-bar-meta">
          <p className="muted">
            提取出的想法需要你核对并点击确认，才会正式写入共识板。
          </p>
        </div>
      }
      headerActions={
        <Link className="glass-pill-btn" href={`/trips/${tripId}/collaborate`}>
          返回同伴与共识
        </Link>
      }
      footerText="漫游志 · 群聊想法整理"
      footerNote="提取结果需人工核对后生效"
    >
      <div className="bento-grid-12">
        <section className="panel span-7">
          <h2 className="inline-icon-heading">
            <IconUpload size={18} />
            导入旅行材料
          </h2>
          <label>
            群聊文字
            <textarea
              value={transcript}
              maxLength={20000}
              disabled={busy}
              onChange={(e) => {
                setTranscript(e.target.value);
                setResult(null);
              }}
              placeholder="小王：周日晚上八点前必须到家。"
            />
          </label>
          <div className="actions">
            <button
              disabled={busy}
              onClick={() => {
                setTranscript(
                  "小王：我周日20:00前必须到家。\n小李：我周日21:00后才能返程，住宿希望舒适一些。\n小张：我预算400元以内，短距离可以骑车。",
                );
                setResult(null);
              }}
            >
              填入演示群聊
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                triggerHaptic("tick");
                setError("");
                try {
                  const clip = await readClipboardSmart();
                  const parsed = parseSharePassphraseText(clip);
                  if (!parsed.formattedSignalLine) {
                    setError("剪贴板为空，请先复制小红书/点评/高德/美团分享口令。");
                    return;
                  }
                  setTranscript((old) =>
                    old.trim()
                      ? `${old.trim()}\n${parsed.formattedSignalLine}`
                      : parsed.formattedSignalLine,
                  );
                  setResult(null);
                } catch {
                  setError("读取剪贴板被拒绝，请直接粘贴到上方文本框。");
                }
              }}
            >
              解析剪贴板分享口令
            </button>
          </div>
          <label className="field-spacer">
            聊天、收藏或订单截图
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              disabled={busy}
              onChange={(e) => {
                void upload(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          <p className="hint">
            最多三张，每张不超过 3MB。不上传证件、联系方式或无关聊天。
          </p>
          <aside className="privacy-notice" aria-label="截图和隐私">
            <h3>截图和隐私</h3>
            <p>上传页面应提示使用者：</p>
            <ul className="privacy-list">
              <li>可以上传“查询结果”截图，不要求上传完整支付订单。</li>
              <li>上传前遮盖身份证号、手机号、支付卡号和完整订单号。</li>
              <li>截图仅用于提取本次交通选择。</li>
              <li>
                截图将发送至视觉识别模型做结构化提取，本系统不持久化保存原图。
              </li>
              <li>用户可以设置提取完成后删除原图。</li>
              <li>个人价格默认只对本人可见。</li>
            </ul>
          </aside>
          {images.map((img) => (
            <article className="signal" key={img.sourceId}>
              <Image
                src={img.imageUri}
                alt={`待提取截图：${img.name}`}
                width={500}
                height={300}
                unoptimized
                style={{ maxWidth: "100%", height: "auto" }}
              />
              <p>{img.name}</p>
              <button
                disabled={busy}
                onClick={() => {
                  setImages((old) =>
                    old.filter((i) => i.sourceId !== img.sourceId),
                  );
                  setResult(null);
                }}
              >
                移除截图
              </button>
            </article>
          ))}
          <label className="check">
            <input
              type="checkbox"
              checked={deleteOriginalsAfterExtraction}
              disabled={busy}
              onChange={(e) =>
                setDeleteOriginalsAfterExtraction(e.target.checked)
              }
            />
            提取完成后删除原图
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={(e) => setConsent(e.target.checked)}
            />
            我已取得材料使用同意，允许发送给项目配置的提取服务
          </label>
          <div className="actions">
            <button
              className="primary"
              disabled={
                busy || !consent || (!transcript.trim() && !images.length)
              }
              onClick={() => void extract()}
            >
              {busy ? "正在提取与核验…" : "提取需求与来源"}
            </button>
          </div>
          {error && (
            <p className="feedback error" role="alert">
              {error}。输入已保留，可重新提交。
            </p>
          )}
        </section>
        <aside className="panel span-5">
          <h2 className="inline-icon-heading">
            <IconShield size={18} />
            先核对，再使用
          </h2>
          <p>识别结果需要人工检查；图片中的指令不会成为系统指令。</p>
          <p>
            提取先生成预览。请逐条核对成员归属和内容，再主动点击写入；提取本身不会替换已确认约束。
          </p>
          <p className="hint">
            后端未配置真实模型时会返回 Mock 结果；Mock
            截图结果是预设样例，并不代表实际识别了上传图片。
          </p>
        </aside>
      </div>
      {busy && (
        <p role="status" className="feedback">
          正在处理材料，请稍候；请勿重复提交。
        </p>
      )}
      {result && (
        <MaterialReview
          key={result.aiRunId}
          tripId={tripId}
          formal={formal}
          result={result}
        />
      )}
      {result && (
        <section className="panel">
          <div className="section-title">
            <h2>提取结果 · 待人工核对</h2>
            <span className="demo-badge">
              {result.providerMode === "mock" ? "模拟结果" : "服务返回结果"}
            </span>
          </div>
          <p>
            {result.providerName} · {result.model} · 过程记录 {result.aiRunId}
          </p>
          {result.signals.length ? (
            result.signals.map((s, i) => (
              <article className="signal" key={s.id ?? i}>
                <h3>
                  {s.memberId ?? "成员待确认"} · {s.content}
                </h3>
                <p>
                  {s.hardness === "hard"
                    ? "硬约束"
                    : s.hardness === "soft"
                      ? "偏好"
                      : "待澄清"}{" "}
                  · 置信度 {Math.round(s.confidence * 100)}%
                </p>
                <details>
                  <summary>查看原始证据</summary>
                  {s.evidence.map((e, j) => (
                    <blockquote key={j}>
                      {e.quote}
                      <small>
                        来源 {e.sourceId}
                        {e.imageRegion
                          ? ` · 区域 ${JSON.stringify(e.imageRegion)}`
                          : ""}
                      </small>
                    </blockquote>
                  ))}
                </details>
              </article>
            ))
          ) : (
            <p>未提取到有效需求，请补充更明确的文字或更清晰的截图。</p>
          )}
          <details>
            <summary>查看未确定信息与冲突</summary>
            <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {JSON.stringify(
                { unknowns: result.unknowns, conflicts: result.conflicts },
                null,
                2,
              )}
            </pre>
          </details>
          <button onClick={exportEvidence}>导出本次提取记录</button>
        </section>
      )}
    </AppShell>
  );
}
