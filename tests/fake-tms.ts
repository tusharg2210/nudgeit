/**
 * A chaos version of the Dellivery TMS for tests.
 * Behaves like the real sandbox (idempotency keys, Sunday/BAD_DATE rules, pagination) and can inject:
 *  - random 500s before the write happens
 *  - "lost responses": the write is committed, then the response is dropped (500 or network error)
 *  - 429 bursts with Retry-After
 */
export interface Chaos {
  failBefore?: number; // probability of 500 before committing
  loseAfterCommit?: number; // probability the response is lost after committing
  rateLimitEvery?: number; // every Nth request returns 429
}

interface Ship {
  awb: string;
  status: string;
  next_attempt: { date: string; slot: string } | null;
  address: { line1: string; landmark?: string; city: string; pincode: string };
  payment_mode: string;
  opted_out: boolean;
  timeline: { at: string; event: string; detail?: string }[];
}

export function createFakeTms(opts: { chaos?: Chaos; today?: string; ndrCount?: number; rng?: () => number } = {}) {
  const chaos = opts.chaos ?? {};
  const rng = opts.rng ?? Math.random;
  const ships = new Map<string, Ship>();
  const ndrs = Array.from({ length: opts.ndrCount ?? 120 }, (_, i) => {
    const awb = `AWB${1000 + i}`;
    ships.set(awb, {
      awb,
      status: "NDR",
      next_attempt: null,
      address: { line1: "12, MG Road", city: "Pune", pincode: "411001" },
      payment_mode: "COD",
      opted_out: false,
      timeline: [{ at: "2026-12-22T10:00:00Z", event: "DELIVERY_FAILED", detail: "CUSTOMER_NOT_REACHABLE" }],
    });
    return {
      ndr_id: `NDR${i}`,
      awb,
      brand: "Plum",
      reason_code: "CUSTOMER_NOT_REACHABLE",
      courier_remark: "Phone switched off",
      attempt_no: 1,
      attempted_at: "2026-12-22T10:00:00Z",
      payment_mode: "COD",
      cod_amount: 499,
      customer: { name: "Asha Rao", phone: "9876543210", preferred_language: "en" },
      address: { line1: "12, MG Road", city: "Pune", pincode: "411001" },
      items: [{ sku: "S1", name: "Face wash", qty: 1 }],
    };
  });
  const idem = new Map<string, { status: number; body: unknown }>();
  let requests = 0;
  const today = opts.today ?? "2026-12-22";
  const allowedDates = new Set([0, 1, 2, 3].map((d) => addDays(today, d)));

  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests++;
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    if (chaos.rateLimitEvery && requests % chaos.rateLimitEvery === 0) return json(429, { error: { code: "RATE_LIMITED" } }, { "retry-after": "0" });
    if (rng() < (chaos.failBefore ?? 0)) return json(500, { error: { code: "INTERNAL" } });

    if (method === "GET" && url.pathname === "/v1/ndr") {
      if (url.searchParams.get("awb")) return json(200, { data: ndrs.filter((n) => n.awb === url.searchParams.get("awb")) });
      const page = Number(url.searchParams.get("page") ?? 1);
      const per = Number(url.searchParams.get("per_page") ?? 50);
      const slice = ndrs.slice((page - 1) * per, page * per);
      return json(200, { data: slice, page, per_page: per, total: ndrs.length, next_page: page * per < ndrs.length ? page + 1 : null });
    }
    const m = url.pathname.match(/^\/v1\/shipments\/([^/]+)(?:\/(.+))?$/);
    if (m) {
      const ship = ships.get(m[1]);
      if (!ship) return json(404, { error: { code: "NOT_FOUND" } });
      if (method === "GET") return json(200, ship);
      const key = headers.get("idempotency-key");
      if (key && idem.has(key)) {
        const prev = idem.get(key)!;
        return json(prev.status, prev.body, { "idempotent-replay": "true" });
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      let result: { status: number; body: unknown };
      const now = new Date().toISOString();
      switch (m[2]) {
        case "reattempt":
          if (new Date(body.date + "T12:00:00Z").getUTCDay() === 0) result = { status: 422, body: { error: { code: "SUNDAY", message: "No deliveries on Sunday" } } };
          else if (!allowedDates.has(body.date)) result = { status: 422, body: { error: { code: "BAD_DATE", message: "out of range" } } };
          else {
            ship.status = "REATTEMPT_SCHEDULED";
            ship.next_attempt = { date: body.date, slot: body.slot };
            ship.timeline.push({ at: now, event: "REATTEMPT_SCHEDULED", detail: `${body.date} ${body.slot}` });
            result = { status: 200, body: ship };
          }
          break;
        case "address":
          ship.address = body;
          ship.timeline.push({ at: now, event: "ADDRESS_UPDATED" });
          result = { status: 200, body: ship };
          break;
        case "payment-mode":
          ship.payment_mode = "PREPAID_PENDING";
          ship.timeline.push({ at: now, event: "PAYMENT_MODE_CHANGED" });
          result = { status: 200, body: { ...ship, payment_link: `https://pay.example/${ship.awb}` } };
          break;
        case "rto":
          ship.status = "RTO_INITIATED";
          ship.timeline.push({ at: now, event: "RTO_INITIATED" });
          result = { status: 200, body: ship };
          break;
        case "opt-out":
          ship.opted_out = true;
          ship.timeline.push({ at: now, event: "OPTED_OUT" });
          result = { status: 200, body: ship };
          break;
        default:
          return json(404, { error: { code: "NOT_FOUND" } });
      }
      if (key) idem.set(key, result);
      // The write is committed. Now maybe lose the response.
      if (result.status === 200 && rng() < (chaos.loseAfterCommit ?? 0)) {
        if (rng() < 0.5) throw new TypeError("fetch failed: socket hang up");
        return json(500, { error: { code: "INTERNAL" } });
      }
      return json(result.status, result.body);
    }
    if (method === "GET" && url.pathname.startsWith("/v1/pincodes/")) {
      const pin = url.pathname.split("/").pop()!;
      return json(200, { pincode: pin, valid: /^[1-9]\d{5}$/.test(pin), serviceable: /^[1-9]\d{5}$/.test(pin) && pin !== "999999" });
    }
    return json(404, { error: { code: "NOT_FOUND" } });
  }) as typeof fetch;

  return { fetchImpl, ships, ndrs, requestCount: () => requests };
}

function addDays(ymd: string, n: number) {
  const d = new Date(ymd + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
