"use client";

import { useSyncExternalStore } from "react";
import { cx } from "./ui";

type Kind = "ok" | "error" | "info";
type Toast = { id: number; text: string; kind: Kind };

let toasts: Toast[] = [];
const NONE: Toast[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
let nextId = 1;

/** Show a short message at the bottom of the screen. */
export function toast(text: string, kind: Kind = "ok") {
  const id = nextId++;
  toasts = [...toasts.slice(-2), { id, text, kind }];
  emit();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emit();
  }, kind === "error" ? 6000 : 3500);
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

const ICON: Record<Kind, string> = { ok: "M5 13l4 4L19 7", error: "M12 8v5m0 3h.01M12 3a9 9 0 100 18 9 9 0 000-18z", info: "M12 11v5m0-8h.01M12 3a9 9 0 100 18 9 9 0 000-18z" };

/** Mounted once in the root layout. */
export function Toaster() {
  const list = useSyncExternalStore(subscribe, () => toasts, () => NONE);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex flex-col items-center gap-2 px-4">
      {list.map((t) => (
        <div key={t.id} role={t.kind === "error" ? "alert" : "status"} className="pointer-events-auto flex max-w-md animate-in items-center gap-2.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-slate-50 shadow-lg">
          <svg viewBox="0 0 24 24" className={cx("h-4 w-4 shrink-0", t.kind === "ok" ? "text-emerald-400" : t.kind === "error" ? "text-rose-400" : "text-sky-400")} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={ICON[t.kind]} />
          </svg>
          {t.text}
        </div>
      ))}
    </div>
  );
}
