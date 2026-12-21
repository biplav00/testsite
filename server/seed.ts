import { hashPassword } from './crypto.ts';
import { query, tx } from './db.ts';

/** Authenticator secret of secure@shop.test. */
const SEED_TOTP_SECRET = 'JBSWY3DPEHPK3PXP';
export const SEED_PASSWORD = 'Password123!';

const CATALOGUE: Record<string, { items: string[]; variants: string[]; base: number }> = {
  'Hand tools': { items: ['Claw hammer', 'Tenon saw', 'Block plane', 'Bevel chisel', 'Combination square', 'Ratchet driver', 'Joiner mallet', 'Bar clamp'], variants: ['ash handle', 'beech handle', 'forged steel', 'compact', 'long reach'], base: 1450 },
  Fixings: { items: ['Wood screws', 'Masonry anchors', 'Coach bolts', 'Panel pins', 'Hex nuts', 'Cable clips', 'Angle brackets', 'Picture hooks'], variants: ['zinc plated', 'brass', 'stainless', 'black oxide', 'galvanised'], base: 320 },
  Paint: { items: ['Matt emulsion', 'Satin varnish', 'Exterior gloss', 'Wood primer', 'Floor paint', 'Chalk paint', 'Metal primer', 'Shed stain'], variants: ['chalk white', 'slate grey', 'moss green', 'oxide red', 'clear'], base: 1875 },
  Garden: { items: ['Hand trowel', 'Bypass secateurs', 'Watering can', 'Border fork', 'Seed tray', 'Garden twine', 'Leaf rake', 'Potting bench'], variants: ['copper', 'galvanised', 'recycled', 'heavy duty', 'child size'], base: 1120 },
  Storage: { items: ['Tool chest', 'Parts organiser', 'Wall rail', 'Stacking crate', 'Saw rack', 'Rolling cabinet', 'Tool roll', 'Shelf unit'], variants: ['pine', 'powder coated', 'canvas', 'clear front', 'lockable'], base: 2640 },
};
export const CATEGORIES = Object.keys(CATALOGUE);
const SIZES = ['small', 'medium', 'large', 'extra large', 'trade pack'];

function products() {
  const out: { sku: string; name: string; description: string; category: string; price_cents: number; stock: number; created_at: string }[] = [
    { sku: 'LIM-0001', name: 'Limited edition brass plane', description: 'A numbered brass smoothing plane. Only ten were made.', category: 'Hand tools', price_cents: 18999, stock: 10, created_at: '2026-01-01T09:00:00Z' },
    { sku: 'OUT-0002', name: 'Discontinued spokeshave', description: 'No longer made, and out of stock.', category: 'Hand tools', price_cents: 4250, stock: 0, created_at: '2026-01-01T09:01:00Z' },
  ];
  // Alternating categories puts a mix on the first page.
  for (const [s, size] of SIZES.entries()) {
    for (let v = 0; v < 5; v++) {
      for (let i = 0; i < 8; i++) {
        for (const [category, { items, variants, base }] of Object.entries(CATALOGUE)) {
          const n = out.length + 1;
          out.push({
            sku: `${category.slice(0, 3).toUpperCase()}-${String(n).padStart(4, '0')}`,
            name: `${items[i]}, ${variants[v]}, ${size}`,
            description: `${items[i]} in ${variants[v]}, ${size}. Suited to everyday work at home or in a small workshop.`,
            category,
            price_cents: base + i * 215 + v * 130 + s * 499,
            stock: 1000 + ((n * 37) % 500),
            created_at: new Date(Date.UTC(2026, 0, 1, 9, n)).toISOString(),
          });
        }
      }
    }
  }
  return out;
}

/** Replaces all data with the same fixed set every time. */
export async function reset() {
  const hash = await hashPassword(SEED_PASSWORD);
  await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(1)');
    await c.query(`TRUNCATE users, email_tokens, sessions, products, product_images, reviews, cart_items, discounts,
      orders, order_items, returns, return_items, chat_messages, stock_holds, reports, webhook_deliveries RESTART IDENTITY CASCADE`);
    await c.query(`INSERT INTO users (email, name, role, password_hash, confirmed, created_at)
      SELECT email, name, role, $1, true, '2026-01-01T08:00:00Z' FROM (
        SELECT * FROM (VALUES (1, 'admin@shop.test', 'Avery Admin', 'admin'), (2, 'alice@shop.test', 'Alice Archer', 'customer'),
          (3, 'bob@shop.test', 'Bob Baker', 'customer')) v (n, email, name, role)
        UNION ALL SELECT i + 3, 'user' || i || '@shop.test', 'Load User ' || i, 'customer' FROM generate_series(1, 50) i
      ) u ORDER BY n`, [hash]);
    await c.query(`INSERT INTO users (email, name, password_hash, confirmed, totp_secret, totp_enabled, created_at)
      VALUES ('secure@shop.test', 'Sam Secure', $1, true, $2, true, '2026-01-01T08:00:00Z')`, [hash, SEED_TOTP_SECRET]);
    await c.query(`INSERT INTO users (email, name, role, password_hash, confirmed, created_at) VALUES
      ('support@shop.test', 'Sasha Support', 'support', $1, true, '2026-01-01T08:00:00Z'),
      ('warehouse@shop.test', 'Wren Warehouse', 'warehouse', $1, true, '2026-01-01T08:00:00Z')`, [hash]);
    await c.query(`INSERT INTO products (sku, name, description, category, price_cents, stock, created_at)
      SELECT r.sku, r.name, r.description, r.category, r.price_cents, r.stock, r.created_at
      FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY e (j, n),
        jsonb_to_record(e.j) r (sku text, name text, description text, category text, price_cents int, stock int, created_at timestamptz)
      ORDER BY e.n`, [JSON.stringify(products())]);
    await c.query(`INSERT INTO discounts (code, kind, value, category, min_spend_cents, max_discount_cents, combinable, first_order_only, valid_from, valid_until) VALUES
      ('SAVE10', 'percent', 10, NULL, 0, NULL, false, false, NULL, NULL),
      ('SAVE15', 'percent', 15, NULL, 5000, 3000, false, false, NULL, NULL),
      ('WELCOME', 'percent', 10, NULL, 0, NULL, false, true, NULL, NULL),
      ('GARDEN20', 'percent', 20, 'Garden', 0, NULL, true, false, NULL, NULL),
      ('TAKE5', 'fixed', 500, NULL, 3000, NULL, true, false, NULL, NULL),
      ('FREESHIP', 'delivery', 0, NULL, 0, NULL, true, false, NULL, NULL),
      ('EXPIRED', 'percent', 50, NULL, 0, NULL, false, false, NULL, '2026-02-01T00:00:00Z'),
      ('SUMMER30', 'percent', 30, NULL, 0, NULL, false, false, '2030-06-01T00:00:00Z', '2030-09-01T00:00:00Z')`);
    // Enough rows that a missing index is clearly slower.
    await c.query(`INSERT INTO reviews (product_id, user_id, rating, body, created_at)
      SELECT 1 + (i::bigint * 7919) % 1002, 2 + i % 52, 1 + (ARRAY[4, 3, 4, 2, 4, 3, 1, 4, 3, 0])[1 + (i / 7) % 10],
        (ARRAY['Does the job and feels solid.', 'Good value. Arrived quickly.', 'Better than the one it replaced.',
          'Smaller than I expected, but fine.', 'Would buy again.', 'The finish could be neater.', 'Exactly as described.'])[1 + i % 7],
        timestamptz '2026-01-02T00:00:00Z' + i * interval '2 minutes'
      FROM generate_series(1, 100000) i`);
    // Orders 1-3 belong to Alice, 4-5 to Bob, the rest to the load users.
    await c.query(`WITH src AS (
        SELECT i, CASE WHEN i <= 3 THEN 2 WHEN i <= 5 THEN 3 ELSE 4 + i % 50 END AS user_id, 1 + i % 3 AS qty,
          (ARRAY['paid', 'shipped', 'delivered'])[1 + i % 3] AS status, p.id AS product_id, p.name, p.price_cents
        FROM generate_series(1, 205) i JOIN products p ON p.id = 3 + (i * 37) % 1000
      ), o AS (
        INSERT INTO orders (user_id, status, subtotal_cents, discount_cents, delivery_cents, total_cents, address, created_at, delivered_at)
        SELECT user_id, status, qty * price_cents, 0, 0, qty * price_cents,
          '{"name": "Sample Customer", "line1": "1 Test Street", "city": "Sampleton", "postcode": "TE5 7ST", "region": "mainland"}',
          timestamptz '2026-06-01T10:00:00Z' + i * interval '1 hour',
          CASE WHEN status = 'delivered' THEN timestamptz '2026-06-04T10:00:00Z' + i * interval '1 hour' END
        FROM src ORDER BY i
      ) INSERT INTO order_items (order_id, product_id, name, price_cents, qty) SELECT i, product_id, name, price_cents, qty FROM src ORDER BY i`);
  });
  await query('ANALYZE');
}
