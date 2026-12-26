"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { postJson } from "@/components/hooks";
import { toast } from "@/components/toast";
import { cx } from "@/components/ui";
import type { CopilotAnswer } from "@/lib/api-types";

/** Window event the conversation page listens to, to put a draft in its reply box. */
export const DRAFT_EVENT = "nudgeit:draft";
/** Window event that opens the copilot (the sidebar button). */
export const OPEN_EVENT = "nudgeit:copilot";

type Msg = { role: "user"; text: string } | ({ role: "assistant" } & CopilotAnswer);

const STORE = "nudgeit-copilot";
const SPARK = "M12 3l1.8 4.9L19 9.7l-4.6 2.6L13 18l-1-5.4L7 10.6l5-1.6zM5 3v4M3 5h4M19 15v4M17 17h4";

const SUGGEST_GENERAL = ["What needs my attention right now?", "How did we do this week?", "Which failure reason converts worst, and why?", "Are any TMS updates stuck?"];
const SUGGEST_CHAT = ["Summarise this chat", "What should I do next?", "Draft a reply to the customer", "Why was this handed to ops?"];

function Spark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={SPARK} />
    </svg>
  );
}

/** Bold text and AWB links inside one line. */
function inline(line: string, links: Record<string, string>, onNavigate: () => void): ReactNode[] {
  const awbs = Object.keys(links).map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(\\*\\*[^*]+\\*\\*${awbs.length ? `|${awbs.join("|")}` : ""})`, "g");
  return line.split(re).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>;
    if (links[part])
      return (
        <Link key={i} href={`/ops/c/${links[part]}`} onClick={onNavigate} className="font-mono text-[12.5px] font-medium text-brand-700 underline decoration-brand-500/40 underline-offset-2 hover:decoration-brand-500 dark:text-brand-300">
          {part}
        </Link>
      );
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/** Just enough markdown for the copilot: paragraphs, bullet and numbered lists, bold, AWB links. */
function Rich({ text, links, onNavigate }: { text: string; links: Record<string, string>; onNavigate: () => void }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i}>{inline(it, links, onNavigate)}</li>);
    blocks.push(list.ordered ? <ol key={blocks.length} className="list-decimal space-y-1 pl-5">{items}</ol> : <ul key={blocks.length} className="list-disc space-y-1 pl-5 marker:text-slate-400">{items}</ul>);
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const bullet = line.match(/^[-*•]\s+(.*)/);
    const num = line.match(/^\d+[.)]\s+(.*)/);
    if (bullet || num) {
      const ordered = Boolean(num);
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? num)![1]);
      continue;
    }
    flush();
    if (line) blocks.push(<p key={blocks.length}>{inline(line.replace(/^#+\s*/, ""), links, onNavigate)}</p>);
  }
  flush();
  return <div className="space-y-2">{blocks}</div>;
}

export function Copilot() {
  const path = usePathname();
  const conversationId = path.match(/^\/ops\/c\/([0-9a-f-]{36})/)?.[1];
  const [open, setOpen] = useState(false);
  // Keep the chat while moving between pages (this browser tab only). Not rendered until opened, so no hydration mismatch.
  const [msgs, setMsgs] = useState<Msg[]>(() => (typeof window === "undefined" ? [] : (JSON.parse(sessionStorage.getItem(STORE) ?? "[]") as Msg[])));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sessionStorage.setItem(STORE, JSON.stringify(msgs.slice(-30)));
    void end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [msgs, busy]);

  // ⌘K / Ctrl+K opens and closes it; Esc closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "Escape") setOpen(false);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: "user", text: q }];
    setMsgs(next);
    setText("");
    setBusy(true);
    const r = await postJson<CopilotAnswer>("/api/ops/copilot", { messages: next.map((m) => ({ role: m.role, text: m.text })), conversationId });
    setBusy(false);
    if (!r.ok) {
      setMsgs([...next, { role: "assistant", text: r.data.error ?? "Something went wrong. Try again.", links: {}, steps: [], ai: false }]);
      return;
    }
    setMsgs([...next, { role: "assistant", ...r.data }]);
  }

  const insertDraft = (draft: string) => {
    window.dispatchEvent(new CustomEvent(DRAFT_EVENT, { detail: draft }));
    setOpen(false);
  };
  const copy = async (draft: string) => {
    await navigator.clipboard.writeText(draft);
    toast("Copied");
  };
  const close = () => setOpen(false);
  const suggestions = conversationId ? SUGGEST_CHAT : SUGGEST_GENERAL;

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className={cx(
          "fixed bottom-5 right-5 z-30 flex items-center gap-2 rounded-full bg-brand-600 p-3.5 text-sm sm:py-3 sm:pl-4 sm:pr-5 font-medium text-white shadow-lg shadow-brand-600/30 transition hover:-translate-y-0.5 hover:bg-brand-700",
          open && "pointer-events-none opacity-0",
        )}
        aria-label="Open copilot"
      >
        <Spark className="h-5 w-5 sm:h-[18px] sm:w-[18px]" />
        <span className="hidden sm:inline">Ask copilot</span>
        <kbd className="ml-1 hidden rounded bg-white/20 px-1.5 py-0.5 font-sans text-[11px] sm:inline">⌘K</kbd>
      </button>

      {open && <div className="fixed inset-0 z-40 bg-black/20 sm:bg-transparent" onClick={close} />}
      {open && (
        <aside role="dialog" aria-label="Copilot" className="fixed inset-y-0 right-0 z-50 flex w-full animate-slide-in flex-col border-l border-slate-200 bg-surface shadow-2xl sm:w-[420px]">
          <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white">
              <Spark className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900">Copilot</p>
              <p className="truncate text-xs text-slate-500">Answers from live data. Customer details stay masked.</p>
            </div>
            {msgs.length > 0 && (
              <button onClick={() => setMsgs([])} className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800">New chat</button>
            )}
            <button onClick={close} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label="Close copilot">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </header>

          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 text-sm leading-relaxed">
            {msgs.length === 0 && (
              <div className="animate-in space-y-4 pt-6 text-center">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-700 dark:text-brand-300">
                  <Spark className="h-6 w-6" />
                </span>
                <div>
                  <p className="font-medium text-slate-900">{conversationId ? "Ask about this conversation" : "Ask about your deliveries"}</p>
                  <p className="mt-1 text-slate-500">It looks up conversations, metrics and TMS updates for you. It can read, never change anything.</p>
                </div>
              </div>
            )}
            {msgs.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="ml-auto w-fit max-w-[85%] animate-in rounded-2xl rounded-br-md bg-brand-600 px-3.5 py-2 text-white">{m.text}</div>
              ) : (
                <div key={i} className="animate-in space-y-2">
                  <div className="text-slate-800"><Rich text={m.text} links={m.links} onNavigate={close} /></div>
                  {m.draft && (
                    <div className="rounded-xl border border-brand-500/30 bg-brand-50 p-3">
                      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-brand-700 dark:text-brand-300">Draft reply · checked, no promises</p>
                      <p className="whitespace-pre-wrap text-slate-800">{m.draft}</p>
                      <div className="mt-2.5 flex gap-2">
                        {conversationId && (
                          <button onClick={() => insertDraft(m.draft!)} className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700">Use this reply</button>
                        )}
                        <button onClick={() => copy(m.draft!)} className="rounded-lg border border-slate-300 bg-surface px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50">Copy</button>
                      </div>
                    </div>
                  )}
                  {(m.steps.length > 0 || !m.ai) && (
                    <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                      {m.ai ? "Looked at:" : "Live data (AI unavailable):"}
                      {m.steps.map((s, j) => <span key={j} className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-500">{s}</span>)}
                    </p>
                  )}
                </div>
              ),
            )}
            {busy && (
              <div className="flex items-center gap-2 text-slate-500" role="status">
                <span className="flex gap-1">
                  {[0, 150, 300].map((d) => <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-500" style={{ animationDelay: `${d}ms` }} />)}
                </span>
                Checking live data…
              </div>
            )}
            <div ref={end} />
          </div>

          <div className="border-t border-slate-200 p-3">
            {!busy && (msgs.length === 0 || msgs.at(-1)?.role === "assistant") && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {suggestions.map((s) => (
                  <button key={s} onClick={() => ask(s)} className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600 transition hover:border-brand-500 hover:text-brand-700 dark:hover:text-brand-300">
                    {s}
                  </button>
                ))}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void ask(text);
              }}
              className="flex items-end gap-2 rounded-xl border border-slate-300 bg-surface p-1.5 focus-within:border-brand-500"
            >
              <textarea
                ref={input}
                value={text}
                rows={1}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void ask(text);
                  }
                }}
                placeholder={conversationId ? "Ask about this conversation…" : "Ask anything about your deliveries…"}
                className="max-h-32 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-slate-400"
              />
              <button disabled={busy || !text.trim()} className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white transition hover:bg-brand-700 disabled:opacity-40" aria-label="Ask">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </button>
            </form>
          </div>
        </aside>
      )}
    </>
  );
}
