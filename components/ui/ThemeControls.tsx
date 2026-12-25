"use client";

import { useTheme } from "@/components/theme-provider";
import { IconMoon, IconSun } from "@/components/ui-icons";
import { ACCENT_KEYS, ACCENT_PALETTES, type AccentKey } from "@/lib/theme-accents";

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      className={compact ? "glass-icon-btn" : "glass-pill-btn"}
      onClick={toggleTheme}
      aria-label={isDark ? "切换到日间暖纸白模式" : "切换到夜间深炭黑模式"}
      title={isDark ? "切换日间模式" : "切换夜间模式"}
    >
      {isDark ? <IconSun size={16} /> : <IconMoon size={16} />}
      {!compact && <span>{isDark ? "日间" : "夜间"}</span>}
    </button>
  );
}

export function AccentSwatches({
  value,
  onChange,
  showAllOption = false,
  allActive = false,
  onSelectAll,
}: {
  value?: AccentKey;
  onChange?: (accent: AccentKey) => void;
  showAllOption?: boolean;
  allActive?: boolean;
  onSelectAll?: () => void;
}) {
  const { accent, setAccent } = useTheme();
  const current = value ?? accent;

  return (
    <div className="accent-swatch-bar" role="group" aria-label="目的地情绪主题色">
      {showAllOption && onSelectAll && (
        <button
          type="button"
          className={allActive ? "accent-chip active" : "accent-chip"}
          onClick={onSelectAll}
        >
          全部灵感
        </button>
      )}
      {ACCENT_KEYS.map((key) => {
        const item = ACCENT_PALETTES[key];
        const isActive = !allActive && current === key;
        return (
          <button
            key={key}
            type="button"
            className={isActive ? "accent-chip active" : "accent-chip"}
            aria-pressed={isActive}
            onClick={() => {
              setAccent(key);
              onChange?.(key);
            }}
          >
            <span
              className="accent-dot"
              style={{ backgroundColor: item.hex }}
              aria-hidden="true"
            />
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
