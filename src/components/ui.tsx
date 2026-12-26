import Link from "next/link";
import { useId, type ComponentProps, type ReactNode } from "react";
import type { ActionName, Lang, ReasonCode } from "@/lib/agent/types";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

/** The nudgeit mark: an "n" that flows into a forward arrow (the nudge), with an unread-message dot. */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#14b8a6" />
          <stop offset="1" stopColor="#0f766e" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${id})`} />
      <path d="M17 46V30a10 10 0 0 1 20 0v8h10" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M41 30l8 8-8 8" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="49" cy="17" r="5" fill="#fcd34d" />
    </svg>
  );
}

export function Logo({ className, size = 28 }: { className?: string; size?: number }) {
  return (
    <span className={cx("inline-flex items-center gap-2 font-bold tracking-tight text-slate-900", className)} aria-label="nudgeit">
      <LogoMark size={size} />
      <span>
        nudge<span className="text-brand-600">it</span>
      </span>
    </span>
  );
}

/** Shared look for text inputs. */
export const inputClass = "rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm outline-none focus:border-brand-600";

/** Shimmering placeholder bars while data loads (screen readers hear "Loading"). */
export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">Loading…</span>
      <Skeleton className="h-7 w-48" />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-14 w-full" style={{ opacity: 1 - i * 0.18 }} />
      ))}
    </div>
  );
}

function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={cx("animate-shimmer rounded-lg bg-[linear-gradient(90deg,var(--color-slate-100)_0%,var(--color-slate-200)_50%,var(--color-slate-100)_100%)] bg-[length:200%_100%]", className)} style={style} />;
}

/** Title + one-line description at the top of an ops page, with optional controls on the right. */
export function PageHeader({ title, subtitle, children }: { title: string; subtitle: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm text-slate-500">{subtitle}</p>
      </div>
      {children}
    </div>
  );
}

const AVATAR_TINTS = ["bg-brand-50 text-brand-700 dark:text-brand-300", "bg-sky-50 text-sky-700", "bg-violet-50 text-violet-700", "bg-amber-50 text-amber-700", "bg-rose-50 text-rose-700"];

/** Initials in a circle; the tint is stable per name. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  const tint = AVATAR_TINTS[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % AVATAR_TINTS.length];
  return <span aria-hidden="true" className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-semibold", tint, className)}>{initials}</span>;
}

/** Friendly message for an empty list. */
export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 13h4l2 3h6l2-3h4M5 5h14l2 8v6H3v-6z" /></svg>
      </span>
      <p className="mt-3 font-medium text-slate-800">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-slate-500">{children}</p>
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-xl border border-slate-200 bg-surface", className)}>{children}</div>;
}

export function Button({ variant = "primary", className, ...props }: ComponentProps<"button"> & { variant?: "primary" | "secondary" | "danger" | "ghost" }) {
  const styles = {
    primary: "bg-brand-600 text-white hover:bg-brand-700 disabled:bg-slate-300",
    secondary: "border border-slate-300 bg-surface text-slate-700 hover:bg-slate-50 disabled:text-slate-400",
    danger: "bg-rose-600 text-white hover:bg-rose-700 dark:bg-[#e11d48] dark:hover:bg-[#be123c] disabled:bg-slate-300",
    ghost: "text-slate-600 hover:bg-slate-100",
  }[variant];
  return <button className={cx("inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition disabled:cursor-not-allowed", styles, className)} {...props} />;
}

export function ButtonLink({ href, children, variant = "primary", className }: { href: string; children: ReactNode; variant?: "primary" | "secondary"; className?: string }) {
  const styles = variant === "primary" ? "bg-brand-600 text-white hover:bg-brand-700" : "border border-slate-300 bg-surface text-slate-700 hover:bg-slate-50";
  return (
    <Link href={href} className={cx("inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-medium transition", styles, className)}>
      {children}
    </Link>
  );
}

const STAGE: Record<string, { label: string; cls: string }> = {
  awaiting_details: { label: "Waiting", cls: "bg-amber-50 text-amber-700 ring-amber-200" },
  awaiting_confirmation: { label: "Confirming", cls: "bg-sky-50 text-sky-700 ring-sky-200" },
  resolved: { label: "Resolved", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  needs_human: { label: "Needs human", cls: "bg-rose-50 text-rose-700 ring-rose-200" },
  opted_out: { label: "Opted out", cls: "bg-slate-100 text-slate-600 ring-slate-200" },
  closed: { label: "Closed", cls: "bg-slate-100 text-slate-600 ring-slate-200" },
};

export function StageBadge({ stage, takeover }: { stage: string; takeover?: boolean }) {
  const s = STAGE[stage] ?? { label: stage, cls: "bg-slate-100 text-slate-600 ring-slate-200" };
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cx("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", s.cls)}>{s.label}</span>
      {takeover && <span className="inline-flex rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-inset ring-violet-200">Ops</span>}
    </span>
  );
}

/** TMS write-back status pill (succeeded / retrying / pending / failed). */
export function WriteStatus({ status, children }: { status: string; children?: ReactNode }) {
  const cls = status === "succeeded" ? "bg-emerald-50 text-emerald-700" : status === "failed" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700";
  return <span className={cx("rounded-full px-2 py-0.5 text-xs", cls)}>{children ?? status}</span>;
}

// Labels are typed as Record<string, string> so API strings can index them; `satisfies` keeps them complete.
export const REASON_LABEL: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: "Not reachable",
  ADDRESS_ISSUE: "Address issue",
  FUTURE_DELIVERY_REQUESTED: "Future delivery",
  CUSTOMER_REFUSED: "Refused",
  COD_NOT_READY: "COD not ready",
} satisfies Record<ReasonCode, string>;

export const LANG_LABEL: Record<string, string> = { en: "English", hinglish: "Hinglish", hi: "हिन्दी", ta: "தமிழ்" } satisfies Record<Lang, string>;

/** What the agent may do (brand settings). */
export const ACTION_LABEL = {
  reattempt: "Re-schedule delivery",
  address_update: "Update address",
  prepaid: "Switch COD to prepaid",
  rto: "Return to seller",
} satisfies Record<ActionName, string>;

export const OUTCOME_LABEL: Record<string, string> = {
  reattempt: "Re-attempt booked",
  address_update: "Address updated",
  prepaid: "Switched to prepaid",
  rto: "Return (RTO)",
  opt_out: "Opted out",
  closed: "Closed politely",
};

/** "06:09 pm" */
export const clockTime = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
/** "25 Dec, 06:09 pm" */
export const dateTime = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function timeAgo(iso: string | Date | null | undefined): string {
  if (!iso) return "–";
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function duration(ms: number | null | undefined): string {
  if (ms == null) return "–";
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))} s`;
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  return `${(m / 60).toFixed(1)} h`;
}
