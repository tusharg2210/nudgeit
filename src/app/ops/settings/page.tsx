"use client";

import { useEffect, useState } from "react";
import { postJson, usePoll } from "@/components/hooks";
import { Button, Card, LANG_LABEL, timeAgo } from "@/components/ui";

type Brand = { brand: string; tone: "friendly" | "formal"; allowedActions: string[]; languages: string[]; opsContact: string };
type Settings = {
  brands: Brand[];
  tms: { name: string; id: string; polling: boolean; autoContact: boolean; lastPolledAt: string | null; ndrs: number } | null;
  evalHooks: boolean;
};

const ACTIONS: Record<string, string> = { reattempt: "Re-schedule delivery", address_update: "Update address", prepaid: "Switch COD to prepaid", rto: "Return to seller" };

function BrandForm({ initial }: { initial: Brand }) {
  const [b, setB] = useState(initial);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    setB(initial);
  }, [initial]);
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function save() {
    const r = await postJson("/api/ops/settings", b, "PUT");
    setSaved(r.ok ? "Saved" : r.data.error ?? "Failed");
    setTimeout(() => setSaved(null), 2500);
  }

  return (
    <Card className="p-4 text-sm">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-semibold">{b.brand}</h3>
        <div className="flex items-center gap-3">
          {saved && <span className="text-emerald-700">{saved}</span>}
          <Button onClick={save}>Save</Button>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-4">
        <div>
          <div className="mb-1.5 text-slate-500">Tone</div>
          {(["friendly", "formal"] as const).map((t) => (
            <label key={t} className="mr-3 inline-flex items-center gap-1.5">
              <input type="radio" checked={b.tone === t} onChange={() => setB({ ...b, tone: t })} /> {t === "friendly" ? "Friendly" : "Formal (no emoji)"}
            </label>
          ))}
        </div>
        <div>
          <div className="mb-1.5 text-slate-500">Agent may</div>
          {Object.entries(ACTIONS).map(([k, v]) => (
            <label key={k} className="flex items-center gap-1.5">
              <input type="checkbox" checked={b.allowedActions.includes(k)} onChange={() => setB({ ...b, allowedActions: toggle(b.allowedActions, k) })} /> {v}
            </label>
          ))}
        </div>
        <div>
          <div className="mb-1.5 text-slate-500">Languages</div>
          {Object.entries(LANG_LABEL).map(([k, v]) => (
            <label key={k} className="flex items-center gap-1.5">
              <input type="checkbox" checked={b.languages.includes(k)} onChange={() => setB({ ...b, languages: toggle(b.languages, k) })} /> {v}
            </label>
          ))}
        </div>
        <label className="block">
          <div className="mb-1.5 text-slate-500">Support contact shown to customers</div>
          <input value={b.opsContact} onChange={(e) => setB({ ...b, opsContact: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
        </label>
      </div>
    </Card>
  );
}

export default function SettingsPage() {
  const { data } = usePoll<Settings>("/api/ops/settings", 0);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Settings</h1>
        <p className="text-sm text-slate-500">TMS connection and what the agent may do for each brand.</p>
      </div>
      {!data ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <>
          <Card className="p-4 text-sm">
            <h2 className="mb-3 font-semibold">TMS connection</h2>
            {data.tms ? (
              <dl className="grid grid-cols-[180px_1fr] gap-y-1.5">
                <dt className="text-slate-500">Account</dt><dd>{data.tms.name} <span className="text-emerald-700">● connected</span></dd>
                <dt className="text-slate-500">New NDRs</dt><dd>{data.tms.polling ? "Checked every 5 minutes" : "Not polling"}{data.tms.autoContact ? ", contacted automatically" : ""}</dd>
                <dt className="text-slate-500">Last checked</dt><dd>{timeAgo(data.tms.lastPolledAt)}</dd>
                <dt className="text-slate-500">NDRs synced</dt><dd>{data.tms.ndrs.toLocaleString()}</dd>
                <dt className="text-slate-500">Grader test hooks</dt><dd>{data.evalHooks ? "Enabled" : "Disabled"}</dd>
              </dl>
            ) : (
              <p className="text-slate-500">Not connected. Set OPS_TMS_API_KEY on the server.</p>
            )}
          </Card>
          <div>
            <h2 className="mb-2 font-semibold">Brands</h2>
            <div className="space-y-3">
              {data.brands.map((b) => (
                <BrandForm key={b.brand} initial={b} />
              ))}
              {!data.brands.length && <p className="text-sm text-slate-500">Brands appear here once NDRs are synced.</p>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
