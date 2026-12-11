"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { money, request } from "@/lib/web-client";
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
}: {
  tripId: string;
  member: MemberSession;
  workspace: TripWorkspaceV04;
  mine: boolean;
}) {
  const prefix = `/api/trips/${encodeURIComponent(tripId)}`;
  const allMemberIds = workspace.members.map((m) => m.id);
  const isOrganizer = member.role === "organizer";

  const [ledger, setLedger] = useState<CostLedgerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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
    setLedger(data);
  }, [prefix]);

  useEffect(() => {
    let active = true;
    request<CostLedgerResponse>(`${prefix}/costs`, "")
      .then((data) => {
        if (active) {
          setLedger(data);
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
  }, [prefix]);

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
    setParticipantIds((prev) => (prev.length ? prev : allMemberIds));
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
    if (item.scope === "shared") return isOrganizer;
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
    await runAction(async () => {
      const result = await request<CostMutationResult>(`${prefix}/costs`, "", {
        method: "POST",
        body: JSON.stringify({
          title: trimmedTitle,
          category,
          amountCents: Math.round(yuan * 100),
          scope,
          participantIds: targetParticipants,
          ...(payerId ? { payerId } : {}),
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

  const visibleItems = (ledger?.items ?? []).filter(
    (item) => !mine || item.participantIds.includes(member.memberId),
  );
  const myBudget = ledger?.memberBudgets.find(
    (b) => b.memberId === member.memberId,
  );
  const otherBudgets = (ledger?.memberBudgets ?? []).filter(
    (b) => b.memberId !== member.memberId,
  );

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
        </>
      ) : null}

      <details>
        <summary>新增实际消费</summary>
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
                {isOrganizer && <option value="shared">共同费用</option>}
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
                value={payerId}
                disabled={busy}
                onChange={(e) => setPayerId(e.target.value)}
              >
                <option value="">暂未指定</option>
                {workspace.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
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
