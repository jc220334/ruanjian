"use client";

import type { FormEvent, RefObject } from "react";
import {
  DateRangePicker,
  getDefaultWeekendRange,
} from "@/components/journal/DateRangePicker";
import {
  JourneyComposerPreview,
  PRESET_CONSTRAINTS,
  PRESET_PREFERENCES,
  PrivacyBudgetSlider,
  RouteBoardingTicket,
  TravelerAvatarStepper,
} from "@/components/journal/TravelWidgets";
import { IconArrowRight, IconCompass, IconEdit } from "@/components/ui-icons";
import { money } from "@/lib/web-client";
import { useEffect, useState } from "react";

export type DestinationRecommendation = {
  city: string;
  region: string;
  theme: string;
  whyFit: string;
  estimatedTotalPerPersonCents: number;
  estimatedTransportPerPersonCents: number;
  suggestedTransport: string;
  highlights: string[];
  tradeoffs: string[];
  distanceKm: number | null;
  withinBudget: boolean | null;
  dataConfidence: "estimated";
  distanceSource: "straight_line_baidu_geocode" | null;
};

export function TripCreateComposer({
  destinationParam,
  templateParam,
  originDraft,
  onOriginChange,
  destinationDraft,
  onDestinationChange,
  countDraft,
  onCountChange,
  createBudgetDraft,
  onCreateBudgetChange,
  preferencesDraft,
  onPreferencesChange,
  constraintDraft,
  onConstraintChange,
  destinationInputRef,
  invalidRecommendationFields,
  onClearRecommendationField,
  destinationRecommendationError,
  destinationRecommendationBusy,
  destinationRecommendations,
  destinationRecommendationSummary,
  busy,
  onCreate,
  onRecommendDestination,
  onSelectRecommendedCity,
}: {
  destinationParam: string;
  templateParam: string;
  originDraft: string;
  onOriginChange: (v: string) => void;
  destinationDraft: string;
  onDestinationChange: (v: string) => void;
  countDraft: number;
  onCountChange: (v: number) => void;
  createBudgetDraft: string;
  onCreateBudgetChange: (v: string) => void;
  preferencesDraft: string;
  onPreferencesChange: (v: string) => void;
  constraintDraft: string;
  onConstraintChange: (v: string) => void;
  destinationInputRef: RefObject<HTMLInputElement | null>;
  invalidRecommendationFields: string[];
  onClearRecommendationField: (name: string) => void;
  destinationRecommendationError: string;
  destinationRecommendationBusy: boolean;
  destinationRecommendations: DestinationRecommendation[];
  destinationRecommendationSummary: string;
  busy: boolean;
  onCreate: (e: FormEvent<HTMLFormElement>) => void;
  onRecommendDestination: (form: HTMLFormElement | null) => void;
  onSelectRecommendedCity: (city: string) => void;
}) {
  const [dateRange, setDateRange] = useState<{ start: string; end: string }>({
    start: "",
    end: "",
  });

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      setDateRange((prev) =>
        prev.start && prev.end ? prev : getDefaultWeekendRange(),
      );
    });
    return () => window.cancelAnimationFrame(rafId);
  }, []);
  const [titleDraft, setTitleDraft] = useState(
    destinationParam
      ? `一起周末去${destinationParam}`
      : templateParam
        ? "周末同行新行程"
        : "",
  );
  const [organizerNameDraft, setOrganizerNameDraft] = useState("");

  return (
    <section className="composer-editorial-shell">
      <div className="composer-editorial-grid">
        <form className="composer-open-form" onSubmit={onCreate}>
          <header className="composer-open-head">
            <div className="composer-head-title-row">
              <span className="composer-compass-badge" aria-hidden="true">
                <IconCompass size={20} />
              </span>
              <div>
                <span className="composer-kicker-stamp">1 分钟发起同行计划</span>
                <h2>这次想和朋友去哪儿？</h2>
              </div>
            </div>
            <p className="composer-head-lead">
              填好出发地、时间和人数就能建好协作空间，点右侧实景邮票可随时切换目的地。
            </p>
          </header>

          <div className="composer-step-block">
            <div className="composer-step-head">
              <span className="composer-step-circle" aria-hidden="true">
                01
              </span>
              <span className="composer-step-title">路线与出行时间</span>
              <svg
                className="composer-wave-divider"
                viewBox="0 0 240 12"
                fill="none"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M 0 6 Q 15 1 30 6 T 60 6 T 90 6 T 120 6 T 150 6 T 180 6 T 210 6 T 240 6"
                  stroke="currentColor"
                  strokeWidth="1.4"
                />
              </svg>
            </div>

            <label className="composer-underline-field">
              <span className="composer-field-caption">旅行名称</span>
              <span className="composer-underline-input-wrap">
                <input
                  name="title"
                  required
                  maxLength={80}
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  className="composer-underline-input is-title"
                  placeholder="例如：五个人周末去青岛"
                />
                <IconEdit size={15} className="composer-input-trailing" />
              </span>
            </label>

            <RouteBoardingTicket
              origin={originDraft}
              originInvalid={invalidRecommendationFields.includes("origin")}
              onOriginChange={(next) => {
                onOriginChange(next);
                onClearRecommendationField("origin");
              }}
              destination={destinationDraft}
              onDestinationChange={(next) => onDestinationChange(next)}
              destinationInputRef={destinationInputRef}
            />

            <DateRangePicker
              startValue={dateRange.start}
              endValue={dateRange.end}
              invalid={
                invalidRecommendationFields.includes("start") ||
                invalidRecommendationFields.includes("end")
              }
              onChange={(next) => {
                setDateRange(next);
                onClearRecommendationField("start");
                onClearRecommendationField("end");
              }}
            />
          </div>

          <div className="composer-tear-divider" aria-hidden="true" />

          <div className="composer-step-block">
            <div className="composer-step-head">
              <span className="composer-step-circle is-coral" aria-hidden="true">
                02
              </span>
              <span className="composer-step-title">同行人、预算与偏好</span>
              <svg
                className="composer-wave-divider"
                viewBox="0 0 240 12"
                fill="none"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M 0 6 Q 15 1 30 6 T 60 6 T 90 6 T 120 6 T 150 6 T 180 6 T 210 6 T 240 6"
                  stroke="currentColor"
                  strokeWidth="1.4"
                />
              </svg>
            </div>

            <div className="composer-people-nick-row">
              <TravelerAvatarStepper
                count={countDraft}
                invalid={invalidRecommendationFields.includes("count")}
                onChange={(next) => {
                  onCountChange(next);
                  onClearRecommendationField("count");
                }}
              />

              <label className="composer-underline-field">
                <span className="composer-field-caption">你的昵称</span>
                <input
                  name="name"
                  maxLength={20}
                  required
                  value={organizerNameDraft}
                  onChange={(e) => setOrganizerNameDraft(e.target.value)}
                  className="composer-underline-input"
                  placeholder="例如：小张"
                />
              </label>
            </div>

            <label className="composer-underline-field">
              <span className="composer-field-caption">年龄（选填，用于判断能否骑行）</span>
              <input
                name="age"
                type="number"
                min={6}
                max={100}
                step={1}
                className="composer-underline-input"
                placeholder="例如：28"
              />
              <small className="field-note">
                仅用于判断单车或电瓶车骑行资格，同伴看不到具体年龄；不填则默认不推荐骑行。
              </small>
            </label>

            <PrivacyBudgetSlider
              value={createBudgetDraft}
              onChange={onCreateBudgetChange}
              placeholder="可留空"
            />

            <div className="composer-sticker-section">
              <label className="composer-underline-field">
                <span className="composer-field-caption">大家想玩什么</span>
                <input
                  name="preferences"
                  value={preferencesDraft}
                  className="composer-underline-input"
                  onChange={(event) => onPreferencesChange(event.target.value)}
                  placeholder="看海、拍照，或点选下方标签"
                />
              </label>
              <div className="composer-sticker-pool" aria-label="常用游玩偏好">
                {PRESET_PREFERENCES.map((pref, idx) => {
                  const tokens = preferencesDraft
                    .split(/[，,、]/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                  const isPicked = tokens.includes(pref);
                  return (
                    <button
                      key={pref}
                      type="button"
                      className={`composer-sticker ${isPicked ? "is-picked" : ""} ${idx % 2 === 1 ? "is-stamp-shape" : ""}`}
                      onClick={() => {
                        const nextTokens = isPicked
                          ? tokens.filter((t) => t !== pref)
                          : [...tokens, pref];
                        onPreferencesChange(nextTokens.join("、"));
                      }}
                    >
                      {isPicked ? "✓ " : "+ "}
                      {pref}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="composer-sticker-section">
              <label className="composer-underline-field">
                <span className="composer-field-caption">必须满足的时间或安排底线</span>
                <input
                  name="constraint"
                  value={constraintDraft}
                  className="composer-underline-input"
                  onChange={(event) => onConstraintChange(event.target.value)}
                  placeholder="例如：周日晚八点前必须回到家、少爬坡"
                />
              </label>
              <div className="composer-sticker-pool" aria-label="常见出行底线">
                {PRESET_CONSTRAINTS.map((c) => {
                  const tokens = constraintDraft
                    .split(/[；;]/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                  const isPicked = tokens.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      className={`composer-sticker is-coral-tint ${isPicked ? "is-picked" : ""}`}
                      onClick={() => {
                        const nextTokens = isPicked
                          ? tokens.filter((t) => t !== c)
                          : [...tokens, c];
                        onConstraintChange(nextTokens.join("；"));
                      }}
                    >
                      {isPicked ? "✓ " : "+ "}
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {destinationRecommendationError && (
            <div className="recommendation-alert" role="alert" aria-live="assertive">
              <strong>推荐条件还不完整</strong>
              <p>{destinationRecommendationError}</p>
            </div>
          )}

          <div className="composer-open-actions">
            <button className="composer-submit-pill" disabled={busy}>
              <span>{busy ? "正在创建…" : "建好旅行并邀请同伴"}</span>
              <IconArrowRight size={16} />
            </button>
            <button
              type="button"
              className="composer-recommend-link"
              disabled={destinationRecommendationBusy || busy}
              onClick={(event) =>
                onRecommendDestination(event.currentTarget.form)
              }
            >
              {destinationRecommendationBusy
                ? "正在帮你想去哪…"
                : "还没想好去哪，帮我推荐城市"}
            </button>
          </div>

          {destinationRecommendations.length > 0 && (
            <div className="signal-grid" style={{ marginTop: "0.75rem" }}>
              {destinationRecommendations.map((item) => (
                <article className="signal" key={`${item.city}-${item.region}`}>
                  <div className="section-title">
                    <h3>
                      {item.city} · {item.theme}
                    </h3>
                    <span className="pill">
                      {item.withinBudget === null
                        ? "预算未填"
                        : item.withinBudget
                          ? "预算内"
                          : "可能偏高"}
                    </span>
                  </div>
                  <p>{item.whyFit}</p>
                  <p className="hint">
                    参考人均 {money(item.estimatedTotalPerPersonCents)} · 交通{" "}
                    {money(item.estimatedTransportPerPersonCents)}
                    {item.distanceKm === null
                      ? ""
                      : ` · 距离约 ${item.distanceKm} 公里`}
                  </p>
                  <p className="hint">
                    建议交通：{item.suggestedTransport} · 亮点：
                    {item.highlights.join("、")}
                  </p>
                  {item.tradeoffs.length > 0 && (
                    <p className="warning-text">
                      留意：{item.tradeoffs.join("、")}
                    </p>
                  )}
                  <button
                    type="button"
                    className="primary"
                    onClick={() => onSelectRecommendedCity(item.city)}
                  >
                    选 {item.city} 作为目的地
                  </button>
                </article>
              ))}
            </div>
          )}
          {destinationRecommendationSummary && (
            <p className="hint">{destinationRecommendationSummary}</p>
          )}
        </form>

        <JourneyComposerPreview
          origin={originDraft}
          destination={destinationDraft}
          memberCount={countDraft}
          onPickDestination={(city) => onDestinationChange(city)}
          title={titleDraft}
          organizerName={organizerNameDraft}
          startAt={dateRange.start}
          endAt={dateRange.end}
          budget={createBudgetDraft}
          preferences={preferencesDraft}
        />
      </div>
    </section>
  );
}
