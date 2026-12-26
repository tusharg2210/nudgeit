"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { postJson, usePoll } from "@/components/hooks";
import { toast } from "@/components/toast";
import { Avatar, Button, Card, EmptyState, inputClass, LANG_LABEL, Loading, OUTCOME_LABEL, PageHeader, REASON_LABEL, StageBadge, timeAgo } from "@/components/ui";
import type { ConversationList } from "@/lib/api-types";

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
  const queue = QUEUE[tab] ?? QUEUE[""];
  const [reason, setReason] = useState("");
  const [lang, setLang] = useState("");
  const [q, setQ] = useState("");
  const [paging, setPaging] = useState({ tab, page: 1 });
  const page = paging.tab === tab ? paging.page : 1;
  const setPage = (n: number) => setPaging({ tab, page: n });
  const [contacting, setContacting] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);

  // "/" jumps to search, like most inbox tools.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));
      if (e.key === "/" && !typing) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const params = new URLSearchParams({ page: String(page) });
  if (tab === "backlog") params.set("view", "backlog");
  else if (tab) params.set("stage", tab);
  if (reason) params.set("reason", reason);
  if (lang) params.set("lang", lang);
  if (q) params.set("q", q);
  const { data, error } = usePoll<ConversationList>(`/api/ops/conversations?${params}`, 5000);

  const change = (fn: () => void) => {
    fn();
    setPage(1);
  };

  async function contact(ndrId: string) {
    setContacting(ndrId);
    const r = await postJson<{ id: string }>("/api/ops/contact", { ndrId });
    setContacting(null);
    if (!r.ok) return toast(r.data.error ?? "Could not start the chat", "error");
    toast("Chat started");
    router.push(`/ops/c/${r.data.id}`);
  }

  return (
    <div className="space-y-4">
      <PageHeader title={queue.title} subtitle={`${queue.hint} Refreshes every 5 seconds.`} />

      <div className="flex flex-wrap gap-2">
        <div className="relative">
          <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M11 18a7 7 0 100-14 7 7 0 000 14zm9 2-4.3-4.3" /></svg>
          <input
            ref={search}
            type="search"
            placeholder="Search AWB or name"
            aria-label="Search AWB or name"
            value={q}
            onChange={(e) => change(() => setQ(e.target.value))}
            className={`w-64 pl-9 pr-8 ${inputClass}`}
          />
          {!q && <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-slate-200 px-1.5 text-[10px] text-slate-400">/</kbd>}
        </div>
        <select value={reason} onChange={(e) => change(() => setReason(e.target.value))} className={inputClass}>
          <option value="">All reasons</option>
          {Object.entries(REASON_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select value={lang} onChange={(e) => change(() => setLang(e.target.value))} className={inputClass}>
          <option value="">All languages</option>
          {Object.entries(LANG_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </div>

      {error && <p className="text-sm text-rose-600">{error}</p>}

      <Card className="overflow-x-auto">
        {!data ? (
          <div className="p-6"><Loading /></div>
        ) : data.rows.length === 0 ? (
          q || reason || lang ? (
            <EmptyState title="No matches">Try a different search or clear the filters.</EmptyState>
          ) : tab === "backlog" ? (
            <EmptyState title="All caught up">Every NDR from the TMS has a conversation.</EmptyState>
          ) : (
            <EmptyState title="Nothing here yet">New NDRs are picked up from the TMS automatically, or start one from Not contacted.</EmptyState>
          )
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
                    <div className="flex items-center gap-3">
                      <Avatar name={r.name} />
                      <div>
                        <div className="font-medium">{r.name}</div>
                        <div className="text-xs text-slate-500">{r.awb} · {r.brand}{r.cod ? ` · ₹${r.cod} COD` : ""}</div>
                      </div>
                    </div>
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
                    <div className="flex items-center gap-3">
                      <Avatar name={r.name} />
                      <div>
                        <Link href={`/ops/c/${r.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                          {r.name}
                        </Link>
                        <div className="text-xs text-slate-500">{r.awb} · {r.brand}{r.channel === "eval" ? " · grader" : ""}</div>
                      </div>
                    </div>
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
