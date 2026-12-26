"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

/** Fetch JSON and refresh it every `ms` (0 = once; pauses while the tab is hidden). */
export function usePoll<T>(url: string, ms = 5000) {
  const router = useRouter();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef(url);
  useEffect(() => {
    urlRef.current = url;
  }, [url]);

  const load = useCallback(async () => {
    const u = urlRef.current;
    try {
      const res = await fetch(u, { cache: "no-store" });
      if (res.status === 401) {
        router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      const json = await res.json();
      if (u !== urlRef.current) return; // filters changed meanwhile
      if (!res.ok) setError(json.error ?? "Something went wrong");
      else {
        setData(json);
        setError(null);
      }
    } catch {
      setError("Network error");
    }
  }, [router]);

  useEffect(() => {
    void load();
    if (!ms) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, ms);
    return () => clearInterval(t);
  }, [url, ms, load]);

  return { data, error, reload: load };
}

/** Send JSON and read the JSON answer; `data.error` carries the API's message on failure. */
export async function postJson<T = unknown>(url: string, body: unknown, method = "POST"): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}
