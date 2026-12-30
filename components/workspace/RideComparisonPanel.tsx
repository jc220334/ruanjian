"use client";

import { useMemo, useState } from "react";
import { IconCar, IconExternalLink, IconShield } from "@/components/ui-icons";
import { money, request } from "@/lib/web-client";
import type {
  FinalTripPlan,
  MemberSession,
  TripWorkspaceV04,
} from "@/types/trip";

type RideQuoteItem = {
  quoteId?: string;
  provider: string;
  vehicleType: string;
  maxPassengers: number;
  estimatedPriceCents: number;
  estimatedDurationMinutes: number;
  pickupEtaMinutes?: number;
  cancellationPolicy?: string;
  confidence: string;
};

type RideOptionDetail = {
  quoteId?: string;
  vehicleType: string;
  maxPassengers: number;
  totalEstimatedPriceCents: number;
  perPersonEstimatedCents: number;
  assignments: Array<{
    label: string;
    vehicleType: string;
    maxPassengers: number;
    passengerIds: string[];
    estimatedPriceCents: number;
  }>;
};

type RideQuoteResponse = {
  tripId: string;
  isDemo: boolean;
  provider: string;
  quotes: RideQuoteItem[];
  optionDetails: RideOptionDetail[];
  excludedOptions: Array<{ vehicleType: string; reason: string }>;
};

type RideDraftResponse = {
  order: {
    orderId: string;
    vehicleType: string;
    estimatedPriceCents: number;
    passengerIds: string[];
    status: string;
  };
  confirmationToken: string;
  dispatchPerformed: boolean;
};

type RideConfirmResponse = {
  order: {
    orderId: string;
    vehicleType: string;
    status: string;
    userConfirmedPriceCents: number | null;
  };
  dispatchPerformed: boolean;
  message: string;
};

export function RideComparisonPanel({
  tripId,
  workspace,
  final,
  member,
}: {
  tripId: string;
  workspace: TripWorkspaceV04 | null;
  final: FinalTripPlan;
  member: MemberSession;
}) {
  const prefix = `/api/trips/${encodeURIComponent(tripId)}`;
  const memberCount = workspace?.members.length ?? final.totals.memberTotals.length ?? 4;
  const city = workspace?.trip.destinationPreference ?? "青岛";

  const segmentPairs = useMemo(() => {
    const pairs: Array<{
      id: string;
      label: string;
      origin: string;
      destination: string;
    }> = [];
    const formatSegmentTime = (iso: string) =>
      new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Shanghai",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(iso));
    for (let i = 0; i < final.sharedSegments.length - 1; i += 1) {
      const a = final.sharedSegments[i];
      const b = final.sharedSegments[i + 1];
      pairs.push({
        id: `${a.id}__${b.id}`,
        label: `${formatSegmentTime(a.startAt)} · ${a.title} → ${b.title}`,
        origin: a.location || a.title,
        destination: b.location || b.title,
      });
    }
    return pairs;
  }, [final.sharedSegments]);

  const [selectedPairIdx, setSelectedPairIdx] = useState(0);
  const [origin, setOrigin] = useState(segmentPairs[0]?.origin ?? `${city}站`);
  const [destination, setDestination] = useState(
    segmentPairs[0]?.destination ?? `${city}酒店`,
  );
  const [passengerCount, setPassengerCount] = useState(Math.max(1, memberCount));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<RideQuoteResponse | null>(null);
  const [draft, setDraft] = useState<RideDraftResponse | null>(null);
  const [confirmed, setConfirmed] = useState<RideConfirmResponse | null>(null);

  const memberName = (id: string) =>
    workspace?.members.find((m) => m.id === id)?.name ?? id;

  function applyPair(idx: number) {
    setSelectedPairIdx(idx);
    const pair = segmentPairs[idx];
    if (!pair) return;
    setOrigin(pair.origin);
    setDestination(pair.destination);
    setResult(null);
    setDraft(null);
    setConfirmed(null);
  }

  async function handleQuote() {
    if (!origin.trim() || !destination.trim()) {
      setError("请填写上车点与目的地。");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    setDraft(null);
    setConfirmed(null);
    try {
      const data = await request<RideQuoteResponse>(`${prefix}/rides/quote`, "", {
        method: "POST",
        body: JSON.stringify({
          origin: origin.trim(),
          destination: destination.trim(),
          passengerCount,
          departAt: new Date().toISOString(),
        }),
      });
      setResult(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateDraft(quote: RideQuoteItem) {
    if (!quote.quoteId) return;
    setBusy(true);
    setError("");
    setNotice("");
    setConfirmed(null);
    try {
      const allIds = workspace?.members.map((m) => m.id) ?? [member.memberId];
      const chosen = allIds.slice(0, Math.min(passengerCount, allIds.length));
      if (!chosen.includes(member.memberId)) {
        chosen[0] = member.memberId;
      }
      const data = await request<RideDraftResponse>(
        `${prefix}/rides/order-draft`,
        "",
        {
          method: "POST",
          body: JSON.stringify({
            quoteId: quote.quoteId,
            passengerIds: chosen,
          }),
        },
      );
      setDraft(data);
      setNotice("已生成叫车草稿，未向平台派车，请核对车型与估价后二次确认。");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmOrder() {
    if (!draft) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await request<RideConfirmResponse>(
        `${prefix}/rides/order-confirm`,
        "",
        {
          method: "POST",
          body: JSON.stringify({
            draftId: draft.order.orderId,
            userConfirmationToken: draft.confirmationToken,
            confirmedPriceCents: draft.order.estimatedPriceCents,
          }),
        },
      );
      setConfirmed(data);
      setDraft(null);
      setNotice(data.message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const baiduUrl = `https://map.baidu.com/dir/${encodeURIComponent(origin)}/${encodeURIComponent(destination)}/?c=${encodeURIComponent(city)}`;
  const amapUrl = `https://uri.amap.com/navigation?from=,,${encodeURIComponent(origin)}&to=,,${encodeURIComponent(destination)}&mode=car&callnative=1`;

  return (
    <section className="panel feature-panel" aria-label="多人打车与接驳比选">
      <div className="section-title">
        <h2 className="inline-icon-heading">
          <IconCar size={18} />
          多人打车与接驳比选
        </h2>
        <span className="pill-badge">
          {passengerCount > 4 ? "已启用超 4 人防超载校验" : `${passengerCount} 人合规运力`}
        </span>
      </div>
      <p className="hint" style={{ padding: 0 }}>
        普通五座车最多核载 4 名乘客；系统自动排除不合规车型并比较七座、两辆车及公交组合的人均成本。
        {result?.provider === "baidu-ride-estimate"
          ? " 当前报价基于百度路网距离与出租车计价估算，请以叫车平台实时报价为准。"
          : " 优先使用百度路网距离与出租车计价估算，未命中时回退至模拟适配器；确认后不触发真实派车扣费。"}
      </p>

      <div className="form-grid" style={{ marginTop: "0.75rem" }}>
        {segmentPairs.length > 0 && (
          <label>
            快速选择行程段
            <select
              value={selectedPairIdx}
              onChange={(e) => applyPair(Number(e.target.value))}
            >
              {segmentPairs.map((pair, idx) => (
                <option key={pair.id} value={idx}>
                  {pair.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          上车点
          <input
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
            placeholder="例如：青岛站"
          />
        </label>
        <label>
          目的地
          <input
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            placeholder="例如：八大关"
          />
        </label>
        <label>
          乘车人数
          <input
            type="number"
            min={1}
            max={20}
            value={passengerCount}
            onChange={(e) =>
              setPassengerCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
            }
          />
        </label>
      </div>

      <div className="actions" style={{ marginTop: "0.65rem" }}>
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => void handleQuote()}
        >
          {busy ? "正在比价…" : "比较合规打车方案"}
        </button>
        <a
          className="button"
          href={baiduUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <IconExternalLink size={14} /> 百度地图唤起
        </a>
        <a
          className="button"
          href={amapUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <IconExternalLink size={14} /> 高德地图唤起
        </a>
      </div>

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

      {result && result.excludedOptions.length > 0 && (
        <div className="ride-safety-callout" role="note">
          <IconShield size={16} />
          <div>
            <strong>已自动拦截超载车型：</strong>
            {result.excludedOptions
              .map((opt) => `${opt.vehicleType}（${opt.reason}）`)
              .join("；")}
          </div>
        </div>
      )}

      {result && (
        <div className="ride-cards-grid">
          {result.quotes.map((quote) => {
            const detail = result.optionDetails.find(
              (d) => d.quoteId === quote.quoteId,
            );
            const perPerson =
              detail?.perPersonEstimatedCents ??
              Math.ceil(quote.estimatedPriceCents / Math.max(1, passengerCount));
            return (
              <article
                className="ride-option-card"
                key={quote.quoteId ?? quote.vehicleType}
              >
                <div className="ride-option-head">
                  <strong>{quote.vehicleType}</strong>
                  <span className="pill-badge">
                    {quote.provider.startsWith("baidu-")
                      ? "百度路网估算"
                      : quote.confidence}
                  </span>
                </div>
                <div className="ride-option-price tabular-nums">
                  <span>{money(quote.estimatedPriceCents)}</span>
                  <small>人均约 {money(perPerson)} · {quote.estimatedDurationMinutes} 分钟</small>
                </div>
                {quote.cancellationPolicy && (
                  <p className="hint" style={{ padding: 0, margin: "0.25rem 0 0", fontSize: "0.78rem" }}>
                    {quote.cancellationPolicy}
                  </p>
                )}
                {detail && detail.assignments.length > 0 && (
                  <ul className="ride-assignment-list">
                    {detail.assignments.map((a) => (
                      <li key={a.label}>
                        <span>{a.label}（{a.passengerIds.length} 人）：</span>
                        <small>{a.passengerIds.map(memberName).join("、")}</small>
                      </li>
                    ))}
                  </ul>
                )}
                {quote.quoteId &&
                  quote.provider !== "mock-public-transit" &&
                  quote.provider !== "baidu-public-transit" && (
                  <button
                    type="button"
                    className="mini-action-btn"
                    disabled={busy}
                    onClick={() => void handleCreateDraft(quote)}
                  >
                    生成叫车草稿
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}

      {draft && (
        <div className="ride-confirm-box" role="dialog" aria-label="确认叫车草稿">
          <div>
            <strong>待确认草稿：{draft.order.vehicleType}</strong>
            <p className="hint" style={{ padding: 0 }}>
              预计总价 {money(draft.order.estimatedPriceCents)} · 乘客：
              {draft.order.passengerIds.map(memberName).join("、")}（仅演示留痕，不会真实派车）
            </p>
          </div>
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => void handleConfirmOrder()}
            >
              确认叫车（演示留痕）
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setDraft(null)}
            >
              取消
            </button>
          </div>
        </div>
      )}

      {confirmed && (
        <p className="feedback" role="status">
          已完成确认：{confirmed.order.vehicleType}（状态：{confirmed.order.status}，确认估价{" "}
          {money(confirmed.order.userConfirmedPriceCents ?? 0)}，未向真实平台派车）。
        </p>
      )}
    </section>
  );
}
