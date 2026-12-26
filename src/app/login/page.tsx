"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { postJson } from "@/components/hooks";
import { ThemeButton } from "@/components/theme";
import { Button, Card, inputClass, Logo } from "@/components/ui";
import { DEMO_LOGIN } from "@/lib/demo";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [username, setUsername] = useState(DEMO_LOGIN.username);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const r = await postJson("/api/auth/login", { username, password });
    setBusy(false);
    if (!r.ok) return setError(r.data.error ?? "Login failed");
    router.push(params.get("next") || "/ops");
    router.refresh();
  }

  return (
    <Card className="w-full max-w-sm p-6">
      <Logo className="text-xl" size={34} />
      <h1 className="mt-6 text-xl font-semibold">Ops console sign in</h1>
      <p className="mt-1 text-sm text-slate-500">For the Dellivery NDR desk.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <label className="block text-sm">
          <span className="text-slate-600">Email</span>
          <input className={`mt-1 w-full ${inputClass}`} value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="block text-sm">
          <span className="text-slate-600">Password</span>
          <input type="password" className={`mt-1 w-full ${inputClass}`} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <Button className="w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <div className="mt-6 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
        <p className="font-medium text-slate-700">Demo access</p>
        <p className="mt-1">
          Email: <code>{DEMO_LOGIN.username}</code>
          <br />
          Password: <code>{DEMO_LOGIN.password}</code>
        </p>
      </div>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <main className="relative grid min-h-screen place-items-center bg-slate-50 p-4">
      <ThemeButton className="absolute right-4 top-4" />
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
