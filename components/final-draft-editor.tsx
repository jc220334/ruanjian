"use client";
import { useState } from "react";
import type { FinalizePlanResult } from "@/ai";
import type { TripWorkspaceV04 } from "@/types/trip";
import { request } from "@/lib/web-client";
import { createClientId } from "@/lib/client-id";
type Preview = Extract<FinalizePlanResult, { ok: true }> & {
  previewNotice: string;
  finalizationId: string;
};
const local = (value: string) =>
  new Date(Date.parse(value) + 8 * 3600000).toISOString().slice(0, 16);
const beijingIso = (ms: number) =>
  `${new Date(ms + 8 * 3600000).toISOString().slice(0, 16)}:00+08:00`;
const MINUTE = 60_000;
export function FinalDraftEditor({
  preview,
  workspace,
  baseVersion,
  onDirty,
  onSaved,
}: {
  preview: Preview;
  workspace: TripWorkspaceV04;
  baseVersion: number;
  onDirty: () => void;
  onSaved: (value: Preview) => void;
}) {
  const [segments, setSegments] = useState(preview.finalPlan.sharedSegments),
    [branches, setBranches] = useState(preview.finalPlan.branches),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const memberIds = workspace.members.map((m) => m.id);
  const [branchHint, setBranchHint] = useState("");
  /**
   * 为新个人分支推导不与该成员共同行程重叠的默认时间窗：
   * 从该成员最后一段共同行程结束时开始，最长 2 小时，不超过旅行结束时间。
   */
  function defaultBranchWindow(memberId: string) {
    const tripStart = Date.parse(workspace.trip.startAt);
    const tripEnd = Date.parse(workspace.trip.endAt);
    const ownSegments = segments.filter(
      (s) => !s.participantIds?.length || s.participantIds.includes(memberId),
    );
    const lastSharedEnd = ownSegments.reduce(
      (max, s) => Math.max(max, Date.parse(s.endAt)),
      tripStart,
    );
    const start = Math.ceil(lastSharedEnd / MINUTE) * MINUTE;
    const end = Math.min(start + 120 * MINUTE, tripEnd);
    if (end - start >= 15 * MINUTE) {
      return { startAt: beijingIso(start), endAt: beijingIso(end), fits: true };
    }
    const fallbackStart = Math.max(tripStart, tripEnd - 120 * MINUTE);
    return {
      startAt: beijingIso(fallbackStart),
      endAt: beijingIso(tripEnd),
      fits: false,
    };
  }
  /** 一键将最后一段共同行程提前最多 2 小时结束，并把重叠分支移到腾出的尾部窗口。 */
  function shortenLastSharedSegment() {
    if (!segments.length) return;
    const lastIndex = segments.length - 1;
    const last = segments[lastIndex];
    const lastStart = Date.parse(last.startAt);
    const lastEnd = Date.parse(last.endAt);
    const tripEnd = Date.parse(workspace.trip.endAt);
    const shift = Math.min(
      120 * MINUTE,
      Math.floor((lastEnd - lastStart) / 2 / MINUTE) * MINUTE,
    );
    if (shift < 15 * MINUTE) {
      setBranchHint("最后一段共同行程太短，无法自动提前结束，请手动调整。");
      return;
    }
    const newLastEnd = Math.floor((lastEnd - shift) / MINUTE) * MINUTE;
    const nextEndIso = beijingIso(newLastEnd);
    const tripEndIso = beijingIso(tripEnd);
    onDirty();
    setSegments((old) =>
      old.map((s, idx) => (idx === lastIndex ? { ...s, endAt: nextEndIso } : s)),
    );
    setBranches((old) =>
      old.map((b) => {
        const sharesParticipant =
          !last.participantIds?.length ||
          b.participantIds.some((id) => last.participantIds.includes(id));
        const overlapsLast =
          Date.parse(b.startAt) < lastEnd && lastStart < Date.parse(b.endAt);
        return sharesParticipant && overlapsLast
          ? { ...b, startAt: nextEndIso, endAt: tripEndIso }
          : b;
      }),
    );
    setBranchHint("");
  }
  async function save() {
    onDirty();
    setBusy(true);
    setError("");
    try {
      const result = await request<Preview>(
        `/api/trips/${workspace.trip.id}/plans/${preview.finalPlan.planId}/finalize`,
        "",
        {
          method: "POST",
          body: JSON.stringify({
            baseVersion,
            sharedSegments: segments,
            branches,
          }),
        },
      );
      onSaved(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>核对并编辑共同时间、个人返程分支</summary>
      <p className="hint">
        所有时间为北京时间。草稿不是已预订班次；调整后必须保存并通过服务端校验才可发布。个人分支不会自动改写任何成员的硬约束。
      </p>
      <fieldset
        disabled={busy}
        style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
      >
        {segments.map((s, i) => (
          <div className="signal" key={s.id}>
            <h3>{s.title}</h3>
            <div className="form-grid">
              <label>
                共同开始时间
                <input
                  type="datetime-local"
                  value={local(s.startAt)}
                  onChange={(e) => {
                    onDirty();
                    setSegments((old) =>
                      old.map((v, j) =>
                        j === i
                          ? {
                              ...v,
                              startAt: e.target.value
                                ? `${e.target.value}:00+08:00`
                                : v.startAt,
                            }
                          : v,
                      ),
                    );
                  }}
                />
              </label>
              <label>
                共同结束时间
                <input
                  type="datetime-local"
                  value={local(s.endAt)}
                  onChange={(e) => {
                    onDirty();
                    setSegments((old) =>
                      old.map((v, j) =>
                        j === i
                          ? {
                              ...v,
                              endAt: e.target.value
                                ? `${e.target.value}:00+08:00`
                                : v.endAt,
                            }
                          : v,
                      ),
                    );
                  }}
                />
              </label>
            </div>
          </div>
        ))}
        {branches.map((b, i) => (
          <div className="signal" key={b.id}>
            <label>
              分支名称
              <input
                value={b.title}
                onChange={(e) => {
                  onDirty();
                  setBranches((old) =>
                    old.map((v, j) =>
                      j === i ? { ...v, title: e.target.value } : v,
                    ),
                  );
                }}
              />
            </label>
            <label>
              成员
              <select
                value={b.participantIds[0]}
                onChange={(e) => {
                  onDirty();
                  const nextMember = e.target.value;
                  const slot = defaultBranchWindow(nextMember);
                  setBranches((old) =>
                    old.map((v, j) => {
                      if (j !== i) return v;
                      // 切换成员后，若原时间与新成员共同行程重叠，则重算默认窗口。
                      const overlaps = segments.some(
                        (s) =>
                          (!s.participantIds?.length ||
                            s.participantIds.includes(nextMember)) &&
                          Date.parse(s.startAt) < Date.parse(v.endAt) &&
                          Date.parse(v.startAt) < Date.parse(s.endAt),
                      );
                      return overlaps
                        ? {
                            ...v,
                            participantIds: [nextMember],
                            startAt: slot.startAt,
                            endAt: slot.endAt,
                          }
                        : { ...v, participantIds: [nextMember] };
                    }),
                  );
                }}
              >
                {workspace.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="form-grid">
              {(["startAt", "endAt"] as const).map((field) => (
                <label key={field}>
                  {field === "startAt" ? "分支出发时间" : "分支抵达时间"}
                  <input
                    type="datetime-local"
                    value={local(b[field])}
                    onChange={(e) => {
                      onDirty();
                      setBranches((old) =>
                        old.map((v, j) =>
                          j === i
                            ? {
                                ...v,
                                [field]: e.target.value
                                  ? `${e.target.value}:00+08:00`
                                  : v[field],
                              }
                            : v,
                        ),
                      );
                    }}
                  />
                </label>
              ))}
            </div>
            <button
              disabled={busy}
              onClick={() => {
                onDirty();
                setBranches((old) => old.filter((_, j) => i !== j));
              }}
            >
              移除分支
            </button>
          </div>
        ))}
        <div className="actions">
          <button
            disabled={busy || branches.length >= 40}
            onClick={() => {
              onDirty();
              const participant = memberIds[0];
              const slot = defaultBranchWindow(participant);
              setBranchHint(
                slot.fits
                  ? ""
                  : "共同行程已占满到旅行结束，新分支会与共同时间重叠：请先把最后一段共同行程的结束时间提前，再调整分支时间。",
              );
              setBranches((old) => [
                ...old,
                {
                  id: createClientId(),
                  kind: "return_transport",
                  title: "待核对的个人返程",
                  participantIds: [participant],
                  startAt: slot.startAt,
                  endAt: slot.endAt,
                  detail: "用户安排草稿，请核对实际交通和成员确认",
                  status: "planned",
                },
              ]);
            }}
          >
            添加个人返程分支
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? "正在校验…" : "保存草稿并重新校验"}
          </button>
        </div>
        {branchHint && (
          <div className="actions">
            <p className="hint">{branchHint}</p>
            {segments.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={shortenLastSharedSegment}
              >
                将最后一段共同行程提前 2 小时结束
              </button>
            )}
          </div>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="feedback error">
          {error}。修改已保留。
        </p>
      )}
    </details>
  );
}
