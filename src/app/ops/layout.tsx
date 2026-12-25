import { Suspense } from "react";
import { OpsNav } from "./nav";

export default function OpsLayout({ children }: LayoutProps<"/ops">) {
  return (
    <div className="min-h-screen bg-slate-50">
      <Suspense fallback={<div className="h-14 border-b border-slate-200 bg-white" />}>
        <OpsNav />
      </Suspense>
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  );
}
