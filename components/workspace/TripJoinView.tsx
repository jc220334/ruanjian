"use client";

import { useState, type FormEvent } from "react";
import { PrivacyBudgetSlider } from "@/components/journal/TravelWidgets";
import { dateTime } from "@/lib/web-client";
import type { InvitePreview, ParticipationMode } from "@/types/trip";

const JOIN_MODES: Array<{
  mode: ParticipationMode;
  emoji: string;
  label: string;
  desc: string;
}> = [
  {
    mode: "follow_group",
    emoji: "🛋️",
    label: "你们定，钱和隐私问我",
    desc: "推荐：选餐厅/选座位随大流，加钱或隐私一定等你确认。",
  },
  {
    mode: "delegated",
    emoji: "🤝",
    label: "授权发起人代理日常项",
    desc: "日常小事发起人可代签，随时可反悔撤销；钱和隐私不可代签。",
  },
  {
    mode: "active",
    emoji: "🙋",
    label: "我自己参与每项表态",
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

        <div className="join-quick-block">
          <PrivacyBudgetSlider
            value={budgetDraft}
            onChange={setBudgetDraft}
            label="悄悄话预算上限（选填）"
            privacyBadge="仅你和 AI 可见 · 不用在群里尴尬开口"
            placeholder="可留空"
          />
          <small className="field-note">
            同伴只会看到“预算内 / 略紧 / 超支”，绝看不到具体数字；AI 会自动帮你挡枪过滤超支方案。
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
                  <strong>
                    <span aria-hidden="true">{item.emoji}</span> {item.label}
                  </strong>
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
