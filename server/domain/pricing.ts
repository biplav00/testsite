// Pure pricing rules: no database, no HTTP, no flags. Every amount is in whole cents.

import { HttpError } from '../errors.ts';

export type Currency = 'USD' | 'EUR';
export type Region = 'mainland' | 'islands' | 'international';
export type Discount = {
  code: string; kind: 'percent' | 'fixed' | 'delivery'; value: number; category: string | null;
  minSpendCents: number; maxDiscountCents: number | null; combinable: boolean;
};
export type PricedLine = { priceCents: number; qty: number; category: string };
export const MAX_CODES = 3;

/** Fixed rates, as a percentage of the dollar price, so results never change between runs. */
export const RATE_PERCENT: Record<Currency, number> = { USD: 100, EUR: 90 };
const DELIVERY: Record<Region, { feeCents: number; freeFromCents: number | null }> = {
  mainland: { feeCents: 495, freeFromCents: 5000 },
  islands: { feeCents: 995, freeFromCents: 10000 },
  international: { feeCents: 1995, freeFromCents: null },
};

/** Dollar cents to cents of the given currency, rounding halves up. */
export const convert = (usdCents: number, currency: Currency) => Math.round((usdCents * RATE_PERCENT[currency]) / 100);

const sum = (lines: PricedLine[]) => lines.reduce((total, l) => total + l.priceCents * l.qty, 0);

/** Every code is judged against the full price, so the order of the codes never matters. */
export function discountFor(lines: PricedLine[], discounts: Discount[], currency: Currency, roundPerUnit = false) {
  if (discounts.length > MAX_CODES) throw new HttpError(400, 'too_many_codes', `Use at most ${MAX_CODES} discount codes.`);
  const alone = discounts.length > 1 && discounts.find((d) => !d.combinable);
  if (alone) throw new HttpError(400, 'discount_not_combinable', `${alone.code} can't be used with other codes.`);
  const subtotal = sum(lines);
  let total = 0;
  for (const d of discounts) {
    const minimum = convert(d.minSpendCents, currency);
    if (subtotal < minimum) throw new HttpError(400, 'discount_min_spend', `${d.code} needs a subtotal of at least ${(minimum / 100).toFixed(2)} ${currency}.`);
    if (d.kind === 'fixed') total += convert(d.value, currency);
    if (d.kind !== 'percent') continue;
    const eligible = lines.filter((l) => !d.category || l.category === d.category);
    const amount = roundPerUnit
      ? eligible.reduce((t, l) => t + Math.floor((l.priceCents * d.value) / 100) * l.qty, 0)
      : Math.round((sum(eligible) * d.value) / 100);
    total += d.maxDiscountCents === null ? amount : Math.min(amount, convert(d.maxDiscountCents, currency));
  }
  return Math.min(total, subtotal);
}

/** Free delivery is judged on what the goods cost after discounts. A free delivery code does not cover international orders. */
export function deliveryFor(goodsCents: number, region: Region, currency: Currency, freeCode = false) {
  const { feeCents, freeFromCents } = DELIVERY[region];
  if (freeCode && region !== 'international') return 0;
  if (freeFromCents !== null && goodsCents >= convert(freeFromCents, currency)) return 0;
  return convert(feeCents, currency);
}

export function priceCart(lines: PricedLine[], options: { currency: Currency; region: Region; discounts?: Discount[]; roundPerUnit?: boolean }) {
  const { currency, region, discounts = [], roundPerUnit } = options;
  const subtotalCents = sum(lines);
  const discountCents = lines.length ? discountFor(lines, discounts, currency, roundPerUnit) : 0;
  const deliveryCents = lines.length ? deliveryFor(subtotalCents - discountCents, region, currency, discounts.some((d) => d.kind === 'delivery')) : 0;
  return { subtotalCents, discountCents, deliveryCents, totalCents: subtotalCents - discountCents + deliveryCents };
}
