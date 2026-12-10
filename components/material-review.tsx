"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ExtractTripResponseData } from "@/lib/ai/vision-service";
import type { MaterialApplyItemDecision } from "@/ai";
import type { TripWorkspaceV04 } from "@/types/trip";
import { identityKey, request, RequestError } from "@/lib/web-client";
import { createClientId } from "@/lib/client-id";

export function MaterialReview({
  tripId,
  formal,
  result,
}: {
  tripId: string;
  formal: boolean;
  result: ExtractTripResponseData;
}) {
  const [workspace, setWorkspace] = useState<TripWorkspaceV04 | null>(null);
  const [viewer, setViewer] = useState("");
  const [decisions, setDecisions] = useState<MaterialApplyItemDecision[]>(() =>
    result.signals.map((s, i) => ({
      candidateId: s.id ?? `candidate-${i}`,
      action: "skip",
      targetMemberId: s.memberId,
      kind: s.type,
      polarity: s.polarity,
      hardness: s.hardness,
      content: s.content,
      source: {
        type: s.sourceType,
        label: s.sourceType === "screenshot" ? "截图识别 · 待核对" : "材料原文",
        quote: s.evidence[0]?.quote,
        sourceId: s.evidence[0]?.sourceId,
      },
      evidence: s.evidence,
      confidence: s.confidence,
      securityFlags: result.securityFlags,
    })),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState("");
  const retry = useRef<{ body: string; key: string } | null>(null);
  const actor = () =>
    formal ? "" : (sessionStorage.getItem(identityKey(tripId)) ?? "");
  const refresh = useCallback(async () => {
    try {
      const w = await request<TripWorkspaceV04>(
        `/api/trips/${encodeURIComponent(tripId)}/workspace`,
        formal ? "" : (sessionStorage.getItem(identityKey(tripId)) ?? ""),
      );
      setWorkspace(w);
      if (formal) {
        const session = await request<{ member: { memberId: string } }>(
          `/api/session?tripId=${encodeURIComponent(tripId)}`,
          "",
        );
        setViewer(session.member.memberId);
      } else setViewer(sessionStorage.getItem(identityKey(tripId)) ?? "");
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [tripId, formal]);
  useEffect(() => {
    // Load the server revision required by optimistic material application.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);
  function change(i: number, patch: Partial<MaterialApplyItemDecision>) {
    setDecisions((old) =>
      old.map((d, j) => (i === j ? { ...d, ...patch } : d)),
    );
    setDone("");
  }
  async function apply() {
    if (busy || !workspace) return;
    setBusy(true);
    setError("");
    const body = JSON.stringify({
      expectedWorkspaceUpdatedAt: workspace.sharedState?.lastUpdatedAt,
      decisions,
      retainRawMedia: false,
    });
    if (retry.current?.body !== body)
      retry.current = { body, key: createClientId() };
    try {
      const r = await request<{
        appliedSignalIds: string[];
        mergedSignalIds: string[];
        idempotentReplay: boolean;
      }>(`/api/trips/${encodeURIComponent(tripId)}/materials/apply`, actor(), {
        method: "POST",
        body: JSON.stringify({
          ...JSON.parse(body),
          idempotencyKey: retry.current.key,
        }),
      });
      setDone(
        r.idempotentReplay
          ? "已确认上次提交成功，无重复写入。"
          : `写回成功：新增 ${r.appliedSignalIds.length} 条，合并 ${r.mergedSignalIds.length} 条。`,
      );
    } catch (e) {
      setError(
        e instanceof RequestError && e.code === "MATERIAL_APPLY_CONFLICT"
          ? "共识板已被更新。请先同步版本，核对保留的选择后再提交。"
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>逐条核对，再写入共识板</h2>
      <p className="hint">
        默认全部忽略。硬约束和个人预算必须由本人确认；其他成员的内容请由对应成员进入后核对。截图识别不代表实时报价或余票。
      </p>
      {decisions.map((d, i) => (
        <article className="signal" key={d.candidateId}>
          <p>原文：{d.evidence[0]?.quote}</p>
          <div className="form-grid">
            <label>
              归属成员
              <select
                disabled={busy || !!done}
                value={d.targetMemberId ?? ""}
                onChange={(e) =>
                  change(i, {
                    targetMemberId: e.target.value || null,
                    action: "skip",
                  })
                }
              >
                <option value="">团队共性 / 待归属</option>
                {workspace?.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              核对决定
              <select
                disabled={busy || !!done}
                value={d.action}
                onChange={(e) =>
                  change(i, {
                    action: e.target
                      .value as MaterialApplyItemDecision["action"],
                  })
                }
              >
                <option value="skip">忽略：本次不写入</option>
                <option
                  disabled={!!d.targetMemberId && d.targetMemberId !== viewer}
                  value="confirm"
                >
                  确认原文理解
                </option>
                <option
                  disabled={!!d.targetMemberId && d.targetMemberId !== viewer}
                  value="edit"
                >
                  修改后采用
                </option>
                <option
                  disabled={!!d.targetMemberId && d.targetMemberId !== viewer}
                  value="reject"
                >
                  否定：保留出处
                </option>
              </select>
            </label>
            <label className="full">
              待写入内容
              <textarea
                disabled={busy || !!done || d.action !== "edit"}
                value={d.content}
                onChange={(e) => change(i, { content: e.target.value })}
              />
            </label>
            {d.kind === "budget" && (
              <label>
                本人确认的预算上限（元）
                <input
                  disabled={busy || !!done}
                  type="number"
                  min={0}
                  step="0.01"
                  onChange={(e) =>
                    change(i, {
                      budgetMaxCents: e.target.value
                        ? Math.round(Number(e.target.value) * 100)
                        : null,
                    })
                  }
                />
              </label>
            )}
          </div>
          <p className="hint">
            {d.hardness === "hard" ? "硬约束 · 必须本人复核" : "偏好 / 待澄清"}{" "}
            · 置信度 {Math.round((d.confidence ?? 0) * 100)}%
          </p>
        </article>
      ))}
      {error && (
        <p role="alert" className="feedback error">
          {error}（输入与选择已保留）
        </p>
      )}
      {done ? (
        <p role="status" className="feedback">
          {done} <Link href={`/trips/${tripId}/collaborate`}>查看共识板</Link>
        </p>
      ) : (
        <div className="actions">
          <button disabled={busy} onClick={() => void refresh()}>
            同步共识板版本
          </button>
          <button
            className="primary"
            disabled={
              busy || !workspace || !decisions.some((d) => d.action !== "skip")
            }
            onClick={() => void apply()}
          >
            {busy ? "正在保存…" : "写入共识板"}
          </button>
        </div>
      )}
    </section>
  );
}
