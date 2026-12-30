"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { IconArrowRight, IconX } from "@/components/ui-icons";
import { buildGuideSnapshot } from "@/lib/assistant/guide-engine";
import {
  consumePendingSpotlight,
  savePendingSpotlight,
  triggerSpotlight,
} from "@/lib/assistant/spotlight";
import {
  ASSISTANT_DISMISSED_BUBBLES_KEY,
  ASSISTANT_DOCK_KEY,
  ASSISTANT_PREFS_KEY,
  type AssistantDock,
  type AssistantPrefs,
  type GuideActionTarget,
} from "@/lib/assistant/types";
import { SeagullMascot } from "./SeagullMascot";
import { useAssistantContext } from "./useAssistantContext";
import s from "./assistant.module.css";

const DEFAULT_PREFS: AssistantPrefs = {
  muted: false,
  participantFocus: false,
};

const DEFAULT_DOCK: AssistantDock = {
  side: "right",
  offsetY: 22,
};

const POKE_QUIPS = [
  "嘎~ 路线我都帮你盯紧啦！",
  "咔嚓！帮你拍下旅行好心情~",
  "个人预算只给你自己看，放心填就好~",
  "背好小相机，随时准备出发！",
  "有拿不准的事就点开我看看~",
];

function readPrefs(): AssistantPrefs {
  try {
    const raw = localStorage.getItem(ASSISTANT_PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<AssistantPrefs>;
    return {
      muted: Boolean(parsed.muted),
      participantFocus: Boolean(parsed.participantFocus),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function readDock(): AssistantDock {
  try {
    const raw = localStorage.getItem(ASSISTANT_DOCK_KEY);
    if (!raw) return DEFAULT_DOCK;
    const parsed = JSON.parse(raw) as Partial<AssistantDock>;
    return {
      side: parsed.side === "left" ? "left" : "right",
      offsetY:
        typeof parsed.offsetY === "number" && Number.isFinite(parsed.offsetY)
          ? parsed.offsetY
          : DEFAULT_DOCK.offsetY,
    };
  } catch {
    return DEFAULT_DOCK;
  }
}

function readDismissedBubbles(): Set<string> {
  try {
    const raw = sessionStorage.getItem(ASSISTANT_DISMISSED_BUBBLES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((v): v is string => typeof v === "string"))
      : new Set();
  } catch {
    return new Set();
  }
}

function clampOffsetY(offsetY: number): number {
  if (typeof window === "undefined") return offsetY;
  const maxOffset = Math.max(16, window.innerHeight - 112);
  return Math.min(Math.max(16, offsetY), maxOffset);
}

export function TripGuideAssistant() {
  const router = useRouter();
  const ctx = useAssistantContext();

  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<AssistantPrefs>(DEFAULT_PREFS);
  const [dock, setDock] = useState<AssistantDock>(DEFAULT_DOCK);
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(() => new Set());
  const [isDragging, setIsDragging] = useState(false);
  const [dragPos, setDragPos] = useState<{ left: number; top: number } | null>(null);
  const [poked, setPoked] = useState(false);
  const [quip, setQuip] = useState<string | null>(null);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origLeft: number;
    origTop: number;
    moved: boolean;
  } | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const pokeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quipIndexRef = useRef(0);
  const spotlightCleanupRef = useRef<(() => void) | null>(null);

  // 客户端安全初始化本地偏好、停靠位置与本会话已关闭气泡
  useEffect(() => {
    const timer = setTimeout(() => {
      setPrefs(readPrefs());
      setDock(readDock());
      setDismissedKeys(readDismissedBubbles());
      setMounted(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const snapshot = useMemo(
    () =>
      buildGuideSnapshot({
        pageType: ctx.pageType,
        tripId: ctx.tripId,
        authenticated: ctx.authenticated,
        member: ctx.member,
        workspace: ctx.workspace,
        plans: ctx.plans,
        negotiation: ctx.negotiation,
        notifications: ctx.notifications,
        muted: prefs.muted,
      }),
    [
      ctx.authenticated,
      ctx.member,
      ctx.negotiation,
      ctx.notifications,
      ctx.pageType,
      ctx.plans,
      ctx.tripId,
      ctx.workspace,
      prefs.muted,
    ],
  );

  const isAuthRoute =
    ctx.pathname === "/auth" || ctx.pathname.startsWith("/auth/");

  // 同步参与者专注模式属性到 <html>
  useEffect(() => {
    if (!mounted) return;
    const active =
      !isAuthRoute &&
      prefs.participantFocus &&
      snapshot.isTripContext &&
      snapshot.visible;
    if (active) {
      document.documentElement.dataset.participantFocus = "true";
    } else {
      delete document.documentElement.dataset.participantFocus;
    }
    return () => {
      delete document.documentElement.dataset.participantFocus;
    };
  }, [
    isAuthRoute,
    mounted,
    prefs.participantFocus,
    snapshot.isTripContext,
    snapshot.visible,
  ]);

  // 窗口缩放时重新钳制垂直位置
  useEffect(() => {
    if (!mounted) return;
    const onResize = () => {
      setDock((prev) => ({
        ...prev,
        offsetY: clampOffsetY(prev.offsetY),
      }));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [mounted]);

  // 跨页导航完成后自动消费并触发聚光定位
  useEffect(() => {
    if (!mounted) return;
    const pending = consumePendingSpotlight();
    if (!pending) return;
    spotlightCleanupRef.current?.();
    spotlightCleanupRef.current = triggerSpotlight(pending);
    return () => {
      spotlightCleanupRef.current?.();
      spotlightCleanupRef.current = null;
    };
  }, [mounted, ctx.pathname]);

  // Escape 关闭面板
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    return () => {
      if (pokeTimerRef.current) clearTimeout(pokeTimerRef.current);
      spotlightCleanupRef.current?.();
    };
  }, []);

  const updatePrefs = useCallback((patch: Partial<AssistantPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(ASSISTANT_PREFS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const dismissBubble = useCallback((key: string | null) => {
    if (!key) return;
    setDismissedKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      try {
        sessionStorage.setItem(
          ASSISTANT_DISMISSED_BUBBLES_KEY,
          JSON.stringify(Array.from(next)),
        );
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const triggerPoke = useCallback(() => {
    setPoked(true);
    const nextQuip = POKE_QUIPS[quipIndexRef.current % POKE_QUIPS.length];
    quipIndexRef.current += 1;
    setQuip(nextQuip);
    if (pokeTimerRef.current) clearTimeout(pokeTimerRef.current);
    pokeTimerRef.current = setTimeout(() => {
      setPoked(false);
    }, 1300);
  }, []);

  const runAction = useCallback(
    (target: GuideActionTarget) => {
      dismissBubble(snapshot.bubbleKey);
      setOpen(false);

      const cleanCurrent = ctx.pathname.replace(/\/+$/, "") || "/";
      const targetPath = target.href
        ? target.href.split("?")[0]?.split("#")[0]?.replace(/\/+$/, "") || "/"
        : cleanCurrent;

      if (target.href && targetPath !== cleanCurrent) {
        if (target.spotlight) {
          savePendingSpotlight(target.spotlight);
        }
        router.push(target.href);
        return;
      }

      if (target.spotlight) {
        spotlightCleanupRef.current?.();
        spotlightCleanupRef.current = triggerSpotlight(target.spotlight);
      }
    },
    [ctx.pathname, dismissBubble, router, snapshot.bubbleKey],
  );

  const togglePanel = useCallback(() => {
    dismissBubble(snapshot.bubbleKey);
    setOpen((prev) => !prev);
  }, [dismissBubble, snapshot.bubbleKey]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (typeof window !== "undefined" && window.innerWidth <= 900) {
      return;
    }
    const btnRect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: btnRect.left,
      origTop: btnRect.top,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    setIsDragging(true);
    setOpen(false);
    const maxLeft = Math.max(12, window.innerWidth - 96);
    const maxTop = Math.max(12, window.innerHeight - 96);
    setDragPos({
      left: Math.min(Math.max(12, drag.origLeft + dx), maxLeft),
      top: Math.min(Math.max(12, drag.origTop + dy), maxTop),
    });
  };

  const finishDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (!drag.moved) {
      return;
    }

    setIsDragging(false);
    const btnRect = e.currentTarget.getBoundingClientRect();
    const centerX = btnRect.left + btnRect.width / 2;
    const side: AssistantDock["side"] =
      centerX < window.innerWidth / 2 ? "left" : "right";
    const offsetY = clampOffsetY(window.innerHeight - btnRect.bottom);
    const nextDock = { side, offsetY };
    setDock(nextDock);
    setDragPos(null);
    try {
      localStorage.setItem(ASSISTANT_DOCK_KEY, JSON.stringify(nextDock));
    } catch {
      // ignore storage errors
    }
  };

  const handleLauncherClick = () => {
    if (isDragging) return;
    togglePanel();
  };

  if (!mounted || !snapshot.visible || isAuthRoute) {
    return null;
  }

  const showBubble =
    !open &&
    !isDragging &&
    !ctx.loading &&
    !prefs.muted &&
    Boolean(snapshot.bubbleKey) &&
    Boolean(snapshot.bubbleText) &&
    !dismissedKeys.has(snapshot.bubbleKey as string);

  const hasMobileBottomBar = ctx.pageType === "negotiation";

  const dockStyle = dragPos
    ? { left: `${dragPos.left}px`, top: `${dragPos.top}px` }
    : dock.side === "left"
      ? { left: "18px", bottom: `${clampOffsetY(dock.offsetY)}px` }
      : { right: "18px", bottom: `${clampOffsetY(dock.offsetY)}px` };

  const dockClass = [
    s.dock,
    dock.side === "left" ? s.dockLeft : s.dockRight,
    isDragging ? s.dockDragging : "",
    hasMobileBottomBar ? s.dockWithBottomBar : "",
  ]
    .filter(Boolean)
    .join(" ");

  const focusActive = prefs.participantFocus && snapshot.isTripContext;

  return (
    <>
      {focusActive && (
        <div
          className={`${s.focusBanner} ${
            hasMobileBottomBar ? s.focusBannerWithBottomBar : ""
          }`}
          role="status"
        >
          <span>专注模式已开启 · 已收起次级与组织者面板</span>
          <button
            type="button"
            className={s.focusBannerBtn}
            onClick={() => updatePrefs({ participantFocus: false })}
          >
            恢复完整视图
          </button>
        </div>
      )}

      <div ref={dockRef} className={dockClass} style={dockStyle}>
        {open && (
          <section
            className={s.panel}
            role="dialog"
            aria-label="漫游小鸥向导面板"
          >
            <header className={s.panelHeader}>
              <button
                type="button"
                className={s.panelMascotBtn}
                onClick={triggerPoke}
                title="戳一戳小鸥"
                aria-label="戳一戳小鸥"
              >
                <SeagullMascot
                  mood={snapshot.mood}
                  poked={poked}
                  size={48}
                  facing={dock.side === "left" ? "right" : "left"}
                />
              </button>

              <div className={s.panelTitleBox}>
                <div className={s.panelTitleRow}>
                  <span className={s.panelTitle}>漫游小鸥</span>
                  <span
                    className={`${s.rolePill} ${
                      snapshot.role === "guest" ? s.rolePillGuest : ""
                    }`}
                  >
                    {snapshot.roleLabel}
                  </span>
                </div>
                <span className={s.panelSubtitle}>
                  当前：{snapshot.pageTitle}
                </span>
              </div>

              <div className={s.iconTools}>
                <button
                  type="button"
                  className={`${s.toolBtn} ${prefs.muted ? s.toolBtnActive : ""}`}
                  title={prefs.muted ? "开启提醒" : "安静休息"}
                  aria-label={prefs.muted ? "开启提醒" : "安静休息"}
                  onClick={() => updatePrefs({ muted: !prefs.muted })}
                >
                  {prefs.muted ? "☾" : "🔔"}
                </button>
                <button
                  type="button"
                  className={s.toolBtn}
                  title="收起面板"
                  aria-label="收起面板"
                  onClick={() => setOpen(false)}
                >
                  <IconX size={15} />
                </button>
              </div>
            </header>

            {quip && (
              <div className={s.quipBar} role="status">
                {quip}
              </div>
            )}

            {snapshot.stages.length > 0 && (
              <div className={s.stageBar} aria-label="旅行协作阶段">
                {snapshot.stages.map((st) => (
                  <div
                    key={st.id}
                    className={`${s.stageItem} ${
                      st.status === "done"
                        ? s.stageDone
                        : st.status === "current"
                          ? s.stageCurrent
                          : ""
                    }`}
                  >
                    <span className={s.stageDot} />
                    <span className={s.stageLabel}>{st.label}</span>
                  </div>
                ))}
              </div>
            )}

            {snapshot.celebrationBanner && (
              <div className={s.celebrateCard}>
                🎉 {snapshot.celebrationBanner}
              </div>
            )}

            {snapshot.primaryTask && !snapshot.allDoneForRole && (
              <div className={s.primaryCard}>
                <span className={s.primaryKicker}>现在只做这一件事</span>
                <div className={s.primaryTitle}>
                  {snapshot.primaryTask.title}
                </div>
                <p className={s.primaryDetail}>{snapshot.primaryTask.detail}</p>
                {(snapshot.primaryTask.target.href ||
                  snapshot.primaryTask.target.spotlight) && (
                  <button
                    type="button"
                    className={s.primaryCta}
                    onClick={() => runAction(snapshot.primaryTask!.target)}
                  >
                    {snapshot.primaryTask.actionLabel}
                    <IconArrowRight size={14} />
                  </button>
                )}
              </div>
            )}

            {snapshot.tasks.length > 0 && (
              <>
                <span className={s.sectionLabel}>
                  {snapshot.role === "organizer"
                    ? "组织者精简清单"
                    : snapshot.role === "member"
                      ? "我的极简打卡"
                      : "快速开始"}
                </span>
                <div className={s.taskList}>
                  {snapshot.tasks.map((task) => {
                    const hasTarget = Boolean(
                      task.target.href || task.target.spotlight,
                    );
                    return (
                      <button
                        key={task.id}
                        type="button"
                        className={`${s.taskItem} ${
                          task.done ? s.taskItemDone : ""
                        }`}
                        onClick={() => {
                          if (hasTarget) {
                            runAction(task.target);
                          }
                        }}
                      >
                        <span
                          className={`${s.taskIcon} ${
                            !task.done && task.priority === "high"
                              ? s.taskHighDot
                              : ""
                          }`}
                          aria-hidden="true"
                        >
                          {task.done ? "✓" : task.priority === "high" ? "!" : "·"}
                        </span>
                        <span className={s.taskText}>{task.title}</span>
                        {hasTarget && (
                          <span className={s.taskAction}>
                            {task.actionLabel}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {snapshot.isTripContext && (
              <div className={s.focusSwitchCard}>
                <div className={s.focusSwitchMeta}>
                  <strong>参与者专注模式</strong>
                  <span>隐藏组织者管理与次级卡片，只看与我相关</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.participantFocus}
                  aria-label="切换参与者专注模式"
                  className={`${s.switchTrack} ${
                    prefs.participantFocus ? s.switchTrackOn : ""
                  }`}
                  onClick={() =>
                    updatePrefs({ participantFocus: !prefs.participantFocus })
                  }
                >
                  <span className={s.switchThumb} />
                </button>
              </div>
            )}

            <div className={s.tipBox}>
              <strong>小鸥白话贴士：</strong>
              {snapshot.pageTip}
            </div>

            {snapshot.quickLinks.length > 0 && (
              <nav className={s.quickLinks} aria-label="快捷入口">
                {snapshot.quickLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={`${s.quickLink} ${
                      link.active ? s.quickLinkActive : ""
                    }`}
                    onClick={() => setOpen(false)}
                  >
                    {link.label}
                  </Link>
                ))}
              </nav>
            )}
          </section>
        )}

        <div className={s.launcherWrap}>
          {showBubble && (
            <div
              className={`${s.bubbleRow} ${
                dock.side === "left" ? s.bubbleRowLeft : s.bubbleRowRight
              }`}
              role="status"
            >
              <div
                className={`${s.bubble} ${
                  dock.side === "left" ? s.bubbleLeft : s.bubbleRight
                }`}
              >
                <button
                  type="button"
                  className={s.bubbleAction}
                  onClick={() => {
                    if (snapshot.primaryTask) {
                      runAction(snapshot.primaryTask.target);
                    } else {
                      togglePanel();
                    }
                  }}
                >
                  {snapshot.bubbleText}
                </button>
                <button
                  type="button"
                  className={s.bubbleClose}
                  aria-label="关闭提醒气泡"
                  onClick={() => dismissBubble(snapshot.bubbleKey)}
                >
                  <IconX size={13} />
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            className={`${s.launcher} ${open ? s.launcherOpen : ""}`}
            aria-label={
              snapshot.pendingCount > 0 && !prefs.muted
                ? `打开漫游小鸥向导（${snapshot.pendingCount} 项待办）`
                : "打开漫游小鸥向导"
            }
            aria-expanded={open}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onClick={handleLauncherClick}
            onDoubleClick={triggerPoke}
            title="点击打开漫游小鸥向导，桌面端可拖拽贴边"
          >
            <SeagullMascot
              mood={snapshot.mood}
              dragging={isDragging}
              poked={poked}
              size={76}
              facing={dock.side === "left" ? "right" : "left"}
            />
            {snapshot.pendingCount > 0 && !ctx.loading && !prefs.muted && !open && (
              <span className={s.badge} aria-hidden="true">
                {snapshot.pendingCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </>
  );
}
