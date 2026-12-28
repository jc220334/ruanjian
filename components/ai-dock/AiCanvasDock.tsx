"use client";

import { useState, type FormEvent } from "react";
import { IntentCapsules } from "@/components/canvas/IntentCapsules";
import { IconRotateCcw, IconSend, IconSparkles } from "@/components/ui-icons";
import { useTripCanvasStore } from "@/stores/useTripCanvasStore";
import type { QuickIntentKey } from "@/types/editorial-trip";

interface AiCanvasDockProps {
  activeDayIndex: number;
  activeIntent: QuickIntentKey | null;
  onTriggerIntent: (key: QuickIntentKey, prompt: string) => void;
  onSubmitPrompt: (prompt: string) => void;
  lastFailedPrompt: string | null;
  onRetryFailed: () => void;
}

export function AiCanvasDock({
  activeDayIndex,
  activeIntent,
  onTriggerIntent,
  onSubmitPrompt,
  lastFailedPrompt,
  onRetryFailed,
}: AiCanvasDockProps) {
  const [input, setInput] = useState("");
  const isGenerating = useTripCanvasStore((s) => s.isGenerating);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isGenerating) return;
    setInput("");
    onSubmitPrompt(trimmed);
  };

  return (
    <div className="ai-dock-wrap">
      {lastFailedPrompt && !isGenerating && (
        <div className="ai-dock-recovery glass-panel" role="alert">
          <span>上次调整中途中断，已保留当前已生成的行程。</span>
          <button
            type="button"
            className="mini-action-btn"
            onClick={onRetryFailed}
          >
            <IconRotateCcw size={13} />
            继续补全
          </button>
        </div>
      )}

      <div className="ai-dock-suggestions">
        <span className="ai-dock-sugg-label">快捷调整：</span>
        <IntentCapsules
          disabled={isGenerating}
          activeIntent={activeIntent}
          onTrigger={onTriggerIntent}
        />
      </div>

      <form
        className={`ai-dock-form ${isGenerating ? "ai-glow-border" : ""}`}
        onSubmit={handleSubmit}
      >
        <span className="ai-dock-badge">
          <IconSparkles size={14} />
          <span>Day {activeDayIndex}</span>
        </span>
        <input
          type="text"
          value={input}
          disabled={isGenerating}
          maxLength={200}
          placeholder={
            isGenerating
              ? "正在为你调整当天行程并在地图标出…"
              : "告诉 AI 你想怎么改，如：加一家海边咖啡或换成室内"
          }
          onChange={(e) => setInput(e.target.value)}
          aria-label="告诉 AI 如何调整行程"
        />
        <button
          type="submit"
          className="ai-dock-send"
          disabled={isGenerating || !input.trim()}
          aria-label="发送调整要求"
        >
          <IconSend size={14} />
          <span>{isGenerating ? "调整中…" : "调整"}</span>
        </button>
      </form>
    </div>
  );
}
