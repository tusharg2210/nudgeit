import { ThemeButton } from "@/components/theme";
import { ButtonLink, Card, Logo, LogoMark } from "@/components/ui";
import { DEMO_LOGIN } from "@/lib/demo";

const STEPS = [
  { t: "Picks up the failed delivery", d: "New NDRs come in from the Dellivery TMS every few minutes." },
  { t: "Chats in the customer's language", d: "English, Hinglish, Hindi or Tamil, with an opening that fits the reason it failed." },
  { t: "Fixes it and confirms", d: "New slot, corrected address, pay online, or return. Always read back before acting." },
  { t: "Writes it back to the TMS", d: "Exactly once, even when the TMS is slow, rate-limited or drops a response." },
];

export default function Home() {
  return (
    <main className="min-h-screen bg-surface">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <Logo className="text-xl" size={34} />
        <div className="flex items-center gap-2">
          <ThemeButton />
          <ButtonLink href="/ops" variant="secondary">Ops console</ButtonLink>
        </div>
      </header>
      <section className="mx-auto grid max-w-5xl items-center gap-10 px-6 pb-12 pt-10 lg:grid-cols-[1fr_380px]">
        <div>
          <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-slate-900">Rescue failed COD deliveries on chat, before they turn into returns.</h1>
          <p className="mt-4 max-w-2xl text-lg text-slate-600">
            nudgeit messages customers whose delivery failed, sorts out the problem in their language, and updates Dellivery&apos;s TMS. Ops see every conversation live and can step in anytime.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/try">Try it as a customer</ButtonLink>
            <ButtonLink href="/ops" variant="secondary">Open ops console</ButtonLink>
          </div>
          <p className="mt-3 text-sm text-slate-500">Demo login: {DEMO_LOGIN.username} / {DEMO_LOGIN.password}</p>
        </div>
        <div className="hidden lg:block">
          <div className="overflow-hidden rounded-2xl border border-slate-200 shadow-xl shadow-slate-200/60">
            <div className="flex items-center gap-2.5 bg-chat-header px-4 py-3 text-white">
              <LogoMark size={30} />
              <div>
                <div className="text-sm font-medium">Wakefit delivery</div>
                <div className="text-[11px] text-white/80">via Dellivery</div>
              </div>
            </div>
            <div className="chat-bg space-y-2 p-4 text-[13.5px] leading-snug">
              <div className="max-w-[85%] rounded-lg rounded-tl-none bg-chat-in px-3 py-2 shadow-sm">Namaste Rahul ji 🙏 Courier aaya tha par aapse contact nahi ho paya. Hum dobara kab aayein?</div>
              <div className="ml-auto w-fit rounded-lg rounded-tr-none bg-chat-out px-3 py-2 shadow-sm">kal shaam ko bhej do</div>
              <div className="max-w-[85%] rounded-lg rounded-tl-none bg-chat-in px-3 py-2 shadow-sm">Confirm kar dijiye: Saturday, 26 Dec, shaam (4–8 baje). Sahi hai?</div>
              <div className="ml-auto w-fit rounded-lg rounded-tr-none bg-chat-out px-3 py-2 shadow-sm">haan</div>
              <div className="mx-auto w-fit rounded-full bg-brand-700 px-3 py-1 text-xs font-medium text-white">✓ Re-attempt booked in TMS</div>
            </div>
          </div>
        </div>
      </section>
      <section className="mx-auto grid max-w-5xl gap-4 px-6 pb-16 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, i) => (
          <Card key={s.t} className="p-5">
            <div className="grid h-7 w-7 place-items-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700 dark:text-brand-300">{i + 1}</div>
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
