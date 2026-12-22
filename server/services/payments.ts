import crypto from 'node:crypto';
import { env, isEsewaConfigured, isKhaltiConfigured } from '../config/env.ts';

export interface GatewayStatus {
  cod: { configured: true; label: string };
  esewa: { configured: boolean; label: string; mode: 'sandbox' | 'live' };
  khalti: { configured: boolean; label: string; mode: 'sandbox' | 'live' };
}

export const getGatewayStatus = (): GatewayStatus => ({
  cod: { configured: true, label: 'Cash on Delivery' },
  esewa: {
    configured: isEsewaConfigured(),
    label: 'eSewa ePay v2',
    mode: env.ESEWA_BASE_URL.includes('rc-') || env.ESEWA_BASE_URL.includes('uat.') ? 'sandbox' : 'live'
  },
  khalti: {
    configured: isKhaltiConfigured(),
    label: 'Khalti ePayment v2',
    mode: env.KHALTI_BASE_URL.includes('a.khalti.com') || env.KHALTI_BASE_URL.includes('dev.khalti.com') ? 'sandbox' : 'live'
  }
});

export function buildEsewaSignature(params: {
  totalAmount: string;
  transactionUuid: string;
  productCode: string;
  secretKey: string;
}): string {
  const message = `total_amount=${params.totalAmount},transaction_uuid=${params.transactionUuid},product_code=${params.productCode}`;
  return crypto.createHmac('sha256', params.secretKey).update(message).digest('base64');
}

export interface EsewaInitPayload {
  configured: boolean;
  actionUrl: string;
  fields: Record<string, string>;
}

export function buildEsewaPaymentRequest(opts: {
  orderId: string;
  transactionUuid: string;
  amount: number;
  baseUrl: string;
}): EsewaInitPayload {
  if (!isEsewaConfigured()) {
    throw new Error('eSewa merchant credentials are not configured yet.');
  }
  const totalAmount = String(Math.round(opts.amount));
  const productCode = env.ESEWA_MERCHANT_CODE;
  const signedFieldNames = 'total_amount,transaction_uuid,product_code';
  const signature = buildEsewaSignature({
    totalAmount,
    transactionUuid: opts.transactionUuid,
    productCode,
    secretKey: env.ESEWA_SECRET_KEY
  });

  const cleanBase = opts.baseUrl.replace(/\/+$/, '');
  return {
    configured: true,
    actionUrl: `${env.ESEWA_BASE_URL}/api/epay/main/v2/form`,
    fields: {
      amount: totalAmount,
      tax_amount: '0',
      total_amount: totalAmount,
      transaction_uuid: opts.transactionUuid,
      product_code: productCode,
      product_service_charge: '0',
      product_delivery_charge: '0',
      success_url: `${cleanBase}/api/payments/esewa/callback?order=${encodeURIComponent(opts.orderId)}&outcome=success`,
      failure_url: `${cleanBase}/api/payments/esewa/callback?order=${encodeURIComponent(opts.orderId)}&outcome=failure`,
      signed_field_names: signedFieldNames,
      signature
    }
  };
}

export function decodeAndVerifyEsewaData(encodedData: string): {
  valid: boolean;
  payload: Record<string, unknown> | null;
} {
  if (!isEsewaConfigured()) return { valid: false, payload: null };
  try {
    const jsonStr = Buffer.from(encodedData, 'base64').toString('utf8');
    const payload = JSON.parse(jsonStr) as Record<string, unknown>;
    const signedNames = String(payload['signed_field_names'] || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const receivedSig = String(payload['signature'] || '');
    if (!signedNames.length || !receivedSig) return { valid: false, payload };

    const message = signedNames.map((name) => `${name}=${String(payload[name] ?? '')}`).join(',');
    const expectedSig = crypto
      .createHmac('sha256', env.ESEWA_SECRET_KEY)
      .update(message)
      .digest('base64');

    const a = Buffer.from(receivedSig);
    const b = Buffer.from(expectedSig);
    const valid = a.length === b.length && crypto.timingSafeEqual(a, b);
    return { valid, payload };
  } catch {
    return { valid: false, payload: null };
  }
}

export async function verifyEsewaTransactionStatus(opts: {
  transactionUuid: string;
  totalAmount: number;
}): Promise<{ ok: boolean; status: string; refId: string | null; raw: Record<string, unknown> }> {
  if (!isEsewaConfigured()) {
    return { ok: false, status: 'NOT_CONFIGURED', refId: null, raw: {} };
  }
  const url = new URL(`${env.ESEWA_STATUS_URL}/api/epay/transaction/status/`);
  url.searchParams.set('product_code', env.ESEWA_MERCHANT_CODE);
  url.searchParams.set('total_amount', String(Math.round(opts.totalAmount)));
  url.searchParams.set('transaction_uuid', opts.transactionUuid);

  const response = await fetch(url.toString(), { method: 'GET' });
  const raw = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  const status = String(raw['status'] || '').toUpperCase();
  const refId = raw['ref_id'] ? String(raw['ref_id']) : null;
  return { ok: response.ok && status === 'COMPLETE', status, refId, raw };
}

export async function initiateKhaltiPayment(opts: {
  orderId: string;
  amountNpr: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  baseUrl: string;
}): Promise<{ pidx: string; paymentUrl: string; raw: Record<string, unknown> }> {
  if (!isKhaltiConfigured()) {
    throw new Error('Khalti merchant credentials are not configured yet.');
  }
  const cleanBase = opts.baseUrl.replace(/\/+$/, '');
  const response = await fetch(`${env.KHALTI_BASE_URL}/epayment/initiate/`, {
    method: 'POST',
    headers: {
      Authorization: `Key ${env.KHALTI_SECRET_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      return_url: `${cleanBase}/api/payments/khalti/callback?order=${encodeURIComponent(opts.orderId)}`,
      website_url: cleanBase,
      amount: Math.round(opts.amountNpr * 100), // paisa
      purchase_order_id: opts.orderId,
      purchase_order_name: `Gaming Portal Order ${opts.orderId}`,
      customer_info: {
        name: opts.customerName,
        email: opts.customerEmail,
        phone: opts.customerPhone
      }
    })
  });
  const raw = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || !raw['pidx'] || !raw['payment_url']) {
    throw new Error(String(raw['detail'] || 'Failed to initiate Khalti payment.'));
  }
  return {
    pidx: String(raw['pidx']),
    paymentUrl: String(raw['payment_url']),
    raw
  };
}

export async function verifyKhaltiLookup(pidx: string): Promise<{
  ok: boolean;
  status: string;
  amountPaisa: number;
  transactionId: string | null;
  raw: Record<string, unknown>;
}> {
  if (!isKhaltiConfigured()) {
    return { ok: false, status: 'NOT_CONFIGURED', amountPaisa: 0, transactionId: null, raw: {} };
  }
  const response = await fetch(`${env.KHALTI_BASE_URL}/epayment/lookup/`, {
    method: 'POST',
    headers: {
      Authorization: `Key ${env.KHALTI_SECRET_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ pidx })
  });
  const raw = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  const status = String(raw['status'] || '');
  const amountPaisa = Number(raw['total_amount'] || 0);
  const transactionId = raw['transaction_id'] ? String(raw['transaction_id']) : null;
  return { ok: response.ok && status === 'Completed', status, amountPaisa, transactionId, raw };
}
