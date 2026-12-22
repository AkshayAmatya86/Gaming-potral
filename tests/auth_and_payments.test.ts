import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import {
  cookieOptions,
  csrfGuard,
  isSecureRequest,
  requireAdmin,
  requireAuth,
  SESSION_COOKIE_NAME
} from '../server/middleware/auth.ts';
import { resolveSafeUploadPath } from '../server/middleware/upload.ts';
import { getMissingDbEnvVars } from '../server/db/index.ts';
import {
  communityPostCreateSchema,
  orderStatusSchema,
  paymentStatusSchema,
  promoCreateSchema,
  reviewCreateSchema
} from '../server/validators/schemas.ts';

function mockReq(overrides: Partial<Request> = {}): Request {
  return {
    method: 'POST',
    path: '/orders/checkout',
    baseUrl: '/api',
    headers: {},
    cookies: {},
    secure: false,
    ...overrides
  } as unknown as Request;
}

function mockRes() {
  const state: { statusCode: number; body: unknown } = { statusCode: 200, body: null };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      state.body = payload;
      return res;
    }
  } as unknown as Response;
  return { res, state };
}

test('cookieOptions adapts cleanly between local HTTP dev and HTTPS production', () => {
  const prevEnv = process.env['NODE_ENV'];
  try {
    const httpReq = mockReq({
      secure: false,
      headers: { host: 'localhost:3000' }
    });
    assert.equal(isSecureRequest(httpReq), false);
    const devOpts = cookieOptions(60_000, httpReq);
    assert.equal(devOpts.httpOnly, true);
    assert.equal(devOpts.secure, false);
    assert.equal(devOpts.sameSite, 'lax');

    const httpsProxyReq = mockReq({
      secure: false,
      headers: { host: 'example.run.app', 'x-forwarded-proto': 'https' }
    });
    assert.equal(isSecureRequest(httpsProxyReq), true);
    const prodOpts = cookieOptions(60_000, httpsProxyReq);
    assert.equal(prodOpts.httpOnly, true);
    assert.equal(prodOpts.secure, true);
    assert.equal(prodOpts.sameSite, 'none');
    assert.equal(prodOpts.partitioned, true);
  } finally {
    process.env['NODE_ENV'] = prevEnv;
  }
});

test('csrfGuard blocks cross-site cookie mutations and allows custom header, matching Origin, Bearer, and gateway callbacks', () => {
  // Cross-site POST with session cookie -> 403
  {
    const req = mockReq({
      cookies: { [SESSION_COOKIE_NAME]: 'tok-1234567890123456' },
      headers: { host: 'shop.example.com', origin: 'https://evil.example.com' }
    });
    const { res, state } = mockRes();
    let passed = false;
    csrfGuard(req, res, () => {
      passed = true;
    });
    assert.equal(passed, false);
    assert.equal(state.statusCode, 403);
  }

  // Same-origin header -> allowed
  {
    const req = mockReq({
      cookies: { [SESSION_COOKIE_NAME]: 'tok-1234567890123456' },
      headers: { host: 'shop.example.com', 'x-requested-with': 'GamingPortal' }
    });
    const { res } = mockRes();
    let passed = false;
    csrfGuard(req, res, () => {
      passed = true;
    });
    assert.equal(passed, true);
  }

  // Matching Origin -> allowed
  {
    const req = mockReq({
      cookies: { [SESSION_COOKIE_NAME]: 'tok-1234567890123456' },
      headers: { host: 'shop.example.com', origin: 'https://shop.example.com' }
    });
    const { res } = mockRes();
    let passed = false;
    csrfGuard(req, res, () => {
      passed = true;
    });
    assert.equal(passed, true);
  }

  // Bearer token -> allowed
  {
    const req = mockReq({
      cookies: { [SESSION_COOKIE_NAME]: 'tok-1234567890123456' },
      headers: { authorization: 'Bearer firebase-jwt-token' }
    });
    const { res } = mockRes();
    let passed = false;
    csrfGuard(req, res, () => {
      passed = true;
    });
    assert.equal(passed, true);
  }

  // eSewa callback mounted under /api (req.path strips /api) -> allowed
  {
    const req = mockReq({
      baseUrl: '/api',
      path: '/payments/esewa/callback',
      cookies: { [SESSION_COOKIE_NAME]: 'tok-1234567890123456' },
      headers: { host: 'shop.example.com', origin: 'https://rc-epay.esewa.com.np' }
    });
    const { res } = mockRes();
    let passed = false;
    csrfGuard(req, res, () => {
      passed = true;
    });
    assert.equal(passed, true);
  }
});

test('requireAuth and requireAdmin enforce authentication and role authorization', () => {
  // Unauthenticated -> 401
  {
    const { res, state } = mockRes();
    let passed = false;
    requireAuth(mockReq(), res, () => {
      passed = true;
    });
    assert.equal(passed, false);
    assert.equal(state.statusCode, 401);
  }

  // Customer hitting admin route -> 403
  {
    const req = mockReq({
      authUser: {
        id: 1,
        uid: null,
        name: 'Player',
        email: 'player@example.com',
        handle: 'player',
        role: 'customer',
        emailVerified: true,
        phone: '',
        city: 'Kathmandu',
        address: '',
        bio: '',
        platforms: [],
        favoriteGames: [],
        createdAt: new Date()
      }
    });
    const { res, state } = mockRes();
    let passed = false;
    requireAdmin(req, res, () => {
      passed = true;
    });
    assert.equal(passed, false);
    assert.equal(state.statusCode, 403);
  }

  // Admin hitting admin route -> allowed
  {
    const req = mockReq({
      authUser: {
        id: 2,
        uid: null,
        name: 'Admin',
        email: 'admin@example.com',
        handle: 'admin',
        role: 'admin',
        emailVerified: true,
        phone: '',
        city: 'Kathmandu',
        address: '',
        bio: '',
        platforms: [],
        favoriteGames: [],
        createdAt: new Date()
      }
    });
    const { res } = mockRes();
    let passed = false;
    requireAdmin(req, res, () => {
      passed = true;
    });
    assert.equal(passed, true);
  }
});

test('resolveSafeUploadPath confines filenames inside uploads directory', () => {
  const safe = resolveSafeUploadPath('abc-123.png');
  assert.ok(safe && safe.endsWith('/uploads/abc-123.png'));

  const traversal = resolveSafeUploadPath('../../package.json');
  assert.ok(traversal && traversal.endsWith('/uploads/package.json'));
});

test('eSewa callback signature verification accepts valid HMAC and rejects tampered amounts', async () => {
  const { env } = await import('../server/config/env.ts');
  const { decodeAndVerifyEsewaData } = await import('../server/services/payments.ts');
  const prevCode = env.ESEWA_MERCHANT_CODE;
  const prevSecret = env.ESEWA_SECRET_KEY;
  try {
    const secret = 'test-esewa-secret-key';
    const message = 'transaction_code=TX1,status=COMPLETE,total_amount=1500,transaction_uuid=ORD-1,product_code=EPAYTEST';
    const validSig = crypto.createHmac('sha256', secret).update(message).digest('base64');

    const payloadValid = {
      transaction_code: 'TX1',
      status: 'COMPLETE',
      total_amount: '1500',
      transaction_uuid: 'ORD-1',
      product_code: 'EPAYTEST',
      signed_field_names: 'transaction_code,status,total_amount,transaction_uuid,product_code',
      signature: validSig
    };
    const payloadTampered = { ...payloadValid, total_amount: '1' };

    const encodedValid = Buffer.from(JSON.stringify(payloadValid)).toString('base64');
    const encodedTampered = Buffer.from(JSON.stringify(payloadTampered)).toString('base64');

    env.ESEWA_MERCHANT_CODE = 'EPAYTEST';
    env.ESEWA_SECRET_KEY = secret;
    assert.equal(decodeAndVerifyEsewaData(encodedValid).valid, true);
    assert.equal(decodeAndVerifyEsewaData(encodedTampered).valid, false);
  } finally {
    env.ESEWA_MERCHANT_CODE = prevCode;
    env.ESEWA_SECRET_KEY = prevSecret;
  }
});

test('getMissingDbEnvVars reports missing SQL_* keys accurately', () => {
  const backup = {
    SQL_HOST: process.env['SQL_HOST'],
    SQL_USER: process.env['SQL_USER'],
    SQL_PASSWORD: process.env['SQL_PASSWORD'],
    SQL_DB_NAME: process.env['SQL_DB_NAME']
  };
  try {
    delete process.env['SQL_HOST'];
    assert.ok(getMissingDbEnvVars().includes('SQL_HOST'));
    process.env['SQL_HOST'] = '127.0.0.1';
    process.env['SQL_USER'] = 'u';
    process.env['SQL_PASSWORD'] = 'p';
    process.env['SQL_DB_NAME'] = 'd';
    assert.deepEqual(getMissingDbEnvVars(), []);
  } finally {
    for (const [k, v] of Object.entries(backup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('remaining Zod schemas enforce strict domain rules', () => {
  assert.equal(orderStatusSchema.safeParse({ status: 'Delivered' }).success, true);
  assert.equal(orderStatusSchema.safeParse({ status: 'FakeStatus' }).success, false);
  assert.equal(paymentStatusSchema.safeParse({ paymentStatus: 'Paid' }).success, true);
  assert.equal(paymentStatusSchema.safeParse({ paymentStatus: 'Free' }).success, false);
  assert.equal(promoCreateSchema.safeParse({ code: 'launch10', type: 'percent', value: 10 }).success, true);
  assert.equal(promoCreateSchema.safeParse({ code: 'bad code!', type: 'flat', value: 100 }).success, false);
  assert.equal(reviewCreateSchema.safeParse({ rating: 5, comment: 'Great controller!' }).success, true);
  assert.equal(reviewCreateSchema.safeParse({ rating: 6, comment: 'Too high' }).success, false);
  assert.equal(
    communityPostCreateSchema.safeParse({
      category: 'pc',
      title: 'Best PC Controller?',
      body: 'Looking for low latency wireless options.',
      imageUrl: 'javascript:alert(1)'
    }).success,
    false
  );
});
