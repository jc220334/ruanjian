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
                  setBranches((old) =>
                    old.map((v, j) =>
                      j === i ? { ...v, participantIds: [e.target.value] } : v,
                    ),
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
        <button
          disabled={busy || branches.length >= 40}
          onClick={() => {
            onDirty();
            setBranches((old) => [
              ...old,
              {
                id: createClientId(),
                kind: "return_transport",
                title: "待核对的个人返程",
                participantIds: [memberIds[0]],
                startAt: workspace.trip.startAt,
                endAt: workspace.trip.endAt,
                detail: "用户安排草稿，请核对实际交通和成员确认",
                status: "planned",
              },
            ]);
          }}
        >
          添加个人返程分支
        </button>
        <button className="primary" disabled={busy} onClick={() => void save()}>
          {busy ? "正在校验…" : "保存草稿并重新校验"}
        </button>
      </fieldset>
      {error && (
        <p role="alert" className="feedback error">
          {error}。修改已保留。
        </p>
      )}
    </details>
  );
}
