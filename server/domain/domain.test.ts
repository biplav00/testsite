import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canChange } from './order-status.ts';
import { convert, deliveryFor, priceCart, type Discount } from './pricing.ts';
import { parseCsv, readProducts } from './csv.ts';
import { can, permissionsOf } from './permissions.ts';
import { refundFor } from './returns.ts';
import { textPdf } from './pdf.ts';
import { deliverySlots } from './slots.ts';
import { matchTotp, toBase32, totp } from './totp.ts';

const code: Discount = { code: 'SAVE15', kind: 'percent', value: 15, category: null, minSpendCents: 5000, maxDiscountCents: 3000, combinable: false };
const cart = (priceCents: number, qty = 1) => [{ priceCents, qty, category: 'Garden' }];

test('discount starts exactly at the minimum spend and stops at the cap', () => {
  const price = (cents: number) => priceCart(cart(cents), { currency: 'USD', region: 'mainland', discounts: [code] });
  assert.throws(() => price(4999), { code: 'discount_min_spend' });
  assert.equal(price(5000).discountCents, 750);
  assert.equal(price(20000).discountCents, 3000);
  assert.equal(price(20001).discountCents, 3000);
});

test('delivery is free from the limit, after the discount', () => {
  assert.equal(deliveryFor(4999, 'mainland', 'USD'), 495);
  assert.equal(deliveryFor(5000, 'mainland', 'USD'), 0);
  assert.equal(deliveryFor(4500, 'mainland', 'EUR'), 0);
  assert.equal(deliveryFor(1_000_000, 'international', 'USD'), 1995);
  assert.equal(priceCart(cart(5000), { currency: 'USD', region: 'mainland', discounts: [code] }).deliveryCents, 495);
  assert.equal(priceCart([], { currency: 'USD', region: 'mainland', discounts: [code] }).totalCents, 0);
});

test('conversion rounds halves up', () => {
  assert.equal(convert(4995, 'EUR'), 4496);
  assert.equal(convert(4995, 'USD'), 4995);
});

test('codes combine only when all of them allow it', () => {
  const fixed: Discount = { ...code, code: 'TAKE5', kind: 'fixed', value: 500, minSpendCents: 0, maxDiscountCents: null, combinable: true };
  const garden: Discount = { ...fixed, code: 'GARDEN20', kind: 'percent', value: 20, category: 'Garden' };
  const ship: Discount = { ...fixed, code: 'FREESHIP', kind: 'delivery', value: 0 };
  const price = (discounts: Discount[], region: 'mainland' | 'international' = 'mainland') =>
    priceCart([...cart(1000), { priceCents: 1000, qty: 1, category: 'Paint' }], { currency: 'USD', region, discounts });
  assert.deepEqual(price([fixed, garden, ship]), { subtotalCents: 2000, discountCents: 700, deliveryCents: 0, totalCents: 1300 });
  assert.equal(price([ship], 'international').deliveryCents, 1995);
  assert.throws(() => price([{ ...code, minSpendCents: 0 }, fixed]), { code: 'discount_not_combinable' });
  assert.equal(priceCart(cart(300), { currency: 'USD', region: 'mainland', discounts: [fixed] }).discountCents, 300);
});

test('refunds of separate returns add up to exactly what was paid', () => {
  const order = { subtotalCents: 1000, discountCents: 333 };
  const parts = [0, 1, 2].map((n) => refundFor(order, n * 333, 333));
  assert.equal(parts.reduce((a, b) => a + b, 0) + refundFor(order, 999, 1), 667);
});

test('roles get only their own permissions', () => {
  assert.deepEqual(permissionsOf('customer'), []);
  assert.ok(can('warehouse', 'orders:ship') && !can('warehouse', 'orders:cancel'));
});

test('csv handles quotes and line breaks, and reports bad rows by line', () => {
  const text = '\uFEFFsku,name,description,category,price,stock\r\nA1,"Big, ""blue""\nbucket",x,Garden,12.5,3\nA2,Bad,x,Garden,-1,3\n\nA1,Twice,x,Garden,1,1';
  const { products, errors } = readProducts(parseCsv(text));
  assert.equal(products.length, 1);
  assert.equal(products[0].name, 'Big, "blue"\nbucket');
  assert.equal(products[0].price_cents, 1250);
  assert.deepEqual(errors.map((e) => e.line), [4, 6]);
  assert.throws(() => parseCsv('a,"b'), { code: 'invalid_csv' });
});

test('orders only move forward', () => {
  assert.ok(canChange('paid', 'cancelled'));
  assert.ok(!canChange('shipped', 'cancelled'));
  assert.ok(!canChange('delivered', 'paid'));
});

test('totp matches the RFC 6238 vectors and refuses reuse', () => {
  const secret = toBase32(Buffer.from('12345678901234567890'));
  assert.equal(totp(secret, 1), '287082');
  assert.equal(totp(secret, Math.floor(1111111109 / 30)), '081804');
  assert.equal(matchTotp(secret, '287082', 0, 59_000), 1);
  assert.equal(matchTotp(secret, '287082', 1, 59_000), null);
});

test('delivery slots keep shop time across a clock change, and the defect does not', () => {
  // Friday 26 March 2027; UK clocks go forward on Sunday 28 March.
  const now = Date.parse('2027-03-26T10:00:00Z');
  const first = (slots: { start: string }[], day: string) => slots.find((s) => s.start.startsWith(day))!.start;
  const right = deliverySlots(now);
  assert.equal(first(right, '2027-03-27'), '2027-03-27T08:00:00.000Z');
  assert.equal(first(right, '2027-03-29'), '2027-03-29T07:00:00.000Z');
  assert.ok(!right.some((s) => s.start.startsWith('2027-03-28')));
  assert.equal(first(deliverySlots(now, true), '2027-03-29'), '2027-03-29T08:00:00.000Z');
  // From 18:00 the next day is closed: Thursday evening starts on Saturday, Friday evening skips Sunday too.
  assert.equal(deliverySlots(Date.parse('2027-03-25T18:30:00Z'))[0].start, '2027-03-27T08:00:00.000Z');
  assert.equal(deliverySlots(Date.parse('2027-03-26T18:30:00Z'))[0].start, '2027-03-29T07:00:00.000Z');
});

test('pdf offsets point at their objects, and text is escaped', () => {
  const pdf = textPdf('Invoice', ['Total (EUR) 12.00', 'Ünïcode → ok', ...Array.from({ length: 60 }, (_, i) => `line ${i}`)]).toString('latin1');
  const [, table] = pdf.split('\nxref\n');
  const offsets = [...table.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  offsets.forEach((at, i) => assert.ok(pdf.startsWith(`${i + 1} 0 obj`, at)));
  assert.ok(pdf.startsWith('xref', Number(pdf.match(/startxref\n(\d+)/)![1])));
  assert.match(pdf, /\(Total \\\(EUR\\\) 12\.00\)/);
  assert.match(pdf, /\/Count 2/);
  assert.match(pdf, /\(Ünïcode \? ok\)/);
});
