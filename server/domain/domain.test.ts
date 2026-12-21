import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canChange } from './order-status.ts';
import { convert, deliveryFor, priceCart, type Discount } from './pricing.ts';
import { matchTotp, toBase32, totp } from './totp.ts';

const code: Discount = { code: 'SAVE15', percent: 15, minSpendCents: 5000, maxDiscountCents: 3000 };
const cart = (priceCents: number, qty = 1) => [{ priceCents, qty }];

test('discount starts exactly at the minimum spend and stops at the cap', () => {
  const price = (cents: number) => priceCart(cart(cents), { currency: 'USD', region: 'mainland', discount: code });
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
  assert.equal(priceCart(cart(5000), { currency: 'USD', region: 'mainland', discount: code }).deliveryCents, 495);
  assert.equal(priceCart([], { currency: 'USD', region: 'mainland', discount: code }).totalCents, 0);
});

test('conversion rounds halves up', () => {
  assert.equal(convert(4995, 'EUR'), 4496);
  assert.equal(convert(4995, 'USD'), 4995);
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
