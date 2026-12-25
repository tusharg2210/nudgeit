"use client";

import { useState } from "react";
import { usePoll } from "@/components/hooks";
import { Card, cx, duration, LANG_LABEL, OUTCOME_LABEL, REASON_LABEL } from "@/components/ui";

type Metrics = {
  days: number; contacted: number; replied: number; resolved: number; rescued: number; rto: number; optedOut: number; needsHuman: number; active: number;
  medianResolveMs: number | null; medianFirstReplyMs: number | null; rescueRate: number; replyRate: number;
  byReason: { reason: string; contacted: number; rescued: number; rto: number; human: number }[];
  byOutcome: { outcome: string; n: number }[];
  byLang: { lang: string; contacted: number; rescued: number }[];
  cost: { llmCalls: number; inputTokens: number; outputTokens: number; llmInr: number; messagingInr: number; totalInr: number; perRescueInr: number | null; assumptions: { usdInr: number; messageCostInr: number } };
  writes: { status: string; n: number }[];
  tms: { calls: number; errors: number; rateLimited: number; retries: number; replays: number; p50: number | null };
};

const pct = (x: number) => `${Math.round(x * 100)}%`;
const inr = (x: number | null) => (x == null ? "–" : x < 1 ? `₹${x.toFixed(3)}` : `₹${x.toFixed(2)}`);

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "warn" }) {
  return (
    <Card className="p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={cx("mt-1 text-2xl font-semibold", tone === "good" && "text-emerald-700", tone === "warn" && "text-rose-700")}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </Card>
  );
}

function Bar({ value, max }: { value: number; max: number }) {
  return (
    <div className="h-2 w-full rounded-full bg-slate-100">
      <div className="h-2 rounded-full bg-brand-500" style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
    </div>
  );
}

export default function MetricsPage() {
  const [days, setDays] = useState(7);
  const { data: m } = usePoll<Metrics>(`/api/ops/metrics?days=${days}`, 15000);

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold">Metrics</h1>
          <p className="text-sm text-slate-500">How many failed deliveries the agent rescued, and what it cost.</p>
        </div>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
          <option value={1}>Last 24 hours</option>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
        </select>
      </div>

      {!m ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <Stat label="Contacted" value={String(m.contacted)} sub={`${pct(m.replyRate)} replied · ${m.active} in progress`} />
            <Stat label="Resolved" value={String(m.resolved)} sub="outcome written, or closed / opted out" />
            <Stat label="Rescued" value={pct(m.rescueRate)} sub={`${m.rescued} re-attempt / address / prepaid`} tone="good" />
            <Stat label="Time to resolve" value={duration(m.medianResolveMs)} sub="median, chat start → TMS updated" />
            <Stat label="Cost per rescue" value={inr(m.cost.perRescueInr)} sub="LLM + messaging" />
            <Stat label="Needs human" value={String(m.needsHuman)} sub={`${m.optedOut} opted out · ${m.rto} returns`} tone={m.needsHuman ? "warn" : undefined} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <h2 className="mb-3 font-semibold">By NDR reason</h2>
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="pb-2 font-medium">Reason</th><th className="pb-2 font-medium">Contacted</th><th className="pb-2 font-medium">Rescued</th><th className="w-32 pb-2" /><th className="pb-2 font-medium">Returns</th><th className="pb-2 font-medium">Human</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {m.byReason.map((r) => (
                    <tr key={r.reason}>
                      <td className="py-2">{REASON_LABEL[r.reason] ?? r.reason}</td>
                      <td className="py-2">{r.contacted}</td>
                      <td className="py-2">{r.rescued} <span className="text-slate-400">({r.contacted ? pct(r.rescued / r.contacted) : "–"})</span></td>
                      <td className="py-2 pr-3"><Bar value={r.rescued} max={r.contacted} /></td>
                      <td className="py-2">{r.rto}</td>
                      <td className="py-2">{r.human}</td>
                    </tr>
                  ))}
                  {!m.byReason.length && <tr><td colSpan={6} className="py-3 text-slate-500">No conversations yet.</td></tr>}
                </tbody>
              </table>
            </Card>

            <Card className="p-4">
              <h2 className="mb-3 font-semibold">Outcomes written to the TMS</h2>
              <ul className="space-y-2.5 text-sm">
                {m.byOutcome.map((o) => {
                  const max = Math.max(...m.byOutcome.map((x) => x.n));
                  return (
                    <li key={o.outcome} className="grid grid-cols-[150px_1fr_40px] items-center gap-3">
                      <span>{OUTCOME_LABEL[o.outcome] ?? o.outcome}</span>
                      <Bar value={o.n} max={max} />
                      <span className="text-right text-slate-600">{o.n}</span>
                    </li>
                  );
                })}
                {!m.byOutcome.length && <li className="text-slate-500">No outcomes yet.</li>}
              </ul>
              <h3 className="mb-2 mt-5 text-sm font-semibold">By language</h3>
              <div className="flex flex-wrap gap-2 text-sm">
                {m.byLang.map((l) => (
                  <span key={l.lang} className="rounded-lg bg-slate-50 px-3 py-1.5">
                    {LANG_LABEL[l.lang] ?? l.lang}: {l.rescued}/{l.contacted}
                  </span>
                ))}
              </div>
            </Card>

            <Card className="p-4 text-sm">
              <h2 className="mb-3 font-semibold">Cost</h2>
              <dl className="grid grid-cols-[1fr_auto] gap-y-1.5">
                <dt className="text-slate-500">Gemini calls (only for messages the rules can&apos;t read)</dt><dd>{m.cost.llmCalls}</dd>
                <dt className="text-slate-500">Tokens in / out</dt><dd>{m.cost.inputTokens.toLocaleString()} / {m.cost.outputTokens.toLocaleString()}</dd>
                <dt className="text-slate-500">LLM cost (at paid rates)</dt><dd>{inr(m.cost.llmInr)}</dd>
                <dt className="text-slate-500">Messaging (₹{m.cost.assumptions.messageCostInr}/conversation)</dt><dd>{inr(m.cost.messagingInr)}</dd>
                <dt className="font-medium">Total</dt><dd className="font-medium">{inr(m.cost.totalInr)}</dd>
                <dt className="font-medium">Per rescued shipment</dt><dd className="font-medium text-emerald-700">{inr(m.cost.perRescueInr)}</dd>
              </dl>
            </Card>

            <Card className="p-4 text-sm">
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
        </>
      )}
    </div>
  );
}
