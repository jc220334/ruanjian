"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  IconCheck,
  IconCopy,
  IconUsers,
  IconX,
} from "@/components/ui-icons";
import { copyText } from "@/lib/web-client";
import type { TripPlan } from "@/types/editorial-trip";

type CreatedCollabResult = {
  tripId: string;
  isDemo: boolean;
  shareToken: string;
  invitePath: string;
  collaborateUrl: string;
  workbenchUrl: string;
  planUrl: string;
  recoveryCode?: string;
};

export function CollabInviteModal({
  trip,
  open,
  onClose,
}: {
  trip: TripPlan;
  open: boolean;
  onClose: () => void;
}) {
  const [origin, setOrigin] = useState("北京");
  const [organizerName, setOrganizerName] = useState("我");
  const [expectedMemberCount, setExpectedMemberCount] = useState(4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<CreatedCollabResult | null>(null);
  const [copiedMsg, setCopiedMsg] = useState("");

  if (!open) return null;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setCopiedMsg("");
    try {
      const res = await fetch("/api/trips/from-canvas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          title: trip.title,
          origin: origin.trim() || "北京",
          destination: trip.destination.name,
          startDate: trip.dateRange.start,
          endDate: trip.dateRange.end,
          organizerName: organizerName.trim() || "行程发起人",
          expectedMemberCount,
          estimatedBudgetYuan: trip.estimatedBudgetYuan,
          days: trip.days.map((d) => ({
            dayIndex: d.dayIndex,
            date: d.date,
            summary: d.summary,
            items: d.items.map((item) => ({
              id: item.id,
              name: item.name,
              category: item.category,
              startTime: item.startTime,
              durationMin: item.durationMin,
              address: item.address,
              estimatedCostYuan: item.estimatedCostYuan,
              tags: item.tags,
            })),
          })),
        }),
      });
      const payload = (await res.json()) as {
        data?: CreatedCollabResult;
        error?: { message?: string };
      };
      if (!res.ok || !payload.data) {
        throw new Error(payload.error?.message ?? "创建共创旅行失败");
      }
      setCreated(payload.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  async function copyInvite() {
    if (!created) return;
    const fullUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${created.invitePath}`
        : created.invitePath;
    const ok = await copyText(fullUrl);
    setCopiedMsg(
      ok
        ? "邀请链接已复制，发给微信好友即可一起编辑与 AA 记账！"
        : `请手动复制邀请链接：${fullUrl}`,
    );
  }

  return (
    <div
      className="collab-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="拉朋友共创旅行"
      onClick={onClose}
    >
      <div
        className="collab-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="collab-modal-head">
          <h3 className="inline-icon-heading">
            <IconUsers size={18} />
            拉朋友一起共创
          </h3>
          <button
            type="button"
            className="glass-icon-btn"
            onClick={onClose}
            aria-label="关闭弹窗"
          >
            <IconX size={16} />
          </button>
        </div>

        {!created ? (
          <form onSubmit={(e) => void handleSubmit(e)}>
            <p className="hint" style={{ padding: 0, marginBottom: "0.75rem" }}>
              将「{trip.title}」的全部 {trip.days.reduce((s, d) => s + d.items.length, 0)} 个地点转为真实协作旅行，生成可分享的邀请链接与分工账本。
            </p>
            <div className="form-grid">
              <label>
                出发城市
                <input
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value)}
                  required
                  maxLength={60}
                />
              </label>
              <label>
                我的昵称
                <input
                  value={organizerName}
                  onChange={(e) => setOrganizerName(e.target.value)}
                  required
                  maxLength={40}
                />
              </label>
              <label>
                预计人数
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={expectedMemberCount}
                  onChange={(e) =>
                    setExpectedMemberCount(
                      Math.max(1, Math.min(30, Number(e.target.value) || 1)),
                    )
                  }
                />
              </label>
            </div>
            {error && (
              <p role="alert" className="feedback error">
                {error}
              </p>
            )}
            <div className="actions" style={{ marginTop: "0.9rem" }}>
              <button type="submit" className="primary" disabled={busy}>
                {busy ? "正在生成共创空间…" : "生成共创旅行与邀请链接"}
              </button>
              <button type="button" onClick={onClose}>
                取消
              </button>
            </div>
          </form>
        ) : (
          <div className="collab-modal-success">
            <p className="feedback">
              <IconCheck size={15} /> 共创空间已创建！全部画布地点已同步写入行程。
            </p>
            <div className="collab-invite-row">
              <code>{created.invitePath}</code>
              <button
                type="button"
                className="primary"
                onClick={() => void copyInvite()}
              >
                <IconCopy size={14} /> 复制邀请链接
              </button>
            </div>
            {created.recoveryCode && (
              <p className="hint" style={{ padding: 0 }}>
                身份恢复码（换设备可找回发起人身份）：<strong>{created.recoveryCode}</strong>
              </p>
            )}
            {copiedMsg && (
              <p role="status" className="hint" style={{ padding: 0 }}>
                {copiedMsg}
              </p>
            )}
            <div className="actions" style={{ marginTop: "0.85rem" }}>
              <Link className="button primary" href={created.collaborateUrl}>
                进入多人协作板 →
              </Link>
              <Link className="button" href={created.planUrl}>
                查看最终行程与账本
              </Link>
              <Link className="button" href={created.workbenchUrl}>
                继续编辑共创画布
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
