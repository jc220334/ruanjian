"use client";

import { useEffect, useState, type FormEvent, type RefObject } from "react";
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
import {
  AmbientAura,
  MotionReveal,
  SpotlightCard,
} from "@/components/motion/MotionPrimitives";
import {
  IconArrowRight,
  IconCheck,
  IconCompass,
  IconSparkles,
  IconUsers,
} from "@/components/ui-icons";
import { money } from "@/lib/web-client";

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
  knowledgeCitations?: Array<{
    title: string;
    sourceTitle: string;
    checkedAt: string;
    confidence: "cached" | "estimated";
  }>;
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

  const completionSteps = [
    Boolean(titleDraft.trim()),
    Boolean(originDraft.trim()),
    Boolean(dateRange.start && dateRange.end),
    Boolean(organizerNameDraft.trim()),
    Boolean(preferencesDraft.trim() || destinationDraft.trim()),
  ];
  const completedCount = completionSteps.filter(Boolean).length;
  const completionPct = Math.round((completedCount / completionSteps.length) * 100);

  return (
    <section className="studio-composer-root">
      <AmbientAura className="studio-aura" />

      <div className="studio-composer-grid">
        <form className="studio-form-col" onSubmit={onCreate}>
          {/* 实时完成度进度条 */}
          <div className="studio-progress-card">
            <div className="studio-progress-meta">
              <div className="studio-progress-title">
                <span className="live-pulse-dot" aria-hidden="true" />
                <span>协作空间准备度</span>
              </div>
              <span className="studio-progress-pct tabular-nums">
                {completedCount} / {completionSteps.length} 项已就绪
              </span>
            </div>
            <div className="studio-progress-track" aria-hidden="true">
              <div
                className="studio-progress-fill"
                style={{ width: `${Math.max(12, completionPct)}%` }}
              />
            </div>
          </div>

          {/* 卡片一：行程与路线 */}
          <SpotlightCard className="studio-card">
            <header className="studio-card-head">
              <span className="studio-card-icon" aria-hidden="true">
                <IconCompass size={17} />
              </span>
              <div>
                <h2>行程与路线</h2>
                <p>确认出发地、目的地偏好与出行档期，创建后即可生成专属邀请链接。</p>
              </div>
            </header>

            <div className="studio-card-body">
              <label className="studio-field">
                <span className="studio-label">旅行名称</span>
                <input
                  name="title"
                  required
                  maxLength={80}
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  className="studio-input-lg"
                  placeholder="例如：五个人周末去青岛看海"
                />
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
          </SpotlightCard>

          {/* 卡片二：同行人、隐私预算与偏好 */}
          <SpotlightCard className="studio-card">
            <header className="studio-card-head">
              <span className="studio-card-icon is-coral" aria-hidden="true">
                <IconUsers size={17} />
              </span>
              <div>
                <h2>同行人与偏好</h2>
                <p>个人预算与年龄严格保密，同伴仅看到是否在各自预算范围内。</p>
              </div>
            </header>

            <div className="studio-card-body">
              <div className="studio-two-col">
                <TravelerAvatarStepper
                  count={countDraft}
                  invalid={invalidRecommendationFields.includes("count")}
                  onChange={(next) => {
                    onCountChange(next);
                    onClearRecommendationField("count");
                  }}
                />

                <label className="studio-field">
                  <span className="studio-label">你的昵称</span>
                  <input
                    name="name"
                    maxLength={20}
                    required
                    value={organizerNameDraft}
                    onChange={(e) => setOrganizerNameDraft(e.target.value)}
                    placeholder="例如：小张"
                  />
                </label>
              </div>

              <label className="studio-field">
                <span className="studio-label">
                  年龄
                  <span className="studio-optional-tag">选填 · 仅本人可见</span>
                </span>
                <input
                  name="age"
                  type="number"
                  min={6}
                  max={100}
                  step={1}
                  placeholder="例如：28（用于判断是否推荐骑行）"
                />
              </label>

              <PrivacyBudgetSlider
                value={createBudgetDraft}
                onChange={onCreateBudgetChange}
                placeholder="可留空"
              />

              <div className="studio-tag-block">
                <label className="studio-field">
                  <span className="studio-label">大家想玩什么</span>
                  <input
                    name="preferences"
                    value={preferencesDraft}
                    onChange={(event) => onPreferencesChange(event.target.value)}
                    placeholder="看海、拍照、地道小吃，或直接点选下方标签"
                  />
                </label>
                <div className="studio-chip-pool" aria-label="常用游玩偏好">
                  {PRESET_PREFERENCES.map((pref) => {
                    const tokens = preferencesDraft
                      .split(/[，,、]/)
                      .map((s) => s.trim())
                      .filter(Boolean);
                    const isPicked = tokens.includes(pref);
                    return (
                      <button
                        key={pref}
                        type="button"
                        aria-pressed={isPicked}
                        className={`studio-chip ${isPicked ? "is-picked" : ""}`}
                        onClick={() => {
                          const nextTokens = isPicked
                            ? tokens.filter((t) => t !== pref)
                            : [...tokens, pref];
                          onPreferencesChange(nextTokens.join("、"));
                        }}
                      >
                        {isPicked && <IconCheck size={12} />}
                        <span>{pref}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="studio-tag-block">
                <label className="studio-field">
                  <span className="studio-label">必须满足的时间或安排底线</span>
                  <input
                    name="constraint"
                    value={constraintDraft}
                    onChange={(event) => onConstraintChange(event.target.value)}
                    placeholder="例如：周日晚八点前必须回到家、少爬坡"
                  />
                </label>
                <div className="studio-chip-pool" aria-label="常见出行底线">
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
                        aria-pressed={isPicked}
                        className={`studio-chip is-constraint ${isPicked ? "is-picked" : ""}`}
                        onClick={() => {
                          const nextTokens = isPicked
                            ? tokens.filter((t) => t !== c)
                            : [...tokens, c];
                          onConstraintChange(nextTokens.join("；"));
                        }}
                      >
                        {isPicked && <IconCheck size={12} />}
                        <span>{c}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </SpotlightCard>

          {destinationRecommendationError && (
            <div className="recommendation-alert" role="alert" aria-live="assertive">
              <strong>推荐条件还不完整</strong>
              <p>{destinationRecommendationError}</p>
            </div>
          )}

          {/* 底部行动栏 */}
          <div className="studio-action-bar">
            <button
              type="submit"
              className="button primary studio-submit-btn"
              disabled={busy}
            >
              <span>{busy ? "正在创建空间…" : "建好旅行并邀请同伴"}</span>
              <IconArrowRight size={15} />
            </button>

            <button
              type="button"
              className={`studio-ai-btn ${destinationRecommendationBusy ? "ai-glow-border" : ""}`}
              disabled={destinationRecommendationBusy || busy}
              onClick={(event) =>
                onRecommendDestination(event.currentTarget.form)
              }
            >
              <IconSparkles size={15} />
              <span>
                {destinationRecommendationBusy
                  ? "正在匹配最佳城市…"
                  : "AI 帮我推荐城市"}
              </span>
            </button>
          </div>

          {destinationRecommendations.length > 0 && (
            <div className="studio-rec-grid">
              {destinationRecommendations.map((item, idx) => (
                <MotionReveal key={`${item.city}-${item.region}`} delay={idx * 60}>
                  <SpotlightCard className="studio-rec-card">
                    <div className="studio-rec-head">
                      <div>
                        <h3>{item.city}</h3>
                        <span className="studio-rec-theme">
                          {item.region} · {item.theme}
                        </span>
                      </div>
                      <span
                        className={`studio-rec-badge ${
                          item.withinBudget === true
                            ? "is-ok"
                            : item.withinBudget === false
                              ? "is-warn"
                              : ""
                        }`}
                      >
                        {item.withinBudget === null
                          ? "预算未填"
                          : item.withinBudget
                            ? "预算内"
                            : "略偏高"}
                      </span>
                    </div>
                    <p>{item.whyFit}</p>
                    <div className="studio-rec-meta tabular-nums">
                      <span>人均 {money(item.estimatedTotalPerPersonCents)}</span>
                      <span>交通 {money(item.estimatedTransportPerPersonCents)}</span>
                      {item.distanceKm !== null && (
                        <span>约 {item.distanceKm} km</span>
                      )}
                    </div>
                    <p className="studio-rec-sub">
                      {item.suggestedTransport} · 亮点：{item.highlights.join("、")}
                    </p>
                    {item.tradeoffs.length > 0 && (
                      <p className="studio-rec-warn">
                        留意：{item.tradeoffs.join("、")}
                      </p>
                    )}
                    {item.knowledgeCitations && item.knowledgeCitations.length > 0 && (
                      <p className="hint">
                        知识参考：
                        {item.knowledgeCitations
                          .map((citation) => citation.sourceTitle)
                          .join("、")}
                      </p>
                    )}
                    <button
                      type="button"
                      className="button primary studio-rec-pick"
                      onClick={() => onSelectRecommendedCity(item.city)}
                    >
                      选 {item.city} 作为目的地
                    </button>
                  </SpotlightCard>
                </MotionReveal>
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
