"use client";

import type { FormEvent } from "react";
import { dateTime } from "@/lib/web-client";
import type { InvitePreview } from "@/types/trip";

export function TripJoinView({
  preview,
  busy,
  recoveryInput,
  onRecoveryInputChange,
  onJoin,
  onRecover,
}: {
  preview: InvitePreview | null;
  busy: boolean;
  recoveryInput: string;
  onRecoveryInputChange: (val: string) => void;
  onJoin: (e: FormEvent<HTMLFormElement>) => void;
  onRecover: (e: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <div className="bento-grid-12">
      {preview && (
        <form className="panel span-7" onSubmit={onJoin}>
          <h2>{preview.title}</h2>
          <p>
            {dateTime(preview.startAt)} — {dateTime(preview.endAt)}
          </p>
          <p>发起人：{preview.organizerName}</p>
          <label>
            你的昵称
            <input
              name="name"
              minLength={1}
              maxLength={20}
              required
              autoComplete="nickname"
            />
          </label>
          <label className="field-spacer">
            年龄（选填，用于判断骑行资格）
            <input
              name="age"
              type="number"
              min={6}
              max={100}
              step={1}
              placeholder="例如：28"
              autoComplete="off"
            />
            <small className="field-note">
              其他同伴看不到具体年龄；留空则默认不推荐骑行安排。
            </small>
          </label>
          <p className="hint">
            加入后即可看到大家的需求并参与三套方案表态。
          </p>
          <button className="primary" disabled={busy}>
            {busy ? "正在加入…" : "加入旅行"}
          </button>
        </form>
      )}
      <form
        className={preview ? "panel span-5" : "panel narrow"}
        onSubmit={onRecover}
      >
        <h2>之前加入过？用恢复码找回</h2>
        <p className="hint">
          输入之前保存的 12 位身份恢复码，就能直接恢复原来的成员视角。
        </p>
        <label>
          身份恢复码
          <input
            value={recoveryInput}
            disabled={busy}
            required
            placeholder="例如：AB12-CD34-EF56"
            onChange={(e) => onRecoveryInputChange(e.target.value)}
          />
        </label>
        <div className="actions">
          <button className="primary" disabled={busy || !recoveryInput.trim()}>
            {busy ? "正在找回…" : "找回身份"}
          </button>
        </div>
      </form>
    </div>
  );
}
