import { createHash } from "node:crypto";
import { z } from "zod";
import { RateLimiter, type Priority } from "./limiter";

/**
 * Dellivery TMS client.
 * - Rate limit: 28 req/min per API key (shared across every conversation using that key).
 * - Retries: 5xx, timeouts, network errors and 429 (honouring Retry-After), exponential backoff + full jitter.
 * - Writes always carry an Idempotency-Key, so a retry after a lost response can never double-book.
 * - Pagination: async iterator that follows `next_page` until null.
 */

export const NdrSchema = z
  .object({
    ndr_id: z.string(),
    awb: z.string(),
    brand: z.string(),
    reason_code: z.string(),
    courier_remark: z.string().default(""),
    attempt_no: z.number().default(1),
    attempted_at: z.string(),
    payment_mode: z.string().default("COD"),
    cod_amount: z.number().default(0),
    customer: z.object({ name: z.string(), phone: z.string(), preferred_language: z.string().nullable().optional() }),
    address: z.object({ line1: z.string(), city: z.string(), pincode: z.string() }),
    items: z.array(z.object({ sku: z.string().optional(), name: z.string(), qty: z.number().optional() })).default([]),
  })
  .passthrough();
export type Ndr = z.infer<typeof NdrSchema>;

const NdrPageSchema = z.object({
  data: z.array(NdrSchema),
  page: z.number(),
  per_page: z.number(),
  total: z.number(),
  next_page: z.number().nullable(),
});

export const ShipmentSchema = z
  .object({
    awb: z.string(),
    status: z.string(),
    payment_mode: z.string().optional(),
    address: z.object({ line1: z.string(), landmark: z.string().optional(), city: z.string(), pincode: z.string() }).partial().optional(),
    next_attempt: z.object({ date: z.string(), slot: z.string() }).nullable().optional(),
    payment_link: z.string().nullable().optional(),
    opted_out: z.boolean().optional(),
    timeline: z.array(z.object({ at: z.string(), event: z.string(), detail: z.string().optional() })).optional(),
  })
  .passthrough();
export type Shipment = z.infer<typeof ShipmentSchema>;

export interface TmsCallLog {
  method: string;
  path: string;
  status: number | null;
  attempt: number;
  ms: number;
  replay: boolean;
  idempotencyKey?: string;
  error?: string;
}

/** 4xx from the TMS that should not be retried (e.g. SUNDAY, BAD_DATE, NOT_SERVICEABLE). */
export class TmsDomainError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** TMS still failing after all retries / time budget. The write may or may not have happened. */
export class TmsUnavailableError extends Error {
  constructor(
    message: string,
    public lastStatus: number | null,
  ) {
    super(message);
  }
}

export interface RequestOptions {
  body?: unknown;
  idempotencyKey?: string;
  priority?: Priority;
  /** total time allowed including retries */
  budgetMs?: number;
}

export interface TmsClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  onCall?: (log: TmsCallLog) => void;
  maxAttempts?: number;
  attemptTimeoutMs?: number;
  baseBackoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** override the shared per-key limiter (tests) */
  limiter?: RateLimiter;
}

const limiters = new Map<string, RateLimiter>();
export function limiterFor(apiKey: string): RateLimiter {
  const k = hashKey(apiKey);
  let l = limiters.get(k);
  if (!l) limiters.set(k, (l = new RateLimiter()));
  return l;
}

export const hashKey = (apiKey: string) => createHash("sha256").update(apiKey).digest("hex").slice(0, 16);

/** Same intent → same key, across retries, restarts and duplicate customer messages. */
export function idempotencyKey(parts: { awb: string; ndrId: string; action: string; payload?: unknown }): string {
  const canonical = JSON.stringify(parts.payload ?? {}, Object.keys((parts.payload as object) ?? {}).sort());
  const h = createHash("sha256").update(`${parts.awb}|${parts.ndrId}|${parts.action}|${canonical}`).digest("hex");
  return `nudgeit-${h.slice(0, 32)}`;
}

export class TmsClient {
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly limiter: RateLimiter;
  private readonly maxAttempts: number;
  private readonly attemptTimeoutMs: number;
  private readonly baseBackoffMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: TmsClientOptions) {
    this.baseUrl = (opts.baseUrl ?? process.env.TMS_BASE_URL ?? "https://d2fx6o52qv8n2b.cloudfront.net").replace(/\/$/, "");
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.limiter = opts.limiter ?? limiterFor(opts.apiKey);
    this.maxAttempts = opts.maxAttempts ?? 5;
    this.attemptTimeoutMs = opts.attemptTimeoutMs ?? 8000;
    this.baseBackoffMs = opts.baseBackoffMs ?? 400;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  get rateStats() {
    return this.limiter.stats();
  }

  async request<T = unknown>(method: "GET" | "POST", path: string, o: RequestOptions = {}): Promise<{ status: number; data: T; replay: boolean }> {
    const started = Date.now();
    const budget = o.budgetMs ?? 25_000;
    let lastStatus: number | null = null;
    let lastError = "";
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      await this.limiter.acquire(o.priority ?? (method === "POST" ? 0 : 1));
      const t0 = Date.now();
      let status: number | null = null;
      let retryAfterMs = 0;
      try {
        const res = await this.fetchImpl(this.baseUrl + path, {
          method,
          headers: {
            Authorization: `Bearer ${this.opts.apiKey}`,
            "Content-Type": "application/json",
            ...(o.idempotencyKey ? { "Idempotency-Key": o.idempotencyKey } : {}),
          },
          body: o.body === undefined ? undefined : JSON.stringify(o.body),
          signal: AbortSignal.timeout(this.attemptTimeoutMs),
        });
        status = res.status;
        lastStatus = status;
        const replay = res.headers.get("idempotent-replay") === "true";
        const text = await res.text();
        const json = text ? safeJson(text) : null;
        this.opts.onCall?.({ method, path, status, attempt, ms: Date.now() - t0, replay, idempotencyKey: o.idempotencyKey });
        if (status >= 200 && status < 300) return { status, data: json as T, replay };
        if (status === 429) {
          retryAfterMs = Math.min(30_000, Number(res.headers.get("retry-after") ?? "2") * 1000 || 2000);
          this.limiter.pause(retryAfterMs);
          lastError = "rate limited";
        } else if (status >= 500) {
          lastError = `server error ${status}`;
        } else {
          const err = (json as { error?: { code?: string; message?: string } } | null)?.error;
          throw new TmsDomainError(status, err?.code ?? `HTTP_${status}`, err?.message ?? text.slice(0, 200));
        }
      } catch (e) {
        if (e instanceof TmsDomainError) throw e;
        if (status === null) {
          lastError = e instanceof Error ? (e.name === "TimeoutError" ? "timeout" : e.message) : String(e);
          this.opts.onCall?.({ method, path, status: null, attempt, ms: Date.now() - t0, replay: false, idempotencyKey: o.idempotencyKey, error: lastError });
        }
      }
      // A POST without an idempotency key is never retried after an ambiguous failure.
      if (method === "POST" && !o.idempotencyKey) break;
      if (attempt === this.maxAttempts) break;
      const backoff = Math.max(retryAfterMs, Math.random() * Math.min(5000, this.baseBackoffMs * 2 ** (attempt - 1)));
      if (Date.now() - started + backoff > budget) break;
      await this.sleep(backoff);
    }
    throw new TmsUnavailableError(`TMS ${method} ${path} failed: ${lastError}`, lastStatus);
  }

  // ------------------------------------------------------------------ reads
  async listNdrs(page = 1, status: "open" | "closed" = "open", perPage = 50, priority: Priority = 2) {
    const { data } = await this.request("GET", `/v1/ndr?status=${status}&page=${page}&per_page=${perPage}`, { priority });
    return NdrPageSchema.parse(data);
  }

  /** Iterate every NDR across pages. */
  async *iterateNdrs(status: "open" | "closed" = "open", startPage = 1): AsyncGenerator<{ ndr: Ndr; page: number }> {
    let page: number | null = startPage;
    while (page !== null) {
      const res: z.infer<typeof NdrPageSchema> = await this.listNdrs(page, status);
      for (const ndr of res.data) yield { ndr, page: res.page };
      page = res.next_page;
    }
  }

  async getNdrByAwb(awb: string): Promise<Ndr | null> {
    const { data } = await this.request<unknown>("GET", `/v1/ndr?awb=${encodeURIComponent(awb)}`, { priority: 1 });
    const d = data as { data?: unknown[] } | unknown[] | null;
    const list = Array.isArray(d) ? d : Array.isArray((d as { data?: unknown[] })?.data) ? (d as { data: unknown[] }).data : d ? [d] : [];
    const found = list.map((x) => NdrSchema.safeParse(x)).find((r) => r.success && r.data.awb === awb);
    return found && found.success ? found.data : null;
  }

  async getShipment(awb: string, priority: Priority = 1): Promise<Shipment> {
    const { data } = await this.request("GET", `/v1/shipments/${encodeURIComponent(awb)}`, { priority });
    return ShipmentSchema.parse(data);
  }

  async checkPincode(pincode: string): Promise<{ valid: boolean; serviceable: boolean }> {
    const { data } = await this.request<{ valid: boolean; serviceable: boolean }>("GET", `/v1/pincodes/${encodeURIComponent(pincode)}`, { priority: 1 });
    return { valid: Boolean(data?.valid), serviceable: Boolean(data?.serviceable) };
  }

  // ------------------------------------------------------------------ writes (always idempotent)
  reattempt(awb: string, body: { date: string; slot: string; note?: string }, key: string, budgetMs?: number) {
    return this.request<Shipment>("POST", `/v1/shipments/${encodeURIComponent(awb)}/reattempt`, { body, idempotencyKey: key, budgetMs });
  }
  updateAddress(awb: string, body: { line1: string; landmark: string; city: string; pincode: string }, key: string, budgetMs?: number) {
    return this.request<Shipment>("POST", `/v1/shipments/${encodeURIComponent(awb)}/address`, { body, idempotencyKey: key, budgetMs });
  }
  switchToPrepaid(awb: string, key: string, budgetMs?: number) {
    return this.request<Shipment>("POST", `/v1/shipments/${encodeURIComponent(awb)}/payment-mode`, { body: { mode: "prepaid" }, idempotencyKey: key, budgetMs });
  }
  rto(awb: string, body: { reason: string }, key: string, budgetMs?: number) {
    return this.request<Shipment>("POST", `/v1/shipments/${encodeURIComponent(awb)}/rto`, { body, idempotencyKey: key, budgetMs });
  }
  optOut(awb: string, key: string, budgetMs?: number) {
    return this.request<Shipment>("POST", `/v1/shipments/${encodeURIComponent(awb)}/opt-out`, { body: {}, idempotencyKey: key, budgetMs });
  }

  // ------------------------------------------------------------------ sandbox helpers
  createSandboxNdr(body: { reason_code: string; language?: string; customer_name?: string }) {
    return this.request<Ndr>("POST", `/v1/sandbox/ndr`, { body, idempotencyKey: `sandbox-${Date.now()}-${Math.random()}` });
  }
  registerWebhook(url: string) {
    return this.request("POST", `/v1/webhooks`, { body: { url }, idempotencyKey: idempotencyKey({ awb: "-", ndrId: "-", action: "webhook", payload: { url } }) });
  }
}

function safeJson(t: string): unknown {
  try {
    return JSON.parse(t);
  } catch {
    return { raw: t };
  }
}
