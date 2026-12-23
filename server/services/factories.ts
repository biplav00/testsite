// Test data on demand, so each test can make its own users, products and orders instead of sharing the seed data.
import { randomBytes, randomUUID } from 'node:crypto';
import { nowMs } from '../clock.ts';
import { hashPassword, randomToken, signJwt } from '../crypto.ts';
import { query, tx } from '../db.ts';
import type { Role } from '../domain/permissions.ts';
import { convert, type Currency } from '../domain/pricing.ts';
import { toBase32 } from '../domain/totp.ts';
import { HttpError } from '../errors.ts';
import { USER_COLUMNS } from '../http.ts';
import { present, PRODUCT_COLUMNS } from '../routes/products.ts';
import { SEED_PASSWORD } from '../seed.ts';
import { readOrder, runner } from './orders.ts';

// Hashing on purpose takes time, and every made user has the same password.
let passwordHash: Promise<string> | null = null;
const id = () => randomUUID().slice(0, 13);

export async function createUser(input: { role?: Role; name?: string; confirmed?: boolean; twoFactor?: boolean }) {
  const { role = 'customer', name = 'Test User', confirmed = true, twoFactor = false } = input;
  const email = `user-${id()}@lab.test`;
  const totpSecret = twoFactor ? toBase32(randomBytes(10)) : null;
  passwordHash ??= hashPassword(SEED_PASSWORD);
  const [user] = await query(`INSERT INTO users (email, name, role, password_hash, confirmed, totp_secret, totp_enabled) VALUES ($1, $2, $3, $4, $5, $6, $7)
    RETURNING ${USER_COLUMNS}`, [email, name, role, await passwordHash, confirmed, totpSecret, twoFactor]);
  const [session, csrfToken] = [randomToken(), randomToken()];
  await query(`INSERT INTO sessions VALUES ($1, $2, $3, app_now() + interval '7 days')`, [session, user.id, csrfToken]);
  return {
    user, email, password: SEED_PASSWORD, totpSecret,
    token: signJwt({ sub: user.id, v: 0, exp: Math.floor(nowMs() / 1000) + 3600 }),
    cookie: { name: 'sid', value: session }, csrfToken,
  };
}

export async function createProduct(input: { name?: string; category?: string; priceCents?: number; stock?: number; description?: string }) {
  const { name = 'Test product', category = 'Hand tools', priceCents = 1000, stock = 10, description = 'Made by a test.' } = input;
  const rows = await query(`INSERT INTO products (sku, name, description, category, price_cents, stock) VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${PRODUCT_COLUMNS}`,
    [`LAB-${id()}`, name, description, category, priceCents, stock]);
  return (await present(rows))[0];
}

/** Writes the order directly: no payment, and stock stays as it is. */
export async function createOrder(input: { userId: number; items: { productId: number; qty: number }[]; status?: string; currency?: Currency; deliveredDaysAgo?: number }) {
  const { userId, items, status = 'paid', currency = 'USD', deliveredDaysAgo = 0 } = input;
  const orderId = await tx(async (c) => {
    const run = runner(c);
    const [user] = await run('SELECT 1 FROM users WHERE id = $1', [userId]);
    if (!user) throw new HttpError(404, 'not_found', `User ${userId} does not exist.`);
    const products = await run('SELECT id, name, price_cents FROM products WHERE id = ANY($1)', [items.map((i) => i.productId)]);
    const lines = items.map((i) => {
      const p = products.find((x) => x.id === i.productId);
      if (!p) throw new HttpError(404, 'not_found', `Product ${i.productId} does not exist.`);
      return { ...i, name: p.name, priceCents: convert(p.price_cents, currency) };
    });
    const total = lines.reduce((n, l) => n + l.priceCents * l.qty, 0);
    const [order] = await run(`INSERT INTO orders (user_id, status, currency, subtotal_cents, discount_cents, delivery_cents, total_cents, address, delivered_at)
      VALUES ($1, $2, $3, $4, 0, 0, $4, $5, CASE WHEN $2 = 'delivered' THEN app_now() - $6 * interval '1 day' END) RETURNING id`,
      [userId, status, currency, total, JSON.stringify({ name: 'Test User', line1: '1 Test Street', city: 'Testford', postcode: 'TE1 1ST', region: 'mainland' }), deliveredDaysAgo]);
    for (const l of lines) await run('INSERT INTO order_items (order_id, product_id, name, price_cents, qty) VALUES ($1, $2, $3, $4, $5)', [order.id, l.productId, l.name, l.priceCents, l.qty]);
    return order.id as number;
  });
  return (await readOrder(orderId))!;
}

/** Named situations for consumer-driven contract tests such as Pact. Each returns the values the contract needs. */
export const PROVIDER_STATES: Record<string, (params: Record<string, unknown>) => Promise<Record<string, unknown>>> = {
  'a product exists': async (p) => ({ productId: (await createProduct({ name: String(p.name ?? 'Contract hammer'), stock: 10 })).id }),
  'a product is sold out': async () => ({ productId: (await createProduct({ name: 'Sold out saw', stock: 0 })).id }),
  'no products match': async () => ({ query: `no-match-${id()}` }),
  'a customer exists': async () => {
    const { user, token, email } = await createUser({});
    return { userId: user.id, email, token };
  },
  'a customer has an order': async () => {
    const { user, token } = await createUser({});
    const product = await createProduct({});
    const order = await createOrder({ userId: user.id, items: [{ productId: product.id, qty: 2 }] });
    return { userId: user.id, token, orderId: order.id, productId: product.id };
  },
};
