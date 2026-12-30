"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ExtractTripResponseData } from "@/lib/ai/vision-service";
import {
  classifyOptimisticConsensusTier,
  type MaterialApplyItemDecision,
} from "@/ai";
import type { TripWorkspaceV04 } from "@/types/trip";
import {
  identityKey,
  parseBudgetCents,
  request,
  RequestError,
} from "@/lib/web-client";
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
        ...(s.evidence[0]?.imageRegion
          ? { imageRegion: s.evidence[0].imageRegion }
          : {}),
        ...(s.evidence[0]?.imageRegionScope
          ? { imageRegionScope: s.evidence[0].imageRegionScope }
          : {}),
      },
      evidence: s.evidence,
      confidence: s.confidence,
      securityFlags: result.securityFlags,
    })),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState("");
  // 预算输入框的展示值（元），按 candidateId 索引。
  const [budgetInputs, setBudgetInputs] = useState<Record<string, string>>({});
  const viewerRole = workspace?.members.find((m) => m.id === viewer)?.role;
  const isOrganizer = viewerRole === "organizer";
  const memberName = (id: string | null) =>
    (id ? workspace?.members.find((m) => m.id === id)?.name : null) ?? "该成员";
  const canStageForMember = (d: MaterialApplyItemDecision) =>
    isOrganizer && d.targetMemberId !== null && d.targetMemberId !== viewer;
  /** 与后端 material-apply 权限规则保持一致，返回不可操作的原因。 */
  function blockReason(d: MaterialApplyItemDecision): string | null {
    if (!viewer) return "尚未识别当前成员身份";
    if (d.targetMemberId === viewer) return null;
    if (!isOrganizer)
      return d.targetMemberId === null
        ? "普通成员不能写入团队共性，请改为归属本人或由发起人确认"
        : "只能由该成员本人核对";
    if (
      d.targetMemberId !== null &&
      (d.hardness === "hard" || d.kind === "hard_constraint")
    )
      return "其他成员的硬约束必须由本人确认，发起人可选择“代录为待本人确认”";
    return null;
  }
  function preselectWritableDecisions() {
    if (!viewer) return;
    setDecisions((old) =>
      old.map((d) => {
        if (d.targetMemberId === viewer) {
          const prefill =
            d.kind === "budget" && d.budgetMaxCents === undefined
              ? parseBudgetCents(`${d.content} ${d.evidence[0]?.quote ?? ""}`)
              : d.budgetMaxCents;
          if (
            prefill !== undefined &&
            prefill !== null &&
            d.kind === "budget"
          ) {
            setBudgetInputs((prev) => ({
              ...prev,
              [d.candidateId]: String(prefill / 100),
            }));
          }
          return {
            ...d,
            action: "confirm",
            ...(prefill !== undefined ? { budgetMaxCents: prefill } : {}),
          };
        }
        if (canStageForMember(d)) {
          const { budgetMaxCents: _omitted, ...rest } = d;
          void _omitted;
          return { ...rest, action: "stage_pending" };
        }
        if (isOrganizer && d.targetMemberId === null) {
          return { ...d, action: "confirm" };
        }
        return d;
      }),
    );
    setDone("");
  }
  function preselectOptimisticDecisions() {
    if (!viewer) return;
    setDecisions((old) =>
      old.map((d) => {
        const tierInfo = classifyOptimisticConsensusTier({
          type: d.kind,
          hardness: d.hardness,
          memberId: d.targetMemberId,
          confidence: d.confidence ?? 0,
          securityFlags: d.securityFlags,
        });
        if (tierInfo.tier === "auto_accepted" && d.targetMemberId === viewer) {
          return { ...d, action: "confirm" };
        }
        if (tierInfo.tier === "auto_accepted" && canStageForMember(d)) {
          const { budgetMaxCents: _omitted, ...rest } = d;
          void _omitted;
          return { ...rest, action: "stage_pending" };
        }
        return d;
      }),
    );
    setDone("");
  }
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
      let me = "";
      if (formal) {
        const session = await request<{ member: { memberId: string } }>(
          `/api/session?tripId=${encodeURIComponent(tripId)}`,
          "",
        );
        me = session.member.memberId;
      } else me = sessionStorage.getItem(identityKey(tripId)) ?? "";
      setViewer(me);
      // 归属本人的预算项：尝试从原文预填金额，避免直接确认却没写入预算。
      setDecisions((old) =>
        old.map((d) => {
          if (
            d.kind !== "budget" ||
            d.targetMemberId !== me ||
            d.budgetMaxCents !== undefined
          )
            return d;
          const cents = parseBudgetCents(
            `${d.content} ${d.evidence[0]?.quote ?? ""}`,
          );
          return cents === undefined ? d : { ...d, budgetMaxCents: cents };
        }),
      );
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
      decisions: decisions.map((d) => {
        // 预算只允许本人提交；非本人或未确认的项不带 budgetMaxCents。
        const keepBudget =
          d.kind === "budget" &&
          d.targetMemberId === viewer &&
          (d.action === "confirm" || d.action === "edit") &&
          d.budgetMaxCents !== undefined;
        const { budgetMaxCents, ...rest } = d;
        return keepBudget ? { ...rest, budgetMaxCents } : rest;
      }),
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
        默认全部忽略。归属本人的内容可直接确认；发起人可把队友的想法代录为「待本人确认」，代录后不会直接生效为已确认硬约束，队友进入后在 30 秒确认卡一键确认即可。截图识别不代表实时报价或余票。
      </p>
      <div className="actions" style={{ marginBottom: "0.9rem" }}>
        <button
          type="button"
          className="primary"
          disabled={busy || !!done || !workspace || !viewer}
          onClick={preselectOptimisticDecisions}
        >
          乐观预选常规偏好（红线保留待确认）
        </button>
        <button
          type="button"
          disabled={busy || !!done || !workspace || !viewer}
          onClick={preselectWritableDecisions}
        >
          一键预选全部可写回项
        </button>
      </div>
      {decisions.map((d, i) => {
        const tierInfo = classifyOptimisticConsensusTier({
          type: d.kind,
          hardness: d.hardness,
          memberId: d.targetMemberId,
          confidence: d.confidence ?? 0,
          securityFlags: d.securityFlags,
        });
        return (
        <article
          className={
            tierInfo.tier === "pending_highlight"
              ? "signal"
              : "signal"
          }
          key={d.candidateId}
          style={
            tierInfo.tier === "pending_highlight"
              ? { borderLeft: "3px solid var(--accent-warm, #c76d50)" }
              : undefined
          }
        >
          <p>
            <span className="pill" style={{ marginRight: "0.45rem" }}>
              {tierInfo.tier === "auto_accepted"
                ? "乐观默认采纳（可撤销）"
                : "红线/低置信高亮待确认"}
            </span>
            {tierInfo.reason}
          </p>
          <p>原文：{d.evidence[0]?.quote}</p>
          <div className="form-grid">
            <label>
              归属成员
              <select
                disabled={busy || !!done}
                value={d.targetMemberId ?? ""}
                onChange={(e) => {
                  const nextTarget = e.target.value || null;
                  const prefill =
                    d.kind === "budget" && nextTarget && nextTarget === viewer
                      ? parseBudgetCents(
                          `${d.content} ${d.evidence[0]?.quote ?? ""}`,
                        )
                      : undefined;
                  setBudgetInputs((old) => ({
                    ...old,
                    [d.candidateId]:
                      prefill !== undefined ? String(prefill / 100) : "",
                  }));
                  change(i, {
                    targetMemberId: nextTarget,
                    action: "skip",
                    budgetMaxCents: prefill,
                  });
                }}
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
                {canStageForMember(d) && (
                  <option value="stage_pending">
                    代录为「待{memberName(d.targetMemberId)}本人确认」
                  </option>
                )}
                <option disabled={!!blockReason(d)} value="confirm">
                  确认原文理解
                </option>
                <option disabled={!!blockReason(d)} value="edit">
                  修改后采用
                </option>
                <option disabled={!!blockReason(d)} value="reject">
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
                  disabled={busy || !!done || d.targetMemberId !== viewer}
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder={
                    d.targetMemberId !== viewer ? "仅归属本人时可填写" : ""
                  }
                  value={
                    budgetInputs[d.candidateId] ??
                    (typeof d.budgetMaxCents === "number"
                      ? String(d.budgetMaxCents / 100)
                      : "")
                  }
                  onChange={(e) => {
                    const raw = e.target.value;
                    setBudgetInputs((old) => ({
                      ...old,
                      [d.candidateId]: raw,
                    }));
                    const yuan = Number(raw);
                    change(i, {
                      budgetMaxCents:
                        raw && Number.isFinite(yuan) && yuan >= 0
                          ? Math.round(yuan * 100)
                          : undefined,
                    });
                  }}
                />
              </label>
            )}
          </div>
          {blockReason(d) && (
            <p className="hint">
              {canStageForMember(d)
                ? `不可直接代确认：${blockReason(d)}。`
                : `仅可忽略：${blockReason(d)}。`}
            </p>
          )}
          <p className="hint">
            {d.hardness === "hard" ? "硬约束 · 必须本人复核" : "偏好 / 待澄清"}{" "}
            · 置信度 {Math.round((d.confidence ?? 0) * 100)}%
          </p>
        </article>
      );
      })}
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
