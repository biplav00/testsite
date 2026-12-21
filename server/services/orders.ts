// Everything that reads or changes carts and orders. Routes only translate HTTP to these calls.
import type { PoolClient } from 'pg';
import { query, tx } from '../db.ts';
import { canChange, type OrderStatus } from '../domain/order-status.ts';
import { convert, priceCart, type Currency, type Discount, type Region } from '../domain/pricing.ts';
import { HttpError } from '../errors.ts';
import { publishStatus } from '../events.ts';
import { isOn } from '../flags.ts';
import { ORDER_COLUMNS, sleep } from '../http.ts';

export type Line = { productId: number; name: string; priceCents: number; qty: number; stock: number };
export type Pricing = { currency: Currency; region: Region; discountCode?: string };
type Address = { name: string; line1: string; city: string; postcode: string; region: Region };
type Run = (sql: string, params: unknown[]) => Promise<any[]>;
const runner = (c: PoolClient): Run => async (sql, params) => (await c.query(sql, params)).rows;

export async function readCart(userId: number, { currency, region, discountCode }: Pricing, run: Run = query) {
  const rows = await run(`SELECT p.id AS "productId", p.name, p.price_cents AS "usdCents", c.qty, p.stock
    FROM cart_items c JOIN products p ON p.id = c.product_id WHERE c.user_id = $1 ORDER BY p.id`, [userId]);
  const items: Line[] = rows.map(({ usdCents, ...line }) => ({ ...line, priceCents: convert(usdCents, currency) }));
  let discount: Discount | undefined;
  if (discountCode) {
    [discount] = await run(`SELECT code, percent, min_spend_cents AS "minSpendCents", max_discount_cents AS "maxDiscountCents"
      FROM discounts WHERE code = $1 AND active`, [discountCode.toUpperCase()]);
    if (!discount) throw new HttpError(400, 'invalid_discount', 'This discount code is not valid.');
  }
  return { items, currency, ...priceCart(items, { currency, region, discount, roundPerUnit: isOn('discount_rounding') }) };
}

export async function setCartItem(userId: number, productId: number, qty: number) {
  const [product] = await query('SELECT stock FROM products WHERE id = $1', [productId]);
  if (!product) throw new HttpError(404, 'not_found', 'This product does not exist.');
  if (product.stock < qty) throw new HttpError(409, 'out_of_stock', product.stock ? `Only ${product.stock} left in stock.` : 'This product is out of stock.');
  await query(`INSERT INTO cart_items VALUES ($1, $2, $3) ON CONFLICT (user_id, product_id) DO UPDATE SET qty = EXCLUDED.qty`, [userId, productId, qty]);
}

async function takeStock(run: Run, item: Line) {
  if (isOn('oversell')) {
    const [{ stock }] = await run('SELECT stock FROM products WHERE id = $1', [item.productId]);
    await sleep(50);
    if (stock < item.qty) return false;
    await run('UPDATE products SET stock = $2 WHERE id = $1', [item.productId, stock - item.qty]);
    return true;
  }
  // Checks and takes the stock in one step. Lines are sorted by product, so checkouts can't deadlock.
  return (await run('UPDATE products SET stock = stock - $2 WHERE id = $1 AND stock >= $2 RETURNING id', [item.productId, item.qty])).length > 0;
}

export async function placeOrder(userId: number, input: { address: Address; cardNumber: string; currency: Currency; discountCode?: string; idempotencyKey?: string }) {
  const { address, cardNumber, currency, discountCode } = input;
  const pricing = { currency, region: address.region, discountCode };
  const duplicates = isOn('duplicate_order');
  const key = duplicates ? null : input.idempotencyKey ?? null;

  // With the flag on, two clicks both read the full cart here before either order empties it.
  const earlyCart = duplicates ? await readCart(userId, pricing) : null;
  if (duplicates) await sleep(500);

  const { id, created } = await tx(async (c) => {
    const run = runner(c);
    // One checkout at a time per user.
    await run('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if (key) {
      const [existing] = await run('SELECT id FROM orders WHERE user_id = $1 AND idempotency_key = $2', [userId, key]);
      if (existing) return { id: existing.id as number, created: false };
    }
    const cart = earlyCart ?? await readCart(userId, pricing, run);
    if (!cart.items.length) throw new HttpError(409, 'empty_cart', 'Your cart is empty.');
    if (cardNumber === '4000000000000002') throw new HttpError(402, 'card_declined', 'Your card was declined.');
    for (const item of cart.items) {
      if (!await takeStock(run, item)) throw new HttpError(409, 'out_of_stock', `There is not enough stock of ${item.name}.`);
    }
    const [order] = await run(`INSERT INTO orders (user_id, currency, subtotal_cents, discount_cents, delivery_cents, total_cents, discount_code, address, idempotency_key)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [userId, currency, cart.subtotalCents, cart.discountCents, cart.deliveryCents, cart.totalCents, discountCode?.toUpperCase() || null, JSON.stringify(address), key]);
    for (const i of cart.items) {
      await run('INSERT INTO order_items (order_id, product_id, name, price_cents, qty) VALUES ($1, $2, $3, $4, $5)', [order.id, i.productId, i.name, i.priceCents, i.qty]);
    }
    await run('DELETE FROM cart_items WHERE user_id = $1', [userId]);
    return { id: order.id as number, created: true };
  });
  return { order: (await readOrder(id))!, created };
}

export async function readOrder(id: number) {
  const [[order], items] = await Promise.all([
    query(`SELECT ${ORDER_COLUMNS}, address FROM orders WHERE id = $1`, [id]),
    query(`SELECT product_id AS "productId", name, price_cents AS "priceCents", qty FROM order_items WHERE order_id = $1 ORDER BY id`, [id]),
  ]);
  return order ? { ...order, items } : null;
}

export async function changeStatus(id: number, status: OrderStatus) {
  const order = await tx(async (c) => {
    const run = runner(c);
    const [current] = await run('SELECT status FROM orders WHERE id = $1 FOR UPDATE', [id]);
    if (!current) throw new HttpError(404, 'not_found', 'This order does not exist.');
    if (!canChange(current.status, status)) throw new HttpError(409, 'invalid_status', `An order that is ${current.status} can't become ${status}.`);
    if (status === 'cancelled') {
      // Same lock order as checkout.
      const items = await run('SELECT product_id, qty FROM order_items WHERE order_id = $1 AND product_id IS NOT NULL ORDER BY product_id', [id]);
      for (const i of items) await run('UPDATE products SET stock = stock + $2 WHERE id = $1', [i.product_id, i.qty]);
    }
    return (await run(`UPDATE orders SET status = $2 WHERE id = $1 RETURNING ${ORDER_COLUMNS}`, [id, status]))[0];
  });
  publishStatus({ type: 'order.status', orderId: order.id, userId: order.userId, status });
  return order;
}
