import { describe, expect, it } from "vitest";
import { TmsClient, TmsDomainError, idempotencyKey } from "../src/lib/tms/client";
import { RateLimiter } from "../src/lib/tms/limiter";
import { performWrite, toWriteRequest } from "../src/lib/tms/writeback";
import { createFakeTms } from "./fake-tms";

const fastClient = (fetchImpl: typeof fetch, extra: Partial<ConstructorParameters<typeof TmsClient>[0]> = {}) =>
  new TmsClient({
    apiKey: `test-${Math.random()}`,
    baseUrl: "https://tms.test",
    fetchImpl,
    sleep: async () => {},
    limiter: new RateLimiter(10_000),
    ...extra,
  });

// deterministic RNG so the chaos is reproducible
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

describe("TMS client", () => {
  it("follows pagination until next_page is null", async () => {
    const tms = createFakeTms({ ndrCount: 120 });
    const client = fastClient(tms.fetchImpl);
    const seen: string[] = [];
    for await (const { ndr } of client.iterateNdrs()) seen.push(ndr.ndr_id);
    expect(seen).toHaveLength(120);
    expect(new Set(seen).size).toBe(120);
  });

  it("retries 500s and succeeds", async () => {
    const tms = createFakeTms({ chaos: { failBefore: 0.5 }, rng: seeded(7) });
    const client = fastClient(tms.fetchImpl, { maxAttempts: 8 });
    const s = await client.getShipment("AWB1000");
    expect(s.awb).toBe("AWB1000");
  });

  it("does not retry domain errors (Sunday)", async () => {
    const tms = createFakeTms();
    let calls = 0;
    const counting = (async (i: RequestInfo | URL, init?: RequestInit) => {
      calls++;
      return tms.fetchImpl(i, init);
    }) as typeof fetch;
    const client = fastClient(counting);
    await expect(client.reattempt("AWB1000", { date: "2026-12-27", slot: "morning" }, "k1")).rejects.toBeInstanceOf(TmsDomainError);
    expect(calls).toBe(1);
  });

  it("honours 429 and keeps going", async () => {
    const tms = createFakeTms({ chaos: { rateLimitEvery: 2 } });
    const client = fastClient(tms.fetchImpl);
    const r = await client.checkPincode("560038");
    expect(r).toEqual({ valid: true, serviceable: true });
  });

  it("same intent → same idempotency key; different payload → different key", () => {
    const a = idempotencyKey({ awb: "A", ndrId: "N", action: "reattempt", payload: { date: "2026-12-23", slot: "evening" } });
    const b = idempotencyKey({ awb: "A", ndrId: "N", action: "reattempt", payload: { slot: "evening", date: "2026-12-23" } });
    const c = idempotencyKey({ awb: "A", ndrId: "N", action: "reattempt", payload: { date: "2026-12-24", slot: "evening" } });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe("idempotent write-back under chaos", () => {
  it("never double-books, even when the TMS loses responses to successful writes", async () => {
    const tms = createFakeTms({ ndrCount: 60, chaos: { failBefore: 0.25, loseAfterCommit: 0.5 }, rng: seeded(42) });
    const client = fastClient(tms.fetchImpl, { maxAttempts: 6 });
    for (const ndr of tms.ndrs) {
      const w = toWriteRequest(ndr.awb, ndr.ndr_id, { action: "reattempt", date: "2026-12-23", slot: "evening" });
      // Simulate the customer sending "yes" twice and the worker retrying once more.
      await performWrite(client, w);
      await performWrite(client, w);
      await performWrite(client, w);
    }
    for (const ship of tms.ships.values()) {
      const scheduled = ship.timeline.filter((e) => e.event === "REATTEMPT_SCHEDULED");
      expect(scheduled.length).toBeLessThanOrEqual(1);
    }
    const booked = [...tms.ships.values()].filter((s) => s.next_attempt?.date === "2026-12-23").length;
    expect(booked).toBe(60);
  });

  it("reconciles a lost response by reading the shipment", async () => {
    // every write commits, then the response is lost; every retry is also "lost" → falls back to reading the shipment
    const tms = createFakeTms({ ndrCount: 1, chaos: { loseAfterCommit: 1 }, rng: () => 0.9 });
    const lossy = (async (i: RequestInfo | URL, init?: RequestInit) => {
      const res = await tms.fetchImpl(i, init);
      if ((init?.method ?? "GET") === "POST") return new Response("{}", { status: 503 });
      return res;
    }) as typeof fetch;
    const client = fastClient(lossy, { maxAttempts: 3 });
    const r = await performWrite(client, toWriteRequest("AWB1000", "NDR0", { action: "prepaid" }));
    expect(r.ok).toBe(true);
    expect(r).toMatchObject({ reconciled: true });
    expect(tms.ships.get("AWB1000")!.timeline.filter((e) => e.event === "PAYMENT_MODE_CHANGED")).toHaveLength(1);
  });

  it("rate limiter never exceeds the window limit", async () => {
    let t = 0;
    const limiter = new RateLimiter(3, 1000, () => t);
    let granted = 0;
    for (let i = 0; i < 5; i++) limiter.acquire(1).then(() => granted++);
    await new Promise((r) => setTimeout(r, 5));
    expect(granted).toBe(3);
    t = 1100;
    await new Promise((r) => setTimeout(r, 1020));
    expect(granted).toBe(5);
  });
});
