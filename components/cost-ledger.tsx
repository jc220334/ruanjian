"use client";

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { BudgetDonutChart } from "@/components/journal/TravelWidgets";
import { copyText, LONG_REQUEST_TIMEOUT_MS, money, request } from "@/lib/web-client";
import type {
  BudgetStatus,
  CostItem,
  CostLedgerResponse,
  CostMutationResult,
  CostScope,
  MemberSession,
  TripWorkspaceV04,
} from "@/types/trip";

const SCOPE_LABEL: Record<CostScope, string> = {
  shared: "共同",
  branch: "分支",
  personal: "个人",
};

const STATUS_LABEL: Record<"estimated" | "confirmed" | "paid", string> = {
  estimated: "估算",
  confirmed: "已确认",
  paid: "已支付",
};

const BUDGET_STATUS_LABEL: Record<BudgetStatus, string> = {
  within: "预算内",
  at_risk: "接近上限",
  over: "已超预算",
  not_shared: "未公开",
};

export function CostLedger({
  tripId,
  member,
  workspace,
  mine,
  onLedgerChange,
}: {
  tripId: string;
  member: MemberSession;
  workspace: TripWorkspaceV04;
  mine: boolean;
  onLedgerChange?: (ledger: CostLedgerResponse) => void;
}) {
  const prefix = `/api/trips/${encodeURIComponent(tripId)}`;
  const allMemberIds = workspace.members.map((m) => m.id);
  const isOrganizer = member.role === "organizer";

  const [ledger, setLedger] = useState<CostLedgerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [receiptHint, setReceiptHint] = useState("");

  const applyLedger = useCallback(
    (next: CostLedgerResponse) => {
      setLedger(next);
      onLedgerChange?.(next);
    },
    [onLedgerChange],
  );

  // 新增消费表单状态
  const [title, setTitle] = useState("");
  const [amountYuan, setAmountYuan] = useState("");
  const [category, setCategory] = useState("餐饮");
  const [scope, setScope] = useState<CostScope>(
    isOrganizer ? "shared" : "personal",
  );
  const [status, setStatus] = useState<"estimated" | "confirmed" | "paid">(
    "paid",
  );
  const [payerId, setPayerId] = useState(member.memberId);
  const [participantIds, setParticipantIds] = useState<string[]>(
    isOrganizer ? allMemberIds : [member.memberId],
  );

  const name = (id: string) =>
    workspace.members.find((m) => m.id === id)?.name ?? "团队成员";

  const fetchLedger = useCallback(async () => {
    const data = await request<CostLedgerResponse>(`${prefix}/costs`, "");
    applyLedger(data);
  }, [prefix, applyLedger]);

  useEffect(() => {
    let active = true;
    request<CostLedgerResponse>(`${prefix}/costs`, "")
      .then((data) => {
        if (active) {
          applyLedger(data);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [prefix, applyLedger]);

  function handleScopeChange(nextScope: CostScope) {
    setScope(nextScope);
    if (nextScope === "personal") {
      setParticipantIds([member.memberId]);
      return;
    }
    if (nextScope === "branch") {
      setParticipantIds((prev) =>
        prev.includes(member.memberId) ? prev : [member.memberId, ...prev],
      );
      return;
    }
    if (!isOrganizer) {
      setPayerId(member.memberId);
    }
    setParticipantIds((prev) =>
      prev.length > 1 ? prev : allMemberIds,
    );
  }

  function toggleParticipant(id: string) {
    if (scope === "personal") return;
    if (scope === "branch" && id === member.memberId) return;
    setParticipantIds((prev) => {
      if (prev.includes(id)) {
        const next = prev.filter((item) => item !== id);
        return next.length ? next : prev;
      }
      return [...prev, id];
    });
  }

  function canMutate(item: CostItem): boolean {
    if (item.scope === "shared") {
      return isOrganizer || item.payerId === member.memberId;
    }
    return item.participantIds.includes(member.memberId);
  }

  async function runAction(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmedTitle = title.trim();
    const yuan = Number(amountYuan);
    if (!trimmedTitle) {
      setError("请填写消费项目名称。");
      return;
    }
    if (!Number.isFinite(yuan) || yuan < 0) {
      setError("请填写不小于 0 的消费金额。");
      return;
    }
    const targetParticipants =
      scope === "personal"
        ? [member.memberId]
        : scope === "branch"
          ? Array.from(new Set([member.memberId, ...participantIds]))
          : participantIds;
    if (!targetParticipants.length) {
      setError("请至少选择一位参与成员。");
      return;
    }
    const effectivePayerId =
      !isOrganizer && scope === "shared" ? member.memberId : payerId;
    await runAction(async () => {
      const result = await request<CostMutationResult>(`${prefix}/costs`, "", {
        method: "POST",
        body: JSON.stringify({
          title: trimmedTitle,
          category,
          amountCents: Math.round(yuan * 100),
          scope,
          participantIds: targetParticipants,
          ...(effectivePayerId ? { payerId: effectivePayerId } : {}),
          source: "live",
          status,
        }),
      });
      setLedger(result.ledger);
      setTitle("");
      setAmountYuan("");
      setNotice(`已记录「${result.item.title}」。`);
    });
  }

  async function handleToggleStatus(item: CostItem) {
    const nextStatus = item.status === "paid" ? "confirmed" : "paid";
    await runAction(async () => {
      const result = await request<CostMutationResult>(
        `${prefix}/costs/${encodeURIComponent(item.id)}`,
        "",
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      setLedger(result.ledger);
      setNotice(
        `已将「${result.item.title}」状态更新为${STATUS_LABEL[nextStatus]}。`,
      );
    });
  }

  async function handleDelete(item: CostItem) {
    await runAction(async () => {
      const result = await request<{
        deletedCostId: string;
        ledger: CostLedgerResponse;
      }>(`${prefix}/costs/${encodeURIComponent(item.id)}`, "", {
        method: "DELETE",
      });
      setLedger(result.ledger);
      setNotice(`已删除「${item.title}」。`);
    });
  }

  async function handleToggleSettlement(transferKey: string, settled: boolean) {
    await runAction(async () => {
      const updated = await request<CostLedgerResponse>(
        `${prefix}/costs/settlements`,
        "",
        {
          method: "POST",
          body: JSON.stringify({ transferKey, settled }),
        },
      );
      applyLedger(updated);
      setNotice(settled ? "已标记该笔 AA 转账为结清。" : "已取消结清标记。");
    });
  }

  async function handleReceiptFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("请选择 PNG / JPEG / WebP 格式的小票或账单截图。");
      return;
    }
    setOcrBusy(true);
    setError("");
    setNotice("");
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("读取图片失败"));
        reader.readAsDataURL(file);
      });
      const result = await request<{
        title: string;
        amountCents: number;
        category: string;
        confidence: number;
        summary: string;
        providerMode: "live" | "mock";
      }>(`${prefix}/costs/extract-receipt`, "", {
        method: "POST",
        timeoutMs: LONG_REQUEST_TIMEOUT_MS.extract,
        body: JSON.stringify({
          mimeType: file.type,
          dataUrl,
          fileName: file.name,
          ...(receiptHint.trim() ? { hintText: receiptHint.trim() } : {}),
        }),
      });
      setTitle(result.title);
      setAmountYuan((result.amountCents / 100).toFixed(2));
      setCategory(result.category);
      setNotice(
        `[${result.providerMode === "live" ? "视觉OCR" : "模拟识别"}] ${result.summary}（置信度 ${Math.round(result.confidence * 100)}%）`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setOcrBusy(false);
    }
  }

  async function copySettlementText() {
    const settlement = ledger?.settlement;
    if (!settlement) return;
    const settledSet = new Set(ledger?.settledTransferKeys ?? []);
    const emptyTransferMessage =
      settlement.settledItemCount === 0 && settlement.unsettledItemCount > 0
        ? "暂无已付款的多人消费可结算，请先将实际垫付的记录标为「已支付」并指定付款人。"
        : settlement.settledItemCount > 0 && settlement.unsettledItemCount > 0
          ? `已付款的 ${settlement.settledItemCount} 笔费用已结平，暂无待转账；其余 ${settlement.unsettledItemCount} 笔未标为「已支付」，待实际付款后再参与结算。`
          : settlement.settledItemCount === 0
            ? "暂无多人共同消费记录，无需转账。"
            : "所有已付款多人消费已全部结清，无需转账。";
    const lines = [
      `【${workspace.trip.title} AA 结算单】`,
      `已结算共同/拼单消费：${settlement.settledItemCount} 笔，合计 ${money(settlement.settledTotalCents)}`,
      "",
      ...(settlement.transfers.length
        ? [
            "建议转账：",
            ...settlement.transfers.map((t) => {
              const key = `${t.fromMemberId}->${t.toMemberId}:${t.amountCents}`;
              return `- ${name(t.fromMemberId)} → ${name(t.toMemberId)}：${money(t.amountCents)}${settledSet.has(key) ? "（已结清）" : ""}`;
            }),
          ]
        : [`建议转账：${emptyTransferMessage}`]),
      "",
      "成员垫付与应付：",
      ...settlement.memberBalances.map((b) => {
        const netText =
          b.netCents > 0
            ? `应收 ${money(b.netCents)}`
            : b.netCents < 0
              ? `应付 ${money(-b.netCents)}`
              : "已平";
        return `- ${name(b.memberId)}：垫付 ${money(b.paidCents)} / 应付 ${money(b.owedCents)}（${netText}）`;
      }),
    ];
    if (settlement.unsettledItemCount > 0) {
      lines.push(
        "",
        `注：另有 ${settlement.unsettledItemCount} 笔未标为「已支付」或未指定付款人的多人费用暂未计入结算。`,
      );
    }
    const copied = await copyText(lines.join("\n"));
    setError("");
    setNotice(
      copied
        ? "AA 结算单已复制，可直接粘贴发到微信群。"
        : "当前浏览器不支持自动复制，请对照页面明细进行结算。",
    );
  }

  const visibleItems = (ledger?.items ?? []).filter(
    (item) => !mine || item.participantIds.includes(member.memberId),
  );
  const myBudget = ledger?.memberBudgets.find(
    (b) => b.memberId === member.memberId,
  );
  const otherBudgets = (ledger?.memberBudgets ?? []).filter(
    (b) => b.memberId !== member.memberId,
  );
  const settlement = ledger?.settlement;
  const donutSegments = (() => {
    const items = ledger?.items ?? [];
    const shared = items
      .filter((i) => i.scope === "shared")
      .reduce((s, i) => s + i.amountCents, 0);
    const branch = items
      .filter((i) => i.scope === "branch")
      .reduce((s, i) => s + i.amountCents, 0);
    const personal = items
      .filter((i) => i.scope === "personal")
      .reduce((s, i) => s + i.amountCents, 0);
    return [
      { label: "共同费用", cents: shared, color: "var(--accent-destination)" },
      { label: "分支费用", cents: branch, color: "var(--branch-accent)" },
      { label: "个人费用", cents: personal, color: "#7aaec2" },
    ];
  })();

  return (
    <section className="panel">
      <div className="section-title">
        <h2>共享账本与实际消费</h2>
        <button
          type="button"
          disabled={busy || loading}
          onClick={() => void runAction(fetchLedger)}
        >
          刷新账本
        </button>
      </div>
      <p className="hint">
        记录行程中的真实消费并跟踪付款人与预算状态。个人费用与个人预算金额仅本人可见。
      </p>

      {error && (
        <p role="alert" className="feedback error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="feedback">
          {notice}
        </p>
      )}

      {loading && !ledger ? (
        <p className="muted">正在加载账本…</p>
      ) : ledger ? (
        <>
          <div className="ledger-hero-row">
            <div className="ledger-hero-summary">
              <p>
                <strong>团队账本总计：{money(ledger.teamTotalCents)}</strong>
                {ledger.overBudgetMemberIds.length > 0 && (
                  <span className="warning-text">
                    {" "}
                    · 超预算成员：
                    {ledger.overBudgetMemberIds.map(name).join("、")}
                  </span>
                )}
              </p>

              {myBudget && !myBudget.isRedactedForViewer && (
                <div className="feedback">
                  <strong>
                    我的分摊总计：{money(myBudget.totalCents ?? 0)}（
                    {BUDGET_STATUS_LABEL[myBudget.budgetRiskStatus]}）
                  </strong>
                  <p className="hint">
                    共同 {money(myBudget.sharedCents ?? 0)} · 分支{" "}
                    {money(myBudget.branchCents ?? 0)} · 个人{" "}
                    {money(myBudget.personalCents ?? 0)}
                    {myBudget.maxBudgetCents !== null
                      ? ` · 预算上限 ${money(myBudget.maxBudgetCents)}`
                      : " · 未设置预算上限"}
                  </p>
                </div>
              )}

              {otherBudgets.length > 0 && !mine && (
                <p className="muted">
                  其他成员预算状态：
                  {otherBudgets
                    .map(
                      (b) =>
                        `${name(b.memberId)}（${BUDGET_STATUS_LABEL[b.budgetRiskStatus]}）`,
                    )
                    .join("；")}
                </p>
              )}
            </div>

            {ledger.teamTotalCents > 0 && (
              <div className="ledger-donut-card">
                <BudgetDonutChart
                  title="分摊账单结构"
                  totalCents={ledger.teamTotalCents}
                  memberCount={workspace.members.length}
                  segments={donutSegments}
                />
              </div>
            )}
          </div>

          {visibleItems.length ? (
            visibleItems.map((item) => {
              const itemStatus = item.status ?? "estimated";
              return (
                <div className="cost-row" key={item.id}>
                  <div>
                    <strong>{item.title}</strong> · {item.category ?? "其他"} ·{" "}
                    {SCOPE_LABEL[item.scope]} · {STATUS_LABEL[itemStatus]}
                    <div className="hint">
                      参与：{item.participantIds.map(name).join("、")}
                      {item.payerId ? ` · 付款人：${name(item.payerId)}` : ""}
                    </div>
                  </div>
                  <div className="actions">
                    <strong>{money(item.amountCents)}</strong>
                    {canMutate(item) && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleStatus(item)}
                        >
                          {itemStatus === "paid" ? "改为已确认" : "标为已支付"}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDelete(item)}
                        >
                          删除
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <p className="muted">当前暂无符合条件的消费记录。</p>
          )}

          {settlement && (
            <div className="settlement-box">
              <div className="section-title">
                <h3>AA 结算单（最少次数转账）</h3>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void copySettlementText()}
                >
                  复制 AA 结算单（发微信群）
                </button>
              </div>
              <p className="hint" style={{ padding: 0 }}>
                仅汇总已标为「已支付」且有付款人的多人消费：共{" "}
                {settlement.settledItemCount} 笔，合计{" "}
                {money(settlement.settledTotalCents)}（个人消费不纳入他人结算）。
              </p>
              {settlement.unsettledItemCount > 0 && (
                <p className="hint" style={{ padding: 0 }}>
                  另有 {settlement.unsettledItemCount}{" "}
                  笔未标为「已支付」或未指定付款人的多人费用暂未计入结算。
                </p>
              )}
              {settlement.transfers.length ? (
                <div className="transfer-list">
                  {settlement.transfers.map((t) => {
                    const key = `${t.fromMemberId}->${t.toMemberId}:${t.amountCents}`;
                    const isSettled = (ledger?.settledTransferKeys ?? []).includes(key);
                    const canToggle =
                      isOrganizer ||
                      member.memberId === t.fromMemberId ||
                      member.memberId === t.toMemberId;
                    return (
                      <div
                        className={`transfer-row ${isSettled ? "is-settled" : ""}`}
                        key={key}
                      >
                        <span>
                          <strong>{name(t.fromMemberId)}</strong> →{" "}
                          <strong>{name(t.toMemberId)}</strong>
                          {isSettled && (
                            <span className="pill-badge" style={{ marginLeft: "0.45rem" }}>
                              已结清
                            </span>
                          )}
                        </span>
                        <div className="actions">
                          <strong>{money(t.amountCents)}</strong>
                          {canToggle && (
                            <button
                              type="button"
                              className="mini-action-btn"
                              disabled={busy}
                              onClick={() => void handleToggleSettlement(key, !isSettled)}
                            >
                              {isSettled ? "取消结清" : "标记已结清"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="muted">
                  {settlement.settledItemCount === 0 &&
                  settlement.unsettledItemCount > 0
                    ? "暂无已付款的多人消费可结算，请先将实际垫付的记录标为「已支付」并指定付款人。"
                    : settlement.settledItemCount > 0 &&
                        settlement.unsettledItemCount > 0
                      ? `已付款的 ${settlement.settledItemCount} 笔费用已结平，暂无待转账；其余 ${settlement.unsettledItemCount} 笔未标为「已支付」，待实际付款后再参与结算。`
                      : settlement.settledItemCount === 0
                        ? "暂无多人共同消费记录，无需转账。"
                        : "所有已付款多人消费已全部结清，无需转账。"}
                </p>
              )}
              <details style={{ marginTop: "0.65rem" }}>
                <summary>查看各成员垫付 / 应付明细</summary>
                {settlement.memberBalances.map((b) => (
                  <div className="cost-row" key={b.memberId}>
                    <span>
                      {name(b.memberId)} · 垫付 {money(b.paidCents)} · 应付{" "}
                      {money(b.owedCents)}
                    </span>
                    <strong
                      className={
                        b.netCents > 0
                          ? "net-positive"
                          : b.netCents < 0
                            ? "net-negative"
                            : ""
                      }
                    >
                      {b.netCents > 0
                        ? `应收 ${money(b.netCents)}`
                        : b.netCents < 0
                          ? `应付 ${money(-b.netCents)}`
                          : "已平"}
                    </strong>
                  </div>
                ))}
              </details>
            </div>
          )}
        </>
      ) : null}

      <details>
        <summary>新增实际消费（支持拍小票自动填）</summary>
        <div className="receipt-ocr-box">
          <input
            type="text"
            value={receiptHint}
            disabled={ocrBusy}
            placeholder="可选备注，如：海鲜大排档晚饭 268元"
            onChange={(e) => setReceiptHint(e.target.value)}
          />
          <label className="button mini-action-btn receipt-upload-label">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={ocrBusy}
              hidden
              onChange={(e) => void handleReceiptFileChange(e)}
            />
            {ocrBusy ? "识别小票中…" : "拍小票 / 上传账单自动识别"}
          </label>
        </div>
        <form onSubmit={(e) => void handleCreate(e)}>
          <div className="form-grid">
            <label>
              消费项目
              <input
                required
                maxLength={100}
                placeholder="例如：海鲜晚餐 / 景区门票"
                value={title}
                disabled={busy}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              金额（元）
              <input
                required
                type="number"
                min={0}
                step="0.01"
                placeholder="0.00"
                value={amountYuan}
                disabled={busy}
                onChange={(e) => setAmountYuan(e.target.value)}
              />
            </label>
            <label>
              分类
              <select
                value={category}
                disabled={busy}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="餐饮">餐饮</option>
                <option value="交通">交通</option>
                <option value="住宿">住宿</option>
                <option value="门票">门票</option>
                <option value="其他">其他</option>
              </select>
            </label>
            <label>
              归属范围
              <select
                value={scope}
                disabled={busy}
                onChange={(e) => handleScopeChange(e.target.value as CostScope)}
              >
                <option value="shared">共同费用（大家分摊）</option>
                <option value="branch">分支多人分摊</option>
                <option value="personal">仅本人个人费用</option>
              </select>
            </label>
            <label>
              状态
              <select
                value={status}
                disabled={busy}
                onChange={(e) =>
                  setStatus(
                    e.target.value as "estimated" | "confirmed" | "paid",
                  )
                }
              >
                <option value="paid">已支付</option>
                <option value="confirmed">已确认</option>
                <option value="estimated">估算</option>
              </select>
            </label>
            <label>
              付款人
              <select
                value={!isOrganizer && scope === "shared" ? member.memberId : payerId}
                disabled={busy || (!isOrganizer && scope === "shared")}
                onChange={(e) => setPayerId(e.target.value)}
              >
                {!(!isOrganizer && scope === "shared") && (
                  <option value="">暂未指定</option>
                )}
                {workspace.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!isOrganizer && scope === "shared" && (
            <p className="hint" style={{ padding: 0 }}>
              普通成员可记录由本人垫付的共同消费（付款人固定为本人）。
            </p>
          )}
          <div>
            <p className="hint">
              参与成员（{scope === "personal"
                ? "个人费用固定仅含本人"
                : scope === "branch"
                  ? "分支费用必须包含本人"
                  : "共同费用至少选择 1 位成员"}
              ）
            </p>
            <div className="actions">
              {workspace.members.map((m) => {
                const locked =
                  scope === "personal" ||
                  (scope === "branch" && m.id === member.memberId);
                return (
                  <label className="check" key={m.id}>
                    <input
                      type="checkbox"
                      checked={participantIds.includes(m.id)}
                      disabled={busy || locked}
                      onChange={() => toggleParticipant(m.id)}
                    />
                    <span>{m.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="actions">
            <button className="primary" disabled={busy}>
              {busy ? "正在记账…" : "记录这笔消费"}
            </button>
          </div>
        </form>
      </details>
    </section>
  );
}
