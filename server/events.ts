import { EventEmitter } from 'node:events';
import { hmac } from './crypto.ts';
import { sleep, type User } from './http.ts';

export type StatusEvent = { type: 'order.status'; orderId: number; userId: number; status: string };
type LiveEvent = StatusEvent | { type: 'chat.message'; message: object };
/** Each event comes with a test for who may receive it. */
export const events = new EventEmitter<{ live: [event: LiveEvent, mayReceive: (user: User) => boolean] }>();
events.setMaxListeners(0);

const WEBHOOK_URL = process.env.WEBHOOK_URL || 'http://127.0.0.1:8080/api/webhooks/receiver';
export const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || 'webhook-secret';

export function publishStatus(event: StatusEvent) {
  events.emit('live', event, (user) => user.id === event.userId);
  void sendWebhook(event);
}

async function sendWebhook(event: StatusEvent) {
  const body = JSON.stringify(event);
  const headers = { 'content-type': 'application/json', 'x-webhook-signature': hmac(body, WEBHOOK_SECRET).toString('hex') };
  for (const wait of [1000, 3000, 0]) {
    try {
      const res = await fetch(WEBHOOK_URL, { method: 'POST', headers, body, signal: AbortSignal.timeout(5000) });
      if (res.ok) return;
    } catch { /* retried below */ }
    if (wait) await sleep(wait);
  }
  console.error(`webhook for order ${event.orderId} failed after 3 attempts`);
}
