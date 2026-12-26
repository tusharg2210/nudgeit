import { Suspense } from "react";
import { Copilot } from "./copilot";
import { OpsNav } from "./nav";

export default function OpsLayout({ children }: LayoutProps<"/ops">) {
  return (
    <div className="min-h-screen bg-slate-50">
      <Suspense fallback={<aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-slate-200 bg-surface lg:block" />}>
        <OpsNav />
      </Suspense>
      <Suspense>
        <Copilot />
      </Suspense>
      <main className="lg:pl-64">
        <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 lg:px-8 lg:pt-8">{children}</div>
      </main>
    </div>
  );
}
