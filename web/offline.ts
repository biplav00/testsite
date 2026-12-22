import type { Cart } from './api.ts';

// Offline mode is a choice in the footer. Without it no service worker runs, so nothing sits between tests and the network.
type Change = { productId: number; name: string; priceCents: number; qty: number | null };
const KEY = 'offline-cart';

export const offlineOn = () => { try { return localStorage.getItem('offline') === 'on'; } catch { return false; } };

export async function setOffline(on: boolean) {
  if (on) await navigator.serviceWorker.register('/sw.js');
  else await forgetOffline();
  localStorage.setItem('offline', on ? 'on' : 'off');
  if (!on) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
}

/** Private data must not outlive the login. */
export async function forgetOffline() {
  try {
    localStorage.removeItem(KEY);
    if ('caches' in window) for (const name of await caches.keys()) await caches.delete(name);
  } catch { /* storage is blocked, so there is nothing to forget */ }
}

export function pendingChanges(): Change[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}
const save = (changes: Change[]) => localStorage.setItem(KEY, JSON.stringify(changes));
/** The latest change to a product replaces earlier ones. */
export const queueChange = (change: Change) => save([...pendingChanges().filter((c) => c.productId !== change.productId), change]);

/** Sends waiting changes. Stops when still offline; drops a change the shop refuses and returns why. */
export async function syncChanges(send: (change: Change) => Promise<unknown>) {
  const refused: { name: string; error: Error }[] = [];
  let sent = 0;
  for (const change of pendingChanges()) {
    try {
      await send(change);
      sent++;
    } catch (error) {
      if ((error as { code?: string }).code === 'network') break;
      refused.push({ name: change.name, error: error as Error });
    }
    // Re-read, because the shopper may have changed something meanwhile.
    save(pendingChanges().filter((c) => c.productId !== change.productId || c.qty !== change.qty));
  }
  return { sent, refused };
}

/** The cart as it will look once the waiting changes are sent. */
export function withPending(cart: Cart): Cart {
  const changes = pendingChanges();
  if (!changes.length) return cart;
  const items = cart.items.filter((i) => !changes.some((c) => c.productId === i.productId));
  for (const { qty, ...c } of changes) if (qty) items.push({ stock: 99, ...cart.items.find((i) => i.productId === c.productId), ...c, qty });
  items.sort((a, b) => a.productId - b.productId);
  const subtotalCents = items.reduce((n, i) => n + i.priceCents * i.qty, 0);
  return { ...cart, items, subtotalCents, discountCents: 0, deliveryCents: 0, totalCents: subtotalCents };
}
