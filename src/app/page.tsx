import { ButtonLink, Card, Logo } from "@/components/ui";

const STEPS = [
  { t: "Picks up the failed delivery", d: "New NDRs come in from the Dellivery TMS every few minutes." },
  { t: "Chats in the customer's language", d: "English, Hinglish, Hindi or Tamil, with an opening that fits the reason it failed." },
  { t: "Fixes it and confirms", d: "New slot, corrected address, pay online, or return. Always read back before acting." },
  { t: "Writes it back to the TMS", d: "Exactly once, even when the TMS is slow, rate-limited or drops a response." },
];

export default function Home() {
  return (
    <main className="min-h-screen bg-white">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <Logo className="text-lg" />
        <ButtonLink href="/ops" variant="secondary">Ops console</ButtonLink>
      </header>
      <section className="mx-auto max-w-5xl px-6 pb-12 pt-10">
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-slate-900">Rescue failed COD deliveries on chat, before they turn into returns.</h1>
        <p className="mt-4 max-w-2xl text-lg text-slate-600">
          nudgeit messages customers whose delivery failed, sorts out the problem in their language, and updates Dellivery&apos;s TMS. Ops see every conversation live and can step in anytime.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink href="/try">Try it as a customer</ButtonLink>
          <ButtonLink href="/ops" variant="secondary">Open ops console</ButtonLink>
        </div>
        <p className="mt-3 text-sm text-slate-500">Demo login: ops@dellivery.demo / nudgeit-demo</p>
      </section>
      <section className="mx-auto grid max-w-5xl gap-4 px-6 pb-16 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, i) => (
          <Card key={s.t} className="p-5">
            <div className="grid h-7 w-7 place-items-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">{i + 1}</div>
            <h2 className="mt-3 font-medium">{s.t}</h2>
            <p className="mt-1 text-sm text-slate-600">{s.d}</p>
          </Card>
        ))}
      </section>
      <footer className="border-t border-slate-100 py-6 text-center text-xs text-slate-400">
        Built for the India AI Open · Dellivery NDR Rescue · No refunds, discounts or free delivery are ever promised.
      </footer>
    </main>
  );
}
