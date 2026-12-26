"use client";

import { useEffect, useSyncExternalStore } from "react";
import { THEME_KEY, THEMES, type Theme } from "@/lib/theme";
import { cx } from "./ui";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();

function readTheme(): Theme {
  const t = localStorage.getItem(THEME_KEY);
  return t === "light" || t === "dark" ? t : "system";
}

function apply(theme: Theme) {
  const root = document.documentElement;
  root.classList.add("theme-switching");
  root.classList.toggle("dark", theme === "dark" || (theme === "system" && matchMedia(DARK_QUERY).matches));
  setTimeout(() => root.classList.remove("theme-switching"), 250);
}

function setTheme(theme: Theme) {
  if (theme === "system") localStorage.removeItem(THEME_KEY);
  else localStorage.setItem(THEME_KEY, theme);
  apply(theme);
  listeners.forEach((l) => l());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange); // another tab changed it
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function subscribeDevice(onChange: () => void) {
  const mq = matchMedia(DARK_QUERY);
  mq.addEventListener("change", onChange);
  const unsub = subscribe(onChange);
  return () => {
    mq.removeEventListener("change", onChange);
    unsub();
  };
}

/** Whether the page is dark right now (the setting, or the device when on "system"). */
function useIsDark() {
  return useSyncExternalStore(
    subscribeDevice,
    () => {
      const t = readTheme();
      return t === "dark" || (t === "system" && matchMedia(DARK_QUERY).matches);
    },
    () => false,
  );
}

function useTheme() {
  const theme = useSyncExternalStore(subscribe, readTheme, () => "system" as Theme);
  // Follow the device while on "system", and re-apply when another tab changes the setting.
  useEffect(() => {
    apply(theme);
    if (theme !== "system") return;
    const mq = matchMedia(DARK_QUERY);
    const onChange = () => apply("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);
  return { theme, setTheme };
}

const ICON: Record<Theme, string> = {
  light: "M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m11.4 0 1.4 1.4M4.9 4.9l1.4 1.4M16 12a4 4 0 11-8 0 4 4 0 018 0z",
  dark: "M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z",
  system: "M4 5h16v11H4zM8 20h8m-4-4v4",
};
const LABEL: Record<Theme, string> = { light: "Light", dark: "Dark", system: "System" };

function ThemeIcon({ theme }: { theme: Theme }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON[theme]} />
    </svg>
  );
}

/** Three-way switch (light / dark / system), for the ops sidebar. */
export function ThemeSwitch({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className={cx("grid grid-cols-3 gap-0.5 rounded-lg bg-slate-100 p-0.5", className)}>
      {THEMES.map((t) => (
        <button
          key={t}
          role="radio"
          aria-checked={theme === t}
          onClick={() => setTheme(t)}
          title={`${LABEL[t]} theme`}
          className={cx(
            "flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs transition",
            theme === t ? "bg-surface font-medium text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
          )}
        >
          <ThemeIcon theme={t} />
          {LABEL[t]}
        </button>
      ))}
    </div>
  );
}

/** One icon button that flips between light and dark, for public pages. */
export function ThemeButton({ className }: { className?: string }) {
  const { setTheme } = useTheme();
  const isDark = useIsDark();
  return (
    <button
      onClick={() => setTheme(isDark ? "light" : "dark")}
      className={cx("grid h-9 w-9 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900", className)}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      title={isDark ? "Light theme" : "Dark theme"}
    >
      <ThemeIcon theme={isDark ? "light" : "dark"} />
    </button>
  );
}
