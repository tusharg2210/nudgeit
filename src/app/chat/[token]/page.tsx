"use client";

import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { usePoll } from "@/components/hooks";
import { cx, LogoMark } from "@/components/ui";

type Msg = { id: number; direction: "in" | "out"; sender: string; body: string; createdAt: string };
type Chat = { brand: string; firstName: string; item?: string; awb: string; stage: string; lang: string; takeover: boolean; telegram: string | null; messages: Msg[] };

const QUICK: Record<string, { confirm: string[]; details: string[]; placeholder: string; typing: string }> = {
  en: { confirm: ["Yes", "No"], details: ["Tomorrow evening", "I'll pay online", "STOP"], placeholder: "Type a message", typing: "typing…" },
  hinglish: { confirm: ["Haan", "Nahi"], details: ["Kal shaam ko", "Online pay karunga", "STOP"], placeholder: "Message likhein", typing: "typing…" },
  hi: { confirm: ["हाँ", "नहीं"], details: ["कल शाम को", "ऑनलाइन पे करूँगा", "STOP"], placeholder: "संदेश लिखें", typing: "लिख रहे हैं…" },
  ta: { confirm: ["ஆம்", "இல்லை"], details: ["நாளை மாலை", "ஆன்லைனில் செலுத்துகிறேன்", "STOP"], placeholder: "செய்தி அனுப்புங்கள்", typing: "தட்டச்சு செய்கிறது…" },
};
const SPEECH_LANG: Record<string, string> = { en: "en-IN", hinglish: "en-IN", hi: "hi-IN", ta: "ta-IN" };

type Recognition = { lang: string; interimResults: boolean; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onend: () => void; onerror: () => void; start: () => void; stop: () => void };

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

export default function CustomerChat() {
  const { token } = useParams<{ token: string }>();
  const { data, error, reload } = usePoll<Chat>(`/api/chat/${token}`, 3000);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [voice, setVoice] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const spoken = useRef<number>(0);
  const bottom = useRef<HTMLDivElement>(null);
  const count = (data?.messages.length ?? 0) + (pending ? 1 : 0);

  useEffect(() => {
    // scrollIntoView returns a Promise in newer Chrome: never return it from an effect
    void bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [count, sending]);

  // Voice mode: read new agent messages aloud.
  useEffect(() => {
    if (!data) return;
    const lastId = data.messages.at(-1)?.id ?? 0;
    if (!voice) {
      spoken.current = lastId;
      return;
    }
    const fresh = data.messages.filter((m) => m.id > spoken.current && m.direction === "out");
    spoken.current = lastId;
    for (const m of fresh) {
      const u = new SpeechSynthesisUtterance(m.body.replace(/https?:\/\/\S+/g, "").replace(/[✅🙏👋]/gu, ""));
      u.lang = SPEECH_LANG[data.lang] ?? "en-IN";
      window.speechSynthesis.speak(u);
    }
  }, [data, voice]);

  async function send(body: string) {
    const t = body.trim();
    if (!t || sending) return;
    setText("");
    setPending(t);
    setSending(true);
    try {
      await fetch(`/api/chat/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: t }) });
      await reload();
    } finally {
      setPending(null);
      setSending(false);
    }
  }

  function toggleMic() {
    const W = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) {
      alert("Voice input needs Chrome or Edge.");
      return;
    }
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new Ctor();
    rec.lang = SPEECH_LANG[data?.lang ?? "en"] ?? "en-IN";
    rec.interimResults = false;
    rec.onresult = (e) => void send(e.results[0][0].transcript);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  }

  if (error && !data) return <main className="grid min-h-screen place-items-center p-6 text-slate-600">This chat link is not valid.</main>;
  const q = QUICK[data?.lang ?? "en"] ?? QUICK.en;
  const done = data && ["resolved", "closed", "opted_out"].includes(data.stage);
  const quick = !data || done || data.takeover ? [] : data.stage === "awaiting_confirmation" ? q.confirm : q.details;

  return (
    <main className="flex min-h-screen justify-center bg-slate-200">
      <div className="flex h-dvh w-full max-w-md flex-col bg-white shadow-xl">
        <header className="flex items-center gap-3 bg-[#008069] px-4 py-3 text-white">
          <div className="grid h-10 w-10 place-items-center rounded-full bg-white/20 font-semibold">{data?.brand?.[0] ?? "D"}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{data ? `${data.brand} delivery` : "Loading…"}</div>
            <div className="truncate text-xs text-white/80">{sending ? q.typing : data ? `Order ${data.awb} · via Dellivery` : ""}</div>
          </div>
          <button
            onClick={() => {
              if (voice) window.speechSynthesis.cancel();
              setVoice(!voice);
            }}
            className={cx("rounded-full px-3 py-1 text-xs", voice ? "bg-white text-[#008069]" : "bg-white/15")}
            title="Read replies aloud and talk with the mic"
          >
            {voice ? "🔊 Voice on" : "🔈 Voice"}
          </button>
        </header>

        <div className="chat-bg flex-1 space-y-1.5 overflow-y-auto px-3 py-4">
          <div className="mx-auto mb-3 w-fit rounded-md bg-[#fff5c4] px-3 py-1.5 text-center text-[11px] text-slate-600">
            Messages about your order. Reply STOP anytime to stop messages.
            {data?.telegram && (
              <>
                {" "}
                <a href={data.telegram} target="_blank" className="font-medium text-sky-700 underline">Continue on Telegram</a>
              </>
            )}
          </div>
          {data?.messages.map((m) => (
            <div key={m.id} className={cx("flex", m.direction === "in" ? "justify-end" : "justify-start")}>
              <div className={cx("max-w-[82%] whitespace-pre-wrap break-words rounded-lg px-2.5 py-1.5 text-[15px] leading-snug shadow-sm", m.direction === "in" ? "rounded-tr-none bg-[#d9fdd3]" : "rounded-tl-none bg-white")}>
                {m.body.split(/(https?:\/\/\S+)/g).map((part, i) =>
                  /^https?:\/\//.test(part) ? <a key={i} href={part} target="_blank" className="text-sky-700 underline">{part}</a> : part,
                )}
                <div className="mt-0.5 text-right text-[10px] text-slate-500">{time(m.createdAt)}{m.direction === "in" && " ✓✓"}</div>
              </div>
            </div>
          ))}
          {pending && (
            <div className="flex justify-end">
              <div className="max-w-[82%] rounded-lg rounded-tr-none bg-[#d9fdd3] px-2.5 py-1.5 text-[15px] opacity-70 shadow-sm">{pending}</div>
            </div>
          )}
          {sending && (
            <div className="flex justify-start">
              <div className="rounded-lg rounded-tl-none bg-white px-3 py-2 text-sm text-slate-400 shadow-sm">● ● ●</div>
            </div>
          )}
          <div ref={bottom} />
        </div>

        {quick.length > 0 && (
          <div className="flex flex-wrap gap-2 border-t border-slate-100 bg-[#f0f2f5] px-3 pt-2">
            {quick.map((s) => (
              <button key={s} onClick={() => send(s)} disabled={sending} className="rounded-full border border-[#008069]/30 bg-white px-3 py-1 text-sm text-[#008069] hover:bg-[#e7f5f1]">
                {s}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center justify-center gap-1 bg-[#f0f2f5] pt-1.5 text-[10px] text-slate-400">
          <LogoMark size={11} /> Powered by nudgeit
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send(text);
          }}
          className="flex items-center gap-2 bg-[#f0f2f5] px-3 py-2.5"
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={listening ? "Listening…" : q.placeholder}
            className="flex-1 rounded-full bg-white px-4 py-2.5 text-[15px] outline-none"
          />
          {text.trim() ? (
            <button className="grid h-11 w-11 place-items-center rounded-full bg-[#008069] text-white" aria-label="Send" disabled={sending}>➤</button>
          ) : (
            <button type="button" onClick={toggleMic} className={cx("grid h-11 w-11 place-items-center rounded-full text-white", listening ? "animate-pulse bg-rose-500" : "bg-[#008069]")} aria-label="Speak">
              🎤
            </button>
          )}
        </form>
      </div>
    </main>
  );
}
