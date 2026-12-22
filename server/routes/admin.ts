import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { query, queryPage } from '../db.ts';
import { isOn } from '../flags.ts';
import { HttpError } from '../errors.ts';
import { parseCsv, readProducts } from '../domain/csv.ts';
import { permissionFor } from '../domain/order-status.ts';
import { sendChat, readChat } from '../services/chat.ts';
import { decideReturn, RETURN_COLUMNS } from '../services/returns.ts';
import { Return } from './orders.ts';
import { Message } from './support.ts';
import { allow, Currency, Empty, Err, Id, ORDER_COLUMNS, OrderSummary, Page, Paging, Product, requirePermission, ReturnStatus, Role, sleep, Status, USER_COLUMNS, UserOut } from '../http.ts';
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
        'orders', (SELECT count(*) FROM orders WHERE status IN ('paid', 'shipped', 'delivered')),
        'revenue', (SELECT coalesce(jsonb_agg(r), '[]') FROM (SELECT currency, sum(total_cents)::int AS "totalCents" FROM orders
          WHERE status IN ('paid', 'shipped', 'delivered') GROUP BY 1 ORDER BY 1 DESC) r),
        'topProducts', (SELECT coalesce(jsonb_agg(t), '[]') FROM (SELECT i.name, sum(i.qty)::int AS sold FROM order_items i JOIN orders o ON o.id = i.order_id
          WHERE o.status IN ('paid', 'shipped', 'delivered') GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5) t)
      ) WHERE id = $1`, [id]);
  } catch (err) {
    console.error(`report ${id} failed`, err);
    await query(`UPDATE reports SET status = 'failed' WHERE id = $1`, [id]).catch(() => {});
  }
}

const admin: FastifyPluginAsyncTypebox = async (app) => {
  const tags = ['Admin'];
  const duplicateSku = (err: { code?: string }) => {
    throw err.code === '23505' ? new HttpError(409, 'sku_taken', 'Another product already uses this SKU.') : err;
  };

  app.post('/products', { ...allow('products:write'), schema: { tags, summary: 'Create a product', body: ProductIn, response: { 201: Product, '4xx': Err } } }, async (req, reply) => {
    const b = req.body;
    const rows = await query(`INSERT INTO products (sku, name, description, category, price_cents, stock) VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING ${PRODUCT_COLUMNS}`, [b.sku, b.name, b.description, b.category, b.priceCents, b.stock]).catch(duplicateSku);
    return reply.code(201).send((await present(rows))[0]);
  });

  app.put('/products/:id', { ...allow('products:write'), schema: { tags, summary: 'Replace a product', params: Id, body: ProductIn, response: { 200: Product, '4xx': Err } } }, async (req) => {
    const b = req.body;
    const rows = await query(`UPDATE products SET sku = $2, name = $3, description = $4, category = $5, price_cents = $6, stock = $7 WHERE id = $1
      RETURNING ${PRODUCT_COLUMNS}`, [req.params.id, b.sku, b.name, b.description, b.category, b.priceCents, b.stock]).catch(duplicateSku);
    if (!rows[0]) throw new HttpError(404, 'not_found', 'This product does not exist.');
    return (await present(rows))[0];
  });

  app.delete('/products/:id', { ...allow('products:write'), schema: { tags, summary: 'Delete a product', params: Id, response: { 204: Empty, '4xx': Err } } }, async (req, reply) => {
    const rows = await query('DELETE FROM products WHERE id = $1 RETURNING id', [req.params.id]);
    if (!rows.length) throw new HttpError(404, 'not_found', 'This product does not exist.');
    return reply.code(204).send(null);
  });

  app.post('/products/:id/image', { ...allow('products:write'), schema: {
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

  app.get('/orders', { ...allow('orders:read'), schema: {
    tags, summary: 'All orders, newest first', querystring: Type.Object({ status: Type.Optional(Status), ...Paging }),
    response: { 200: Page(OrderSummary), '4xx': Err },
  } }, async (req) => {
    return queryPage(ORDER_COLUMNS, 'orders WHERE $1::text IS NULL OR status = $1', 'id DESC', [req.query.status ?? null], req.query);
  });

  app.patch('/orders/:id', { ...allow('orders:read'), schema: {
    tags, summary: 'Change an order status', description: 'Allowed: paid to shipped or cancelled, and shipped to delivered. Cancelling returns the stock.',
    params: Id, body: Type.Object({ status: Status }), response: { 200: OrderSummary, '4xx': Err },
  } }, async (req) => {
    requirePermission(req.user!, permissionFor(req.body.status));
    return changeStatus(req.params.id, req.body.status);
  });

  app.get('/orders.csv', { ...allow('orders:read'), schema: { tags, summary: 'Export all orders as CSV', response: { 200: { description: 'The file', content: { 'text/csv': { schema: Type.Unknown() } } }, '4xx': Err } } }, async (_req, reply) => {
    const rows = await query(`SELECT o.id, u.email, u.name, o.status, o.currency, o.total_cents, o.created_at FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id`);
    const lines = rows.map((r) => [r.id, r.email, r.name, r.status, r.currency, (r.total_cents / 100).toFixed(2), r.created_at].map(csvCell).join(','));
    return reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="orders.csv"')
      .send(['id,email,name,status,currency,total,created_at', ...lines].join('\r\n'));
  });

  app.post('/reports', { ...allow('reports:read'), schema: {
    tags, summary: 'Start a sales report', description: 'Takes about 3 seconds. Poll GET /api/admin/reports/:id until it is done.', response: { 202: Report, '4xx': Err },
  } }, async (_req, reply) => {
    const [report] = await query('INSERT INTO reports DEFAULT VALUES RETURNING id, status, result');
    void runReport(report.id);
    return reply.code(202).send(report);
  });

  app.get('/reports/:id', { ...allow('reports:read'), schema: { tags, summary: 'Report progress and result', params: Id, response: { 200: Report, '4xx': Err } } }, async (req) => {
    const [report] = await query('SELECT id, status, result FROM reports WHERE id = $1', [req.params.id]);
    if (!report) throw new HttpError(404, 'not_found', 'This report does not exist.');
    return report;
  });

  app.get('/webhooks', { ...allow('reports:read'), schema: {
    tags, summary: 'Webhooks the built-in receiver accepted, newest first',
    response: { 200: Type.Array(Type.Object({ id: Type.Integer(), event: Type.String(), payload: Type.Unknown(), receivedAt: Type.String() })), '4xx': Err },
  } }, async () => query('SELECT id, event, payload, received_at AS "receivedAt" FROM webhook_deliveries ORDER BY id DESC LIMIT 50'));

  app.post('/products/import', { ...allow('products:write'), schema: {
    tags, summary: 'Create or update products from a CSV file',
    description: 'Multipart form with one CSV file of up to 2 MB and 5000 rows. Columns: sku, name, description, category, price, stock. A known sku is updated. Bad rows are listed and skipped.',
    consumes: ['multipart/form-data'], querystring: Type.Object({ dryRun: Type.Boolean({ default: false, description: 'Only check the file' }) }),
    response: { 200: Type.Object({ created: Type.Integer(), updated: Type.Integer(), errors: Type.Array(Type.Object({ line: Type.Integer(), message: Type.String() })) }), '4xx': Err },
  } }, async (req) => {
    const file = await req.file();
    if (!file) throw new HttpError(400, 'no_file', 'Choose a CSV file to upload.');
    const rows = parseCsv((await file.toBuffer()).toString('utf8'));
    if (rows.length > 5001) throw new HttpError(400, 'too_many_rows', 'A file can have at most 5000 products.');
    const { products, errors } = readProducts(rows);
    const known = await query('SELECT sku FROM products WHERE sku = ANY($1)', [products.map((p) => p.sku)]);
    if (!req.query.dryRun) {
      await query(`INSERT INTO products (sku, name, description, category, price_cents, stock)
        SELECT * FROM jsonb_to_recordset($1) r (sku text, name text, description text, category text, price_cents int, stock int)
        ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, category = EXCLUDED.category,
          price_cents = EXCLUDED.price_cents, stock = EXCLUDED.stock`, [JSON.stringify(products)]);
    }
    return { created: products.length - known.length, updated: known.length, errors };
  });

  app.get('/returns', { ...allow('returns:decide'), schema: {
    tags, summary: 'All returns, newest first', querystring: Type.Object({ status: Type.Optional(ReturnStatus), ...Paging }), response: { 200: Page(Return), '4xx': Err },
  } }, async (req) => queryPage(RETURN_COLUMNS, 'returns r JOIN orders o ON o.id = r.order_id WHERE $1::text IS NULL OR r.status = $1', 'r.id DESC', [req.query.status ?? null], req.query));

  app.patch('/returns/:id', { ...allow('returns:decide'), schema: {
    tags, summary: 'Approve or reject a return', description: 'Approving pays the customer back and returns the stock.',
    params: Id, body: Type.Object({ status: Type.Enum(['approved', 'rejected']) }), response: { 200: Return, '4xx': Err },
  } }, async (req) => decideReturn(req.params.id, req.body.status === 'approved'));

  app.get('/users', { ...allow('users:manage'), schema: {
    tags, summary: 'All users', querystring: Type.Object({ q: Type.Optional(Type.String({ maxLength: 100 })), ...Paging }), response: { 200: Page(UserOut), '4xx': Err },
  } }, async (req) => queryPage(USER_COLUMNS, `users WHERE strpos(lower(email || ' ' || name), lower($1)) > 0`, 'id', [req.query.q ?? ''], req.query));

  app.patch('/users/:id', { ...allow('users:manage'), schema: {
    tags, summary: 'Change a role', params: Id, body: Type.Object({ role: Role }), response: { 200: UserOut, '4xx': Err },
  } }, async (req) => {
    if (req.params.id === req.user!.id) throw new HttpError(409, 'own_role', "You can't change your own role.");
    const [user] = await query(`UPDATE users SET role = $2 WHERE id = $1 RETURNING ${USER_COLUMNS}`, [req.params.id, req.body.role]);
    if (!user) throw new HttpError(404, 'not_found', 'This user does not exist.');
    return user;
  });

  app.get('/chats', { ...allow('chat:answer'), schema: {
    tags, summary: 'Customer chats, latest message first',
    response: { 200: Type.Array(Type.Object({ customerId: Type.Integer(), name: Type.String(), lastMessage: Type.String(), waiting: Type.Boolean({ description: 'The customer wrote last' }) })), '4xx': Err },
  } }, async () => query(`SELECT * FROM (SELECT DISTINCT ON (m.customer_id) m.customer_id AS "customerId", u.name, m.body AS "lastMessage", m.sender_id = m.customer_id AS waiting, m.id
    FROM chat_messages m JOIN users u ON u.id = m.customer_id ORDER BY m.customer_id, m.id DESC) t ORDER BY id DESC LIMIT 200`));

  app.get('/chats/:id/messages', { ...allow('chat:answer'), schema: {
    tags, summary: "One customer's chat", params: Id, response: { 200: Type.Array(Message), '4xx': Err },
  } }, async (req) => readChat(req.params.id));

  app.post('/chats/:id/messages', { ...allow('chat:answer'), schema: {
    tags, summary: 'Answer a customer', params: Id, body: Type.Object({ body: Type.String({ minLength: 1, maxLength: 1000 }) }), response: { 201: Message, '4xx': Err },
  } }, async (req, reply) => {
    if (!(await query('SELECT 1 FROM users WHERE id = $1', [req.params.id])).length) throw new HttpError(404, 'not_found', 'This user does not exist.');
    return reply.code(201).send(await sendChat(req.params.id, req.user!, req.body.body));
  });
};
export default admin;
