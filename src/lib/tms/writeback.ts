import type { Outcome, WriteResult } from "../agent/types";
import { idempotencyKey, TmsClient, TmsDomainError, TmsUnavailableError, type Shipment } from "./client";

export type WriteAction = Outcome["action"] | "opt_out";

export interface WriteRequest {
  awb: string;
  ndrId: string;
  action: WriteAction;
  payload: Record<string, unknown>;
}

export function toWriteRequest(awb: string, ndrId: string, o: Outcome | { action: "opt_out" }, note?: string): WriteRequest {
  switch (o.action) {
    case "reattempt":
      return { awb, ndrId, action: o.action, payload: { date: o.date, slot: o.slot, note: note ?? "nudgeit: customer confirmed on chat" } };
    case "address_update":
      return { awb, ndrId, action: o.action, payload: { line1: o.line1, landmark: o.landmark, city: o.city, pincode: o.pincode } };
    case "prepaid":
      return { awb, ndrId, action: o.action, payload: { mode: "prepaid" } };
    case "rto":
      return { awb, ndrId, action: o.action, payload: { reason: o.reason } };
    case "opt_out":
      return { awb, ndrId, action: "opt_out", payload: {} };
  }
}

/** Idempotency key for a write. The note is excluded so re-wording never creates a second booking. */
export function keyFor(w: WriteRequest): string {
  const { note: _note, ...rest } = w.payload as Record<string, unknown> & { note?: unknown };
  return idempotencyKey({ awb: w.awb, ndrId: w.ndrId, action: w.action, payload: rest });
}

/** Does the shipment already reflect this write? Used when the TMS lost our response. */
export function alreadyApplied(w: WriteRequest, s: Shipment): boolean {
  const p = w.payload as Record<string, string>;
  switch (w.action) {
    case "reattempt":
      return s.next_attempt?.date === p.date && s.next_attempt?.slot === p.slot;
    case "address_update":
      return s.address?.pincode === p.pincode && (s.address?.line1 ?? "") === p.line1;
    case "prepaid":
      return /PREPAID/i.test(s.payment_mode ?? "");
    case "rto":
      return /RTO/i.test(s.status);
    case "opt_out":
      return s.opted_out === true;
  }
}

export type WriteOutcome = WriteResult & { key: string; reconciled?: boolean };

/**
 * Perform one write with its deterministic idempotency key.
 * If the TMS keeps failing, check the shipment: the write may have succeeded and only the response was lost.
 */
export async function performWrite(client: TmsClient, w: WriteRequest, budgetMs = 20_000): Promise<WriteOutcome> {
  const key = keyFor(w);
  const p = w.payload as Record<string, string>;
  try {
    let res: { data: Shipment; replay: boolean };
    switch (w.action) {
      case "reattempt":
        res = await client.reattempt(w.awb, { date: p.date, slot: p.slot, note: p.note }, key, budgetMs);
        break;
      case "address_update":
        res = await client.updateAddress(w.awb, { line1: p.line1, landmark: p.landmark ?? "", city: p.city, pincode: p.pincode }, key, budgetMs);
        break;
      case "prepaid":
        res = await client.switchToPrepaid(w.awb, key, budgetMs);
        break;
      case "rto":
        res = await client.rto(w.awb, { reason: p.reason }, key, budgetMs);
        break;
      case "opt_out":
        res = await client.optOut(w.awb, key, budgetMs);
        break;
    }
    return { ok: true, replay: res.replay, paymentLink: res.data?.payment_link ?? null, key };
  } catch (e) {
    if (e instanceof TmsDomainError) return { ok: false, code: e.code, message: e.message, retryable: false, key };
    if (e instanceof TmsUnavailableError) {
      try {
        const s = await client.getShipment(w.awb, 0);
        if (alreadyApplied(w, s)) return { ok: true, replay: true, reconciled: true, paymentLink: s.payment_link ?? null, key };
      } catch {
        /* still down; the outbox worker will retry with the same key */
      }
      return { ok: false, code: "TMS_UNAVAILABLE", message: e.message, retryable: true, key };
    }
    return { ok: false, code: "UNKNOWN", message: e instanceof Error ? e.message : String(e), retryable: true, key };
  }
}
