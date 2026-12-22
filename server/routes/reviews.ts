import { Router } from 'express';
import { and, desc, eq, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { orderItems, orders, products, reviews } from '../db/schema.ts';
import { requireAuth } from '../middleware/auth.ts';
import { asyncHandler, paramStr, parseBody } from '../utils/http.ts';
import { reviewCreateSchema, reviewUpdateSchema } from '../validators/schemas.ts';

const router = Router();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const productId = typeof req.query['productId'] === 'string' ? req.query['productId'].trim() : '';
    const rows = productId
      ? await db.select().from(reviews).where(eq(reviews.productId, productId)).orderBy(desc(reviews.createdAt))
      : await db.select().from(reviews).orderBy(desc(reviews.createdAt)).limit(100);
    res.json({ reviews: rows });
  })
);

router.post(
  '/product/:productId',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const productId = paramStr(req, 'productId');
    const data = parseBody(reviewCreateSchema, req, res);
    if (!data) return;

    const [prod] = await db.select({ id: products.id }).from(products).where(eq(products.id, productId)).limit(1);
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    // Determine verifiedPurchase server-side from actual paid or delivered orders
    const buyerCond = req.authUser.emailVerified
      ? or(eq(orders.userId, req.authUser.id), eq(orders.customerEmail, req.authUser.email.toLowerCase()))
      : eq(orders.userId, req.authUser.id);
    const bought = await db
      .select({ id: orders.id })
      .from(orders)
      .innerJoin(orderItems, eq(orderItems.orderDbId, orders.id))
      .where(
        and(
          eq(orderItems.productId, productId),
          buyerCond,
          or(eq(orders.paymentStatus, 'Paid'), eq(orders.status, 'Delivered'))
        )
      )
      .limit(1);

    const [created] = await db
      .insert(reviews)
      .values({
        productId,
        userId: req.authUser.id,
        author: req.authUser.name,
        rating: data.rating,
        comment: data.comment,
        verifiedPurchase: Boolean(bought[0])
      })
      .returning();

    res.status(201).json({
      review: created
        ? {
            ...created,
            date: created.createdAt
          }
        : null
    });
  })
);

router.patch(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const id = Number.parseInt(paramStr(req, 'id'), 10);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid review ID.' });
      return;
    }
    const data = parseBody(reviewUpdateSchema, req, res);
    if (!data) return;

    const [existing] = await db.select().from(reviews).where(eq(reviews.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Review not found.' });
      return;
    }
    if (existing.userId !== req.authUser.id && req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'You can only edit your own reviews.' });
      return;
    }

    const [updated] = await db
      .update(reviews)
      .set({
        ...(data.rating !== undefined ? { rating: data.rating } : {}),
        ...(data.comment !== undefined ? { comment: data.comment } : {}),
        updatedAt: new Date()
      })
      .where(eq(reviews.id, id))
      .returning();

    res.json({ review: updated });
  })
);

router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const id = Number.parseInt(paramStr(req, 'id'), 10);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid review ID.' });
      return;
    }

    const [existing] = await db.select().from(reviews).where(eq(reviews.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Review not found.' });
      return;
    }
    if (existing.userId !== req.authUser.id && req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'You can only delete your own reviews.' });
      return;
    }

    await db.delete(reviews).where(eq(reviews.id, id));
    res.json({ ok: true });
  })
);

export default router;
