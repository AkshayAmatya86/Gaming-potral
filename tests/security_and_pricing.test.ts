import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  generateToken,
  hashPassword,
  hashToken,
  isSafeUrl,
  verifyPassword
} from '../server/utils/crypto.ts';
import {
  calculateOrderTotals,
  FREE_DELIVERY_THRESHOLD,
  STANDARD_DELIVERY_FEE
} from '../server/utils/pricing.ts';
import { buildEsewaSignature } from '../server/services/payments.ts';
import {
  checkoutSchema,
  digitalKeysBulkSchema,
  productSchema,
  registerSchema
} from '../server/validators/schemas.ts';

test('scrypt password hashing verifies valid passwords and rejects invalid ones', async () => {
  const hash = await hashPassword('StrongPass!2026');
  assert.ok(hash.startsWith('scrypt:'));
  assert.equal(await verifyPassword('StrongPass!2026', hash), true);
  assert.equal(await verifyPassword('WrongPass!2026', hash), false);
  assert.equal(await verifyPassword('StrongPass!2026', 'invalid-hash'), false);
  assert.equal(await verifyPassword('', hash), false);
});

test('hashToken is deterministic and generateToken creates unique entropy', () => {
  const t1 = generateToken(32);
  const t2 = generateToken(32);
  assert.notEqual(t1, t2);
  assert.ok(t1.length >= 40);
  assert.equal(hashToken(t1), hashToken(t1));
  assert.equal(hashToken(t1).length, 64);
});

test('isSafeUrl allows relative/http(s) paths and blocks unsafe schemes', () => {
  assert.equal(isSafeUrl('/uploads/sample.png'), true);
  assert.equal(isSafeUrl('https://gamingportal.com.np/images/a.webp'), true);
  assert.equal(isSafeUrl('http://localhost:3000/img.jpg'), true);
  assert.equal(isSafeUrl(''), true);
  assert.equal(isSafeUrl(null), true);

  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeUrl('//evil.example/payload.js'), false);
  assert.equal(isSafeUrl('vbscript:msgbox(1)'), false);
});

test('calculateOrderTotals handles digital free delivery, physical threshold, and promos', () => {
  const digitalOnly = calculateOrderTotals([
    { productId: 'p1', title: 'Steam Gift Card', price: 1500, type: 'digital', variant: 'NPR 1500', qty: 2 }
  ]);
  assert.equal(digitalOnly.subtotal, 3000);
  assert.equal(digitalOnly.hasPhysical, false);
  assert.equal(digitalOnly.deliveryFee, 0);
  assert.equal(digitalOnly.total, 3000);

  const physicalBelow = calculateOrderTotals([
    { productId: 'p2', title: 'Gaming Mouse', price: 4500, type: 'physical', variant: 'Black', qty: 1 }
  ]);
  assert.equal(physicalBelow.hasPhysical, true);
  assert.equal(physicalBelow.deliveryFee, STANDARD_DELIVERY_FEE);
  assert.equal(physicalBelow.total, 4500 + STANDARD_DELIVERY_FEE);

  const physicalAbove = calculateOrderTotals([
    { productId: 'p3', title: 'Controller', price: FREE_DELIVERY_THRESHOLD, type: 'physical', variant: 'White', qty: 1 }
  ]);
  assert.equal(physicalAbove.deliveryFee, 0);
  assert.equal(physicalAbove.total, FREE_DELIVERY_THRESHOLD);

  const percentPromo = calculateOrderTotals(
    [{ productId: 'p4', title: 'Headset', price: 5000, type: 'physical', variant: 'Standard', qty: 2 }],
    { code: 'save10', type: 'percent', value: 10, minSubtotal: 5000, active: true, maxUses: 10, usedCount: 1 }
  );
  assert.equal(percentPromo.discount, 1000);
  assert.equal(percentPromo.promoCode, 'SAVE10');
  assert.equal(percentPromo.deliveryFee, STANDARD_DELIVERY_FEE); // 9000 after discount < 10000
  assert.equal(percentPromo.total, 9200);

  const flatPromo = calculateOrderTotals(
    [{ productId: 'p5', title: 'Game Key', price: 2000, type: 'digital', variant: 'PC', qty: 1 }],
    { code: 'flat500', type: 'flat', value: 500, minSubtotal: 1000, active: true }
  );
  assert.equal(flatPromo.discount, 500);
  assert.equal(flatPromo.total, 1500);

  const minFail = calculateOrderTotals(
    [{ productId: 'p5', title: 'Game Key', price: 500, type: 'digital', variant: 'PC', qty: 1 }],
    { code: 'min2000', type: 'flat', value: 200, minSubtotal: 2000, active: true }
  );
  assert.equal(minFail.discount, 0);
  assert.equal(minFail.promoCode, null);
  assert.ok(minFail.promoError);

  const expired = calculateOrderTotals(
    [{ productId: 'p5', title: 'Game Key', price: 2000, type: 'digital', variant: 'PC', qty: 1 }],
    { code: 'old', type: 'percent', value: 20, minSubtotal: 0, active: true, expiresAt: '2020-01-01T00:00:00.000Z' }
  );
  assert.equal(expired.discount, 0);
  assert.ok(expired.promoError?.includes('expired'));

  const maxed = calculateOrderTotals(
    [{ productId: 'p5', title: 'Game Key', price: 2000, type: 'digital', variant: 'PC', qty: 1 }],
    { code: 'cap', type: 'percent', value: 20, minSubtotal: 0, active: true, maxUses: 5, usedCount: 5 }
  );
  assert.equal(maxed.discount, 0);
  assert.ok(maxed.promoError?.includes('limit'));
});

test('buildEsewaSignature produces official HMAC-SHA256 base64 digest', () => {
  const secret = '8gBm/:&EnhH.1/q';
  const expected = crypto
    .createHmac('sha256', secret)
    .update('total_amount=1000,transaction_uuid=tx-123,product_code=EPAYTEST')
    .digest('base64');
  const actual = buildEsewaSignature({
    totalAmount: '1000',
    transactionUuid: 'tx-123',
    productCode: 'EPAYTEST',
    secretKey: secret
  });
  assert.equal(actual, expected);
});

test('Zod schemas validate valid payloads and reject unsafe inputs', () => {
  assert.equal(
    registerSchema.safeParse({ email: 'player@example.com', password: 'password123', name: 'Player One' }).success,
    true
  );
  assert.equal(
    registerSchema.safeParse({ email: 'bad-email', password: 'short' }).success,
    false
  );

  assert.equal(
    productSchema.safeParse({
      title: 'Mechanical Keyboard',
      brand: 'Keychron',
      category: 'peripherals',
      type: 'physical',
      platform: 'PC',
      price: 12000,
      image: '/uploads/kb.webp'
    }).success,
    true
  );
  assert.equal(
    productSchema.safeParse({
      title: 'PlayStation 5 Slim',
      brand: 'Sony',
      category: 'consoles',
      type: 'physical',
      platform: 'PS5',
      price: 85000,
      image: 'https://example.com/ps5.png'
    }).success,
    true
  );
  assert.equal(
    productSchema.safeParse({
      title: 'Bad Image Product',
      brand: 'Test',
      category: 'games',
      platform: 'PC',
      price: 1000,
      image: 'javascript:alert(1)'
    }).success,
    false
  );

  assert.equal(
    checkoutSchema.safeParse({
      customer: {
        name: 'Aarav Shrestha',
        email: 'aarav@example.com',
        phone: '9800000000',
        city: 'Kathmandu',
        address: 'New Baneshwor'
      },
      paymentMethod: 'eSewa'
    }).success,
    true
  );

  assert.equal(
    digitalKeysBulkSchema.safeParse({
      productId: 'steam-1000',
      variant: 'NPR 1000',
      keys: ['ABCD-1234-EFGH', 'IJKL-5678-MNOP']
    }).success,
    true
  );
  assert.equal(
    digitalKeysBulkSchema.safeParse({
      productId: 'steam-1000',
      keys: []
    }).success,
    false
  );
});
