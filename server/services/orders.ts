import { and, eq, gte, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  cartItems,
  digitalKeys,
  notifications,
  orderItems,
  orders,
  payments,
  products,
  promoCodes
} from '../db/schema.ts';
import { calculateOrderTotals, type PricedLine } from '../utils/pricing.ts';
import { generateToken, makeOrderId } from '../utils/crypto.ts';
import { buildEsewaPaymentRequest, initiateKhaltiPayment } from './payments.ts';
import { isEsewaConfigured, isKhaltiConfigured } from '../config/env.ts';

export class OrderServiceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function allocateDigitalKeysForOrder(orderId: string): Promise<number> {
  return db.transaction(async (tx) => {
    const [orderRow] = await tx.select().from(orders).where(eq(orders.orderId, orderId)).limit(1);
    if (!orderRow || orderRow.paymentStatus !== 'Paid') return 0;

    const items = await tx.select().from(orderItems).where(eq(orderItems.orderDbId, orderRow.id));
    let assignedCount = 0;

    for (const item of items) {
      if (item.type !== 'digital') continue;
      const existing = await tx
        .select({ id: digitalKeys.id })
        .from(digitalKeys)
        .where(
          and(
            eq(digitalKeys.orderId, orderRow.orderId),
            eq(digitalKeys.productId, item.productId),
            eq(digitalKeys.variant, item.variant)
          )
        );

      const needed = Math.max(0, item.qty - existing.length);
      if (needed <= 0) continue;

      // Atomically claim available digital keys using FOR UPDATE SKIP LOCKED
      const result = await tx.execute(sql`
        SELECT id FROM digital_keys
        WHERE product_id = ${item.productId}
          AND status = 'available'
          AND (variant = ${item.variant} OR variant = 'Standard')
        ORDER BY CASE WHEN variant = ${item.variant} THEN 0 ELSE 1 END, id ASC
        LIMIT ${needed}
        FOR UPDATE SKIP LOCKED
      `);

      const ids = (result.rows as Array<{ id: number }>).map((r) => Number(r.id)).filter(Number.isFinite);
      for (const keyId of ids) {
        await tx
          .update(digitalKeys)
          .set({
            status: 'assigned',
            orderId: orderRow.orderId,
            assignedUserId: orderRow.userId,
            assignedEmail: orderRow.customerEmail,
            assignedAt: new Date()
          })
          .where(eq(digitalKeys.id, keyId));
        assignedCount += 1;
      }
    }
    return assignedCount;
  });
}

export interface PlaceOrderInput {
  userId: number | null;
  guestToken: string | null;
  customer: {
    name: string;
    email: string;
    phone: string;
    city: string;
    address: string;
  };
  paymentMethod: 'Cash on Delivery' | 'eSewa' | 'Khalti';
  promoCode?: string | null;
  directItem?: { productId: string; variant: string; qty: number };
  idempotencyKey?: string;
  baseUrl: string;
}

export async function placeOrder(input: PlaceOrderInput) {
  if (input.paymentMethod === 'eSewa' && !isEsewaConfigured()) {
    throw new OrderServiceError(
      'eSewa payments are not configured yet. Please configure ESEWA_MERCHANT_CODE and ESEWA_SECRET_KEY or choose Cash on Delivery.',
      503
    );
  }
  if (input.paymentMethod === 'Khalti' && !isKhaltiConfigured()) {
    throw new OrderServiceError(
      'Khalti payments are not configured yet. Please configure KHALTI_SECRET_KEY or choose Cash on Delivery.',
      503
    );
  }

  if (input.idempotencyKey) {
    const [existingOrder] = await db
      .select()
      .from(orders)
      .where(eq(orders.idempotencyKey, input.idempotencyKey))
      .limit(1);
    if (existingOrder) {
      const sameOwner =
        (input.userId != null && existingOrder.userId === input.userId) ||
        (input.userId == null && input.guestToken != null && existingOrder.guestToken === input.guestToken);
      if (!sameOwner) {
        throw new OrderServiceError('Idempotency key conflict.', 409);
      }
      const items = await db.select().from(orderItems).where(eq(orderItems.orderDbId, existingOrder.id));
      return { order: { ...existingOrder, items }, paymentAction: null };
    }
  }

  const created = await db.transaction(async (tx) => {
    let rawLines: Array<{ productId: string; variant: string; qty: number }> = [];
    if (input.directItem) {
      rawLines = [input.directItem];
    } else if (input.userId != null) {
      const rows = await tx.select().from(cartItems).where(eq(cartItems.userId, input.userId));
      rawLines = rows.map((r) => ({ productId: r.productId, variant: r.variant, qty: r.qty }));
    } else if (input.guestToken) {
      const rows = await tx
        .select()
        .from(cartItems)
        .where(and(eq(cartItems.guestToken, input.guestToken), isNull(cartItems.userId)));
      rawLines = rows.map((r) => ({ productId: r.productId, variant: r.variant, qty: r.qty }));
    }

    if (!rawLines.length) {
      throw new OrderServiceError('Your cart is empty.', 400);
    }

    const pricedLines: PricedLine[] = [];
    for (const line of rawLines) {
      const [prod] = await tx.select().from(products).where(eq(products.id, line.productId)).limit(1);
      if (!prod || prod.status !== 'Active') {
        throw new OrderServiceError(`Product "${line.productId}" is no longer available.`, 400);
      }

      // Atomic conditional stock decrement to prevent overselling
      const [updatedProd] = await tx
        .update(products)
        .set({
          stockQty: sql`${products.stockQty} - ${line.qty}`,
          stockLabel: sql`CASE WHEN ${products.stockQty} - ${line.qty} <= 0 THEN 'Out of stock' WHEN ${products.stockQty} - ${line.qty} <= 5 THEN 'Low stock' ELSE 'In stock' END`,
          status: sql`CASE WHEN ${products.stockQty} - ${line.qty} <= 0 THEN 'Out of stock' ELSE ${products.status} END`,
          updatedAt: new Date()
        })
        .where(and(eq(products.id, prod.id), gte(products.stockQty, line.qty)))
        .returning();

      if (!updatedProd) {
        throw new OrderServiceError(`Insufficient stock for "${prod.title}". Only ${prod.stockQty} left.`, 409);
      }

      pricedLines.push({
        productId: prod.id,
        title: prod.title,
        price: prod.price,
        type: prod.type,
        variant: line.variant || (Array.isArray(prod.variants) && prod.variants[0]) || 'Standard',
        qty: line.qty
      });
    }

    let promoRow = null;
    if (input.promoCode && input.promoCode.trim()) {
      const codeUpper = input.promoCode.trim().toUpperCase();
      const [found] = await tx.select().from(promoCodes).where(eq(promoCodes.code, codeUpper)).limit(1);
      promoRow = found || null;
      if (!promoRow) {
        throw new OrderServiceError('Invalid promo code.', 400);
      }
    }

    const totals = calculateOrderTotals(pricedLines, promoRow);
    if (promoRow && totals.promoError) {
      throw new OrderServiceError(totals.promoError, 400);
    }

    if (promoRow && totals.promoCode) {
      const [promoUpdated] = await tx
        .update(promoCodes)
        .set({ usedCount: sql`${promoCodes.usedCount} + 1` })
        .where(
          and(
            eq(promoCodes.id, promoRow.id),
            sql`(${promoCodes.maxUses} IS NULL OR ${promoCodes.usedCount} < ${promoCodes.maxUses})`
          )
        )
        .returning({ id: promoCodes.id });
      if (!promoUpdated) {
        throw new OrderServiceError('This promo code has reached its usage limit.', 409);
      }
    }

    const orderId = makeOrderId();
    const [orderRow] = await tx
      .insert(orders)
      .values({
        orderId,
        userId: input.userId,
        guestToken: input.userId ? null : input.guestToken,
        customerName: input.customer.name,
        customerEmail: input.customer.email.toLowerCase(),
        customerPhone: input.customer.phone,
        customerCity: input.customer.city,
        customerAddress: input.customer.address,
        paymentMethod: input.paymentMethod,
        paymentStatus: 'Pending',
        status: 'In warehouse',
        subtotal: totals.subtotal,
        discount: totals.discount,
        promoCode: totals.promoCode,
        deliveryFee: totals.deliveryFee,
        total: totals.total,
        hasPhysical: totals.hasPhysical,
        idempotencyKey: input.idempotencyKey || null
      })
      .returning();

    if (!orderRow) throw new OrderServiceError('Could not create order.', 500);

    const insertedItems = await tx
      .insert(orderItems)
      .values(
        pricedLines.map((l) => ({
          orderDbId: orderRow.id,
          productId: l.productId,
          title: l.title,
          price: l.price,
          type: l.type,
          variant: l.variant,
          qty: l.qty
        }))
      )
      .returning();

    const transactionUuid = `${orderRow.orderId}-${generateToken(6)}`;
    const provider =
      input.paymentMethod === 'eSewa' ? 'esewa' : input.paymentMethod === 'Khalti' ? 'khalti' : 'cod';

    await tx.insert(payments).values({
      orderDbId: orderRow.id,
      orderId: orderRow.orderId,
      provider,
      transactionUuid,
      amount: orderRow.total,
      status: 'Pending'
    });

    // Clear cart only after order rows persist
    if (!input.directItem) {
      if (input.userId != null) {
        await tx.delete(cartItems).where(eq(cartItems.userId, input.userId));
      } else if (input.guestToken) {
        await tx
          .delete(cartItems)
          .where(and(eq(cartItems.guestToken, input.guestToken), isNull(cartItems.userId)));
      }
    }

    // Create admin & customer notifications
    await tx.insert(notifications).values({
      scope: 'admin',
      userId: null,
      message: `New order ${orderRow.orderId} (${input.paymentMethod}) — Rs. ${orderRow.total.toLocaleString('en-IN')}`
    });
    if (input.userId != null) {
      await tx.insert(notifications).values({
        scope: 'user',
        userId: input.userId,
        message: `Order ${orderRow.orderId} received. Total: Rs. ${orderRow.total.toLocaleString('en-IN')}.`
      });
    }

    return { order: orderRow, items: insertedItems, transactionUuid };
  });

  let paymentAction:
    | { type: 'esewa_form'; actionUrl: string; fields: Record<string, string> }
    | { type: 'redirect'; url: string }
    | null = null;

  if (input.paymentMethod === 'eSewa') {
    const reqPayload = buildEsewaPaymentRequest({
      orderId: created.order.orderId,
      transactionUuid: created.transactionUuid,
      amount: created.order.total,
      baseUrl: input.baseUrl
    });
    paymentAction = {
      type: 'esewa_form',
      actionUrl: reqPayload.actionUrl,
      fields: reqPayload.fields
    };
  } else if (input.paymentMethod === 'Khalti') {
    const init = await initiateKhaltiPayment({
      orderId: created.order.orderId,
      amountNpr: created.order.total,
      customerName: created.order.customerName,
      customerEmail: created.order.customerEmail,
      customerPhone: created.order.customerPhone,
      baseUrl: input.baseUrl
    });
    await db
      .update(payments)
      .set({ gatewayRef: init.pidx, rawPayload: init.raw, updatedAt: new Date() })
      .where(eq(payments.transactionUuid, created.transactionUuid));
    paymentAction = { type: 'redirect', url: init.paymentUrl };
  }

  return {
    order: {
      ...created.order,
      items: created.items
    },
    paymentAction
  };
}
