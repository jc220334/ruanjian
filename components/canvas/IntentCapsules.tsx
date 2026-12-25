"use client";

import {
  IconCamera,
  IconClock,
  IconShield,
  IconUtensils,
  IconWallet,
} from "@/components/ui-icons";
import type { QuickIntentKey } from "@/types/editorial-trip";

export const INTENT_OPTIONS: Array<{
  key: QuickIntentKey;
  label: string;
  prompt: string;
}> = [
  {
    key: "slower",
    label: "节奏放慢",
    prompt: "帮我把当天行程节奏放慢，留出喝咖啡发呆的时间",
  },
  {
    key: "indoor_rain",
    label: "避雨室内",
    prompt: "下午可能下雨，请切换为避雨室内美术馆与书店备选",
  },
  {
    key: "budget",
    label: "压缩预算",
    prompt: "帮我压缩今天的人均预算，优先零门票景点和地道平价小吃",
  },
  {
    key: "food",
    label: "地道美食",
    prompt: "补充一家本地人常去的口碑小馆",
  },
  {
    key: "photo",
    label: "黄金摄影",
    prompt: "增加一个适合日落蓝调时刻拍照的免费全景机位",
  },
];

function renderIcon(key: QuickIntentKey) {
  switch (key) {
    case "slower":
      return <IconClock size={14} />;
    case "indoor_rain":
      return <IconShield size={14} />;
    case "budget":
      return <IconWallet size={14} />;
    case "food":
      return <IconUtensils size={14} />;
    case "photo":
      return <IconCamera size={14} />;
  }
}

export function IntentCapsules({
  disabled,
  activeIntent,
  onTrigger,
}: {
  disabled?: boolean;
  activeIntent?: QuickIntentKey | null;
  onTrigger: (key: QuickIntentKey, prompt: string) => void;
}) {
  return (
    <div className="intent-capsules-row" role="group" aria-label="意图微调快捷胶囊">
      {INTENT_OPTIONS.map((opt) => (
        <button
          key={opt.key}
          type="button"
          disabled={disabled}
          className={
            activeIntent === opt.key
              ? "intent-capsule active"
              : "intent-capsule"
          }
          onClick={() => onTrigger(opt.key, opt.prompt)}
        >
          {renderIcon(opt.key)}
          <span>{opt.label}</span>
        </button>
      ))}
    </div>
  );
}
