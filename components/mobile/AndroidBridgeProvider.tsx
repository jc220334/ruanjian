"use client";

import { useEffect, useState } from "react";
import {
  detectAndroidEnvironment,
  syncAndroidSystemBars,
} from "@/lib/android/bridge";
import {
  clearOfflineMutation,
  listOfflineMutations,
} from "@/lib/offline/trip-snapshot-db";
import { tripCanvasActions, useTripCanvasStore } from "@/stores/useTripCanvasStore";

export function AndroidBridgeProvider() {
  const [offline, setOffline] = useState(false);
  const [replayedNotice, setReplayedNotice] = useState("");
  const drawerSnapPoint = useTripCanvasStore((s) => s.drawerSnapPoint);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const env = detectAndroidEnvironment();
    const html = document.documentElement;
    if (env.isAndroidBridge) {
      html.dataset.platform = "android-app";
    } else if (env.isAndroidOs && env.isStandalonePwa) {
      html.dataset.platform = "android-pwa";
    } else if (env.isAndroidOs || window.innerWidth < 768) {
      html.dataset.platform = "mobile-web";
    } else {
      html.dataset.platform = "desktop";
    }

    if (env.isColorOs) {
      html.dataset.coloros = "true";
    } else {
      delete html.dataset.coloros;
    }

    const applyThemeBars = () => {
      const currentTheme = html.dataset.theme === "dark" ? "dark" : "light";
      syncAndroidSystemBars(currentTheme);
    };
    applyThemeBars();

    const observer = new MutationObserver(applyThemeBars);
    observer.observe(html, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const replayPendingMutations = async () => {
      const pending = await listOfflineMutations();
      if (pending.length === 0) return;
      let syncedCount = 0;
      for (const mutation of pending) {
        if (mutation.kind !== "task_toggle") continue;
        const taskId = String(mutation.payload.taskId ?? "");
        const status = mutation.payload.status;
        if (!taskId || (status !== "done" && status !== "todo")) {
          await clearOfflineMutation(mutation.id);
          continue;
        }
        try {
          const res = await fetch(
            `/api/trips/${encodeURIComponent(mutation.tripId)}/tasks/${encodeURIComponent(taskId)}`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ status }),
              credentials: "same-origin",
            },
          );
          if (res.ok || (res.status >= 400 && res.status < 500)) {
            await clearOfflineMutation(mutation.id);
            if (res.ok) syncedCount += 1;
          }
        } catch {
          // Keep queued until connection stabilizes
        }
      }
      if (syncedCount > 0) {
        setReplayedNotice(`网络已恢复，已自动同步 ${syncedCount} 项离线任务更新。`);
        setTimeout(() => setReplayedNotice(""), 4500);
      }
    };

    const handleOffline = () => setOffline(true);
    const handleOnline = () => {
      setOffline(false);
      void replayPendingMutations();
    };

    queueMicrotask(() => {
      if (!navigator.onLine) setOffline(true);
      else void replayPendingMutations();
    });

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleAndroidBack = (event: Event) => {
      const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
      if (dialog) {
        const escapeEvent = new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        });
        document.dispatchEvent(escapeEvent);
        window.dispatchEvent(escapeEvent);
        event.preventDefault();
        return;
      }

      if (
        window.location.pathname.startsWith("/trip/") &&
        drawerSnapPoint === 90
      ) {
        tripCanvasActions.setDrawerSnapPoint(50);
        event.preventDefault();
      }
    };

    window.addEventListener("wander:android-back", handleAndroidBack);
    return () => {
      window.removeEventListener("wander:android-back", handleAndroidBack);
    };
  }, [drawerSnapPoint]);

  if (!offline && !replayedNotice) return null;

  return (
    <div
      className={offline ? "android-net-banner is-offline" : "android-net-banner is-online"}
      role="status"
      aria-live="polite"
    >
      {offline
        ? "离线模式 · 已启用本地行程快照缓存"
        : replayedNotice}
    </div>
  );
}
