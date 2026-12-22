// The second version of the API: text ids, nested money, cursors instead of page numbers.
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { query } from '../db.ts';
import { HttpError } from '../errors.ts';
import { isOn } from '../flags.ts';
import { Currency, Err, guarded, requireUser, Status } from '../http.ts';
import { present, PRODUCT_COLUMNS } from './products.ts';

const Money = Type.Object({ amount: Type.String({ pattern: '^\\d+\\.\\d{2}$', examples: ['14.50'] }), currency: Currency });
const ProductV2 = Type.Object({
  id: Type.String({ pattern: '^prd_\\d+$' }), sku: Type.String(), name: Type.String(), category: Type.String(), price: Money,
  availability: Type.Enum(['in_stock', 'low_stock', 'sold_out']), rating: Type.Object({ average: Type.Number(), count: Type.Integer() }),
});
const OrderV2 = Type.Object({ id: Type.String({ pattern: '^ord_\\d+$' }), status: Status, total: Money, placedAt: Type.String({ format: 'date-time' }) });
const List = <T extends typeof ProductV2 | typeof OrderV2>(item: T) => Type.Object({ data: Type.Array(item), nextCursor: Type.Union([Type.String(), Type.Null()]) });
const Cursor = { limit: Type.Integer({ minimum: 1, maximum: 100, default: 20 }), cursor: Type.Optional(Type.String({ maxLength: 40, description: 'nextCursor of the previous answer' })) };

const money = (cents: number, currency: string) => ({ amount: (cents / 100).toFixed(2), currency });
const readCursor = (cursor?: string) => {
  if (!cursor) return null;
  const id = Number(Buffer.from(cursor, 'base64url').toString());
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new HttpError(400, 'invalid_cursor', 'This cursor is not valid.');
  return id;
};
/** Asks for one row more than needed to learn whether another page follows. */
const page = <T extends { id: number }, R>(rows: T[], limit: number, map: (row: T) => R) => ({
  data: rows.slice(0, limit).map(map), nextCursor: rows.length > limit ? Buffer.from(String(rows[limit - 1].id)).toString('base64url') : null,
});

function toProduct(p: any) {
  const product = {
    id: `prd_${p.id}`, sku: p.sku, name: p.name, category: p.category, price: money(p.priceCents, p.currency),
    availability: p.stock === 0 ? 'sold_out' : p.stock <= 10 ? 'low_stock' : 'in_stock', rating: { average: p.rating, count: p.reviewCount },
  } as const;
  if (!isOn('contract_break')) return product;
  const { sku, ...rest } = product;
  return { ...rest, price: { ...product.price, amount: Number(product.price.amount) } };
}

const v2: FastifyPluginAsyncTypebox = async (app) => {
  const tags = ['API v2'];
  // Sent as finished text under the flag, because the response schema would repair or refuse the broken shape.
  const send = (reply: any, body: object) => (isOn('contract_break') ? reply.type('application/json; charset=utf-8').send(JSON.stringify(body)) : body);

  app.get('/products', { schema: {
    tags, summary: 'List products', querystring: Type.Object({ category: Type.Optional(Type.String()), currency: Currency, ...Cursor }), response: { 200: List(ProductV2), '4xx': Err },
  } }, async (req, reply) => {
    const { category = null, currency, limit, cursor } = req.query;
    const rows = await query(`SELECT ${PRODUCT_COLUMNS} FROM products WHERE id > $1 AND ($2::text IS NULL OR category = $2) ORDER BY id LIMIT $3`, [readCursor(cursor) ?? 0, category, limit + 1]);
    return send(reply, page(await present(rows, currency), limit, toProduct));
  });

  app.get('/products/:id', { schema: {
    tags, summary: 'One product', params: Type.Object({ id: Type.String({ pattern: '^prd_\\d{1,9}$' }) }), querystring: Type.Object({ currency: Currency }), response: { 200: ProductV2, '4xx': Err },
  } }, async (req, reply) => {
    const rows = await query(`SELECT ${PRODUCT_COLUMNS} FROM products WHERE id = $1`, [Number(req.params.id.slice(4))]);
    if (!rows[0]) throw new HttpError(404, 'not_found', 'This product does not exist.');
    return send(reply, toProduct((await present(rows, req.query.currency))[0]));
  });

  app.get('/orders', { ...guarded(requireUser), schema: { tags, summary: 'Your orders, newest first', querystring: Type.Object(Cursor), response: { 200: List(OrderV2), '4xx': Err } } }, async (req) => {
    const { limit, cursor } = req.query;
    const rows = await query(`SELECT id, status, total_cents, currency, created_at FROM orders WHERE user_id = $1 AND id < $2 ORDER BY id DESC LIMIT $3`, [req.user!.id, readCursor(cursor) ?? 2147483647, limit + 1]);
    return page(rows, limit, (o) => ({ id: `ord_${o.id}`, status: o.status, total: money(o.total_cents, o.currency) as any, placedAt: o.created_at }));
  });
};
export default v2;
