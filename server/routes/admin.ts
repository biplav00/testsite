import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { query } from '../db.ts';
import { isOn } from '../flags.ts';
import { Currency, Empty, Err, guard, HttpError, Id, ORDER_COLUMNS, OrderSummary, Page, Paging, Product, requireAdmin, sleep, Status } from '../http.ts';
import { changeStatus } from '../services/orders.ts';
import { present, PRODUCT_COLUMNS } from './products.ts';

const ProductIn = Type.Object({
  sku: Type.String({ minLength: 1, maxLength: 40 }), name: Type.String({ minLength: 1, maxLength: 200 }), description: Type.String({ maxLength: 2000 }),
  category: Type.String({ minLength: 1, maxLength: 60 }), priceCents: Type.Integer({ minimum: 1, maximum: 10_000_000 }), stock: Type.Integer({ minimum: 0, maximum: 1_000_000 }),
});
const Report = Type.Object({
  id: Type.Integer(), status: Type.Enum(['queued', 'running', 'done', 'failed']),
  result: Type.Union([Type.Null(), Type.Object({
    orders: Type.Integer(), revenue: Type.Array(Type.Object({ currency: Currency, totalCents: Type.Integer() })),
    topProducts: Type.Array(Type.Object({ name: Type.String(), sold: Type.Integer() })),
  })]),
});

function imageType(data: Buffer) {
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// A leading =, +, - or @ would run as a formula when the file is opened in a spreadsheet.
const csvCell = (value: unknown) => `"${String(value ?? '').replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;

async function runReport(id: number) {
  try {
    await sleep(1000);
    await query(`UPDATE reports SET status = 'running' WHERE id = $1`, [id]);
    await sleep(2000);
    await query(`UPDATE reports SET status = 'done', result = jsonb_build_object(
        'orders', (SELECT count(*) FROM orders WHERE status <> 'cancelled'),
        'revenue', (SELECT coalesce(jsonb_agg(r), '[]') FROM (SELECT currency, sum(total_cents)::int AS "totalCents" FROM orders
          WHERE status <> 'cancelled' GROUP BY 1 ORDER BY 1 DESC) r),
        'topProducts', (SELECT coalesce(jsonb_agg(t), '[]') FROM (SELECT i.name, sum(i.qty)::int AS sold FROM order_items i JOIN orders o ON o.id = i.order_id
          WHERE o.status <> 'cancelled' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5) t)
      ) WHERE id = $1`, [id]);
  } catch (err) {
    console.error(`report ${id} failed`, err);
    await query(`UPDATE reports SET status = 'failed' WHERE id = $1`, [id]).catch(() => {});
  }
}

const admin: FastifyPluginAsyncTypebox = async (app) => {
  guard(app, requireAdmin);
  const tags = ['Admin'];
  const duplicateSku = (err: { code?: string }) => {
    throw err.code === '23505' ? new HttpError(409, 'sku_taken', 'Another product already uses this SKU.') : err;
  };

  app.post('/products', { schema: { tags, summary: 'Create a product', body: ProductIn, response: { 201: Product, '4xx': Err } } }, async (req, reply) => {
    const b = req.body;
    const rows = await query(`INSERT INTO products (sku, name, description, category, price_cents, stock) VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING ${PRODUCT_COLUMNS}`, [b.sku, b.name, b.description, b.category, b.priceCents, b.stock]).catch(duplicateSku);
    return reply.code(201).send((await present(rows))[0]);
  });

  app.put('/products/:id', { schema: { tags, summary: 'Replace a product', params: Id, body: ProductIn, response: { 200: Product, '4xx': Err } } }, async (req) => {
    const b = req.body;
    const rows = await query(`UPDATE products SET sku = $2, name = $3, description = $4, category = $5, price_cents = $6, stock = $7 WHERE id = $1
      RETURNING ${PRODUCT_COLUMNS}`, [req.params.id, b.sku, b.name, b.description, b.category, b.priceCents, b.stock]).catch(duplicateSku);
    if (!rows[0]) throw new HttpError(404, 'not_found', 'This product does not exist.');
    return (await present(rows))[0];
  });

  app.delete('/products/:id', { schema: { tags, summary: 'Delete a product', params: Id, response: { 204: Empty, '4xx': Err } } }, async (req, reply) => {
    const rows = await query('DELETE FROM products WHERE id = $1 RETURNING id', [req.params.id]);
    if (!rows.length) throw new HttpError(404, 'not_found', 'This product does not exist.');
    return reply.code(204).send(null);
  });

  app.post('/products/:id/image', { schema: {
    tags, summary: 'Upload a product image', description: 'Multipart form with one PNG, JPEG or WebP file of up to 2 MB.', consumes: ['multipart/form-data'],
    params: Id, response: { 204: Empty, '4xx': Err },
  } }, async (req, reply) => {
    const file = await req.file();
    if (!file) throw new HttpError(400, 'no_file', 'Choose an image to upload.');
    const data = await file.toBuffer();
    // Trust the bytes, not the file name or the type the browser claims.
    const mime = isOn('unsafe_upload') ? file.mimetype : imageType(data);
    if (!mime) throw new HttpError(415, 'not_an_image', 'Upload a PNG, JPEG or WebP image.');
    const rows = await query(`INSERT INTO product_images SELECT id, $2, $3 FROM products WHERE id = $1
      ON CONFLICT (product_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data RETURNING product_id`, [req.params.id, mime, data]);
    if (!rows.length) throw new HttpError(404, 'not_found', 'This product does not exist.');
    return reply.code(204).send(null);
  });

  app.get('/orders', { schema: {
    tags, summary: 'All orders, newest first', querystring: Type.Object({ status: Type.Optional(Status), ...Paging }),
    response: { 200: Page(OrderSummary), '4xx': Err },
  } }, async (req) => {
    const { status = null, page, pageSize } = req.query;
    const [items, [{ total }]] = await Promise.all([
      query(`SELECT ${ORDER_COLUMNS} FROM orders WHERE $1::text IS NULL OR status = $1 ORDER BY id DESC LIMIT $2 OFFSET $3`, [status, pageSize, (page - 1) * pageSize]),
      query('SELECT count(*)::int AS total FROM orders WHERE $1::text IS NULL OR status = $1', [status]),
    ]);
    return { items, total, page, pageSize };
  });

  app.patch('/orders/:id', { schema: {
    tags, summary: 'Change an order status', description: 'Allowed: paid to shipped or cancelled, and shipped to delivered. Cancelling returns the stock.',
    params: Id, body: Type.Object({ status: Status }), response: { 200: OrderSummary, '4xx': Err },
  } }, async (req) => changeStatus(req.params.id, req.body.status));

  app.get('/orders.csv', { schema: { tags, summary: 'Export all orders as CSV', response: { 200: { description: 'The file', content: { 'text/csv': { schema: Type.Unknown() } } }, '4xx': Err } } }, async (_req, reply) => {
    const rows = await query(`SELECT o.id, u.email, u.name, o.status, o.currency, o.total_cents, o.created_at FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id`);
    const lines = rows.map((r) => [r.id, r.email, r.name, r.status, r.currency, (r.total_cents / 100).toFixed(2), r.created_at].map(csvCell).join(','));
    return reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="orders.csv"')
      .send(['id,email,name,status,currency,total,created_at', ...lines].join('\r\n'));
  });

  app.post('/reports', { schema: {
    tags, summary: 'Start a sales report', description: 'Takes about 3 seconds. Poll GET /api/admin/reports/:id until it is done.', response: { 202: Report, '4xx': Err },
  } }, async (_req, reply) => {
    const [report] = await query('INSERT INTO reports DEFAULT VALUES RETURNING id, status, result');
    void runReport(report.id);
    return reply.code(202).send(report);
  });

  app.get('/reports/:id', { schema: { tags, summary: 'Report progress and result', params: Id, response: { 200: Report, '4xx': Err } } }, async (req) => {
    const [report] = await query('SELECT id, status, result FROM reports WHERE id = $1', [req.params.id]);
    if (!report) throw new HttpError(404, 'not_found', 'This report does not exist.');
    return report;
  });

  app.get('/webhooks', { schema: {
    tags, summary: 'Webhooks the built-in receiver accepted, newest first',
    response: { 200: Type.Array(Type.Object({ id: Type.Integer(), event: Type.String(), payload: Type.Unknown(), receivedAt: Type.String() })), '4xx': Err },
  } }, async () => query('SELECT id, event, payload, received_at AS "receivedAt" FROM webhook_deliveries ORDER BY id DESC LIMIT 50'));
};
export default admin;
