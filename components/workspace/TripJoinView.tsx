"use client";

import { useState, type FormEvent } from "react";
import { PrivacyBudgetSlider } from "@/components/journal/TravelWidgets";
import { dateTime } from "@/lib/web-client";
import type { InvitePreview, ParticipationMode } from "@/types/trip";

const JOIN_MODES: Array<{
  mode: ParticipationMode;
  label: string;
  desc: string;
}> = [
  {
    mode: "follow_group",
    label: "日常随大家",
    desc: "选餐厅、排座位随大家安排，涉及额外费用或个人信息时会提醒你确认。",
  },
  {
    mode: "delegated",
    label: "请发起人帮忙定日常",
    desc: "常规小事可由发起人代为确认，你随时可以调整；涉及费用或个人信息仍需本人确认。",
  },
  {
    mode: "active",
    label: "每项都自己看",
    desc: "喜欢一起商量每个细节。",
  },
];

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
  const [budgetDraft, setBudgetDraft] = useState("");
  const [participationMode, setParticipationMode] =
    useState<ParticipationMode>("follow_group");

  const recoverForm = (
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
  );

  if (!preview) {
    return recoverForm;
  }

  return (
    <div className="bento-grid-12">
      <form className="panel span-7" onSubmit={onJoin}>
        <div className="section-title">
          <h2>{preview.title}</h2>
          <span className="pill">30 秒极轻加入</span>
        </div>
        <p>
          {dateTime(preview.startAt)} — {dateTime(preview.endAt)} · 发起人：
          {preview.organizerName}
        </p>
        <label>
          你的昵称
          <input
            name="name"
            minLength={1}
            maxLength={20}
            required
            autoComplete="nickname"
            placeholder="大家平时怎么叫你"
          />
        </label>

        <label>
          4 位个人口令 PIN（选填，用于防爆破找回身份）
          <input
            name="pin"
            type="password"
            inputMode="numeric"
            pattern="\d{4}"
            maxLength={4}
            autoComplete="new-password"
            placeholder="避免 0000 / 1234 / 8888"
          />
        </label>

        <div className="join-quick-block">
          <PrivacyBudgetSlider
            value={budgetDraft}
            onChange={setBudgetDraft}
            label="个人预算上限（选填）"
            privacyBadge="仅自己可见 · 用来筛选合适方案"
            placeholder="可留空"
          />
          <small className="field-note">
            同伴仅看到方案是否在预算范围内，不会看到你的具体金额。
          </small>
        </div>

        <div className="join-quick-block">
          <span className="composer-field-caption">你希望怎么参与决定？</span>
          <input
            type="hidden"
            name="participationMode"
            value={participationMode}
          />
          <div className="join-mode-grid">
            {JOIN_MODES.map((item) => {
              const active = participationMode === item.mode;
              return (
                <button
                  key={item.mode}
                  type="button"
                  disabled={busy}
                  className={active ? "join-mode-card is-active" : "join-mode-card"}
                  onClick={() => setParticipationMode(item.mode)}
                >
                  <strong>{item.label}</strong>
                  <span>{item.desc}</span>
                </button>
              );
            })}
          </div>
        </div>

        <details className="field-spacer">
          <summary>选填：年龄（仅用于判断骑行资格，其他人不可见）</summary>
          <label className="field-spacer">
            年龄
            <input
              name="age"
              type="number"
              min={6}
              max={100}
              step={1}
              placeholder="例如：28"
              autoComplete="off"
            />
          </label>
        </details>

        <div className="actions">
          <button className="primary" disabled={busy}>
            {busy ? "正在加入…" : "加入旅行"}
          </button>
        </div>
      </form>
      {recoverForm}
    </div>
  );
}
