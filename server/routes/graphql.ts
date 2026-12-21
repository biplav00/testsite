import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { buildSchema, execute, GraphQLError, Kind, parse, validate, type DocumentNode, type SelectionSetNode } from 'graphql';
import Type from 'typebox';
import { query } from '../db.ts';
import { convert, type Currency } from '../domain/pricing.ts';
import { HttpError } from '../errors.ts';
import { isOn } from '../flags.ts';
import type { User } from '../http.ts';
import { readCart, setCartItem } from '../services/orders.ts';
import { present, PRODUCT_COLUMNS } from './products.ts';

const MAX_DEPTH = 5;
const schema = buildSchema(`
  enum Currency { USD EUR }
  type Query {
    products(search: String, category: String, page: Int = 1, pageSize: Int = 10): ProductPage!
    product(id: Int!): Product
    "The logged-in user"
    me: User!
  }
  type Mutation { "Set how many of a product are in your cart" setCartItem(productId: Int!, qty: Int!): Cart! }
  type ProductPage { items: [Product!]!, total: Int! }
  type Product {
    id: Int!, sku: String!, name: String!, description: String!, category: String!, stock: Int!, rating: Float!, reviewCount: Int!
    priceCents(currency: Currency = USD): Int!
    reviews(first: Int = 5): [Review!]!
  }
  type Review { id: Int!, rating: Int!, body: String!, author: String!, createdAt: String!, product: Product! }
  type User { id: Int!, name: String!, email: String!, orders(first: Int = 10): [Order!]!, cart: Cart! }
  type Order { id: Int!, status: String!, totalCents: Int!, currency: Currency!, createdAt: String!, items: [OrderItem!]! }
  type OrderItem { name: String!, qty: Int!, priceCents: Int!, product: Product }
  type Cart { items: [CartItem!]!, totalCents: Int! }
  type CartItem { productId: Int!, name: String!, qty: Int!, priceCents: Int! }
`);

type Context = { user: User | null };
const size = (n: number, max = 50) => {
  if (n < 1 || n > max) throw new HttpError(400, 'validation', `Ask for 1 to ${max} items.`);
  return n;
};
const login = (ctx: Context) => {
  if (!ctx.user) throw new HttpError(401, 'unauthenticated', 'Log in to do this.');
  return ctx.user;
};

const productNode = (p: any) => ({
  ...p,
  priceCents: ({ currency }: { currency: Currency }) => convert(p.priceCents, currency),
  reviews: async ({ first }: { first: number }) => (await query(`SELECT r.id, r.rating, r.body, u.name AS author, r.created_at AS "createdAt", r.product_id FROM reviews r JOIN users u ON u.id = r.user_id
    WHERE r.product_id = $1 ORDER BY r.created_at DESC, r.id DESC LIMIT $2`, [p.id, size(first)])).map((r) => ({ ...r, product: () => oneProduct(r.product_id) })),
});
async function oneProduct(id: number | null) {
  const rows = id === null ? [] : await query(`SELECT ${PRODUCT_COLUMNS} FROM products WHERE id = $1`, [id]);
  return rows.length ? productNode((await present(rows))[0]) : null;
}
const cart = (userId: number) => readCart(userId, { currency: 'USD', region: 'mainland' });

const root = {
  products: async ({ search = '', category = null, page, pageSize }: { search?: string; category?: string | null; page: number; pageSize: number }) => {
    const where = `products WHERE strpos(lower(name), lower($1)) > 0 AND ($2::text IS NULL OR category = $2)`;
    const offset = (size(page, 100_000) - 1) * size(pageSize);
    const rows = await query(`SELECT ${PRODUCT_COLUMNS} FROM ${where} ORDER BY id LIMIT $3 OFFSET $4`, [search, category, pageSize, offset]);
    return { items: (await present(rows)).map(productNode), total: async () => (await query(`SELECT count(*)::int AS n FROM ${where}`, [search, category]))[0].n };
  },
  product: ({ id }: { id: number }) => oneProduct(id),
  me: (_args: unknown, ctx: Context) => {
    const user = login(ctx);
    return {
      ...user,
      cart: () => cart(user.id),
      orders: async ({ first }: { first: number }) => (await query(`SELECT id, status, total_cents AS "totalCents", currency, created_at AS "createdAt" FROM orders WHERE user_id = $1 ORDER BY id DESC LIMIT $2`, [user.id, size(first)]))
        .map((o) => ({ ...o, items: async () => (await query(`SELECT name, qty, price_cents AS "priceCents", product_id FROM order_items WHERE order_id = $1 ORDER BY id`, [o.id])).map((i) => ({ ...i, product: () => oneProduct(i.product_id) })) })),
    };
  },
  setCartItem: async ({ productId, qty }: { productId: number; qty: number }, ctx: Context) => {
    const user = login(ctx);
    await setCartItem(user.id, productId, size(qty, 99));
    return cart(user.id);
  },
};

/** Counts nested fields. Introspection is deep by design and touches no data, so it doesn't count. */
function depthOf(document: DocumentNode) {
  const fragments = new Map(document.definitions.flatMap((d) => (d.kind === Kind.FRAGMENT_DEFINITION ? [[d.name.value, d.selectionSet] as const] : [])));
  const measure = (set?: SelectionSetNode): number => Math.max(0, ...(set?.selections ?? []).map((s) => {
    if (s.kind === Kind.FRAGMENT_SPREAD) return measure(fragments.get(s.name.value));
    if (s.kind === Kind.INLINE_FRAGMENT) return measure(s.selectionSet);
    return s.name.value.startsWith('__') ? 0 : 1 + measure(s.selectionSet);
  }));
  return Math.max(0, ...document.definitions.map((d) => (d.kind === Kind.OPERATION_DEFINITION ? measure(d.selectionSet) : 0)));
}

const graphql: FastifyPluginAsyncTypebox = async (app) => {
  app.post('/graphql', { schema: {
    tags: ['GraphQL'], summary: 'GraphQL endpoint', description: `Send an introspection query to read the schema. Fields can nest up to ${MAX_DEPTH} deep. Problems are listed in "errors", each with extensions.code.`,
    body: Type.Object({ query: Type.String({ maxLength: 20_000 }), variables: Type.Optional(Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()])), operationName: Type.Optional(Type.Union([Type.String(), Type.Null()])) }),
    response: { 200: Type.Object({ data: Type.Optional(Type.Unknown()), errors: Type.Optional(Type.Array(Type.Unknown())) }) },
  } }, async (req) => {
    const { query: source, variables, operationName } = req.body;
    let document: DocumentNode;
    try { document = parse(source, { maxTokens: 2000 }); } catch (err) { return { errors: [err] }; }
    const problems = validate(schema, document);
    if (problems.length) return { errors: [...problems] };
    const depth = depthOf(document);
    if (depth > MAX_DEPTH && !isOn('graphql_no_limit')) {
      return { errors: [new GraphQLError(`This query is ${depth} levels deep. The limit is ${MAX_DEPTH}.`, { extensions: { code: 'too_deep' } })] };
    }
    const result = await execute({ schema, document, rootValue: root, contextValue: { user: req.user }, variableValues: variables ?? undefined, operationName });
    return {
      data: result.data,
      errors: result.errors?.map((e) => {
        const cause = e.originalError;
        if (!cause || cause instanceof GraphQLError) return e;
        if (cause instanceof HttpError) return { message: e.message, path: e.path, extensions: { code: cause.code } };
        req.log.error(cause);
        return { message: isOn('verbose_errors') ? cause.stack : 'Something went wrong on our side. Try again.', path: e.path, extensions: { code: 'internal' } };
      }),
    };
  });
};
export default graphql;
