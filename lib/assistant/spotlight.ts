import {
  ASSISTANT_PENDING_SPOTLIGHT_KEY,
  GUIDE_REFRESH_EVENT,
} from "./types";

export function notifyGuideRefresh(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(GUIDE_REFRESH_EVENT));
  } catch {
    // ignore environments without CustomEvent
  }
}

export function savePendingSpotlight(target: string): void {
  if (typeof window === "undefined" || !target) return;
  try {
    sessionStorage.setItem(ASSISTANT_PENDING_SPOTLIGHT_KEY, target);
  } catch {
    // ignore storage errors
  }
}

export function consumePendingSpotlight(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const value = sessionStorage.getItem(ASSISTANT_PENDING_SPOTLIGHT_KEY);
    if (value) {
      sessionStorage.removeItem(ASSISTANT_PENDING_SPOTLIGHT_KEY);
      return value;
    }
    return null;
  } catch {
    return null;
  }
}

function escapeSelector(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

function findSpotlightElement(target: string): HTMLElement | null {
  const escaped = escapeSelector(target);
  const byData = document.querySelector<HTMLElement>(
    `[data-guide-target="${escaped}"]`,
  );
  if (byData) return byData;
  return document.querySelector<HTMLElement>(`#${escaped}`);
}

function openAncestorDetails(element: HTMLElement): void {
  let cursor: HTMLElement | null = element;
  while (cursor) {
    if (cursor.tagName === "DETAILS") {
      (cursor as HTMLDetailsElement).open = true;
    }
    cursor = cursor.parentElement;
  }
}

export function triggerSpotlight(
  target: string,
  options?: { maxRetries?: number },
): () => void {
  if (typeof window === "undefined" || !target) return () => {};
  const maxRetries = options?.maxRetries ?? 12;
  let attempts = 0;
  let cancelled = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let cleanupTimer: ReturnType<typeof setTimeout> | null = null;

  const tryLocate = () => {
    if (cancelled) return;
    const el = findSpotlightElement(target);
    if (!el) {
      attempts += 1;
      if (attempts <= maxRetries) {
        retryTimer = setTimeout(tryLocate, 150);
      }
      return;
    }

    openAncestorDetails(el);
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.remove("guide-spotlight-pulse");
    // Force reflow so repeated spotlight clicks replay the pulse animation
    void el.offsetWidth;
    el.classList.add("guide-spotlight-pulse");
    cleanupTimer = setTimeout(() => {
      el.classList.remove("guide-spotlight-pulse");
    }, 2400);
  };

  tryLocate();

  return () => {
    cancelled = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (cleanupTimer) clearTimeout(cleanupTimer);
  };
}
