import { Router } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  communityPosts,
  communityReports,
  digitalKeys,
  notifications,
  orderItems,
  orders,
  payments,
  products,
  promoCodes,
  reviews,
  shipments,
  users
} from '../db/schema.ts';
import { requireAdmin } from '../middleware/auth.ts';
import { allocateDigitalKeysForOrder } from '../services/orders.ts';
import { makeShortId, sanitizeUser } from '../utils/crypto.ts';
import { asyncHandler, paramStr, parseBody } from '../utils/http.ts';
import {
  digitalKeysBulkSchema,
  orderStatusSchema,
  paymentStatusSchema,
  promoCreateSchema,
  shipmentSchema,
  shipmentUpdateSchema
} from '../validators/schemas.ts';

const router = Router();
router.use(requireAdmin);

router.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const [prodCount] = await db.select({ count: sql<number>`count(*)::int` }).from(products);
    const [orderCount] = await db.select({ count: sql<number>`count(*)::int` }).from(orders);
    const [customerCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'customer'));
    const [revenueRow] = await db
      .select({ total: sql<number>`coalesce(sum(${orders.total}), 0)::int` })
      .from(orders)
      .where(sql`${orders.status} <> 'Cancelled'`);
    const [reviewCount] = await db.select({ count: sql<number>`count(*)::int` }).from(reviews);
    const [postCount] = await db.select({ count: sql<number>`count(*)::int` }).from(communityPosts);
    const [paymentCount] = await db.select({ count: sql<number>`count(*)::int` }).from(payments);
    const [keyAvailable] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(digitalKeys)
      .where(eq(digitalKeys.status, 'available'));
    const [keyAssigned] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(digitalKeys)
      .where(eq(digitalKeys.status, 'assigned'));
    const [openReports] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(communityReports)
      .where(eq(communityReports.status, 'open'));

    const salesByCategory = await db
      .select({
        category: products.categoryLabel,
        units: sql<number>`coalesce(sum(${orderItems.qty}), 0)::int`,
        revenue: sql<number>`coalesce(sum(${orderItems.qty} * ${orderItems.price}), 0)::int`
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderDbId, orders.id))
      .leftJoin(products, eq(orderItems.productId, products.id))
      .where(sql`${orders.status} <> 'Cancelled'`)
      .groupBy(products.categoryLabel);

    res.json({
      stats: {
        products: Number(prodCount?.count ?? 0),
        orders: Number(orderCount?.count ?? 0),
        customers: Number(customerCount?.count ?? 0),
        revenue: Number(revenueRow?.total ?? 0),
        reviews: Number(reviewCount?.count ?? 0),
        communityPosts: Number(postCount?.count ?? 0),
        payments: Number(paymentCount?.count ?? 0),
        digitalKeysAvailable: Number(keyAvailable?.count ?? 0),
        digitalKeysAssigned: Number(keyAssigned?.count ?? 0),
        openReports: Number(openReports?.count ?? 0)
      },
      salesByCategory
    });
  })
);

router.get(
  '/orders',
  asyncHandler(async (_req, res) => {
    const rows = await db.select().from(orders).orderBy(desc(orders.createdAt));
    const enriched = [];
    for (const o of rows) {
      const items = await db.select().from(orderItems).where(eq(orderItems.orderDbId, o.id));
      const [pay] = await db.select().from(payments).where(eq(payments.orderDbId, o.id)).limit(1);
      enriched.push({
        ...o,
        items,
        paymentRef: pay?.gatewayRef || null
      });
    }
    res.json({ orders: enriched });
  })
);

router.patch(
  '/orders/:orderId/status',
  asyncHandler(async (req, res) => {
    const orderId = paramStr(req, 'orderId');
    const data = parseBody(orderStatusSchema, req, res);
    if (!data) return;

    const result = await db.transaction(async (tx) => {
      const lockRes = await tx.execute(sql`SELECT id, order_id, status, payment_status, user_id FROM orders WHERE order_id = ${orderId} FOR UPDATE`);
      const existing = lockRes.rows[0] as
        | { id: number; order_id: string; status: string; payment_status: string; user_id: number | null }
        | undefined;
      if (!existing) return null;

      const [updated] = await tx
        .update(orders)
        .set({ status: data.status, updatedAt: new Date() })
        .where(eq(orders.id, existing.id))
        .returning();

      // Restore physical/digital stock atomically when transitioning into Cancelled
      if (data.status === 'Cancelled' && existing.status !== 'Cancelled') {
        const items = await tx.select().from(orderItems).where(eq(orderItems.orderDbId, existing.id));
        for (const item of items) {
          await tx
            .update(products)
            .set({
              stockQty: sql`${products.stockQty} + ${item.qty}`,
              stockLabel: sql`CASE WHEN ${products.stockQty} + ${item.qty} <= 0 THEN 'Out of stock' WHEN ${products.stockQty} + ${item.qty} <= 5 THEN 'Low stock' ELSE 'In stock' END`,
              status: sql`CASE WHEN ${products.status} = 'Out of stock' AND ${products.stockQty} + ${item.qty} > 0 THEN 'Active' ELSE ${products.status} END`,
              updatedAt: new Date()
            })
            .where(eq(products.id, item.productId));
        }
      }

      if (existing.user_id != null && existing.status !== data.status) {
        await tx.insert(notifications).values({
          scope: 'user',
          userId: existing.user_id,
          message: `Your order ${existing.order_id} status is now: ${data.status}.`
        });
      }
      return updated;
    });

    if (!result) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (data.status === 'Delivered' && result.paymentStatus === 'Paid') {
      await allocateDigitalKeysForOrder(result.orderId);
    }

    res.json({ order: result });
  })
);

router.patch(
  '/orders/:orderId/payment-status',
  asyncHandler(async (req, res) => {
    const orderId = paramStr(req, 'orderId');
    const data = parseBody(paymentStatusSchema, req, res);
    if (!data) return;

    const result = await db.transaction(async (tx) => {
      const lockRes = await tx.execute(sql`SELECT id, order_id, status, payment_status, has_physical, user_id FROM orders WHERE order_id = ${orderId} FOR UPDATE`);
      const existing = lockRes.rows[0] as
        | { id: number; order_id: string; status: string; payment_status: string; has_physical: boolean; user_id: number | null }
        | undefined;
      if (!existing) return null;

      const nextStatus =
        data.paymentStatus === 'Paid' && !existing.has_physical && existing.status === 'In warehouse'
          ? 'Delivered'
          : existing.status;

      const [updated] = await tx
        .update(orders)
        .set({ paymentStatus: data.paymentStatus, status: nextStatus, updatedAt: new Date() })
        .where(eq(orders.id, existing.id))
        .returning();

      await tx
        .update(payments)
        .set({ status: data.paymentStatus, updatedAt: new Date() })
        .where(eq(payments.orderDbId, existing.id));

      if (existing.user_id != null && existing.payment_status !== data.paymentStatus) {
        await tx.insert(notifications).values({
          scope: 'user',
          userId: existing.user_id,
          message:
            data.paymentStatus === 'Paid'
              ? `Payment confirmed for order ${existing.order_id}. Any digital keys are now available in your portal.`
              : `Payment status for order ${existing.order_id} updated to: ${data.paymentStatus}.`
        });
      }
      return updated;
    });

    if (!result) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    let keysAllocated = 0;
    if (data.paymentStatus === 'Paid') {
      keysAllocated = await allocateDigitalKeysForOrder(result.orderId);
    }

    res.json({ order: result, keysAllocated });
  })
);

router.get(
  '/customers',
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.role, 'customer'))
      .orderBy(desc(users.createdAt));

    const orderAgg = await db
      .select({
        email: orders.customerEmail,
        ordersCount: sql<number>`count(*)::int`,
        spent: sql<number>`coalesce(sum(${orders.total}), 0)::int`
      })
      .from(orders)
      .where(sql`${orders.status} <> 'Cancelled'`)
      .groupBy(orders.customerEmail);

    const aggMap = new Map(orderAgg.map((a) => [a.email.toLowerCase(), a]));
    res.json({
      customers: rows.map((u) => {
        const stats = aggMap.get(u.email.toLowerCase());
        return {
          ...sanitizeUser(u),
          ordersCount: Number(stats?.ordersCount ?? 0),
          totalSpent: Number(stats?.spent ?? 0)
        };
      })
    });
  })
);

router.get(
  '/payments',
  asyncHandler(async (_req, res) => {
    const rows = await db.select().from(payments).orderBy(desc(payments.createdAt));
    res.json({
      payments: rows.map((p) => ({
        id: p.id,
        orderId: p.orderId,
        provider: p.provider,
        transactionUuid: p.transactionUuid,
        gatewayRef: p.gatewayRef,
        amount: p.amount,
        status: p.status,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt
      }))
    });
  })
);

router.get(
  '/reports',
  asyncHandler(async (_req, res) => {
    const topProducts = await db
      .select({
        productId: orderItems.productId,
        title: orderItems.title,
        units: sql<number>`coalesce(sum(${orderItems.qty}), 0)::int`,
        revenue: sql<number>`coalesce(sum(${orderItems.qty} * ${orderItems.price}), 0)::int`
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderDbId, orders.id))
      .where(sql`${orders.status} <> 'Cancelled'`)
      .groupBy(orderItems.productId, orderItems.title)
      .orderBy(desc(sql`sum(${orderItems.qty} * ${orderItems.price})`))
      .limit(10);

    const byPayment = await db
      .select({
        method: orders.paymentMethod,
        count: sql<number>`count(*)::int`,
        total: sql<number>`coalesce(sum(${orders.total}), 0)::int`
      })
      .from(orders)
      .where(sql`${orders.status} <> 'Cancelled'`)
      .groupBy(orders.paymentMethod);

    res.json({ topProducts, byPayment });
  })
);

// Shipments & Factory Supply
router.get(
  '/shipments',
  asyncHandler(async (_req, res) => {
    const rows = await db.select().from(shipments).orderBy(desc(shipments.createdAt));
    res.json({ shipments: rows });
  })
);

router.post(
  '/shipments',
  asyncHandler(async (req, res) => {
    const data = parseBody(shipmentSchema, req, res);
    if (!data) return;

    const [prod] = await db.select().from(products).where(eq(products.id, data.productId)).limit(1);
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(shipments)
        .values({
          id: makeShortId('SHP').toUpperCase(),
          productId: prod.id,
          productTitle: prod.title,
          factory: data.factory,
          destination: data.destination,
          qty: data.qty,
          eta: data.eta,
          status: data.status
        })
        .returning();

      if (data.status === 'Arrived') {
        await tx
          .update(products)
          .set({
            stockQty: sql`${products.stockQty} + ${data.qty}`,
            stockLabel: 'In stock',
            status: 'Active',
            updatedAt: new Date()
          })
          .where(eq(products.id, prod.id));
      }
      return row;
    });

    res.status(201).json({ shipment: created });
  })
);

router.patch(
  '/shipments/:id',
  asyncHandler(async (req, res) => {
    const id = paramStr(req, 'id');
    const data = parseBody(shipmentUpdateSchema, req, res);
    if (!data) return;

    const result = await db.transaction(async (tx) => {
      const lockRes = await tx.execute(sql`SELECT id, product_id, product_title, qty, status FROM shipments WHERE id = ${id} FOR UPDATE`);
      const existing = lockRes.rows[0] as
        | { id: string; product_id: string; product_title: string; qty: number; status: string }
        | undefined;
      if (!existing) return null;

      const [updated] = await tx
        .update(shipments)
        .set({
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.eta !== undefined ? { eta: data.eta } : {}),
          ...(data.destination !== undefined ? { destination: data.destination } : {}),
          updatedAt: new Date()
        })
        .where(eq(shipments.id, id))
        .returning();

      // Auto-restock product atomically when shipment arrives
      if (data.status === 'Arrived' && existing.status !== 'Arrived') {
        await tx
          .update(products)
          .set({
            stockQty: sql`${products.stockQty} + ${existing.qty}`,
            stockLabel: 'In stock',
            status: 'Active',
            updatedAt: new Date()
          })
          .where(eq(products.id, existing.product_id));

        await tx.insert(notifications).values({
          scope: 'admin',
          userId: null,
          message: `Shipment ${existing.id} arrived (+${existing.qty} units added to ${existing.product_title}).`
        });
      }
      return updated;
    });

    if (!result) {
      res.status(404).json({ error: 'Shipment not found.' });
      return;
    }
    res.json({ shipment: result });
  })
);

router.delete(
  '/shipments/:id',
  asyncHandler(async (req, res) => {
    const id = paramStr(req, 'id');
    const [deleted] = await db.delete(shipments).where(eq(shipments.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Shipment not found.' });
      return;
    }
    res.json({ ok: true });
  })
);

// Digital Keys Management
router.get(
  '/digital-keys',
  asyncHandler(async (req, res) => {
    const productId = typeof req.query['productId'] === 'string' ? req.query['productId'].trim() : '';
    const rows = productId
      ? await db.select().from(digitalKeys).where(eq(digitalKeys.productId, productId)).orderBy(desc(digitalKeys.createdAt))
      : await db.select().from(digitalKeys).orderBy(desc(digitalKeys.createdAt)).limit(500);

    // Mask assigned key values slightly or show metadata cleanly
    res.json({
      keys: rows.map((k) => ({
        id: k.id,
        productId: k.productId,
        variant: k.variant,
        status: k.status,
        orderId: k.orderId,
        assignedEmail: k.assignedEmail,
        assignedAt: k.assignedAt,
        createdAt: k.createdAt,
        keyPreview: k.keyValue.length > 6 ? `${k.keyValue.slice(0, 3)}••••${k.keyValue.slice(-3)}` : '••••••'
      }))
    });
  })
);

router.post(
  '/digital-keys',
  asyncHandler(async (req, res) => {
    const data = parseBody(digitalKeysBulkSchema, req, res);
    if (!data) return;

    const [prod] = await db.select().from(products).where(eq(products.id, data.productId)).limit(1);
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const uniqueKeys = [...new Set(data.keys.map((k) => k.trim()).filter(Boolean))];
    let added = 0;

    await db.transaction(async (tx) => {
      for (const keyValue of uniqueKeys) {
        const resInsert = await tx
          .insert(digitalKeys)
          .values({
            productId: prod.id,
            variant: data.variant || 'Standard',
            keyValue,
            status: 'available'
          })
          .onConflictDoNothing()
          .returning({ id: digitalKeys.id });
        if (resInsert[0]) added += 1;
      }

      if (prod.type === 'digital' && added > 0) {
        const [avail] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(digitalKeys)
          .where(and(eq(digitalKeys.productId, prod.id), eq(digitalKeys.status, 'available')));
        const nextQty = Math.max(prod.stockQty, Number(avail?.count ?? 0));
        await tx
          .update(products)
          .set({
            stockQty: nextQty,
            stockLabel: nextQty > 5 ? 'In stock' : nextQty > 0 ? 'Low stock' : 'Out of stock',
            status: nextQty > 0 && prod.status === 'Out of stock' ? 'Active' : prod.status,
            updatedAt: new Date()
          })
          .where(eq(products.id, prod.id));
      }
    });

    res.status(201).json({ added, skipped: uniqueKeys.length - added });
  })
);

router.delete(
  '/digital-keys/:id',
  asyncHandler(async (req, res) => {
    const id = Number.parseInt(paramStr(req, 'id'), 10);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid key ID.' });
      return;
    }
    const [existing] = await db.select().from(digitalKeys).where(eq(digitalKeys.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Key not found.' });
      return;
    }
    if (existing.status !== 'available') {
      res.status(409).json({ error: 'Cannot delete a key that has already been assigned to an order.' });
      return;
    }
    await db.transaction(async (tx) => {
      await tx.delete(digitalKeys).where(eq(digitalKeys.id, id));
      const [prod] = await tx.select().from(products).where(eq(products.id, existing.productId)).limit(1);
      if (prod && prod.type === 'digital' && prod.stockQty > 0) {
        await tx
          .update(products)
          .set({
            stockQty: sql`GREATEST(0, ${products.stockQty} - 1)`,
            stockLabel: sql`CASE WHEN GREATEST(0, ${products.stockQty} - 1) <= 0 THEN 'Out of stock' WHEN GREATEST(0, ${products.stockQty} - 1) <= 5 THEN 'Low stock' ELSE 'In stock' END`,
            updatedAt: new Date()
          })
          .where(eq(products.id, prod.id));
      }
    });
    res.json({ ok: true });
  })
);

// Promo Codes
router.get(
  '/promo-codes',
  asyncHandler(async (_req, res) => {
    const rows = await db.select().from(promoCodes).orderBy(desc(promoCodes.createdAt));
    res.json({ promoCodes: rows });
  })
);

router.post(
  '/promo-codes',
  asyncHandler(async (req, res) => {
    const data = parseBody(promoCreateSchema, req, res);
    if (!data) return;

    const codeUpper = data.code.toUpperCase();
    const [existing] = await db.select({ id: promoCodes.id }).from(promoCodes).where(eq(promoCodes.code, codeUpper)).limit(1);
    if (existing) {
      res.status(409).json({ error: 'A promo code with that code already exists.' });
      return;
    }

    const [created] = await db
      .insert(promoCodes)
      .values({
        code: codeUpper,
        type: data.type,
        value: data.value,
        minSubtotal: data.minSubtotal,
        active: data.active,
        maxUses: data.maxUses ?? null,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : null
      })
      .returning();

    res.status(201).json({ promoCode: created });
  })
);

router.delete(
  '/promo-codes/:id',
  asyncHandler(async (req, res) => {
    const id = Number.parseInt(paramStr(req, 'id'), 10);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid promo code ID.' });
      return;
    }
    await db.delete(promoCodes).where(eq(promoCodes.id, id));
    res.json({ ok: true });
  })
);

// Reviews moderation
router.get(
  '/reviews',
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({
        id: reviews.id,
        productId: reviews.productId,
        productTitle: products.title,
        author: reviews.author,
        rating: reviews.rating,
        comment: reviews.comment,
        verifiedPurchase: reviews.verifiedPurchase,
        createdAt: reviews.createdAt
      })
      .from(reviews)
      .leftJoin(products, eq(reviews.productId, products.id))
      .orderBy(desc(reviews.createdAt));
    res.json({ reviews: rows });
  })
);

router.delete(
  '/reviews/:id',
  asyncHandler(async (req, res) => {
    const id = Number.parseInt(paramStr(req, 'id'), 10);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid review ID.' });
      return;
    }
    await db.delete(reviews).where(eq(reviews.id, id));
    res.json({ ok: true });
  })
);

// Community moderation
router.get(
  '/moderation/reports',
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({
        id: communityReports.id,
        postId: communityReports.postId,
        postTitle: communityPosts.title,
        postAuthor: communityPosts.authorHandle,
        reason: communityReports.reason,
        note: communityReports.note,
        status: communityReports.status,
        createdAt: communityReports.createdAt
      })
      .from(communityReports)
      .leftJoin(communityPosts, eq(communityReports.postId, communityPosts.id))
      .orderBy(desc(communityReports.createdAt));
    res.json({ reports: rows });
  })
);

router.post(
  '/moderation/reports/:id/dismiss',
  asyncHandler(async (req, res) => {
    const id = paramStr(req, 'id');
    await db.update(communityReports).set({ status: 'dismissed' }).where(eq(communityReports.id, id));
    res.json({ ok: true });
  })
);

router.delete(
  '/moderation/posts/:id',
  asyncHandler(async (req, res) => {
    const id = paramStr(req, 'id');
    await db.delete(communityPosts).where(eq(communityPosts.id, id));
    res.json({ ok: true });
  })
);

// Admin notifications
router.get(
  '/notifications',
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.scope, 'admin'))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    res.json({ notifications: rows });
  })
);

router.post(
  '/notifications/read-all',
  asyncHandler(async (_req, res) => {
    await db.update(notifications).set({ read: true }).where(eq(notifications.scope, 'admin'));
    res.json({ ok: true });
  })
);

router.delete(
  '/notifications',
  asyncHandler(async (_req, res) => {
    await db.delete(notifications).where(eq(notifications.scope, 'admin'));
    res.json({ ok: true });
  })
);

export default router;
