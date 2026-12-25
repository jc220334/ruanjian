"use client";

import { IconSparkles, IconUndo, IconX } from "@/components/ui-icons";
import {
  tripCanvasActions,
  useTripCanvasStore,
} from "@/stores/useTripCanvasStore";

export function UndoChangeBanner({
  onUndo,
}: {
  onUndo: () => void;
}) {
  const summary = useTripCanvasStore((s) => s.lastChangeSummary);
  const undoCount = useTripCanvasStore((s) => s.undoStack.length);

  if (!summary) return null;

  return (
    <div className="undo-change-banner" role="status">
      <div className="undo-change-text">
        <IconSparkles size={14} />
        <span>{summary}</span>
      </div>
      <div className="undo-change-actions">
        {undoCount > 0 && (
          <button type="button" className="undo-pill-btn" onClick={onUndo}>
            <IconUndo size={13} />
            撤销变更
          </button>
        )}
        <button
          type="button"
          className="undo-close-btn"
          aria-label="关闭变更摘要"
          onClick={() => tripCanvasActions.setLastChangeSummary(null)}
        >
          <IconX size={13} />
        </button>
      </div>
    </div>
  );
}
