// Client for the payment provider, a separate service that can be slow, fail or answer late.
import { isOn } from './flags.ts';
import { sleep } from './http.ts';

const BASE = process.env.PAYMENT_URL || 'http://127.0.0.1:9090';
export const PAYMENT_SECRET = process.env.PAYMENT_SECRET || 'payment-secret';
export type PaymentStatus = 'approved' | 'declined' | 'pending';
export type Payment = { status: PaymentStatus; reason?: string };

const post = (path: string, body: object, key: string) => fetch(BASE + path, {
  method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(3000),
});

/** Never throws. Without a clear answer the payment is pending, and a webhook or settlePending() finishes it. */
export async function charge(input: { reference: string; amountCents: number; currency: string; cardNumber: string }): Promise<Payment> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(200 * attempt);
    try {
      // The same key on every attempt is what stops a retry from charging twice.
      const res = await post('/charges', input, isOn('double_charge') ? `${input.reference}-${attempt}` : input.reference);
      if (res.ok) return await res.json() as Payment;
    } catch (err) {
      if ((err as Error).name === 'TimeoutError') break;
    }
  }
  return { status: 'pending' };
}

/** The provider's view of a payment: null if it never heard of it. Throws if it can't be reached. */
export async function lookUp(reference: string): Promise<Payment | null> {
  const res = await fetch(`${BASE}/charges?reference=${reference}`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) throw new Error(`payment provider answered ${res.status}`);
  return ((await res.json()) as Payment[])[0] ?? null;
}

/** Runs in the background. Orders from the seed data have no reference, so there is nothing to pay back. */
export async function refund(reference: string | null, amountCents: number, key: string) {
  if (!reference || !amountCents) return;
  for (let attempt = 0; attempt < 5; attempt++) {
    await sleep(1000 * attempt);
    const res = await post('/refunds', { reference, amountCents }, key).catch(() => null);
    if (res?.ok) return;
  }
  console.error(`refund ${key} of ${amountCents} for payment ${reference} failed`);
}
