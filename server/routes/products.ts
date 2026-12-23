import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { labQuery, query, queryPage } from '../db.ts';
import { isOn, leak } from '../flags.ts';
import { readSlots } from '../services/orders.ts';
import { convert, RATE_PERCENT, type Currency as CurrencyCode } from '../domain/pricing.ts';
import { HttpError } from '../errors.ts';
import { Currency, Err, guarded, Id, Page, Paging, Product, requireUser, Review, sleep } from '../http.ts';

export const PRODUCT_COLUMNS = `id, sku, name, description, category, price_cents AS "priceCents", stock, created_at AS "createdAt"`;
/** The last characters searched for. Text that almost matches backtracks for 1 to 7 seconds on the app's one CPU. */
const REDOS_LENGTH = 28;
const SORTS = { featured: 'id', name: 'name, id', price_asc: 'price_cents, id', price_desc: 'price_cents DESC, id', newest: 'created_at DESC, id' };
const RATINGS = `SELECT product_id AS id, avg(rating)::float AS rating, count(*)::int AS "reviewCount" FROM reviews`;

/** Finishes product rows: converts the dollar price and adds ratings. */
export async function present(rows: any[], currency: CurrencyCode = 'USD') {
  const ids = rows.map((r) => r.id);
  const ratings: any[] = [];
  if (isOn('n_plus_one')) {
    for (const id of ids) ratings.push(...await query(`${RATINGS} WHERE product_id = $1 GROUP BY 1`, [id]));
  } else {
    ratings.push(...await query(`${RATINGS} WHERE product_id = ANY($1) GROUP BY 1`, [ids]));
  }
  const byId = new Map(ratings.map((r) => [r.id, r]));
  return rows.map((r) => ({ ...r, currency, priceCents: convert(r.priceCents, currency), rating: Math.round((byId.get(r.id)?.rating ?? 0) * 10) / 10, reviewCount: byId.get(r.id)?.reviewCount ?? 0 }));
}

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const COLOURS: Record<string, string> = { 'Hand tools': '#c9d3d8', Fixings: '#d8d2c4', Paint: '#d9c7c0', Garden: '#c8d6c2', Storage: '#d3cbdb' };
const SHAPES: Record<string, string> = {
  'Hand tools': '<path d="M60 70h90v28h-32v92H96V98H60z"/>',
  Fixings: '<path d="M96 50h48v18h-14v100l-10 24-10-24V68H96z"/><path d="M106 90l28 10M106 112l28 10M106 134l28 10" stroke="#fff" stroke-width="5"/>',
  Paint: '<path d="M65 90h110l-8 100H73z"/><path d="M70 90a50 42 0 0 1 100 0" fill="none" stroke="#2f3b40" stroke-width="7"/>',
  Garden: '<path d="M112 48h16v72h-16z"/><path d="M92 118h56v36l-28 40-28-40z"/>',
  Storage: '<path d="M55 75h130v110H55z"/><path d="M55 110h130M55 147h130" stroke="#fff" stroke-width="6"/>',
};

const products: FastifyPluginAsyncTypebox = async (app) => {
  const tags = ['Products'];

  app.get('/products', { schema: {
    tags, summary: 'Search, filter and sort products',
    querystring: Type.Object({
      q: Type.Optional(Type.String({ maxLength: 500 })), category: Type.Optional(Type.String()),
      minPriceCents: Type.Optional(Type.Integer({ minimum: 0, maximum: 2147483647 })), maxPriceCents: Type.Optional(Type.Integer({ minimum: 0, maximum: 2147483647 })),
      inStock: Type.Optional(Type.Boolean()),
      sort: Type.Enum(['featured', 'name', 'price_asc', 'price_desc', 'newest'], { default: 'featured' }), currency: Currency, ...Paging,
    }),
    response: { 200: Page(Product), '4xx': Err },
  } }, async (req) => {
    const { q } = req.query;
    // The defect's own input check. Nested repeats backtrack for a long time on text that almost matches.
    if (q && isOn('redos') && !/^(\w+\s?)*$/.test(q.slice(-REDOS_LENGTH))) throw new HttpError(400, 'invalid_search', 'Search with letters, numbers and spaces only.');
    const { category, minPriceCents, maxPriceCents, inStock, sort, currency, page, pageSize } = req.query;
    const params: unknown[] = [];
    // Compared in the currency the shopper sees. Must round like convert().
    const shownPrice = `round(price_cents * ${RATE_PERCENT[currency]} / 100.0)`;
    const where = ['true'];
    const add = (sql: string, value: unknown) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
    if (category) add('category = ?', category);
    if (minPriceCents !== undefined) add(`${shownPrice} >= ?`, minPriceCents);
    if (maxPriceCents !== undefined) add(`${shownPrice} <= ?`, maxPriceCents);
    if (inStock) where.push('stock > 0');

    const start = (page - 1) * pageSize - (isOn('broken_pagination') && page > 1 ? 1 : 0);

    if (q && isOn('sql_injection')) {
      const rows = await labQuery(`SELECT ${PRODUCT_COLUMNS} FROM products WHERE ${where.join(' AND ')} AND name || ' ' || description ILIKE '%${q}%' ORDER BY ${SORTS[sort]} LIMIT ${pageSize} OFFSET ${start}`, params);
      return { items: await present(rows, currency), total: start + rows.length, page, pageSize };
    }
    if (q) add(`name || ' ' || description ILIKE ?`, `%${q.replace(/[\\%_]/g, '\\$&')}%`);
    const result = await queryPage(PRODUCT_COLUMNS, `products WHERE ${where.join(' AND ')}`, SORTS[sort], params, req.query, start);
    return { ...result, items: await present(result.items, currency) };
  });

  app.get('/products/suggest', { schema: {
    tags, summary: 'Product names for what is typed so far', description: 'At most 8, names that start with the text first.',
    querystring: Type.Object({ q: Type.String({ minLength: 1, maxLength: 100 }) }), response: { 200: Type.Array(Type.Object({ id: Type.Integer(), name: Type.String() })), '4xx': Err },
  } }, async (req) => {
    const { q } = req.query;
    // Each extra letter answers 0.25 s sooner, so at normal typing speed older answers arrive after newer ones.
    if (isOn('stale_suggestions')) await sleep(Math.max(0, 1500 - q.length * 250));
    const text = q.replace(/[\\%_]/g, '\\$&');
    return query(`SELECT id, name FROM products WHERE name ILIKE $1 ORDER BY name ILIKE $2 DESC, name, id LIMIT 8`, [`%${text}%`, `${text}%`]);
  });

  app.get('/delivery/slots', { schema: {
    tags: ['Orders'], summary: 'Delivery windows for the next week',
    description: 'Two hours each, in UK time (Europe/London), Monday to Saturday. Next-day slots close at 18:00 UK time. Each slot takes 3 orders. Not for international delivery.',
    response: { 200: Type.Array(Type.Object({ start: Type.String({ format: 'date-time' }), end: Type.String({ format: 'date-time' }), left: Type.Integer() })) },
  } }, async () => readSlots());

  app.get('/categories', { schema: { tags, summary: 'List categories', response: { 200: Type.Array(Type.String()) } } },
    async () => (await query('SELECT DISTINCT category FROM products ORDER BY 1')).map((r) => r.category));

  app.get('/products/:id', { schema: { tags, summary: 'One product', params: Id, querystring: Type.Object({ currency: Currency }), response: { 200: Product, '4xx': Err } } }, async (req) => {
    if (isOn('memory_leak')) leak();
    const rows = await query(`SELECT ${PRODUCT_COLUMNS} FROM products WHERE id = $1`, [req.params.id]);
    if (!rows[0]) throw new HttpError(404, 'not_found', 'This product does not exist.');
    return (await present(rows, req.query.currency))[0];
  });

  app.get('/products/:id/image', { schema: { tags, summary: 'Product image', params: Id, response: { 200: { description: 'The image', content: { 'image/*': { schema: Type.Unknown() } } }, '4xx': Err } } }, async (req, reply) => {
    const [row] = await query(`SELECT p.category, i.mime, i.data FROM products p LEFT JOIN product_images i ON i.product_id = p.id WHERE p.id = $1`, [req.params.id]);
    if (!row) throw new HttpError(404, 'not_found', 'This product does not exist.');
    if (row.data && isOn('unsafe_upload')) return reply.removeHeader('content-security-policy').type(row.mime).send(row.data);
    if (row.data && IMAGE_TYPES.includes(row.mime)) return reply.type(row.mime).send(row.data);
    return reply.type('image/svg+xml').send(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><rect width="240" height="240" fill="${COLOURS[row.category] ?? '#d5d5d5'}"/><g fill="#2f3b40">${SHAPES[row.category] ?? '<circle cx="120" cy="120" r="55"/>'}</g></svg>`);
  });

  app.get('/products/:id/reviews', { schema: {
    tags, summary: 'Reviews, newest first', params: Id,
    querystring: Type.Object({ page: Paging.page, pageSize: Type.Integer({ minimum: 1, maximum: 100, default: 10 }) }),
    response: { 200: Page(Review), '4xx': Err },
  } }, async (req) => {
    return queryPage(`r.id, u.name AS author, r.rating, r.body, r.created_at AS "createdAt"`, 'reviews r JOIN users u ON u.id = r.user_id WHERE r.product_id = $1',
      'r.created_at DESC, r.id DESC', [req.params.id], req.query);
  });

  app.post('/products/:id/reviews', { ...guarded(requireUser), schema: {
    tags, summary: 'Write a review', params: Id,
    body: Type.Object({ rating: Type.Integer({ minimum: 1, maximum: 5 }), body: Type.String({ minLength: 1, maxLength: 2000 }) }),
    response: { 201: Review, '4xx': Err },
  } }, async (req, reply) => {
    const [review] = await query(`INSERT INTO reviews (product_id, user_id, rating, body) SELECT id, $2, $3, $4 FROM products WHERE id = $1
      RETURNING id, rating, body, created_at AS "createdAt"`, [req.params.id, req.user!.id, req.body.rating, req.body.body]);
    if (!review) throw new HttpError(404, 'not_found', 'This product does not exist.');
    return reply.code(201).send({ ...review, author: req.user!.name });
  });
};
export default products;
