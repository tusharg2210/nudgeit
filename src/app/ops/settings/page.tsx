"use client";

import { useState } from "react";
import { postJson, usePoll } from "@/components/hooks";
import { toast } from "@/components/toast";
import { ACTION_LABEL, Button, Card, inputClass, LANG_LABEL, Loading, PageHeader, timeAgo } from "@/components/ui";
import { ACTIONS, LANGS } from "@/lib/agent/types";
import type { Settings } from "@/lib/api-types";

type Brand = Settings["brands"][number];

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

function BrandForm({ initial }: { initial: Brand }) {
  const [b, setB] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const r = await postJson("/api/ops/settings", b, "PUT");
    setBusy(false);
    if (r.ok) toast(`Saved ${b.brand} settings`);
    else toast(r.data.error ?? "Could not save", "error");
  }

  return (
    <Card className="p-4 text-sm">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-semibold">{b.brand}</h3>
        <div className="flex items-center gap-3">
          <Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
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
          {ACTIONS.map((a) => (
            <label key={a} className="flex items-center gap-1.5">
              <input type="checkbox" checked={b.allowedActions.includes(a)} onChange={() => setB({ ...b, allowedActions: toggle(b.allowedActions, a) })} /> {ACTION_LABEL[a]}
            </label>
          ))}
        </div>
        <div>
          <div className="mb-1.5 text-slate-500">Languages</div>
          {LANGS.map((l) => (
            <label key={l} className="flex items-center gap-1.5">
              <input type="checkbox" checked={b.languages.includes(l)} onChange={() => setB({ ...b, languages: toggle(b.languages, l) })} /> {LANG_LABEL[l]}
            </label>
          ))}
        </div>
        <label className="block">
          <div className="mb-1.5 text-slate-500">Support contact shown to customers</div>
          <input value={b.opsContact} onChange={(e) => setB({ ...b, opsContact: e.target.value })} className={`w-full ${inputClass}`} />
        </label>
      </div>
    </Card>
  );
}

export default function SettingsPage() {
  const { data } = usePoll<Settings>("/api/ops/settings", 0);
  return (
    <div className="space-y-5">
      <PageHeader title="Settings" subtitle="TMS connection and what the agent may do for each brand." />
      {!data ? (
        <Loading />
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
