"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { AccentKey } from "@/lib/theme-accents";

export type ThemeMode = "light" | "dark";

type ThemeSnapshot = {
  theme: ThemeMode;
  accent: AccentKey;
};

const THEME_STORAGE_KEY = "wander-journal:theme";
const ACCENT_STORAGE_KEY = "wander-journal:accent";
const VALID_ACCENTS = new Set<AccentKey>(["sand", "maple", "cobalt", "aurora"]);

const listeners = new Set<() => void>();
let currentSnapshot: ThemeSnapshot = { theme: "light", accent: "cobalt" };
let hydrated = false;

function readInitialFromClient(): ThemeSnapshot {
  if (typeof window === "undefined") {
    return currentSnapshot;
  }
  const attrTheme = document.documentElement.dataset.theme;
  const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
  const prefersDark =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;

  const theme: ThemeMode =
    storedTheme === "dark" || storedTheme === "light"
      ? storedTheme
      : attrTheme === "dark" || attrTheme === "light"
        ? attrTheme
        : prefersDark
          ? "dark"
          : "light";

  const storedAccent = window.localStorage.getItem(ACCENT_STORAGE_KEY);
  const attrAccent = document.documentElement.dataset.accent;
  const accent: AccentKey =
    storedAccent && VALID_ACCENTS.has(storedAccent as AccentKey)
      ? (storedAccent as AccentKey)
      : attrAccent && VALID_ACCENTS.has(attrAccent as AccentKey)
        ? (attrAccent as AccentKey)
        : "cobalt";

  return { theme, accent };
}

function notify() {
  for (const listener of listeners) listener();
}

function applyToDocument(next: ThemeSnapshot) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = next.theme;
  document.documentElement.dataset.accent = next.accent;
}

function ensureHydrated() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  currentSnapshot = readInitialFromClient();
  applyToDocument(currentSnapshot);
}

function subscribe(listener: () => void) {
  ensureHydrated();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ThemeSnapshot {
  ensureHydrated();
  return currentSnapshot;
}

const SERVER_SNAPSHOT: ThemeSnapshot = { theme: "light", accent: "cobalt" };
function getServerSnapshot(): ThemeSnapshot {
  return SERVER_SNAPSHOT;
}

export function setThemeModeGlobal(theme: ThemeMode) {
  currentSnapshot = { ...currentSnapshot, theme };
  if (typeof window !== "undefined") {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }
  applyToDocument(currentSnapshot);
  notify();
}

export function setAccentGlobal(accent: AccentKey, persist = true) {
  if (currentSnapshot.accent === accent) return;
  currentSnapshot = { ...currentSnapshot, accent };
  if (persist && typeof window !== "undefined") {
    window.localStorage.setItem(ACCENT_STORAGE_KEY, accent);
  }
  applyToDocument(currentSnapshot);
  notify();
}

type ThemeContextValue = {
  theme: ThemeMode;
  accent: AccentKey;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setAccent: (accent: AccentKey, persist?: boolean) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  useEffect(() => {
    applyToDocument(snapshot);
  }, [snapshot]);

  const setTheme = useCallback((theme: ThemeMode) => {
    setThemeModeGlobal(theme);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeModeGlobal(currentSnapshot.theme === "dark" ? "light" : "dark");
  }, []);

  const setAccent = useCallback((accent: AccentKey, persist = true) => {
    setAccentGlobal(accent, persist);
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme: snapshot.theme,
        accent: snapshot.accent,
        setTheme,
        toggleTheme,
        setAccent,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      theme: "light" as ThemeMode,
      accent: "cobalt" as AccentKey,
      setTheme: setThemeModeGlobal,
      toggleTheme: () =>
        setThemeModeGlobal(currentSnapshot.theme === "dark" ? "light" : "dark"),
      setAccent: setAccentGlobal,
    };
  }
  return ctx;
}
