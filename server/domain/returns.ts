export const RETURN_DAYS = 30;

/**
 * What to pay back for goods, given what was already refunded on the order. Discounts are shared across the goods.
 * Working from the running total means separate returns never add up to more than was paid.
 */
export function refundFor(order: { subtotalCents: number; discountCents: number }, alreadyReturnedCents: number, returningCents: number) {
  const paid = order.subtotalCents - order.discountCents;
  const share = (goods: number) => Math.round((goods * paid) / order.subtotalCents);
  return share(alreadyReturnedCents + returningCents) - share(alreadyReturnedCents);
}
