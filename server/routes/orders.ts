import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { query } from '../db.ts';
import { isOn } from '../flags.ts';
import { Address, Currency, Empty, Err, guard, HttpError, Id, Order, ORDER_COLUMNS, OrderSummary, Page, Paging, Region, requireUser } from '../http.ts';
import { APP_URL, sendMail } from '../mail.ts';
import { placeOrder, readCart, readOrder, setCartItem, type Line } from '../services/orders.ts';

const Cart = Type.Object({
  items: Type.Array(Type.Object({
    productId: Type.Integer(), name: Type.String(), priceCents: Type.Integer(), qty: Type.Integer(), stock: Type.Integer(),
  })),
  currency: Currency, subtotalCents: Type.Integer(), discountCents: Type.Integer(), deliveryCents: Type.Integer(), totalCents: Type.Integer(),
});
const DiscountCode = Type.Optional(Type.String({ maxLength: 50 }));

const orders: FastifyPluginAsyncTypebox = async (app) => {
  guard(app, requireUser);
  const cartTags = ['Cart'];
  const tags = ['Orders'];

  app.get('/cart', { schema: {
    tags: cartTags, summary: 'Your cart, with discount and delivery worked out',
    querystring: Type.Object({ discountCode: DiscountCode, region: Region, currency: Currency }), response: { 200: Cart, '4xx': Err },
  } }, async (req) => readCart(req.user!.id, req.query));

  app.put('/cart/items/:id', { schema: {
    tags: cartTags, summary: 'Set how many of a product are in your cart', params: Id, querystring: Type.Object({ currency: Currency }),
    body: Type.Object({ qty: Type.Integer({ minimum: 1, maximum: 99 }) }), response: { 200: Cart, '4xx': Err },
  } }, async (req) => {
    await setCartItem(req.user!.id, req.params.id, req.body.qty);
    return readCart(req.user!.id, { currency: req.query.currency, region: 'mainland' });
  });

  app.delete('/cart/items/:id', { schema: {
    tags: cartTags, summary: 'Remove a product from your cart', params: Id, response: { 204: Empty, '4xx': Err },
  } }, async (req, reply) => {
    await query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2', [req.user!.id, req.params.id]);
    return reply.code(204).send(null);
  });

  app.post('/orders', { schema: {
    tags, summary: 'Buy everything in your cart',
    description: 'Payment is fake. Card 4242424242424242 is accepted and 4000000000000002 is declined. Repeating a request with the same Idempotency-Key returns the first order with status 200.',
    headers: Type.Object({ 'idempotency-key': Type.Optional(Type.String({ minLength: 1, maxLength: 100 })) }),
    body: Type.Object({
      address: Address,
      payment: Type.Object({
        cardNumber: Type.String({ pattern: '^\\d{16}$' }), expiry: Type.String({ pattern: '^(0[1-9]|1[0-2])/\\d{2}$' }), cvc: Type.String({ pattern: '^\\d{3}$' }),
      }),
      currency: Currency, discountCode: DiscountCode,
    }),
    response: { 200: Order, 201: Order, '4xx': Err },
  } }, async (req, reply) => {
    const { address, payment, currency, discountCode } = req.body;
    const user = req.user!;
    const { order, created } = await placeOrder(user.id, {
      address, cardNumber: payment.cardNumber, currency, discountCode, idempotencyKey: req.headers['idempotency-key'],
    });
    if (created) {
      sendMail(user.email, `Order ${order.id} confirmed`, `Thank you, ${user.name}.\n\n${order.items.map((i: Line) => `${i.qty} x ${i.name}`).join('\n')}\n\nTotal: ${(order.totalCents / 100).toFixed(2)} ${currency}\n${APP_URL}/orders/${order.id}\n`);
    }
    return reply.code(created ? 201 : 200).send(order);
  });

  app.get('/orders', { schema: {
    tags, summary: 'Your orders, newest first', querystring: Type.Object(Paging), response: { 200: Page(OrderSummary), '4xx': Err },
  } }, async (req) => {
    const { page, pageSize } = req.query;
    const [items, [{ total }]] = await Promise.all([
      query(`SELECT ${ORDER_COLUMNS} FROM orders WHERE user_id = $1 ORDER BY id DESC LIMIT $2 OFFSET $3`, [req.user!.id, pageSize, (page - 1) * pageSize]),
      query('SELECT count(*)::int AS total FROM orders WHERE user_id = $1', [req.user!.id]),
    ]);
    return { items, total, page, pageSize };
  });

  app.get('/orders/:id', { schema: { tags, summary: 'One of your orders', params: Id, response: { 200: Order, '4xx': Err } } }, async (req) => {
    const order = await readOrder(req.params.id);
    const allowed = order && (order.userId === req.user!.id || req.user!.role === 'admin' || isOn('idor'));
    if (!allowed) throw new HttpError(404, 'not_found', 'This order does not exist.');
    return order;
  });
};
export default orders;
