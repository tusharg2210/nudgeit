import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
      <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-600 text-sm text-white">n</span>
      <span>nudgeit</span>
    </span>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-xl border border-slate-200 bg-white", className)}>{children}</div>;
}

export function Button({ variant = "primary", className, ...props }: ComponentProps<"button"> & { variant?: "primary" | "secondary" | "danger" | "ghost" }) {
  const styles = {
    primary: "bg-brand-600 text-white hover:bg-brand-700 disabled:bg-slate-300",
    secondary: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:text-slate-400",
    danger: "bg-rose-600 text-white hover:bg-rose-700 disabled:bg-slate-300",
    ghost: "text-slate-600 hover:bg-slate-100",
  }[variant];
  return <button className={cx("inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition disabled:cursor-not-allowed", styles, className)} {...props} />;
}

export function ButtonLink({ href, children, variant = "primary", className }: { href: string; children: ReactNode; variant?: "primary" | "secondary"; className?: string }) {
  const styles = variant === "primary" ? "bg-brand-600 text-white hover:bg-brand-700" : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50";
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
      <span className={cx("inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", s.cls)}>{s.label}</span>
      {takeover && <span className="inline-flex rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-inset ring-violet-200">Ops</span>}
    </span>
  );
}

export const REASON_LABEL: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: "Not reachable",
  ADDRESS_ISSUE: "Address issue",
  FUTURE_DELIVERY_REQUESTED: "Future delivery",
  CUSTOMER_REFUSED: "Refused",
  COD_NOT_READY: "COD not ready",
};

export const LANG_LABEL: Record<string, string> = { en: "English", hinglish: "Hinglish", hi: "हिन्दी", ta: "தமிழ்" };

export const OUTCOME_LABEL: Record<string, string> = {
  reattempt: "Re-attempt booked",
  address_update: "Address updated",
  prepaid: "Switched to prepaid",
  rto: "Return (RTO)",
  opt_out: "Opted out",
  closed: "Closed politely",
};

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
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  return `${(m / 60).toFixed(1)} h`;
}
