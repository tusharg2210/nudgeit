"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/components/hooks";
import { ThemeButton } from "@/components/theme";
import { Button, Card, cx, inputClass, LANG_LABEL, Logo, REASON_LABEL } from "@/components/ui";
import { LANGS, REASON_CODES, type Lang, type ReasonCode } from "@/lib/agent/types";

const HINTS: Record<ReasonCode, string> = {
  CUSTOMER_NOT_REACHABLE: "Try: \"kal shaam ko bhej do\", then \"haan\"",
  ADDRESS_ISSUE: "Try: \"Flat 12B, Lotus Apartments near City Mall, 560034\"",
  FUTURE_DELIVERY_REQUESTED: "Try: \"Monday morning\", then change your mind to evening",
  CUSTOMER_REFUSED: "Try: \"give me a discount\" (it won't promise), then \"I don't want it\"",
  COD_NOT_READY: "Try: \"can I pay online?\" to get a payment link",
};

/** A selectable option button (reason / language). */
function Choice({ selected, onClick, className, children }: { selected: boolean; onClick: () => void; className?: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cx("rounded-lg border px-3 py-2", selected ? "border-brand-600 bg-brand-50 text-brand-800 dark:text-brand-300" : "border-slate-200 hover:bg-slate-50", className)}>
      {children}
    </button>
  );
}

export default function TryPage() {
  const router = useRouter();
  const [reason, setReason] = useState<ReasonCode>("CUSTOMER_NOT_REACHABLE");
  const [language, setLanguage] = useState<Lang>("hinglish");
  const [name, setName] = useState("Priya Sharma");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setBusy(true);
    setError("");
    const r = await postJson<{ token: string }>("/api/demo", { reason, language, name });
    setBusy(false);
    if (!r.ok) return setError(r.data.error ?? "Could not start");
    router.push(`/chat/${r.data.token}`);
  }

  return (
    <main className="relative grid min-h-screen place-items-center bg-slate-50 p-4">
      <ThemeButton className="absolute right-4 top-4" />
      <Card className="w-full max-w-lg p-6">
        <Logo />
        <h1 className="mt-5 text-xl font-semibold">Be the customer</h1>
        <p className="mt-1 text-sm text-slate-500">
          We create a real failed delivery in the Dellivery sandbox TMS and the agent messages you, like WhatsApp. Whatever you agree to is written back to the TMS.
        </p>

        <div className="mt-5 space-y-4 text-sm">
          <div>
            <div className="mb-1.5 text-slate-600">Why did the delivery fail?</div>
            <div className="grid grid-cols-2 gap-2">
              {REASON_CODES.map((r) => (
                <Choice key={r} selected={reason === r} onClick={() => setReason(r)} className="text-left">
                  {REASON_LABEL[r]}
                </Choice>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-slate-600">Customer&apos;s language</div>
            <div className="flex flex-wrap gap-2">
              {LANGS.map((l) => (
                <Choice key={l} selected={language === l} onClick={() => setLanguage(l)}>
                  {LANG_LABEL[l]}
                </Choice>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">You can reply in any language. The agent switches to match you.</p>
          </div>
          <label className="block">
            <div className="mb-1.5 text-slate-600">Customer name</div>
            <input value={name} onChange={(e) => setName(e.target.value)} className={`w-full ${inputClass}`} />
          </label>
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">{HINTS[reason]}</p>
          {error && <p className="text-rose-600">{error}</p>}
          <Button className="w-full py-2.5" disabled={busy || !name.trim()} onClick={start}>
            {busy ? "Creating the failed delivery…" : "Start chat"}
          </Button>
        </div>
      </Card>
    </main>
  );
}
