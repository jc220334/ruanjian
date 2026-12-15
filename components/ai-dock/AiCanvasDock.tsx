"use client";

import { useState, type FormEvent } from "react";
import { IconRotateCcw, IconSend, IconSparkles } from "@/components/ui-icons";
import { useTripCanvasStore } from "@/stores/useTripCanvasStore";

interface AiCanvasDockProps {
  activeDayIndex: number;
  onSubmitPrompt: (prompt: string) => void;
  lastFailedPrompt: string | null;
  onRetryFailed: () => void;
}

export function AiCanvasDock({
  activeDayIndex,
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
          <span>流式编排未完整结束，已保留当前行程卡片。</span>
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

      <form className="ai-dock-form glass-panel" onSubmit={handleSubmit}>
        <span className="ai-dock-badge">
          <IconSparkles size={15} />
          <span>Day {activeDayIndex}</span>
        </span>
        <input
          type="text"
          value={input}
          disabled={isGenerating}
          maxLength={200}
          placeholder={
            isGenerating
              ? "正在流式编排节点并同步落点到地图…"
              : "输入想法直接微调行程，例如：加入海边日落咖啡 / 换成室内展馆"
          }
          onChange={(e) => setInput(e.target.value)}
          aria-label="AI 行程微调输入框"
        />
        <button
          type="submit"
          className="ai-dock-send"
          disabled={isGenerating || !input.trim()}
          aria-label="发送编排指令"
        >
          <IconSend size={15} />
          <span>{isGenerating ? "编排中…" : "编排"}</span>
        </button>
      </form>
    </div>
  );
}
