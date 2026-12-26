"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { postJson, usePoll } from "@/components/hooks";
import { Button, Card, LANG_LABEL, OUTCOME_LABEL, REASON_LABEL, StageBadge, timeAgo } from "@/components/ui";

type ConvRow = {
  id: string; awb: string; brand: string; reason: string; stage: string; lang: string; takeover: boolean;
  outcome: string | null; channel: string; name: string; lastMessageAt: string; lastBody: string | null; lastSender: string | null;
};
type BacklogRow = { ndrId: string; awb: string; brand: string; reason: string; remark: string; name: string; lang: string | null; cod: number; attemptedAt: string };
type ListResp = { view: "conversations"; rows: ConvRow[]; hasMore: boolean; page: number } | { view: "backlog"; rows: BacklogRow[]; hasMore: boolean; page: number };
const QUEUE: Record<string, { title: string; hint: string }> = {
  "": { title: "All conversations", hint: "Every failed delivery the agent has contacted." },
  needs_human: { title: "Needs human", hint: "The agent handed these over: no reply, unclear, or the customer asked for a person." },
  active: { title: "In progress", hint: "The agent is talking to these customers right now." },
  resolved: { title: "Resolved", hint: "Outcome agreed and written back to the TMS." },
  closed: { title: "Closed / opted out", hint: "Finished without a rescue, or the customer said STOP." },
  backlog: { title: "Not contacted", hint: "New NDRs from the TMS that have no conversation yet." },
};

export default function ConversationsPage() {
  const router = useRouter();
  const tab = useSearchParams().get("view") ?? "";
  const [reason, setReason] = useState("");
  const [lang, setLang] = useState("");
  const [q, setQ] = useState("");
  const [paging, setPaging] = useState({ tab, page: 1 });
  const page = paging.tab === tab ? paging.page : 1;
  const setPage = (n: number) => setPaging({ tab, page: n });
  const [contacting, setContacting] = useState<string | null>(null);

  const params = new URLSearchParams({ page: String(page) });
  if (tab === "backlog") params.set("view", "backlog");
  else if (tab) params.set("stage", tab);
  if (reason) params.set("reason", reason);
  if (lang) params.set("lang", lang);
  if (q) params.set("q", q);
  const { data, error } = usePoll<ListResp>(`/api/ops/conversations?${params}`, 5000);

  const change = (fn: () => void) => {
    fn();
    setPage(1);
  };

  async function contact(ndrId: string) {
    setContacting(ndrId);
    const r = await postJson<{ id: string }>("/api/ops/contact", { ndrId });
    setContacting(null);
    if (r.ok) router.push(`/ops/c/${r.data.id}`);
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">{(QUEUE[tab] ?? QUEUE[""]).title}</h1>
        <p className="text-sm text-slate-500">{(QUEUE[tab] ?? QUEUE[""]).hint} Refreshes every 5 seconds.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          placeholder="Search AWB or name"
          value={q}
          onChange={(e) => change(() => setQ(e.target.value))}
          className="w-56 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600"
        />
        <select value={reason} onChange={(e) => change(() => setReason(e.target.value))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
          <option value="">All reasons</option>
          {Object.entries(REASON_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select value={lang} onChange={(e) => change(() => setLang(e.target.value))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
          <option value="">All languages</option>
          {Object.entries(LANG_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </div>

      {error && <p className="text-sm text-rose-600">{error}</p>}

      <Card className="overflow-x-auto">
        {!data ? (
          <p className="p-6 text-sm text-slate-500">Loading…</p>
        ) : data.rows.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">{tab === "backlog" ? "Every NDR has been contacted." : "No conversations here yet. New NDRs are picked up from the TMS automatically, or start one from Not contacted."}</p>
        ) : data.view === "backlog" ? (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Customer</th>
                <th className="px-4 py-2.5 font-medium">Reason</th>
                <th className="px-4 py-2.5 font-medium">Courier remark</th>
                <th className="px-4 py-2.5 font-medium">Language</th>
                <th className="px-4 py-2.5 font-medium">Failed</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.rows.map((r) => (
                <tr key={r.ndrId} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-medium">{r.name}</div>
                    <div className="text-xs text-slate-500">{r.awb} · {r.brand}{r.cod ? ` · ₹${r.cod} COD` : ""}</div>
                  </td>
                  <td className="px-4 py-3">{REASON_LABEL[r.reason] ?? r.reason}</td>
                  <td className="max-w-xs truncate px-4 py-3 text-slate-600">{r.remark}</td>
                  <td className="px-4 py-3">{r.lang ? LANG_LABEL[r.lang] ?? r.lang : <span className="text-slate-400">Unknown</span>}</td>
                  <td className="px-4 py-3 text-slate-500">{timeAgo(r.attemptedAt)}</td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="secondary" disabled={contacting === r.ndrId} onClick={() => contact(r.ndrId)}>
                      {contacting === r.ndrId ? "Starting…" : "Contact"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Customer</th>
                <th className="px-4 py-2.5 font-medium">Reason</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Last message</th>
                <th className="px-4 py-2.5 font-medium">Language</th>
                <th className="px-4 py-2.5 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.rows.map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-slate-50" onClick={() => router.push(`/ops/c/${r.id}`)}>
                  <td className="px-4 py-3">
                    <Link href={`/ops/c/${r.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                      {r.name}
                    </Link>
                    <div className="text-xs text-slate-500">{r.awb} · {r.brand}{r.channel === "eval" ? " · grader" : ""}</div>
                  </td>
                  <td className="px-4 py-3">{REASON_LABEL[r.reason] ?? r.reason}</td>
                  <td className="px-4 py-3">
                    <StageBadge stage={r.stage} takeover={r.takeover} />
                    {r.outcome && OUTCOME_LABEL[r.outcome] && <div className="mt-1 text-xs text-slate-500">{OUTCOME_LABEL[r.outcome]}</div>}
                  </td>
                  <td className="max-w-sm px-4 py-3">
                    <p className="truncate text-slate-600">
                      {r.lastSender === "customer" ? <span className="text-slate-400">Customer: </span> : r.lastSender === "ops" ? <span className="text-violet-500">Ops: </span> : null}
                      {r.lastBody ?? "–"}
                    </p>
                  </td>
                  <td className="px-4 py-3">{LANG_LABEL[r.lang] ?? r.lang}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-500">{timeAgo(r.lastMessageAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {data && (page > 1 || data.hasMore) && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-slate-500">Page {page}</span>
          <Button variant="secondary" disabled={!data.hasMore} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </div>
  );
}
