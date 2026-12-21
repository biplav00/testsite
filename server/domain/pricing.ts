// Pure pricing rules: no database, no HTTP, no flags. Every amount is in whole cents.

export type Currency = 'USD' | 'EUR';
export type Region = 'mainland' | 'islands' | 'international';
export type Discount = { code: string; percent: number; minSpendCents: number; maxDiscountCents: number | null };
export type PricedLine = { priceCents: number; qty: number };

export class RuleError extends Error {
  statusCode: number;
  code: string;
  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

/** Fixed rates, as a percentage of the dollar price, so results never change between runs. */
export const RATE_PERCENT: Record<Currency, number> = { USD: 100, EUR: 90 };
const DELIVERY: Record<Region, { feeCents: number; freeFromCents: number | null }> = {
  mainland: { feeCents: 495, freeFromCents: 5000 },
  islands: { feeCents: 995, freeFromCents: 10000 },
  international: { feeCents: 1995, freeFromCents: null },
};

/** Dollar cents to cents of the given currency, rounding halves up. */
export const convert = (usdCents: number, currency: Currency) => Math.round((usdCents * RATE_PERCENT[currency]) / 100);

export function discountFor(lines: PricedLine[], discount: Discount, currency: Currency, roundPerUnit = false) {
  const subtotal = lines.reduce((sum, l) => sum + l.priceCents * l.qty, 0);
  const minimum = convert(discount.minSpendCents, currency);
  if (subtotal < minimum) {
    throw new RuleError('discount_min_spend', `${discount.code} needs a subtotal of at least ${(minimum / 100).toFixed(2)} ${currency}.`);
  }
  const amount = roundPerUnit
    ? lines.reduce((sum, l) => sum + Math.floor((l.priceCents * discount.percent) / 100) * l.qty, 0)
    : Math.round((subtotal * discount.percent) / 100);
  return discount.maxDiscountCents === null ? amount : Math.min(amount, convert(discount.maxDiscountCents, currency));
}

/** Free delivery is judged on what the goods cost after the discount. */
export function deliveryFor(goodsCents: number, region: Region, currency: Currency) {
  const { feeCents, freeFromCents } = DELIVERY[region];
  if (freeFromCents !== null && goodsCents >= convert(freeFromCents, currency)) return 0;
  return convert(feeCents, currency);
}

export function priceCart(lines: PricedLine[], options: { currency: Currency; region: Region; discount?: Discount; roundPerUnit?: boolean }) {
  const { currency, region, discount, roundPerUnit } = options;
  const subtotalCents = lines.reduce((sum, l) => sum + l.priceCents * l.qty, 0);
  const discountCents = discount && lines.length ? discountFor(lines, discount, currency, roundPerUnit) : 0;
  const deliveryCents = lines.length ? deliveryFor(subtotalCents - discountCents, region, currency) : 0;
  return { subtotalCents, discountCents, deliveryCents, totalCents: subtotalCents - discountCents + deliveryCents };
}
