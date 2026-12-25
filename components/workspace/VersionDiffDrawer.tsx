"use client";

import { useMemo, useState } from "react";
import { IconGitBranch } from "@/components/ui-icons";
import { diffPlanVersions } from "@/lib/plan-version-diff";
import { dateTime, money } from "@/lib/web-client";
import type { FinalTripPlan, PlanVersionWithSnapshot } from "@/types/trip";

export function VersionDiffDrawer({
  versions,
  currentFinal,
  name,
}: {
  versions: PlanVersionWithSnapshot[];
  currentFinal: FinalTripPlan;
  name: (id: string | null) => string;
}) {
  const sortedVersions = useMemo(
    () => [...versions].sort((a, b) => b.version - a.version),
    [versions],
  );
  const [targetVer, setTargetVer] = useState<number | null>(null);
  const [baseVer, setBaseVer] = useState<number | null>(null);

  const selectedTarget = useMemo(
    () => sortedVersions.find((v) => v.version === targetVer) ?? null,
    [sortedVersions, targetVer],
  );
  const selectedBase = useMemo(
    () => sortedVersions.find((v) => v.version === baseVer) ?? null,
    [sortedVersions, baseVer],
  );

  const diff = useMemo(() => {
    if (!selectedBase?.snapshot || !selectedTarget?.snapshot) return null;
    return diffPlanVersions(selectedBase.snapshot, selectedTarget.snapshot);
  }, [selectedBase, selectedTarget]);

  function openVersion(versionNumber: number) {
    if (targetVer === versionNumber) {
      setTargetVer(null);
      setBaseVer(null);
      return;
    }
    setTargetVer(versionNumber);
    const prev = sortedVersions.find((v) => v.version < versionNumber);
    setBaseVer(prev ? prev.version : versionNumber);
  }

  return (
    <section className="panel feature-panel" aria-label="历史版本记录与对比">
      <div className="section-title">
        <h2 className="inline-icon-heading">
          <IconGitBranch size={18} />
          历史版本记录
        </h2>
        <span className="hint" style={{ padding: 0 }}>
          点击任意版本查看时间轴与人均费用对比
        </span>
      </div>

      <div className="version-cards-list">
        {sortedVersions.map((v) => {
          const isCurrent = v.version === currentFinal.version;
          const isSelected = targetVer === v.version;
          return (
            <button
              key={v.id}
              type="button"
              className={`task version-card-btn ${isSelected ? "is-selected" : ""}`}
              onClick={() => openVersion(v.version)}
            >
              <div className="version-card-head">
                <strong>
                  v{v.version}
                  {isCurrent ? " · 当前版本" : " · 历史版本"}
                </strong>
                <span>{isSelected ? "收起对比" : "查看改动"}</span>
              </div>
              <p>
                发布人：{name(v.publishedByMemberId)} · {dateTime(v.publishedAt)}
              </p>
            </button>
          );
        })}
      </div>

      {selectedTarget && (
        <div className="version-diff-box" role="region" aria-label="版本差异对比">
          <div className="version-diff-controls">
            <label>
              基准版本
              <select
                value={baseVer ?? selectedTarget.version}
                onChange={(e) => setBaseVer(Number(e.target.value))}
              >
                {sortedVersions.map((v) => (
                  <option key={v.id} value={v.version}>
                    v{v.version}
                  </option>
                ))}
              </select>
            </label>
            <span>→</span>
            <label>
              对比版本
              <select
                value={targetVer ?? selectedTarget.version}
                onChange={(e) => setTargetVer(Number(e.target.value))}
              >
                {sortedVersions.map((v) => (
                  <option key={v.id} value={v.version}>
                    v{v.version}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {!diff ? (
            <p className="muted">当前版本记录缺少完整快照数据，暂无法生成逐项对比。</p>
          ) : (
            <>
              <div className="version-diff-summary">
                {diff.summaryLines.map((line) => (
                  <span key={line} className="pill-badge">
                    {line}
                  </span>
                ))}
              </div>

              {diff.segmentChanges.length > 0 && (
                <div className="version-diff-section">
                  <h4>共同行程变更</h4>
                  {diff.segmentChanges.map((change) => (
                    <div
                      key={`${change.kind}-${change.id}`}
                      className={`diff-row diff-${change.kind}`}
                    >
                      <strong>
                        {change.kind === "added"
                          ? "+ 新增"
                          : change.kind === "removed"
                            ? "− 移除"
                            : "~ 调整"}
                        ：{change.title}
                      </strong>
                      <span>
                        {change.kind === "modified" && change.before && change.after
                          ? `${dateTime(change.before.startAt)} → ${dateTime(change.after.startAt)}（${change.fieldsChanged.join("、")}）`
                          : change.after
                            ? `${dateTime(change.after.startAt)} — ${dateTime(change.after.endAt)}`
                            : change.before
                              ? `${dateTime(change.before.startAt)} — ${dateTime(change.before.endAt)}`
                              : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {diff.branchChanges.length > 0 && (
                <div className="version-diff-section">
                  <h4>个人分支变更</h4>
                  {diff.branchChanges.map((change) => (
                    <div
                      key={`${change.kind}-${change.id}`}
                      className={`diff-row diff-${change.kind}`}
                    >
                      <strong>
                        {change.kind === "added"
                          ? "+ 新增分支"
                          : change.kind === "removed"
                            ? "− 移除分支"
                            : "~ 调整分支"}
                        ：{change.title}
                      </strong>
                      <span>{change.fieldsChanged.join("、")}</span>
                    </div>
                  ))}
                </div>
              )}

              {diff.memberCostDiffs.length > 0 && (
                <div className="version-diff-section">
                  <h4>人均费用变动</h4>
                  {diff.memberCostDiffs.map((cost) => (
                    <div key={cost.memberId} className="diff-row">
                      <span>{name(cost.memberId)}</span>
                      <strong
                        className={
                          cost.deltaCents > 0 ? "diff-cost-up" : "diff-cost-down"
                        }
                      >
                        {money(cost.beforeCents)} → {money(cost.afterCents)}（
                        {cost.deltaCents > 0 ? "+" : ""}
                        {money(cost.deltaCents)}）
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
