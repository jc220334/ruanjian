"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";

/**
 * 极轻柔环境极光 + 径向渐隐点阵建筑网格（Stripe / Linear 氛围层）
 */
export function AmbientAura({ className = "" }: { className?: string }) {
  return (
    <div className={`ambient-aura-root ${className}`} aria-hidden="true">
      <div className="ambient-aura-orb ambient-aura-orb-a" />
      <div className="ambient-aura-orb ambient-aura-orb-b" />
      <div className="ambient-aura-grid" />
    </div>
  );
}

/**
 * 滚动渐进编排容器（带安全兜底，确保内容永不因 IO 异常永久隐藏）
 */
export function MotionReveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (
      typeof window === "undefined" ||
      typeof IntersectionObserver === "undefined"
    ) {
      const raf = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(raf);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.06, rootMargin: "0px 0px -24px 0px" },
    );
    observer.observe(el);

    const fallback = window.setTimeout(() => setVisible(true), 600);
    return () => {
      observer.disconnect();
      window.clearTimeout(fallback);
    };
  }, []);

  return (
    <div
      ref={ref}
      className={`motion-reveal ${visible ? "is-visible" : ""} ${className}`}
      style={{ ["--reveal-delay" as string]: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

/**
 * Linear / Raycast 风格鼠标追踪微光卡片（rAF 节流，GPU 零抖动）
 */
export function SpotlightCard({
  children,
  className = "",
  onMouseMove,
  onMouseLeave,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const handleMove = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      onMouseMove?.(e);
      const el = ref.current;
      if (!el) return;
      const clientX = e.clientX;
      const clientY = e.clientY;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        el.style.setProperty("--mx", `${clientX - rect.left}px`);
        el.style.setProperty("--my", `${clientY - rect.top}px`);
        rafRef.current = null;
      });
    },
    [onMouseMove],
  );

  const handleLeave = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      onMouseLeave?.(e);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    },
    [onMouseLeave],
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <div
      ref={ref}
      className={`spotlight-card ${className}`}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      {...rest}
    >
      {children}
    </div>
  );
}

/**
 * Apple / Vercel 级物理弹簧滑动分段 Tab 栏
 */
export function SlidingTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className = "",
}: {
  items: Array<{ key: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{
    x: number;
    w: number;
    ready: boolean;
  }>({ x: 0, w: 0, ready: false });

  const updateIndicator = useCallback(() => {
    const activeBtn = btnRefs.current[value];
    if (!activeBtn) return;
    setIndicator({
      x: activeBtn.offsetLeft,
      w: activeBtn.offsetWidth,
      ready: true,
    });
  }, [value]);

  useLayoutEffect(() => {
    updateIndicator();
  }, [updateIndicator, items.length]);

  useEffect(() => {
    window.addEventListener("resize", updateIndicator);
    return () => window.removeEventListener("resize", updateIndicator);
  }, [updateIndicator]);

  return (
    <div
      ref={containerRef}
      className={`sliding-tabs-root ${className}`}
      role="tablist"
      aria-label={ariaLabel}
    >
      <span
        className="sliding-tabs-indicator"
        aria-hidden="true"
        style={{
          transform: `translate3d(${indicator.x}px, 0, 0)`,
          width: `${indicator.w}px`,
          opacity: indicator.ready ? 1 : 0,
        }}
      />
      {items.map((item) => {
        const active = item.key === value;
        return (
          <button
            key={item.key}
            ref={(el) => {
              btnRefs.current[item.key] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            className={`sliding-tab-item ${active ? "is-active" : ""}`}
            onClick={() => onChange(item.key)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
