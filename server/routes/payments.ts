import { Router } from 'express';
import { and, eq, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { notifications, orders, payments } from '../db/schema.ts';
import { allocateDigitalKeysForOrder } from '../services/orders.ts';
import {
  decodeAndVerifyEsewaData,
  getGatewayStatus,
  verifyEsewaTransactionStatus,
  verifyKhaltiLookup
} from '../services/payments.ts';
import { asyncHandler, parseBody } from '../utils/http.ts';
import { paymentVerifyEsewaSchema, paymentVerifyKhaltiSchema } from '../validators/schemas.ts';

const router = Router();

async function finalizePaidOrder(orderId: string, gatewayRef: string | null, rawPayload: Record<string, unknown>) {
  const transitioned = await db.transaction(async (tx) => {
    const lockRes = await tx.execute(sql`SELECT id, order_id, payment_status, has_physical, status, user_id, payment_method FROM orders WHERE order_id = ${orderId} FOR UPDATE`);
    const locked = lockRes.rows[0] as
      | {
          id: number;
          order_id: string;
          payment_status: string;
          has_physical: boolean;
          status: string;
          user_id: number | null;
          payment_method: string;
        }
      | undefined;
    if (!locked) return { found: false as const, alreadyPaid: false as const };

    // Duplicate callback guard: never re-send notifications or overwrite state if already Paid
    if (locked.payment_status === 'Paid') {
      return { found: true as const, alreadyPaid: true as const };
    }

    await tx
      .update(payments)
      .set({
        status: 'Paid',
        ...(gatewayRef ? { gatewayRef } : {}),
        rawPayload,
        updatedAt: new Date()
      })
      .where(eq(payments.orderDbId, locked.id));

    await tx
      .update(orders)
      .set({
        paymentStatus: 'Paid',
        status: locked.has_physical ? locked.status : 'Delivered',
        updatedAt: new Date()
      })
      .where(eq(orders.id, locked.id));

    await tx.insert(notifications).values({
      scope: 'admin',
      userId: null,
      message: `Payment verified for order ${locked.order_id} (${locked.payment_method}).`
    });
    if (locked.user_id != null) {
      await tx.insert(notifications).values({
        scope: 'user',
        userId: locked.user_id,
        message: `Payment confirmed for order ${locked.order_id}. Digital keys (if any) are now ready in your portal.`
      });
    }
    return { found: true as const, alreadyPaid: false as const };
  });

  if (!transitioned.found) return null;
  // Allocate keys only after Paid status is persisted (idempotent if retried)
  await allocateDigitalKeysForOrder(orderId);
  const [updatedOrder] = await db.select().from(orders).where(eq(orders.orderId, orderId)).limit(1);
  return updatedOrder || null;
}

async function markPaymentFailedIfPending(paymentId: number, orderId: string, rawPayload?: Record<string, unknown>) {
  await db
    .update(payments)
    .set({
      status: 'Failed',
      ...(rawPayload ? { rawPayload } : {}),
      updatedAt: new Date()
    })
    .where(and(eq(payments.id, paymentId), ne(payments.status, 'Paid')));

  await db
    .update(orders)
    .set({ paymentStatus: 'Failed', updatedAt: new Date() })
    .where(and(eq(orders.orderId, orderId), ne(orders.paymentStatus, 'Paid')));
}

router.get('/status', (_req, res) => {
  res.json({ gateways: getGatewayStatus() });
});

router.post(
  '/esewa/verify',
  asyncHandler(async (req, res) => {
    const data = parseBody(paymentVerifyEsewaSchema, req, res);
    if (!data) return;

    let transactionUuid: string | null = null;
    const orderId = data.orderId || '';
    let verifiedPayload: Record<string, unknown> = {};

    if (data.data) {
      const check = decodeAndVerifyEsewaData(data.data);
      if (!check.valid || !check.payload) {
        res.status(400).json({ error: 'Invalid eSewa payment signature.' });
        return;
      }
      transactionUuid = String(check.payload['transaction_uuid'] || '');
      verifiedPayload = check.payload;
    }

    const [paymentRow] = transactionUuid
      ? await db
          .select()
          .from(payments)
          .where(and(eq(payments.transactionUuid, transactionUuid), eq(payments.provider, 'esewa')))
          .limit(1)
      : orderId
        ? await db
            .select()
            .from(payments)
            .where(and(eq(payments.orderId, orderId), eq(payments.provider, 'esewa')))
            .limit(1)
        : [];

    if (!paymentRow) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }
    if (orderId && paymentRow.orderId !== orderId) {
      res.status(400).json({ error: 'Payment reference does not match order.' });
      return;
    }
    if (paymentRow.status === 'Paid') {
      await allocateDigitalKeysForOrder(paymentRow.orderId);
      const [existingOrder] = await db.select().from(orders).where(eq(orders.orderId, paymentRow.orderId)).limit(1);
      res.json({ ok: true, alreadyVerified: true, order: existingOrder || null });
      return;
    }

    const statusCheck = await verifyEsewaTransactionStatus({
      transactionUuid: paymentRow.transactionUuid,
      totalAmount: paymentRow.amount
    });
    const reportedAmount = statusCheck.raw['total_amount'] != null ? Math.round(Number(statusCheck.raw['total_amount'])) : paymentRow.amount;

    if (!statusCheck.ok || reportedAmount !== paymentRow.amount) {
      await markPaymentFailedIfPending(paymentRow.id, paymentRow.orderId, { ...verifiedPayload, statusCheck: statusCheck.raw });
      res.status(400).json({ error: `eSewa payment not completed (${statusCheck.status}).` });
      return;
    }

    const updated = await finalizePaidOrder(
      paymentRow.orderId,
      statusCheck.refId || String(verifiedPayload['transaction_code'] || ''),
      { ...verifiedPayload, statusCheck: statusCheck.raw }
    );
    res.json({ ok: true, order: updated });
  })
);

router.get(
  '/esewa/callback',
  asyncHandler(async (req, res) => {
    const orderId = typeof req.query['order'] === 'string' ? req.query['order'] : '';
    const outcome = typeof req.query['outcome'] === 'string' ? req.query['outcome'] : '';
    const encodedData = typeof req.query['data'] === 'string' ? req.query['data'] : '';

    if (outcome !== 'success' || !encodedData) {
      if (orderId) {
        const [paymentRow] = await db
          .select()
          .from(payments)
          .where(and(eq(payments.orderId, orderId), eq(payments.provider, 'esewa')))
          .limit(1);
        if (paymentRow) {
          await markPaymentFailedIfPending(paymentRow.id, paymentRow.orderId);
        }
      }
      res.redirect(`/customer.html?tab=orders&payment=failed&order=${encodeURIComponent(orderId)}`);
      return;
    }

    const decoded = decodeAndVerifyEsewaData(encodedData);
    if (!decoded.valid || !decoded.payload) {
      res.redirect(`/customer.html?tab=orders&payment=invalid&order=${encodeURIComponent(orderId)}`);
      return;
    }
    const txUuid = String(decoded.payload['transaction_uuid'] || '');
    const [paymentRow] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.transactionUuid, txUuid), eq(payments.provider, 'esewa')))
      .limit(1);
    if (!paymentRow || (orderId && paymentRow.orderId !== orderId)) {
      res.redirect(`/customer.html?tab=orders&payment=notfound`);
      return;
    }
    if (paymentRow.status === 'Paid') {
      res.redirect(`/customer.html?tab=orders&payment=success&order=${encodeURIComponent(paymentRow.orderId)}`);
      return;
    }

    const statusCheck = await verifyEsewaTransactionStatus({
      transactionUuid: paymentRow.transactionUuid,
      totalAmount: paymentRow.amount
    });
    const reportedAmount = statusCheck.raw['total_amount'] != null ? Math.round(Number(statusCheck.raw['total_amount'])) : paymentRow.amount;
    if (!statusCheck.ok || reportedAmount !== paymentRow.amount) {
      res.redirect(`/customer.html?tab=orders&payment=pending&order=${encodeURIComponent(paymentRow.orderId)}`);
      return;
    }

    await finalizePaidOrder(
      paymentRow.orderId,
      statusCheck.refId || String(decoded.payload['transaction_code'] || ''),
      { ...decoded.payload, statusCheck: statusCheck.raw }
    );
    res.redirect(`/customer.html?tab=orders&payment=success&order=${encodeURIComponent(paymentRow.orderId)}`);
  })
);

router.post(
  '/khalti/verify',
  asyncHandler(async (req, res) => {
    const data = parseBody(paymentVerifyKhaltiSchema, req, res);
    if (!data) return;

    const [paymentRow] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.gatewayRef, data.pidx), eq(payments.provider, 'khalti')))
      .limit(1);

    if (!paymentRow) {
      res.status(404).json({ error: 'Payment record not found for that reference.' });
      return;
    }
    if (data.orderId && paymentRow.orderId !== data.orderId) {
      res.status(400).json({ error: 'Payment reference does not match order.' });
      return;
    }
    if (paymentRow.status === 'Paid') {
      await allocateDigitalKeysForOrder(paymentRow.orderId);
      const [existingOrder] = await db.select().from(orders).where(eq(orders.orderId, paymentRow.orderId)).limit(1);
      res.json({ ok: true, alreadyVerified: true, order: existingOrder || null });
      return;
    }

    const lookup = await verifyKhaltiLookup(data.pidx);
    if (!lookup.ok || lookup.amountPaisa !== Math.round(paymentRow.amount * 100)) {
      await markPaymentFailedIfPending(paymentRow.id, paymentRow.orderId, lookup.raw);
      res.status(400).json({ error: `Khalti verification failed (${lookup.status}).` });
      return;
    }

    const updated = await finalizePaidOrder(paymentRow.orderId, lookup.transactionId || data.pidx, lookup.raw);
    res.json({ ok: true, order: updated });
  })
);

router.get(
  '/khalti/callback',
  asyncHandler(async (req, res) => {
    const pidx = typeof req.query['pidx'] === 'string' ? req.query['pidx'] : '';
    const orderId = typeof req.query['order'] === 'string' ? req.query['order'] : '';
    if (!pidx) {
      res.redirect(`/customer.html?tab=orders&payment=failed&order=${encodeURIComponent(orderId)}`);
      return;
    }
    const [paymentRow] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.gatewayRef, pidx), eq(payments.provider, 'khalti')))
      .limit(1);
    if (!paymentRow || (orderId && paymentRow.orderId !== orderId)) {
      res.redirect(`/customer.html?tab=orders&payment=notfound&order=${encodeURIComponent(orderId)}`);
      return;
    }
    if (paymentRow.status === 'Paid') {
      res.redirect(`/customer.html?tab=orders&payment=success&order=${encodeURIComponent(paymentRow.orderId)}`);
      return;
    }
    const lookup = await verifyKhaltiLookup(pidx);
    if (!lookup.ok || lookup.amountPaisa !== Math.round(paymentRow.amount * 100)) {
      await markPaymentFailedIfPending(paymentRow.id, paymentRow.orderId, lookup.raw);
      res.redirect(`/customer.html?tab=orders&payment=failed&order=${encodeURIComponent(paymentRow.orderId)}`);
      return;
    }
    await finalizePaidOrder(paymentRow.orderId, lookup.transactionId || pidx, lookup.raw);
    res.redirect(`/customer.html?tab=orders&payment=success&order=${encodeURIComponent(paymentRow.orderId)}`);
  })
);

export default router;
