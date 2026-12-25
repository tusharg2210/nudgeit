"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/components/hooks";
import { Button, Card, cx, LANG_LABEL, Logo, REASON_LABEL } from "@/components/ui";

const HINTS: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: "Try: \"kal shaam ko bhej do\", then \"haan\"",
  ADDRESS_ISSUE: "Try: \"Flat 12B, Lotus Apartments near City Mall, 560034\"",
  FUTURE_DELIVERY_REQUESTED: "Try: \"Monday morning\", then change your mind to evening",
  CUSTOMER_REFUSED: "Try: \"give me a discount\" (it won't promise), then \"I don't want it\"",
  COD_NOT_READY: "Try: \"can I pay online?\" to get a payment link",
};

export default function TryPage() {
  const router = useRouter();
  const [reason, setReason] = useState("CUSTOMER_NOT_REACHABLE");
  const [language, setLanguage] = useState("hinglish");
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
    <main className="grid min-h-screen place-items-center bg-slate-50 p-4">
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
              {Object.entries(REASON_LABEL).map(([k, v]) => (
                <button key={k} onClick={() => setReason(k)} className={cx("rounded-lg border px-3 py-2 text-left", reason === k ? "border-brand-600 bg-brand-50 text-brand-800" : "border-slate-200 hover:bg-slate-50")}>
                  {v}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-slate-600">Customer&apos;s language</div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(LANG_LABEL).map(([k, v]) => (
                <button key={k} onClick={() => setLanguage(k)} className={cx("rounded-lg border px-3 py-2", language === k ? "border-brand-600 bg-brand-50 text-brand-800" : "border-slate-200 hover:bg-slate-50")}>
                  {v}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">You can reply in any language. The agent switches to match you.</p>
          </div>
          <label className="block">
            <div className="mb-1.5 text-slate-600">Customer name</div>
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-brand-600" />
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
