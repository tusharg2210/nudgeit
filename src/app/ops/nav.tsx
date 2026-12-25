"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cx, Logo } from "@/components/ui";

const LINKS = [
  { href: "/ops", label: "Conversations" },
  { href: "/ops/metrics", label: "Metrics" },
  { href: "/ops/settings", label: "Settings" },
];

export function OpsNav() {
  const path = usePathname();
  const router = useRouter();
  async function signOut() {
    await fetch("/api/auth/login", { method: "DELETE" });
    router.push("/login");
  }
  return (
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4">
        <Link href="/ops">
          <Logo />
        </Link>
        <nav className="flex gap-1 text-sm">
          {LINKS.map((l) => {
            const active = l.href === "/ops" ? path === "/ops" || path.startsWith("/ops/c/") : path.startsWith(l.href);
            return (
              <Link key={l.href} href={l.href} className={cx("rounded-md px-3 py-1.5", active ? "bg-brand-50 font-medium text-brand-700" : "text-slate-600 hover:bg-slate-100")}>
                {l.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <Link href="/try" target="_blank" className="text-slate-600 hover:text-slate-900">
            Try customer chat ↗
          </Link>
          <button onClick={signOut} className="text-slate-500 hover:text-slate-900">
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
