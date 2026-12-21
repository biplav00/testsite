import { query, tx } from '../db.ts';
import { refundFor, RETURN_DAYS } from '../domain/returns.ts';
import { HttpError } from '../errors.ts';
import { isOn } from '../flags.ts';
import { APP_URL, sendMail } from '../mail.ts';
import { refund } from '../payments.ts';
import { runner, type Run } from './orders.ts';

export const RETURN_COLUMNS = `r.id, r.order_id AS "orderId", r.status, r.reason, r.refund_cents AS "refundCents", r.created_at AS "createdAt", o.currency,
  (SELECT jsonb_agg(jsonb_build_object('orderItemId', i.id, 'name', i.name, 'qty', ri.qty) ORDER BY i.id) FROM return_items ri JOIN order_items i ON i.id = ri.order_item_id WHERE ri.return_id = r.id) AS items`;
export const readReturn = async (id: number) => (await query(`SELECT ${RETURN_COLUMNS} FROM returns r JOIN orders o ON o.id = r.order_id WHERE r.id = $1`, [id]))[0];

const goodsIn = async (run: Run, where: string, id: number): Promise<number> => (await run(`SELECT coalesce(sum(ri.qty * i.price_cents), 0)::int AS cents
  FROM returns r JOIN return_items ri ON ri.return_id = r.id JOIN order_items i ON i.id = ri.order_item_id WHERE ${where}`, [id]))[0].cents;

export async function requestReturn(userId: number, orderId: number, items: { orderItemId: number; qty: number }[], reason: string) {
  const wanted = new Map<number, number>();
  for (const i of items) wanted.set(i.orderItemId, (wanted.get(i.orderItemId) ?? 0) + i.qty);
  const id = await tx(async (c) => {
    const run = runner(c);
    const [order] = await run(`SELECT status, delivered_at > app_now() - $3 * interval '1 day' AS open FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE`, [orderId, userId, RETURN_DAYS]);
    if (!order) throw new HttpError(404, 'not_found', 'This order does not exist.');
    if (order.status !== 'delivered') throw new HttpError(409, 'not_delivered', 'You can return items once the order is delivered.');
    if (!order.open) throw new HttpError(409, 'return_closed', `Returns close ${RETURN_DAYS} days after delivery.`);
    const lines = await run(`SELECT i.id, i.name, i.qty - coalesce((SELECT sum(ri.qty) FROM return_items ri JOIN returns r ON r.id = ri.return_id
      WHERE ri.order_item_id = i.id AND r.status <> 'rejected'), 0)::int AS left FROM order_items i WHERE i.order_id = $1`, [orderId]);
    const [{ id: returnId }] = await run('INSERT INTO returns (order_id, reason) VALUES ($1, $2) RETURNING id', [orderId, reason]);
    for (const [itemId, qty] of wanted) {
      const line = lines.find((l) => l.id === itemId);
      if (!line) throw new HttpError(400, 'unknown_item', 'One of these items is not part of the order.');
      if (qty > line.left) throw new HttpError(409, 'too_many_returned', `You can return at most ${line.left} of ${line.name}.`);
      await run('INSERT INTO return_items VALUES ($1, $2, $3)', [returnId, itemId, qty]);
    }
    return returnId as number;
  });
  return readReturn(id);
}

export async function decideReturn(id: number, approve: boolean) {
  const { paidBack, reference, email, orderId } = await tx(async (c) => {
    const run = runner(c);
    const [found] = await run('SELECT order_id FROM returns WHERE id = $1', [id]);
    if (!found) throw new HttpError(404, 'not_found', 'This return does not exist.');
    // The order lock keeps two returns of one order from being refunded at the same moment.
    const [order] = await run(`SELECT o.subtotal_cents AS "subtotalCents", o.discount_cents AS "discountCents", o.payment_ref, u.email
      FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = $1 FOR UPDATE OF o`, [found.order_id]);
    const [current] = await run('SELECT status FROM returns WHERE id = $1', [id]);
    if (current.status !== 'requested') throw new HttpError(409, 'already_decided', `This return was already ${current.status}.`);
    let paidBack = 0;
    if (approve) {
      const returning = await goodsIn(run, 'r.id = $1', id);
      const already = await goodsIn(run, `r.order_id = $1 AND r.status = 'approved'`, found.order_id);
      paidBack = isOn('refund_full_price') ? returning : refundFor(order, already, returning);
      const items = await run(`SELECT i.product_id, sum(ri.qty)::int AS qty FROM return_items ri JOIN order_items i ON i.id = ri.order_item_id
        WHERE ri.return_id = $1 AND i.product_id IS NOT NULL GROUP BY 1 ORDER BY 1`, [id]);
      for (const i of items) await run('UPDATE products SET stock = stock + $2 WHERE id = $1', [i.product_id, i.qty]);
      await run('UPDATE orders SET refunded_cents = refunded_cents + $2 WHERE id = $1', [found.order_id, paidBack]);
    }
    await run('UPDATE returns SET status = $2, refund_cents = $3 WHERE id = $1', [id, approve ? 'approved' : 'rejected', approve ? paidBack : null]);
    return { paidBack, reference: order.payment_ref as string | null, email: order.email as string, orderId: found.order_id as number };
  });
  if (approve) void refund(reference, paidBack, `return-${reference}-${id}`);
  const result = await readReturn(id);
  sendMail(email, `Return ${id} ${result.status}`, approve
    ? `We are paying back ${(paidBack / 100).toFixed(2)} ${result.currency}.\n${APP_URL}/orders/${orderId}\n`
    : `We could not accept your return.\n${APP_URL}/orders/${orderId}\n`);
  return result;
}
