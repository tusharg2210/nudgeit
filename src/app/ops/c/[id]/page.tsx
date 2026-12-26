"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { postJson, usePoll } from "@/components/hooks";
import { toast } from "@/components/toast";
import { Avatar, Button, Card, clockTime, cx, dateTime, inputClass, LANG_LABEL, Loading, OUTCOME_LABEL, REASON_LABEL, StageBadge, WriteStatus } from "@/components/ui";
import { SLOTS } from "@/lib/agent/types";
import { DRAFT_EVENT } from "../../copilot";
import type { ConversationDetail } from "@/lib/api-types";

type Ev = ConversationDetail["timeline"][number];

const EVENT_LABEL: Record<string, string> = {
  NDR_RECEIVED: "NDR received from TMS",
  CONVERSATION_STARTED: "Conversation started",
  OPENING_SENT: "Opening message sent",
  CUSTOMER_MESSAGE: "Customer replied",
  AGENT_UNDERSTOOD: "Agent understood",
  OUTCOME_CAPTURED: "Outcome captured",
  PINCODE_CHECKED: "Pincode checked",
  TMS_WRITE_STARTED: "Writing to TMS",
  TMS_WRITE_OK: "TMS updated",
  TMS_WRITE_RETRY_SCHEDULED: "TMS busy, retry scheduled",
  TMS_WRITE_REJECTED: "TMS rejected the update",
  DOUBLE_BOOKING_PREVENTED: "Double booking prevented",
  REMINDER_SENT: "Reminder sent",
  HANDED_TO_OPS: "Handed to ops",
  TAKEOVER_STARTED: "Ops took over",
  TAKEOVER_ENDED: "Handed back to agent",
  OPS_MESSAGE: "Ops sent a message",
  OPS_OUTCOME_APPLIED: "Ops applied an outcome",
  SEND_BLOCKED_OPTED_OUT: "Message blocked (opted out)",
  SEND_BLOCKED_PROMISE: "Message blocked (promise)",
  WAITING_FOR_OPS: "Waiting for ops reply",
  CONTACT_REQUESTED: "Ops started the chat",
};

function describe(e: Ev): string {
  const d = e.detail ?? {};
  if (e.type === "AGENT_UNDERSTOOD") return `${String(d.intent ?? "–")} → ${String(d.stage ?? "")}`;
  if (e.type === "TMS_WRITE_STARTED" || e.type === "TMS_WRITE_OK") return `${String(d.action ?? "")}${d.replay ? " (replay, no duplicate)" : ""}${d.reconciled ? " (confirmed by re-reading TMS)" : ""}`;
  if (e.type === "TMS_WRITE_REJECTED") return `${String(d.code ?? "")} ${String(d.message ?? "")}`;
  if (e.type === "NDR_RECEIVED") return `${String(d.reason ?? "")}, attempt ${String(d.attempt ?? 1)}`;
  if (e.type === "HANDED_TO_OPS") return String(d.reason ?? "");
  if (e.type === "PINCODE_CHECKED") return `${String(d.pincode ?? "")}: ${d.serviceable ? "serviceable" : d.valid === false ? "invalid" : "not serviceable"}`;
  if (e.type === "OUTCOME_CAPTURED") return String((d.outcome as { action?: string } | undefined)?.action ?? d.action ?? "");
  return "";
}

export default function ConversationPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = usePoll<ConversationDetail>(`/api/ops/conversations/${id}`, 3000);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState("");
  const [slot, setSlot] = useState("evening");
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const count = data?.messages.length ?? 0;
  const takenOver = data?.conv.takeover ?? false;

  // "Use this reply" in the copilot puts its draft in the reply box.
  useEffect(() => {
    const onDraft = (e: Event) => {
      setText((e as CustomEvent<string>).detail);
      if (takenOver) input.current?.focus();
      else toast("Draft ready. Take over to send it.", "info");
    };
    window.addEventListener(DRAFT_EVENT, onDraft);
    return () => window.removeEventListener(DRAFT_EVENT, onDraft);
  }, [takenOver]);

  useEffect(() => {
    // scrollIntoView returns a Promise in newer Chrome: never return it from an effect
    void bottom.current?.scrollIntoView({ block: "end" });
  }, [count]);

  if (error && !data) return <p className="text-sm text-rose-600">{error}</p>;
  if (!data) return <Loading />;
  const { conv, ndr } = data;

  async function act(fn: () => Promise<{ ok: boolean; data: { error?: string } }>, okText: string) {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    toast(r.ok ? okText : r.data.error ?? "Failed", r.ok ? "ok" : "error");
    void reload();
    return r.ok;
  }
  const takeover = (on: boolean) => act(() => postJson(`/api/ops/conversations/${id}/takeover`, { on }), on ? "You are now chatting with the customer. The agent is paused." : "Handed back to the agent.");
  const send = async () => {
    if (!text.trim()) return;
    if (await act(() => postJson(`/api/ops/conversations/${id}/messages`, { text }), "Sent")) setText("");
  };
  const apply = (body: Record<string, unknown>, label: string) => act(() => postJson(`/api/ops/conversations/${id}/outcome`, body), `${label}: TMS updated`);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/ops" className="text-sm text-slate-500 hover:text-slate-800">← Conversations</Link>
        {ndr && <Avatar name={ndr.name} />}
        <h1 className="text-xl font-semibold">{ndr?.name}</h1>
        <StageBadge stage={conv.stage} takeover={conv.takeover} />
        {conv.outcomeAction && OUTCOME_LABEL[conv.outcomeAction] && <span className="text-sm text-slate-500">{OUTCOME_LABEL[conv.outcomeAction]}</span>}
        <div className="ml-auto flex gap-2">
          {conv.chatToken && (
            <a href={`/chat/${conv.chatToken}`} target="_blank" className="rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
              Open customer view ↗
            </a>
          )}
          {conv.takeover ? (
            <Button variant="secondary" disabled={busy} onClick={() => takeover(false)}>Hand back to agent</Button>
          ) : (
            <Button disabled={busy || conv.stage === "opted_out"} onClick={() => takeover(true)}>Take over</Button>
          )}
        </div>
      </div>

      {conv.stage === "needs_human" && !conv.takeover && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          The agent handed this to ops{conv.handoffReason ? ` (${conv.handoffReason.replaceAll("_", " ")})` : ""}. Take over to reply to the customer.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Card className="flex h-[70vh] flex-col overflow-hidden">
          <div className="chat-bg flex-1 space-y-2 overflow-y-auto p-4">
            {data.messages.map((m) => (
              <div key={m.id} className={cx("flex", m.direction === "in" ? "justify-start" : "justify-end")}>
                <div
                  className={cx(
                    "max-w-[75%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm shadow-sm",
                    m.direction === "in" ? "bg-surface" : m.sender === "ops" ? "bg-violet-100" : "bg-chat-out",
                  )}
                >
                  {m.sender === "ops" && <div className="mb-0.5 text-xs font-medium text-violet-700">Ops</div>}
                  {m.body}
                  <div className="mt-1 text-right text-[10px] text-slate-500">{clockTime(m.createdAt)}</div>
                </div>
              </div>
            ))}
            <div ref={bottom} />
          </div>
          {conv.takeover ? (
            <div className="border-t border-slate-200 bg-surface p-3">
              <div className="flex gap-2">
                <input
                  ref={input}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void send()}
                  placeholder="Type a message to the customer…"
                  className={`flex-1 ${inputClass}`}
                />
                <Button disabled={busy || !text.trim()} onClick={send}>Send</Button>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">Brand rule: no refund, discount or free-delivery promises. Such messages are blocked.</p>
            </div>
          ) : (
            <div className="border-t border-slate-200 bg-surface px-4 py-3 text-sm text-slate-500">The agent is handling this chat. Take over to type.</div>
          )}
        </Card>

        <div className="space-y-4">
          {ndr && (
            <Card className="p-4 text-sm">
              <h2 className="mb-3 font-semibold">Shipment</h2>
              <dl className="grid grid-cols-[110px_1fr] gap-y-1.5">
                <dt className="text-slate-500">AWB</dt><dd className="font-mono">{ndr.awb}</dd>
                <dt className="text-slate-500">Brand</dt><dd>{ndr.brand}</dd>
                <dt className="text-slate-500">Item</dt><dd>{ndr.item}{ndr.cod ? ` · ₹${ndr.cod} COD` : ""}</dd>
                <dt className="text-slate-500">Reason</dt><dd>{REASON_LABEL[ndr.reason] ?? ndr.reason} (attempt {ndr.attemptNo})</dd>
                <dt className="text-slate-500">Courier said</dt><dd>{ndr.remark || "–"}</dd>
                <dt className="text-slate-500">Phone</dt><dd>{ndr.phone}</dd>
                <dt className="text-slate-500">Address</dt><dd>{ndr.address.line1}, {ndr.address.city} {ndr.address.pincode}</dd>
                <dt className="text-slate-500">Language</dt><dd>{LANG_LABEL[conv.lang] ?? conv.lang}</dd>
              </dl>
            </Card>
          )}

          {conv.takeover && conv.stage !== "resolved" && (
            <Card className="p-4 text-sm">
              <h2 className="mb-3 font-semibold">Update the TMS</h2>
              <div className="flex flex-wrap items-center gap-2">
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
                <select value={slot} onChange={(e) => setSlot(e.target.value)} className={inputClass}>
                  {SLOTS.map((sl) => (
                    <option key={sl} value={sl}>{sl[0].toUpperCase() + sl.slice(1)}</option>
                  ))}
                </select>
                <Button disabled={busy || !date} onClick={() => apply({ action: "reattempt", date, slot }, "Re-attempt booked")}>Book re-attempt</Button>
              </div>
              <div className="mt-3 flex gap-2">
                {ndr?.cod ? <Button variant="secondary" disabled={busy} onClick={() => apply({ action: "prepaid" }, "Switched to prepaid")}>Switch to prepaid</Button> : null}
                <Button variant="danger" disabled={busy} onClick={() => confirm("Return this order to the seller?") && apply({ action: "rto", reason: "Confirmed by ops" }, "Return confirmed")}>Return to seller</Button>
              </div>
            </Card>
          )}

          <Card className="p-4 text-sm">
            <h2 className="mb-3 font-semibold">TMS updates</h2>
            {data.writes.length === 0 ? (
              <p className="text-slate-500">Nothing written yet.</p>
            ) : (
              <ul className="space-y-2">
                {data.writes.map((w) => (
                  <li key={w.id} className="rounded-lg border border-slate-200 p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{w.action.replace("_", " ")}</span>
                      <WriteStatus status={w.status} />
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      {Object.entries(w.payload).filter(([, v]) => v).map(([k, v]) => `${k}: ${String(v)}`).join(" · ") || "–"}
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-slate-400" title="Idempotency key: retries reuse it, so the TMS never books twice">key {w.key.slice(0, 22)}… · {w.attempts} attempt{w.attempts === 1 ? "" : "s"}</div>
                    {w.lastError && w.status !== "succeeded" && <div className="mt-1 text-xs text-rose-600">{w.lastError}</div>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-4 text-sm">
            <h2 className="mb-3 font-semibold">Timeline</h2>
            <ol className="relative space-y-2.5 border-l border-slate-200 pl-4">
              {data.timeline.filter((e) => e.type !== "CUSTOMER_MESSAGE").map((e) => (
                <li key={e.id}>
                  <span className={cx("absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full", e.type.includes("OK") || e.type.includes("APPLIED") ? "bg-emerald-500" : e.type.includes("REJECT") || e.type.includes("BLOCK") || e.type.includes("HANDED") ? "bg-rose-500" : "bg-slate-300")} />
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{EVENT_LABEL[e.type] ?? e.type.replaceAll("_", " ").toLowerCase()}</span>
                    <span className="whitespace-nowrap text-xs text-slate-400">{dateTime(e.createdAt)}</span>
                  </div>
                  {describe(e) && <div className="text-xs text-slate-500">{describe(e)}</div>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}
