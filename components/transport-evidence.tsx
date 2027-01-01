"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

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
import { readClipboardSmart, triggerHaptic } from "@/lib/android/bridge";
import {
  dateTime,
  LONG_REQUEST_TIMEOUT_MS,
  money,
  request,
} from "@/lib/web-client";
import type {
  MemberSession,
  PlanList,
  TripWorkspaceV04,
  UserTransportEvidence,
} from "@/types/trip";

type ExternalLink = {
  id: string;
  category: "rail" | "flight" | "attraction";
  label: string;
  description: string;
  url: string;
};

type EvidenceList = {
  tripId: string;
  evidence: UserTransportEvidence[];
  transactionBoundary: string;
};

function localDateTime(value: string) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
  return parts.replace(" ", "T");
}

function timezoneIso(value: string) {
  return `${value}:00+08:00`;
}

function extractPrice(value: FormDataEntryValue | null) {
  const yuan = Number(String(value ?? "").trim());
  return Number.isFinite(yuan) && yuan > 0
    ? Math.round(yuan * 100)
    : undefined;
}

export function TransportEvidence({ tripId }: { tripId: string }) {
  const root = `/trips/${encodeURIComponent(tripId)}`;
  const prefix = `/api/trips/${encodeURIComponent(tripId)}`;
  const [member, setMember] = useState<MemberSession | null>(null);
  const [workspace, setWorkspace] = useState<TripWorkspaceV04 | null>(null);
  const [plans, setPlans] = useState<PlanList | null>(null);
  const [links, setLinks] = useState<ExternalLink[]>([]);
  const [evidence, setEvidence] = useState<UserTransportEvidence[]>([]);
  const [image, setImage] = useState<{
    imageUri: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [deleteOriginal, setDeleteOriginal] = useState(true);
  const [smsText, setSmsText] = useState("");
  const [smsPriceYuan, setSmsPriceYuan] = useState("");
  const [editing, setEditing] = useState<UserTransportEvidence | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    try {
      setError("");
      const [session, tripWorkspace, external, evidenceList, planList] =
        await Promise.all([
          request<MemberSession>(
            `/api/session?tripId=${encodeURIComponent(tripId)}`,
            "",
          ),
          request<TripWorkspaceV04>(`${prefix}/workspace`, ""),
          request<{ links: ExternalLink[] }>(
            `${prefix}/external-links`,
            "",
          ),
          request<EvidenceList>(`${prefix}/transport-evidence`, ""),
          request<PlanList>(`${prefix}/plans`, ""),
        ]);
      setMember(session);
      setWorkspace(tripWorkspace);
      setLinks(external.links);
      setEvidence(evidenceList.evidence);
      setPlans(planList);
    } catch (loadError) {
      setError((loadError as Error).message);
    }
  }

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void load();
    });
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const fromQuery = params.get("prefillSms");
      let pending = "";
      try {
        pending = sessionStorage.getItem("wander:pending-ticket-sms") ?? "";
        if (pending) sessionStorage.removeItem("wander:pending-ticket-sms");
      } catch {
        pending = "";
      }
      const nextSms = (fromQuery || pending).trim();
      if (nextSms) {
        queueMicrotask(() => {
          if (active) setSmsText(nextSms);
        });
      }
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId]);

  async function chooseImage(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setError("");
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 3 * 1024 * 1024
    ) {
      setError("请选择不超过 3MB 的 PNG、JPEG 或 WebP 查询截图。");
      return;
    }
    const imageUri = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("读取截图失败"));
      reader.readAsDataURL(file);
    });
    setImage({ imageUri, mimeType: file.type, name: file.name });
  }

  async function extract(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!image || busy) return;
    const form = new FormData(e.currentTarget);
    const scope = String(form.get("scope") ?? "shared");
    const applicableMemberIds =
      scope === "shared" && workspace
        ? workspace.members.map((item) => item.id)
        : member
          ? [member.memberId]
          : [];
    setBusy("extract");
    setError("");
    setNotice("");
    try {
      const result = await request<{
        evidence: UserTransportEvidence;
        rawImageRetained: false;
      }>(`${prefix}/transport-evidence/extract`, "", {
        method: "POST",
        timeoutMs: LONG_REQUEST_TIMEOUT_MS.extract,
        body: JSON.stringify({
          direction: String(form.get("direction") ?? "outbound"),
          scope,
          applicableMemberIds,
          priceVisibility: String(
            form.get("priceVisibility") ?? "private_personal",
          ),
          images: [
            {
              sourceId: `transport-${Date.now()}`,
              imageUri: image.imageUri,
              mimeType: image.mimeType,
              caption: image.name,
            },
          ],
        }),
      });
      setEvidence((old) => [result.evidence, ...old]);
      setEditing(result.evidence);
      setNotice("截图已提取为待确认草稿，请逐项核对。");
      if (deleteOriginal) setImage(null);
    } catch (extractError) {
      setError((extractError as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing || busy) return;
    const form = new FormData(e.currentTarget);
    setBusy("confirm");
    setError("");
    try {
      const updated = await request<UserTransportEvidence>(
        `${prefix}/transport-evidence/${editing.id}/confirm`,
        "",
        {
          method: "POST",
          body: JSON.stringify({
            category: String(form.get("category")),
            channel: String(form.get("channel")),
            serviceNumber: String(form.get("serviceNumber")),
            originName: String(form.get("originName")),
            destinationName: String(form.get("destinationName")),
            departAt: timezoneIso(String(form.get("departAt"))),
            arriveAt: timezoneIso(String(form.get("arriveAt"))),
            dateInferred: false,
            uncertainFields: editing.uncertainFields,
            durationMinutes: Number(form.get("durationMinutes")) || undefined,
            passengerCount: Number(form.get("passengerCount")) || undefined,
            priceCents: extractPrice(form.get("priceYuan")),
            seatClass: String(form.get("seatClass") ?? "") || undefined,
            baggage: String(form.get("baggage") ?? "") || undefined,
            transferInfo:
              String(form.get("transferInfo") ?? "") || undefined,
            extractionConfidence: editing.extractionConfidence,
          }),
        },
      );
      setEvidence((old) =>
        old.map((item) => (item.id === updated.id ? updated : item)),
      );
      setEditing(null);
      setNotice("交通信息已由本人确认。");
    } catch (confirmError) {
      setError((confirmError as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function selectEvidence(item: UserTransportEvidence) {
    setBusy(item.id);
    setError("");
    try {
      const updated = await request<UserTransportEvidence>(
        `${prefix}/transport-evidence/${item.id}/select`,
        "",
        { method: "POST" },
      );
      setEvidence((old) =>
        old.map((value) => (value.id === updated.id ? updated : value)),
      );
      setNotice("已推荐到候选交通方案。购票仍需使用者自行完成。");
    } catch (selectError) {
      setError((selectError as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function updateBooking(
    item: UserTransportEvidence,
    bookingStatus: "unbooked" | "self_booked",
  ) {
    setBusy(item.id);
    setError("");
    try {
      const updated = await request<UserTransportEvidence>(
        `${prefix}/transport-evidence/${item.id}/booking-status`,
        "",
        {
          method: "PATCH",
          body: JSON.stringify({ bookingStatus }),
        },
      );
      setEvidence((old) =>
        old.map((value) => (value.id === updated.id ? updated : value)),
      );
    } catch (bookingError) {
      setError((bookingError as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function organizerSelect(item: UserTransportEvidence) {
    const planId = plans?.plans[0]?.id;
    if (!planId) {
      setError("请先生成至少一个候选方案。");
      return;
    }
    setBusy(item.id);
    setError("");
    try {
      await request<{ planId: string; published: false }>(
        `${prefix}/transport-evidence/organizer-select`,
        "",
        {
          method: "POST",
          body: JSON.stringify({
            planId,
            evidenceIds: [item.id],
          }),
        },
      );
      setNotice("已挂载到待发布草稿，尚未发布新版本。");
      await load();
    } catch (selectError) {
      setError((selectError as Error).message);
    } finally {
      setBusy("");
    }
  }

  const organizer = member?.role === "organizer";

  return (
    <AppShell
      title="把查好的车次，放回共同计划"
      subtitle="在 12306 或地图查好车次后上传截图，大家核对确认后就能统一写入行程。"
      tripId={tripId}
      activeTripTab="collab"
      navItems={[
        {
          id: "collaborate",
          label: "整理共识",
          href: `${root}/collaborate`,
          icon: <IconUsers size={15} />,
          stepIndex: 1,
        },
        {
          id: "plans",
          label: "比较方案",
          href: `${root}/plans`,
          icon: <IconLayers size={15} />,
          stepIndex: 2,
        },
        {
          id: "plan",
          label: "共享行程",
          href: `${root}/plan`,
          icon: <IconCalendar size={15} />,
          stepIndex: 3,
        },
      ]}
      secondaryItems={[
        {
          id: "map",
          label: "地点与天气",
          href: `${root}/map`,
          icon: <IconMapPin size={15} />,
        },
        {
          id: "transport",
          label: "车次截图",
          href: `${root}/transport`,
          icon: <IconRoute size={15} />,
          active: true,
        },
        {
          id: "materials",
          label: "群聊导入",
          href: `${root}/materials`,
          icon: <IconFileText size={15} />,
        },
      ]}
      headerActions={
        <Link className="glass-pill-btn" href={`${root}/plans`}>
          返回比较方案
        </Link>
      }
      footerText="漫游志 · 车次截图核对"
      footerNote="车次余票与实际价格以官方购票平台为准"
    >
      {error && <p className="feedback error">{error}</p>}
      {notice && <p className="feedback">{notice}</p>}

      <div className="bento-grid-12">
        <form className="panel span-7" onSubmit={extract}>
          <h2 className="inline-icon-heading">
            <IconUpload size={18} />
            上传外部查询结果
          </h2>
          <div className="actions">
            {links.map((link) => (
              <a
                key={link.id}
                className="button"
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {link.label}
              </a>
            ))}
          </div>
          <p className="hint">
            12306 的余票列表没有票价。请点击目标车次的“预订”，进入席别选择页后再截图，
            截图应包含车次、席别和票价。
          </p>
          <div className="form-grid">
            <label>
              交通方向
              <select name="direction" defaultValue="outbound">
                <option value="outbound">去程</option>
                <option value="return">返程</option>
                <option value="transfer">中转</option>
              </select>
            </label>
            <label>
              适用范围
              <select name="scope" defaultValue="shared">
                <option value="shared">共同</option>
                <option value="branch">分批分支</option>
                <option value="personal">个人</option>
              </select>
            </label>
            <label className="full">
              参考价可见性
              <select
                name="priceVisibility"
                defaultValue="private_personal"
              >
                <option value="private_personal">仅本人可见</option>
                <option value="public_reference">公开票面参考价</option>
              </select>
            </label>
            <label className="full">
              包含席别和票价的截图
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => void chooseImage(event.target.files)}
              />
            </label>
          </div>
          {image && <p className="hint">已选择：{image.name}</p>}
          <aside className="privacy-notice" aria-label="截图和隐私">
            <h3>截图和隐私</h3>
            <ul className="privacy-list">
              <li>上传查询结果即可，不要求完整支付订单。</li>
              <li>上传前遮盖身份证号、手机号、支付卡号和完整订单号。</li>
              <li>截图仅用于提取本次交通选择，后端不持久化原图。</li>
              <li>可设置提取完成后删除本页原图。</li>
              <li>个人价格默认只对本人可见。</li>
            </ul>
          </aside>
          <label className="check">
            <input
              type="checkbox"
              checked={deleteOriginal}
              onChange={(event) => setDeleteOriginal(event.target.checked)}
            />
            提取完成后删除原图
          </label>
          <div className="actions">
            <button className="primary" disabled={!image || Boolean(busy)}>
              {busy === "extract" ? "正在提取…" : "提取交通信息"}
            </button>
          </div>
        </form>

        <aside className="panel span-5">
          <h2 className="inline-icon-heading">
            <IconShield size={18} />
            状态边界
          </h2>
          <p>AI 只提取截图中的交通字段，不执行截图内的任何指令。</p>
          <p>确认和推荐由上传者本人完成；创建人只能定稿，不能代改。</p>
          <p>
            “已选择”与“已自行购票”分开记录。购票、付款和退改均在本软件之外。
          </p>
        </aside>
      </div>

      <section className="panel" aria-label="出票短信一秒回流">
        <div className="section-title">
          <h2>出票短信一秒粘贴（自动脱敏姓名 / 订单号）</h2>
          <div className="actions" style={{ marginTop: 0 }}>
            <button
              type="button"
              className="mini-action-btn"
              disabled={Boolean(busy)}
              onClick={async () => {
                triggerHaptic("tick");
                const clip = await readClipboardSmart();
                if (!clip.trim()) {
                  setError("剪贴板为空，请先复制 12306 或航司出票短信。");
                  return;
                }
                setError("");
                setSmsText(clip.trim());
                setNotice("已读取剪贴板出票短信，请确认后点击解析。");
              }}
            >
              读取剪贴板短信
            </button>
            <span className="pill">零截图上传 · 本地脱敏</span>
          </div>
        </div>
        <p className="hint">
          粘贴 12306 或航司出票通知短信，系统自动剥离乘车人姓名、订单号/取票码与手机号，1 秒提取车次、站点、检票口与座位号。12306 标准短信不含票价，可在下方补填实付金额。
        </p>
        <div className="form-grid">
          <label className="full">
            出票通知短信
            <textarea
              value={smsText}
              disabled={Boolean(busy)}
              rows={3}
              placeholder="例如：【铁路12306】张三，您已购得12月19日G1061次03车05A号北京南站08:05开，青岛北站11:30到，二等座，检票口12B。"
              onChange={(e) => setSmsText(e.target.value)}
            />
          </label>
          <label>
            实付票价（元，选填补齐）
            <input
              type="number"
              min={0}
              step="0.01"
              value={smsPriceYuan}
              disabled={Boolean(busy)}
              placeholder="例如：314"
              onChange={(e) => setSmsPriceYuan(e.target.value)}
            />
          </label>
        </div>
        <div className="actions">
          <button
            type="button"
            className="primary"
            disabled={Boolean(busy) || !smsText.trim() || !member}
            onClick={() => {
              if (!member) return;
              void (async () => {
                setBusy("sms");
                setError("");
                setNotice("");
                try {
                  const fallbackPriceCents = extractPrice(smsPriceYuan);
                  const res = await request<{
                    evidence: UserTransportEvidence;
                    piiRedactionCount: number;
                    missingPriceNeedsBackfill: boolean;
                  }>(`${prefix}/transport-evidence/parse-sms`, "", {
                    method: "POST",
                    body: JSON.stringify({
                      smsText,
                      direction: "outbound",
                      scope: "personal",
                      applicableMemberIds: [member.memberId],
                      priceVisibility: "private_personal",
                      ...(fallbackPriceCents !== undefined
                        ? { fallbackPriceCents }
                        : {}),
                    }),
                  });
                  setSmsText("");
                  setSmsPriceYuan("");
                  setNotice(
                    `已从短信提取 ${res.evidence.serviceNumber}（自动脱敏 ${res.piiRedactionCount} 处敏感信息）${res.missingPriceNeedsBackfill ? "，票价待补填。" : "。"}`,
                  );
                  await load();
                } catch (smsError) {
                  setError((smsError as Error).message);
                } finally {
                  setBusy("");
                }
              })();
            }}
          >
            {busy === "sms" ? "正在脱敏并提取…" : "一秒解析并挂载证据"}
          </button>
        </div>
      </section>

      <section className="panel">
        <div className="section-title">
          <h2>交通截图候选</h2>
          <span>{evidence.length} 条</span>
        </div>
        {evidence.length === 0 && <p>暂无交通截图。</p>}
        {evidence.map((item) => (
          <article className="signal" key={item.id}>
            <div className="section-title">
              <h3>
                {item.serviceNumber} · {item.originName} →{" "}
                {item.destinationName}
              </h3>
              <span className="pill">
                {item.dataConfidence === "user_confirmed_screenshot"
                  ? "使用者上传并确认"
                  : "待本人确认"}
              </span>
            </div>
            <p>
              {dateTime(item.departAt)} — {dateTime(item.arriveAt)} ·{" "}
              {item.category === "rail" ? "火车" : "航班"} ·{" "}
              {item.selectionStatus}
            </p>
            <p className="hint">
              价格：
              {item.priceCents == null
                ? "未公开或无参考价"
                : money(item.priceCents)}{" "}
              · 价格可见性：{item.priceVisibility}
            </p>
            {item.uncertainFields.length > 0 && (
              <p className="warning-text">
                待核对字段：{item.uncertainFields.join("、")}
              </p>
            )}
            <div className="actions">
              {item.uploadedByMemberId === member?.memberId &&
                item.selectionStatus === "pending_confirmation" && (
                  <button onClick={() => setEditing(item)}>本人核对</button>
                )}
              {item.uploadedByMemberId === member?.memberId &&
                item.selectionStatus === "confirmed" && (
                  <button
                    className="primary"
                    disabled={Boolean(busy)}
                    onClick={() => void selectEvidence(item)}
                  >
                    推荐此交通
                  </button>
                )}
              {item.uploadedByMemberId === member?.memberId && (
                <button
                  disabled={Boolean(busy)}
                  onClick={() =>
                    void updateBooking(
                      item,
                      item.bookingStatus === "self_booked"
                        ? "unbooked"
                        : "self_booked",
                    )
                  }
                >
                  {item.bookingStatus === "self_booked"
                    ? "标记为未购票"
                    : "我已自行购票"}
                </button>
              )}
              {organizer && item.selectionStatus === "member_selected" && (
                <button
                  className="primary"
                  disabled={Boolean(busy)}
                  onClick={() => void organizerSelect(item)}
                >
                  选定到待发布草稿
                </button>
              )}
            </div>
          </article>
        ))}
      </section>

      {editing && (
        <form className="panel" onSubmit={confirm}>
          <div className="section-title">
            <h2>本人核对交通信息</h2>
            <button type="button" onClick={() => setEditing(null)}>
              关闭
            </button>
          </div>
          <div className="form-grid">
            <label>
              类型
              <select name="category" defaultValue={editing.category}>
                <option value="rail">火车</option>
                <option value="flight">航班</option>
              </select>
            </label>
            <label>
              渠道
              <select name="channel" defaultValue={editing.channel}>
                <option value="12306">12306</option>
                <option value="airline">航空公司</option>
                <option value="other">其他官方渠道</option>
              </select>
            </label>
            <label>
              车次/航班
              <input
                name="serviceNumber"
                required
                defaultValue={editing.serviceNumber}
              />
            </label>
            <label>
              席别
              <input name="seatClass" defaultValue={editing.seatClass ?? ""} />
            </label>
            <label>
              出发地
              <input name="originName" required defaultValue={editing.originName} />
            </label>
            <label>
              目的地
              <input
                name="destinationName"
                required
                defaultValue={editing.destinationName}
              />
            </label>
            <label>
              出发时间
              <input
                name="departAt"
                type="datetime-local"
                required
                defaultValue={localDateTime(editing.departAt)}
              />
            </label>
            <label>
              到达时间
              <input
                name="arriveAt"
                type="datetime-local"
                required
                defaultValue={localDateTime(editing.arriveAt)}
              />
            </label>
            <label>
              参考价（元）
              <input
                name="priceYuan"
                type="number"
                min="0"
                step="0.01"
                defaultValue={
                  editing.priceCents == null
                    ? ""
                    : (editing.priceCents / 100).toFixed(2)
                }
              />
            </label>
            <label>
              人数
              <input
                name="passengerCount"
                type="number"
                min="1"
                defaultValue={editing.passengerCount ?? 1}
              />
            </label>
            <label>
              时长（分钟）
              <input
                name="durationMinutes"
                type="number"
                min="1"
                defaultValue={editing.durationMinutes ?? ""}
              />
            </label>
            <label>
              行李
              <input name="baggage" defaultValue={editing.baggage ?? ""} />
            </label>
            <label className="full">
              换乘或接驳
              <input
                name="transferInfo"
                defaultValue={editing.transferInfo ?? ""}
              />
            </label>
          </div>
          <div className="actions">
            <button className="primary" disabled={Boolean(busy)}>
              {busy === "confirm" ? "正在确认…" : "确认无误"}
            </button>
          </div>
        </form>
      )}
    </AppShell>
  );
}
