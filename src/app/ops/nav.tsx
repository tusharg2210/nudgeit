"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { usePoll } from "@/components/hooks";
import { ThemeSwitch } from "@/components/theme";
import { cx, Logo } from "@/components/ui";
import type { Counts } from "@/lib/api-types";
import { OPEN_EVENT } from "./copilot";

const I = {
  inbox: "M3 13h4l2 3h6l2-3h4M5 5h14l2 8v6H3v-6z",
  alert: "M12 9v4m0 4h.01M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
  chat: "M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z",
  check: "M5 13l4 4L19 7",
  archive: "M4 7h16M5 7v12h14V7M9 11h6M3 4h18v3H3z",
  clock: "M12 7v5l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z",
  chart: "M4 20V10m6 10V4m6 16v-7m4 7H2",
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-3a7.4 7.4 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14.5 3h-5l-.4 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 000 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2l.4 2.6h5l.4-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z",
  external: "M14 4h6v6m0-6L10 14M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5",
  logout: "M15 17l5-5-5-5m5 5H9m4 9H5a1 1 0 01-1-1V4a1 1 0 011-1h8",
  menu: "M4 6h16M4 12h16M4 18h16",
  spark: "M12 3l1.8 4.9L19 9.7l-4.6 2.6L13 18l-1-5.4L7 10.6l5-1.6zM5 3v4M3 5h4M19 15v4M17 17h4",
};

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const QUEUES: { view: string; label: string; icon: string; count?: (c: Counts) => number; alert?: boolean }[] = [
  { view: "", label: "All conversations", icon: I.inbox, count: (c) => c.total },
  { view: "needs_human", label: "Needs human", icon: I.alert, count: (c) => c.needsHuman, alert: true },
  { view: "active", label: "In progress", icon: I.chat, count: (c) => c.active },
  { view: "resolved", label: "Resolved", icon: I.check, count: (c) => c.resolved },
  { view: "closed", label: "Closed / opted out", icon: I.archive },
  { view: "backlog", label: "Not contacted", icon: I.clock, count: (c) => c.backlog },
];

function Item({ href, icon, label, active, badge, alert, onClick }: { href: string; icon: string; label: string; active: boolean; badge?: number; alert?: boolean; onClick?: () => void }) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className={cx("flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition", active ? "bg-brand-50 font-medium text-brand-700 dark:text-brand-300" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900")}
    >
      <Icon d={icon} />
      <span className="flex-1 truncate">{label}</span>
      {badge !== undefined && (
        <span className={cx("rounded-full px-2 py-0.5 text-xs tabular-nums", alert && badge > 0 ? "bg-rose-100 font-medium text-rose-700" : active ? "bg-surface text-brand-700 dark:text-brand-300" : "bg-slate-100 text-slate-500")}>
          {badge}
        </span>
      )}
    </Link>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{title}</p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

export function OpsNav() {
  const path = usePathname();
  const view = useSearchParams().get("view") ?? "";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { data: counts } = usePoll<Counts>("/api/ops/counts", 5000);
  const close = () => setOpen(false);

  async function signOut() {
    await fetch("/api/auth/login", { method: "DELETE" });
    router.push("/login");
  }

  const onList = path === "/ops";

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-surface px-4 lg:hidden">
        <Link href="/ops">
          <Logo />
        </Link>
        <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label="Open menu">
          <Icon d={I.menu} />
        </button>
      </div>

      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={close} />}

      <aside
        className={cx(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-surface transition-transform lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 items-center px-5">
          <Link href="/ops" onClick={close}>
            <Logo />
          </Link>
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-2">
          <Section title="Inbox">
            {QUEUES.map((q) => (
              <Item
                key={q.view}
                href={q.view ? `/ops?view=${q.view}` : "/ops"}
                icon={q.icon}
                label={q.label}
                active={(onList && view === q.view) || (q.view === "" && path.startsWith("/ops/c/"))}
                badge={counts && q.count ? q.count(counts) : undefined}
                alert={q.alert}
                onClick={close}
              />
            ))}
          </Section>
          <Section title="Insights">
            <Item href="/ops/metrics" icon={I.chart} label="Metrics" active={path.startsWith("/ops/metrics")} onClick={close} />
            <button
              onClick={() => {
                close();
                window.dispatchEvent(new Event(OPEN_EVENT));
              }}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <Icon d={I.spark} />
              <span className="flex-1 text-left">Copilot</span>
              <kbd className="rounded border border-slate-200 px-1.5 text-[10px] text-slate-400">⌘K</kbd>
            </button>
          </Section>
          <Section title="Setup">
            <Item href="/ops/settings" icon={I.gear} label="Brand settings" active={path.startsWith("/ops/settings")} onClick={close} />
          </Section>
        </nav>

        <div className="space-y-1 border-t border-slate-200 p-3">
          <ThemeSwitch className="mb-2" />
          <a href="/try" target="_blank" className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900">
            <Icon d={I.external} />
            Try customer chat
          </a>
          <div className="flex items-center gap-3 rounded-lg px-3 py-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 dark:bg-brand-50 text-xs font-semibold text-brand-700 dark:text-brand-300">OP</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-800">Ops desk</p>
              <p className="truncate text-xs text-slate-500">Dellivery</p>
            </div>
            <button onClick={signOut} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Sign out" aria-label="Sign out">
              <Icon d={I.logout} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
