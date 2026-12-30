"use client";

import { useEffect } from "react";

export function PwaOfflineBridge() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Silently ignore inside restricted WebViews such as WeChat in-app browser.
      });
    }
  }, []);

  return null;
}
