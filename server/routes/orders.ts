import { Router } from 'express';
import { and, desc, eq, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { digitalKeys, orderItems, orders, trackerItems } from '../db/schema.ts';
import { ensureGuestToken, requireAuth } from '../middleware/auth.ts';
import { OrderServiceError, placeOrder } from '../services/orders.ts';
import { asyncHandler, getPublicBaseUrl, paramStr, parseBody } from '../utils/http.ts';
import { checkoutSchema, trackerCreateSchema, trackerUpdateSchema } from '../validators/schemas.ts';

const router = Router();

router.post(
  '/checkout',
  asyncHandler(async (req, res) => {
    const data = parseBody(checkoutSchema, req, res);
    if (!data) return;

    const userId = req.authUser?.id ?? null;
    const guestToken = userId ? null : ensureGuestToken(req, res);

    try {
      const result = await placeOrder({
        userId,
        guestToken,
        customer: data.customer,
        paymentMethod: data.paymentMethod,
        promoCode: data.promoCode ?? null,
        directItem: data.directItem,
        idempotencyKey: data.idempotencyKey,
        baseUrl: getPublicBaseUrl(req)
      });
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof OrderServiceError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      throw err;
    }
  })
);

router.get(
  '/my',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const ownerCond = req.authUser.emailVerified
      ? or(eq(orders.userId, req.authUser.id), eq(orders.customerEmail, req.authUser.email.toLowerCase()))
      : eq(orders.userId, req.authUser.id);
    const rows = await db
      .select()
      .from(orders)
      .where(ownerCond)
      .orderBy(desc(orders.createdAt));

    const result = [];
    for (const o of rows) {
      const items = await db.select().from(orderItems).where(eq(orderItems.orderDbId, o.id));
      result.push({ ...o, items });
    }
    res.json({ orders: result });
  })
);

router.get(
  '/my-keys',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const keyOwnerCond = req.authUser.emailVerified
      ? or(
          eq(digitalKeys.assignedUserId, req.authUser.id),
          eq(digitalKeys.assignedEmail, req.authUser.email.toLowerCase())
        )
      : eq(digitalKeys.assignedUserId, req.authUser.id);
    const rows = await db
      .select()
      .from(digitalKeys)
      .where(and(eq(digitalKeys.status, 'assigned'), keyOwnerCond))
      .orderBy(desc(digitalKeys.assignedAt));
    res.json({ keys: rows });
  })
);

router.get(
  '/:orderId',
  asyncHandler(async (req, res) => {
    const orderId = paramStr(req, 'orderId');
    const [orderRow] = await db.select().from(orders).where(eq(orders.orderId, orderId)).limit(1);
    if (!orderRow) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const isAdmin = req.authUser?.role === 'admin';
    const isOwnerUser =
      req.authUser &&
      (orderRow.userId === req.authUser.id ||
        (req.authUser.emailVerified && orderRow.customerEmail === req.authUser.email.toLowerCase()));
    const isOwnerGuest = !req.authUser && req.guestToken && orderRow.guestToken === req.guestToken;

    if (!isAdmin && !isOwnerUser && !isOwnerGuest) {
      res.status(403).json({ error: 'Access denied to this order.' });
      return;
    }

    const items = await db.select().from(orderItems).where(eq(orderItems.orderDbId, orderRow.id));
    const keys =
      orderRow.paymentStatus === 'Paid'
        ? await db
            .select({
              id: digitalKeys.id,
              productId: digitalKeys.productId,
              variant: digitalKeys.variant,
              keyValue: digitalKeys.keyValue,
              assignedAt: digitalKeys.assignedAt
            })
            .from(digitalKeys)
            .where(and(eq(digitalKeys.orderId, orderRow.orderId), eq(digitalKeys.status, 'assigned')))
        : [];

    res.json({ order: { ...orderRow, items, digitalKeys: keys } });
  })
);

// Watchlist / Order Tracker items (user-scoped)
export const trackerRouter = Router();

trackerRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const rows = await db
      .select()
      .from(trackerItems)
      .where(eq(trackerItems.userId, req.authUser.id))
      .orderBy(desc(trackerItems.createdAt));
    res.json({ items: rows });
  })
);

trackerRouter.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const data = parseBody(trackerCreateSchema, req, res);
    if (!data) return;

    const [created] = await db
      .insert(trackerItems)
      .values({
        userId: req.authUser.id,
        title: data.title,
        status: data.status,
        orderId: data.orderId || null
      })
      .returning();
    res.status(201).json({ item: created });
  })
);

trackerRouter.patch(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const id = Number.parseInt(paramStr(req, 'id'), 10);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid tracker ID.' });
      return;
    }
    const data = parseBody(trackerUpdateSchema, req, res);
    if (!data) return;

    const [existing] = await db.select().from(trackerItems).where(eq(trackerItems.id, id)).limit(1);
    if (!existing || existing.userId !== req.authUser.id) {
      res.status(404).json({ error: 'Tracker item not found.' });
      return;
    }
    const [updated] = await db
      .update(trackerItems)
      .set({
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.status !== undefined ? { status: data.status } : {})
      })
      .where(eq(trackerItems.id, id))
      .returning();
    res.json({ item: updated });
  })
);

trackerRouter.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const id = Number.parseInt(paramStr(req, 'id'), 10);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid tracker ID.' });
      return;
    }
    const [deleted] = await db
      .delete(trackerItems)
      .where(and(eq(trackerItems.id, id), eq(trackerItems.userId, req.authUser.id)))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Tracker item not found.' });
      return;
    }
    res.json({ ok: true });
  })
);

export default router;
