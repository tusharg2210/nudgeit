"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { usePoll } from "@/components/hooks";
import { Card, cx, duration, LANG_LABEL, REASON_LABEL } from "@/components/ui";

type Metrics = {
  days: number; contacted: number; replied: number; resolved: number; rescued: number; rto: number; optedOut: number; needsHuman: number; active: number;
  medianResolveMs: number | null; medianFirstReplyMs: number | null; firstAt: string | null; lastAt: string | null; rescueRate: number; replyRate: number;
  byReason: { reason: string; contacted: number; rescued: number; rto: number; human: number }[];
  byStatus: Record<string, number>;
  byReasonStatus: Record<string, Record<string, number>>;
  byLang: { lang: string; contacted: number; rescued: number }[];
  cost: { llmCalls: number; inputTokens: number; outputTokens: number; llmInr: number; messagingInr: number; totalInr: number; perRescueInr: number | null; assumptions: { usdInr: number; messageCostInr: number } };
  savings: { rtoCostInr: number; avoidedInr: number; netInr: number; roi: number | null; budgetPerRescueInr: number };
  writes: { status: string; n: number }[];
  tms: { calls: number; errors: number; rateLimited: number; retries: number; replays: number; p50: number | null };
};

/** Where each conversation ended up. Fixed order = fixed colour (validated categorical slots 1–5). */
const BUCKETS = [
  { key: "rescued", label: "Rescued", color: "#257de0" },
  { key: "active", label: "In progress", color: "#f47230" },
  { key: "needs_human", label: "Needs human", color: "#00b894" },
  { key: "returned", label: "Returned (RTO)", color: "#f2a600" },
  { key: "closed", label: "Closed / opted out", color: "#ee7fac" },
] as const;
type Part = { key: string; label: string; color: string; n: number };

function split(s: Record<string, number> | undefined): Part[] {
  const x = s ?? {};
  return BUCKETS.map((b) => ({ ...b, n: b.key === "closed" ? (x.closed ?? 0) + (x.opted_out ?? 0) : (x[b.key] ?? 0) }));
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const inr = (x: number | null) => (x == null ? "–" : x < 1 ? `₹${x.toFixed(2)}` : `₹${Math.round(x).toLocaleString("en-IN")}`);
const RANGES = [
  { days: 1, label: "Last 24 hours" },
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 0, label: "All time" },
];
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
function rangeNote(m: { contacted: number; firstAt: string | null; lastAt: string | null }) {
  if (!m.contacted || !m.firstAt || !m.lastAt) return "No conversations in this period.";
  return `${m.contacted} conversation${m.contacted === 1 ? "" : "s"}, started ${when(m.firstAt)} – ${when(m.lastAt)}.`;
}
const inr2 = (x: number | null) => (x == null ? "–" : `₹${x.toFixed(2)}`);

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "warn" }) {
  return (
    <Card className="p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={cx("mt-1 text-2xl font-semibold", tone === "warn" && "text-rose-700")}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </Card>
  );
}

/** A mark with a hover tooltip; the hit area is the whole mark. */
function Tip({ tip, children, className, style }: { tip: string; children?: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={cx("group relative", className)} style={style}>
      {children}
      <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white shadow group-hover:block">{tip}</div>
    </div>
  );
}

/** One row split into parts: 2px gaps between parts, rounded outer ends. */
function SegBar({ parts, total, height }: { parts: Part[]; total: number; height: string }) {
  const shown = parts.filter((p) => p.n > 0);
  if (!total) return <div className={cx("w-full rounded bg-slate-100", height)} />;
  return (
    <div className={cx("flex w-full gap-[2px]", height)}>
      {shown.map((p, i) => (
        <Tip
          key={p.key}
          tip={`${p.label}: ${p.n} (${pct(p.n / total)})`}
          className={cx("h-full min-w-[3px]", i === 0 && "rounded-l", i === shown.length - 1 && "rounded-r")}
          style={{ width: `${(p.n / total) * 100}%`, backgroundColor: p.color }}
        />
      ))}
    </div>
  );
}

function Legend({ parts, total }: { parts: Part[]; total?: number }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600">
      {parts.map((p) => (
        <li key={p.key} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: p.color }} />
          {p.label}
          {total !== undefined && (
            <span className="font-medium text-slate-900">
              {p.n}
              {total ? <span className="font-normal text-slate-400"> · {pct(p.n / total)}</span> : null}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function SavingsHero({ m }: { m: Metrics }) {
  const s = m.savings;
  const spent = m.cost.totalInr;
  const max = Math.max(s.avoidedInr, spent, 1);
  const per1000 = m.rescueRate * 1000 * s.rtoCostInr - (m.contacted ? (spent / m.contacted) * 1000 : 0);
  const perRescue = m.cost.perRescueInr;
  return (
    <div className="overflow-hidden rounded-2xl bg-gradient-to-br from-brand-700 to-brand-800 p-6 text-white shadow-sm">
      <div className="grid gap-8 lg:grid-cols-[1fr_1.2fr] lg:items-center">
        <div>
          <p className="text-sm font-medium text-brand-100">Money saved for the brand</p>
          <p className="mt-1 text-4xl font-bold tracking-tight">{inr(Math.max(0, s.netInr))}</p>
          <p className="mt-2 text-sm text-brand-100">
            {m.rescued} {m.rescued === 1 ? "delivery" : "deliveries"} rescued × {inr(s.rtoCostInr)} return cost avoided, minus {inr2(spent)} spent.
          </p>
          <div className="mt-4 flex flex-wrap gap-2 text-sm">
            <span className="rounded-full bg-white/15 px-3 py-1">
              Cost per rescue <b>{inr2(perRescue)}</b>
            </span>
            {s.roi != null && (
              <span className="rounded-full bg-white/15 px-3 py-1">
                Return on spend <b>{Math.round(s.roi).toLocaleString("en-IN")}×</b>
              </span>
            )}
            <span className="rounded-full bg-white/15 px-3 py-1">
              Per 1,000 failed deliveries <b>≈ {inr(Math.max(0, per1000))}</b>
            </span>
          </div>
        </div>

        <div className="space-y-4 rounded-xl bg-white/10 p-4">
          <div>
            <div className="mb-1.5 flex justify-between text-sm">
              <span>Return costs avoided</span>
              <span className="font-semibold">{inr(s.avoidedInr)}</span>
            </div>
            <Tip tip={`${m.rescued} rescued × ${inr(s.rtoCostInr)}`} className="h-3 w-full rounded bg-white/10">
              <div className="h-3 rounded bg-white" style={{ width: `${(s.avoidedInr / max) * 100}%` }} />
            </Tip>
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-sm">
              <span>Spent on nudgeit (AI + messages)</span>
              <span className="font-semibold">{inr2(spent)}</span>
            </div>
            <Tip tip={`AI ${inr2(m.cost.llmInr)} + messages ${inr2(m.cost.messagingInr)}`} className="h-3 w-full rounded bg-white/10">
              <div className="h-3 min-w-[3px] rounded bg-amber-300" style={{ width: `${(spent / max) * 100}%` }} />
            </Tip>
          </div>
          <div className="border-t border-white/15 pt-3">
            <div className="mb-1.5 flex justify-between text-sm">
              <span>Cost per rescue vs the {inr(s.budgetPerRescueInr)} budget</span>
              <span className="font-semibold">{perRescue == null ? "–" : `${pct(Math.min(1, perRescue / s.budgetPerRescueInr))} used`}</span>
            </div>
            <Tip tip={`${inr2(perRescue)} of ${inr(s.budgetPerRescueInr)}`} className="h-2 w-full rounded bg-white/10">
              <div className="h-2 min-w-[3px] rounded bg-amber-300" style={{ width: `${perRescue == null ? 0 : Math.min(100, (perRescue / s.budgetPerRescueInr) * 100)}%` }} />
            </Tip>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function MetricsPage() {
  const [days, setDays] = useState(7);
  const { data: m } = usePoll<Metrics>(`/api/ops/metrics?days=${days}`, 15000);
  const stale = !!m && m.days !== days;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Metrics</h1>
          <p className="text-sm text-slate-500">How many failed deliveries the agent rescued, what it cost, and what it saved.</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <div className="flex rounded-lg border border-slate-300 bg-white p-0.5 text-sm">
            {RANGES.map((r) => (
              <button
                key={r.days}
                onClick={() => setDays(r.days)}
                className={cx("rounded-md px-3 py-1.5 transition", days === r.days ? "bg-brand-600 font-medium text-white" : "text-slate-600 hover:bg-slate-100")}
              >
                {r.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500">{!m ? " " : stale ? "Updating…" : rangeNote(m)}</p>
        </div>
      </div>

      {!m ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className={cx("space-y-5 transition-opacity", stale && "opacity-50")}>
          <SavingsHero m={m} />

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <Stat label="Contacted" value={String(m.contacted)} sub={`${pct(m.replyRate)} replied`} />
            <Stat label="Resolved" value={String(m.resolved)} sub="outcome written, or closed" />
            <Stat label="Rescued" value={pct(m.rescueRate)} sub={`${m.rescued} of ${m.contacted} contacted`} />
            <Stat label="Time to resolve" value={duration(m.medianResolveMs)} sub="median, chat → TMS updated" />
            <Stat label="Returns" value={String(m.rto)} sub="customer chose RTO" />
            <Stat label="Needs human" value={String(m.needsHuman)} sub="waiting for the ops desk" tone={m.needsHuman ? "warn" : undefined} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <h2 className="font-semibold">Where conversations ended</h2>
              <p className="mb-4 text-sm text-slate-500">All {m.contacted} contacted customers, by result.</p>
              <SegBar parts={split(m.byStatus)} total={m.contacted} height="h-8" />
              <div className="mt-4">
                <Legend parts={split(m.byStatus)} total={m.contacted} />
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="font-semibold">Rescue rate by language</h2>
              <p className="mb-4 text-sm text-slate-500">Rescued out of contacted, by the language the customer chatted in.</p>
              <ul className="space-y-3 text-sm">
                {m.byLang
                  .slice()
                  .sort((a, b) => b.contacted - a.contacted)
                  .map((l) => (
                    <li key={l.lang} className="grid grid-cols-[80px_1fr_90px] items-center gap-3">
                      <span>{LANG_LABEL[l.lang] ?? l.lang}</span>
                      <Tip tip={`${l.rescued} rescued of ${l.contacted}`} className="h-3 w-full rounded bg-slate-100">
                        {l.rescued > 0 && <div className="h-3 min-w-[3px] rounded" style={{ width: `${(l.rescued / l.contacted) * 100}%`, backgroundColor: BUCKETS[0].color }} />}
                      </Tip>
                      <span className="text-right tabular-nums">
                        <b>{l.contacted ? pct(l.rescued / l.contacted) : "–"}</b> <span className="text-slate-400">{l.rescued}/{l.contacted}</span>
                      </span>
                    </li>
                  ))}
                {!m.byLang.length && <li className="text-slate-500">No conversations yet.</li>}
              </ul>
            </Card>

            <Card className="p-5 lg:col-span-2">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="font-semibold">Results by failure reason</h2>
                  <p className="text-sm text-slate-500">Each bar is every customer contacted for that reason.</p>
                </div>
                <Legend parts={split({})} />
              </div>
              <ul className="space-y-3 text-sm">
                {m.byReason.map((r) => (
                  <li key={r.reason} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[130px_1fr_140px]">
                    <span>{REASON_LABEL[r.reason] ?? r.reason}</span>
                    <div className="order-last col-span-2 sm:order-none sm:col-span-1">
                      <SegBar parts={split(m.byReasonStatus[r.reason])} total={r.contacted} height="h-4" />
                    </div>
                    <span className="text-right tabular-nums">
                      <b>{r.contacted ? pct(r.rescued / r.contacted) : "–"}</b> <span className="text-slate-400">rescued · {r.rescued}/{r.contacted}</span>
                    </span>
                  </li>
                ))}
                {!m.byReason.length && <li className="text-slate-500">No conversations yet.</li>}
              </ul>
            </Card>

            <Card className="p-5 text-sm">
              <h2 className="mb-3 font-semibold">Cost breakdown</h2>
              <dl className="grid grid-cols-[1fr_auto] gap-y-1.5">
                <dt className="text-slate-500">Gemini calls (only for messages the rules can&apos;t read)</dt><dd>{m.cost.llmCalls}</dd>
                <dt className="text-slate-500">Tokens in / out</dt><dd>{m.cost.inputTokens.toLocaleString()} / {m.cost.outputTokens.toLocaleString()}</dd>
                <dt className="text-slate-500">AI cost (at paid rates)</dt><dd>{inr2(m.cost.llmInr)}</dd>
                <dt className="text-slate-500">Messages (₹{m.cost.assumptions.messageCostInr} per conversation)</dt><dd>{inr2(m.cost.messagingInr)}</dd>
                <dt className="font-medium">Total spent</dt><dd className="font-medium">{inr2(m.cost.totalInr)}</dd>
                <dt className="font-medium">Per rescued shipment</dt><dd className="font-medium">{inr2(m.cost.perRescueInr)}</dd>
                <dt className="text-slate-500">One return (RTO) costs the brand</dt><dd>{inr(m.savings.rtoCostInr)}</dd>
              </dl>
              <p className="mt-3 text-xs text-slate-400">The brief puts a return at ₹150–200; ₹{m.savings.rtoCostInr} is used. Messages are priced at the WhatsApp utility rate.</p>
            </Card>

            <Card className="p-5 text-sm">
              <h2 className="mb-3 font-semibold">TMS integration (last hour)</h2>
              <dl className="grid grid-cols-[1fr_auto] gap-y-1.5">
                <dt className="text-slate-500">API calls</dt><dd>{m.tms.calls}</dd>
                <dt className="text-slate-500">Server errors / timeouts (auto-retried)</dt><dd>{m.tms.errors}</dd>
                <dt className="text-slate-500">Rate-limited (429)</dt><dd>{m.tms.rateLimited}</dd>
                <dt className="text-slate-500">Idempotent replays (duplicates avoided)</dt><dd>{m.tms.replays}</dd>
                <dt className="text-slate-500">Median latency</dt><dd>{m.tms.p50 == null ? "–" : `${Math.round(m.tms.p50)} ms`}</dd>
              </dl>
              <h3 className="mb-2 mt-4 font-semibold">Write-backs</h3>
              <div className="flex flex-wrap gap-2">
                {m.writes.map((w) => (
                  <span key={w.status} className={cx("rounded-lg px-3 py-1.5", w.status === "succeeded" ? "bg-emerald-50 text-emerald-800" : w.status === "failed" ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-800")}>
                    {w.status}: {w.n}
                  </span>
                ))}
                {!m.writes.length && <span className="text-slate-500">None yet.</span>}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
