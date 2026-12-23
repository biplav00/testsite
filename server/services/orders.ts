// Everything that reads or changes carts and orders. Routes only translate HTTP to these calls.
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { query, tx } from '../db.ts';
import { nowMs } from '../clock.ts';
import { canChange, type OrderStatus } from '../domain/order-status.ts';
import { deliverySlots, SLOT_CAPACITY } from '../domain/slots.ts';
import { convert, priceCart, type Currency, type Discount, type Region } from '../domain/pricing.ts';
import { HttpError } from '../errors.ts';
import { publishStatus } from '../events.ts';
import { isOn } from '../flags.ts';
import { ORDER_COLUMNS, sleep } from '../http.ts';
import { APP_URL, sendMail } from '../mail.ts';
import { charge, lookUp, refund } from '../payments.ts';

type Line = { productId: number; name: string; category: string; priceCents: number; qty: number; stock: number };
type Pricing = { currency: Currency; region: Region; discountCode?: string[] };
type Address = { name: string; line1: string; city: string; postcode: string; region: Region };
export type Run = (sql: string, params?: unknown[]) => Promise<any[]>;
export const runner = (c: PoolClient): Run => async (sql, params) => (await c.query(sql, params)).rows;

const HOLD_MINUTES = 10;

async function readDiscounts(run: Run, userId: number, input: string[] = []): Promise<Discount[]> {
  const codes = [...new Set(input.map((c) => c.trim().toUpperCase()).filter(Boolean))];
  if (!codes.length) return [];
  const rows = await run(`SELECT code, kind, value, category, min_spend_cents AS "minSpendCents", max_discount_cents AS "maxDiscountCents", combinable, first_order_only
    FROM discounts WHERE code = ANY($1) AND (valid_from IS NULL OR valid_from <= app_now()) AND (valid_until IS NULL OR valid_until > app_now()) ORDER BY code`, [codes]);
  const unknown = codes.find((c) => !rows.some((r) => r.code === c));
  if (unknown) throw new HttpError(400, 'invalid_discount', `The discount code ${unknown} is not valid.`);
  if (rows.some((r) => r.first_order_only)
    && (await run(`SELECT 1 FROM orders WHERE user_id = $1 AND status NOT IN ('payment_failed', 'cancelled') LIMIT 1`, [userId])).length) {
    throw new HttpError(400, 'discount_first_order', 'This code is only for your first order.');
  }
  return rows;
}

export async function readCart(userId: number, { currency, region, discountCode }: Pricing, run: Run = query) {
  const rows = await run(`SELECT p.id AS "productId", p.name, p.category, p.price_cents AS "usdCents", c.qty, p.stock
    FROM cart_items c JOIN products p ON p.id = c.product_id WHERE c.user_id = $1 ORDER BY p.id`, [userId]);
  const items: Line[] = rows.map(({ usdCents, ...line }) => ({ ...line, priceCents: convert(usdCents, currency) }));
  const discounts = await readDiscounts(run, userId, discountCode);
  return { items, discountCodes: discounts.map((d) => d.code), currency, ...priceCart(items, { currency, region, discounts, roundPerUnit: isOn('discount_rounding') }) };
}

export async function setCartItem(userId: number, productId: number, qty: number) {
  const [product] = await query('SELECT stock FROM products WHERE id = $1', [productId]);
  if (!product) throw new HttpError(404, 'not_found', 'This product does not exist.');
  if (product.stock < qty) throw new HttpError(409, 'out_of_stock', product.stock ? `Only ${product.stock} left in stock.` : 'This product is out of stock.');
  await query(`INSERT INTO cart_items VALUES ($1, $2, $3) ON CONFLICT (user_id, product_id) DO UPDATE SET qty = EXCLUDED.qty`, [userId, productId, qty]);
}

/** Locks the products, then checks each line against stock that other shoppers aren't holding. Lines must be sorted by product. */
async function requireAvailable(run: Run, userId: number, items: Line[]) {
  await run('SELECT 1 FROM products WHERE id = ANY($1) ORDER BY id FOR UPDATE', [items.map((i) => i.productId)]);
  for (const item of items) {
    const [row] = await run(`SELECT stock, stock - coalesce((SELECT sum(qty) FROM stock_holds
        WHERE product_id = p.id AND user_id <> $2 AND (expires_at > app_now() OR $3)), 0)::int AS available FROM products p WHERE id = $1`,
      [item.productId, userId, isOn('hold_leak')]);
    if (row && row.available >= item.qty) continue;
    const held = row && row.stock >= item.qty;
    throw new HttpError(409, 'out_of_stock', held ? `Another shopper is checking out with ${item.name}. Try again in a few minutes.` : `There is not enough stock of ${item.name}.`);
  }
}

/** Keeps the cart's items for this shopper while they check out. Holding again starts a new period. */
export async function holdCart(userId: number) {
  return tx(async (c) => {
    const run = runner(c);
    await run('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const { items } = await readCart(userId, { currency: 'USD', region: 'mainland' }, run);
    if (!items.length) throw new HttpError(409, 'empty_cart', 'Your cart is empty.');
    await requireAvailable(run, userId, items);
    await releaseHold(userId, run);
    await run(`INSERT INTO stock_holds SELECT $1, product_id, qty, app_now() + $2 * interval '1 minute' FROM cart_items WHERE user_id = $1`, [userId, HOLD_MINUTES]);
    const [{ expiresAt }] = await run(`SELECT expires_at AS "expiresAt" FROM stock_holds WHERE user_id = $1 LIMIT 1`, [userId]);
    return { expiresAt, secondsLeft: HOLD_MINUTES * 60 };
  });
}
export const releaseHold = (userId: number, run: Run = query) => run('DELETE FROM stock_holds WHERE user_id = $1', [userId]);

async function takeStock(run: Run, userId: number, items: Line[]) {
  if (!isOn('oversell')) {
    await requireAvailable(run, userId, items);
    for (const i of items) await run('UPDATE products SET stock = stock - $2 WHERE id = $1', [i.productId, i.qty]);
    return;
  }
  for (const i of items) {
    const [{ stock }] = await run('SELECT stock FROM products WHERE id = $1', [i.productId]);
    await sleep(50);
    if (stock < i.qty) throw new HttpError(409, 'out_of_stock', `There is not enough stock of ${i.name}.`);
    await run('UPDATE products SET stock = $2 WHERE id = $1', [i.productId, stock - i.qty]);
  }
}

/** Slots count orders that are paid or may still be paid. */
const SLOT_TAKEN = `delivery_slot IS NOT NULL AND status NOT IN ('payment_failed', 'cancelled')`;

export async function readSlots() {
  const slots = deliverySlots(nowMs(), isOn('slot_dst_bug'));
  const taken = await query(`SELECT delivery_slot AS start, count(*)::int AS n FROM orders WHERE ${SLOT_TAKEN} AND delivery_slot >= $1 GROUP BY 1`, [slots[0]?.start ?? new Date().toISOString()]);
  return slots.map((s) => ({ ...s, left: SLOT_CAPACITY - (taken.find((t) => t.start === s.start)?.n ?? 0) }));
}

async function bookSlot(run: Run, requested: string, region: Region) {
  if (region === 'international') throw new HttpError(400, 'no_slots_abroad', 'Delivery slots are only for the mainland and the islands.');
  const start = new Date(requested).toISOString();
  if (!deliverySlots(nowMs(), isOn('slot_dst_bug')).some((s) => s.start === start)) throw new HttpError(400, 'invalid_slot', 'This delivery slot is not offered. Choose another.');
  // Orders for one slot wait for each other, so the last place can't be sold twice.
  await run('SELECT pg_advisory_xact_lock(hashtext($1))', [`slot:${start}`]);
  const [{ n }] = await run(`SELECT count(*)::int AS n FROM orders WHERE ${SLOT_TAKEN} AND delivery_slot = $1`, [start]);
  if (n >= SLOT_CAPACITY) throw new HttpError(409, 'slot_full', 'This delivery slot has just filled up. Choose another.');
  return start;
}

/** Orders whose payment call is still running, so settlePending() leaves them alone. */
const inFlight = new Set<number>();

export async function placeOrder(userId: number, input: { address: Address; cardNumber: string; currency: Currency; discountCode?: string[]; idempotencyKey?: string; deliverySlot?: string }) {
  const { address, cardNumber, currency, discountCode } = input;
  const pricing = { currency, region: address.region, discountCode };
  const duplicates = isOn('duplicate_order');
  const key = duplicates ? null : input.idempotencyKey ?? null;

  // With the flag on, two clicks both read the full cart here before either order empties it.
  const earlyCart = duplicates ? await readCart(userId, pricing) : null;
  if (duplicates) await sleep(500);

  // The order and its stock are saved before the payment call, so a crash can't lose track of a charge.
  const reference = randomUUID();
  const placed = await tx(async (c) => {
    const run = runner(c);
    // One checkout at a time per user.
    await run('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if (key) {
      const [existing] = await run('SELECT id FROM orders WHERE user_id = $1 AND idempotency_key = $2', [userId, key]);
      if (existing) return { id: existing.id as number, created: false, totalCents: 0 };
    }
    const cart = earlyCart ?? await readCart(userId, pricing, run);
    if (!cart.items.length) throw new HttpError(409, 'empty_cart', 'Your cart is empty.');
    const slot = input.deliverySlot ? await bookSlot(run, input.deliverySlot, address.region) : null;
    await takeStock(run, userId, cart.items);
    const [order] = await run(`INSERT INTO orders (user_id, currency, subtotal_cents, discount_cents, delivery_cents, total_cents, discount_code, address, idempotency_key, payment_ref, delivery_slot)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [userId, currency, cart.subtotalCents, cart.discountCents, cart.deliveryCents, cart.totalCents, cart.discountCodes.join(',') || null, JSON.stringify(address), key, reference, slot]);
    for (const i of cart.items) {
      await run('INSERT INTO order_items (order_id, product_id, name, price_cents, qty) VALUES ($1, $2, $3, $4, $5)', [order.id, i.productId, i.name, i.priceCents, i.qty]);
    }
    await run('DELETE FROM cart_items WHERE user_id = $1', [userId]);
    await releaseHold(userId, run);
    inFlight.add(order.id);
    return { id: order.id as number, created: true, totalCents: cart.totalCents };
  });

  const { id, created, totalCents } = placed;
  if (created) {
    try {
      const payment = totalCents ? await charge({ reference, amountCents: totalCents, currency, cardNumber }) : { status: 'approved' as const };
      if (payment.status !== 'pending') await settle(reference, payment.status, false);
      if (payment.status === 'declined') {
        throw payment.reason === 'insufficient_funds'
          ? new HttpError(402, 'insufficient_funds', 'Your card does not have enough money on it.')
          : new HttpError(402, 'card_declined', 'Your card was declined.');
      }
    } finally {
      inFlight.delete(id);
    }
  }
  return { order: (await readOrder(id))!, created };
}

/** Finishes a pending payment. Safe to call again, because only a pending order changes. */
export async function settle(reference: string, status: 'approved' | 'declined', late = true) {
  const order = await tx(async (c) => {
    const run = runner(c);
    const [found] = await run(`SELECT id, user_id FROM orders WHERE payment_ref = $1 AND status = 'pending' FOR UPDATE`, [reference]);
    if (!found) return null;
    const next = status === 'approved' ? 'paid' : 'payment_failed';
    if (next === 'payment_failed') {
      // Same lock order as checkout: the user, then the products.
      await run('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [found.user_id]);
      await restock(run, found.id);
      await run(`INSERT INTO cart_items SELECT $1, product_id, qty FROM order_items WHERE order_id = $2 AND product_id IS NOT NULL ON CONFLICT DO NOTHING`, [found.user_id, found.id]);
    }
    // A failed order gives up its key, so the shopper can try again with the same one.
    await run(`UPDATE orders SET status = $2, idempotency_key = CASE WHEN $2 = 'paid' THEN idempotency_key END WHERE id = $1`, [found.id, next]);
    return { id: found.id as number, userId: found.user_id as number, status: next };
  });
  if (!order) return;
  if (late) publishStatus({ type: 'order.status', orderId: order.id, userId: order.userId, status: order.status });
  const [user] = await query('SELECT email, name FROM users WHERE id = $1', [order.userId]);
  if (order.status === 'paid') {
    const { items, totalCents, currency } = (await readOrder(order.id))!;
    sendMail(user.email, `Order ${order.id} confirmed`, `Thank you, ${user.name}.\n\n${items.map((i: Line) => `${i.qty} x ${i.name}`).join('\n')}\n\nTotal: ${(totalCents / 100).toFixed(2)} ${currency}\n${APP_URL}/orders/${order.id}\n`);
  } else if (late) {
    sendMail(user.email, `Payment for order ${order.id} failed`, `Your payment did not go through. The items are back in your cart:\n${APP_URL}/cart\n`);
  }
}

/** Catches payments whose answer and webhook both got lost. */
export async function settlePending() {
  const rows = await query(`SELECT id, payment_ref FROM orders WHERE status = 'pending' AND created_at < app_now() - interval '20 seconds' LIMIT 50`);
  for (const { id, payment_ref: reference } of rows) {
    if (inFlight.has(id)) continue;
    const payment = await lookUp(reference);
    if (payment?.status !== 'pending') await settle(reference, payment?.status ?? 'declined');
  }
}

async function restock(run: Run, orderId: number) {
  const items = await run('SELECT product_id, sum(qty)::int AS qty FROM order_items WHERE order_id = $1 AND product_id IS NOT NULL GROUP BY 1 ORDER BY 1', [orderId]);
  for (const i of items) await run('UPDATE products SET stock = stock + $2 WHERE id = $1', [i.product_id, i.qty]);
}

export async function readOrder(id: number) {
  const [[order], items, returns] = await Promise.all([
    query(`SELECT ${ORDER_COLUMNS}, address FROM orders WHERE id = $1`, [id]),
    query(`SELECT id, product_id AS "productId", name, price_cents AS "priceCents", qty FROM order_items WHERE order_id = $1 ORDER BY id`, [id]),
    query(`SELECT r.id, r.status, r.reason, r.refund_cents AS "refundCents", r.created_at AS "createdAt",
      (SELECT jsonb_agg(jsonb_build_object('orderItemId', order_item_id, 'qty', qty) ORDER BY order_item_id) FROM return_items WHERE return_id = r.id) AS items
      FROM returns r WHERE order_id = $1 ORDER BY r.id`, [id]),
  ]);
  return order ? { ...order, items, returns } : null;
}

export async function changeStatus(id: number, status: OrderStatus) {
  const { order, reference } = await tx(async (c) => {
    const run = runner(c);
    const [current] = await run('SELECT status, payment_ref FROM orders WHERE id = $1 FOR UPDATE', [id]);
    if (!current) throw new HttpError(404, 'not_found', 'This order does not exist.');
    if (!canChange(current.status, status)) throw new HttpError(409, 'invalid_status', `An order that is ${current.status} can't become ${status}.`);
    if (status === 'cancelled') await restock(run, id);
    const [updated] = await run(`UPDATE orders SET status = $2::text, delivered_at = CASE WHEN $2 = 'delivered' THEN app_now() END,
      refunded_cents = CASE WHEN $2 = 'cancelled' THEN total_cents ELSE 0 END WHERE id = $1 RETURNING ${ORDER_COLUMNS}`, [id, status]);
    return { order: updated, reference: current.payment_ref as string | null };
  });
  if (status === 'cancelled') void refund(reference, order.totalCents, `cancel-${reference}`);
  publishStatus({ type: 'order.status', orderId: order.id, userId: order.userId, status });
  return order;
}
