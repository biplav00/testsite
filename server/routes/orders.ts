import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { query, queryPage } from '../db.ts';
import { isOn } from '../flags.ts';
import { HttpError } from '../errors.ts';
import { Address, Currency, Empty, Err, guard, Id, Order, ORDER_COLUMNS, OrderSummary, Page, Paging, Region, requireUser, ReturnStatus } from '../http.ts';
import { can } from '../domain/permissions.ts';
import { holdCart, placeOrder, readCart, readOrder, releaseHold, setCartItem } from '../services/orders.ts';
import { requestReturn } from '../services/returns.ts';

const Cart = Type.Object({
  items: Type.Array(Type.Object({
    productId: Type.Integer(), name: Type.String(), priceCents: Type.Integer(), qty: Type.Integer(), stock: Type.Integer(),
  })),
  discountCodes: Type.Array(Type.String()), currency: Currency, subtotalCents: Type.Integer(), discountCents: Type.Integer(), deliveryCents: Type.Integer(), totalCents: Type.Integer(),
});
// One code or several: ?discountCode=TAKE5&discountCode=FREESHIP, or a list in JSON.
const DiscountCode = Type.Optional(Type.Array(Type.String({ maxLength: 50 }), { maxItems: 10 }));
export const Return = Type.Object({
  id: Type.Integer(), orderId: Type.Integer(), status: ReturnStatus, reason: Type.String(), refundCents: Type.Union([Type.Integer(), Type.Null()]), currency: Currency,
  createdAt: Type.String({ format: 'date-time' }), items: Type.Array(Type.Object({ orderItemId: Type.Integer(), name: Type.String(), qty: Type.Integer() })),
});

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

  app.post('/checkout/hold', { schema: {
    tags: cartTags, summary: 'Hold the items in your cart for ten minutes', description: 'Other shoppers cannot buy held stock. Ordering works without a hold too.',
    response: { 200: Type.Object({ expiresAt: Type.String({ format: 'date-time' }), secondsLeft: Type.Integer() }), '4xx': Err },
  } }, async (req) => holdCart(req.user!.id));

  app.delete('/checkout/hold', { schema: { tags: cartTags, summary: 'Release your hold', response: { 204: Empty, '4xx': Err } } }, async (req, reply) => {
    await releaseHold(req.user!.id);
    return reply.code(204).send(null);
  });

  app.post('/orders', { schema: {
    tags, summary: 'Buy everything in your cart',
    description: 'Payment is fake. The README lists the test cards. If the payment provider answers late, the order is returned as pending and changes later. Repeating a request with the same Idempotency-Key returns the first order with status 200.',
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
    return reply.code(created ? 201 : 200).send(order);
  });

  app.get('/orders', { schema: {
    tags, summary: 'Your orders, newest first', querystring: Type.Object(Paging), response: { 200: Page(OrderSummary), '4xx': Err },
  } }, async (req) => {
    return queryPage(ORDER_COLUMNS, 'orders WHERE user_id = $1', 'id DESC', [req.user!.id], req.query);
  });

  app.get('/orders/:id', { schema: { tags, summary: 'One of your orders', params: Id, response: { 200: Order, '4xx': Err } } }, async (req) => {
    const order = await readOrder(req.params.id);
    const allowed = order && (order.userId === req.user!.id || can(req.user!.role, 'orders:read') || isOn('idor'));
    if (!allowed) throw new HttpError(404, 'not_found', 'This order does not exist.');
    return order;
  });

  app.post('/orders/:id/returns', { schema: {
    tags, summary: 'Ask to return items', description: 'For delivered orders, up to 30 days after delivery. Refunds share out any discount, and delivery is not refunded.', params: Id,
    body: Type.Object({
      items: Type.Array(Type.Object({ orderItemId: Type.Integer(), qty: Type.Integer({ minimum: 1, maximum: 99 }) }), { minItems: 1, maxItems: 100 }),
      reason: Type.String({ minLength: 1, maxLength: 500 }),
    }),
    response: { 201: Return, '4xx': Err },
  } }, async (req, reply) => reply.code(201).send(await requestReturn(req.user!.id, req.params.id, req.body.items, req.body.reason)));
};
export default orders;
