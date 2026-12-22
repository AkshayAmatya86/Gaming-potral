import { Router } from 'express';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { cartItems, products, promoCodes, wishlists } from '../db/schema.ts';
import { ensureGuestToken, requireAuth } from '../middleware/auth.ts';
import { calculateOrderTotals } from '../utils/pricing.ts';
import { asyncHandler, parseBody } from '../utils/http.ts';
import { cartDeleteSchema, cartItemSchema, cartPatchSchema, promoCheckSchema } from '../validators/schemas.ts';

const router = Router();

async function getCartSnapshot(userId: number | null, guestToken: string | null) {
  let rows: Array<typeof cartItems.$inferSelect> = [];
  if (userId != null) {
    rows = await db.select().from(cartItems).where(eq(cartItems.userId, userId));
  } else if (guestToken) {
    rows = await db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.guestToken, guestToken), isNull(cartItems.userId)));
  }

  const enriched = [];
  for (const row of rows) {
    const [prod] = await db.select().from(products).where(eq(products.id, row.productId)).limit(1);
    if (!prod || prod.status !== 'Active') continue;
    enriched.push({
      id: row.id,
      productId: prod.id,
      title: prod.title,
      brand: prod.brand,
      price: prod.price,
      oldPrice: prod.oldPrice,
      type: prod.type,
      platform: prod.platform,
      image: prod.image,
      contain: prod.contain,
      stockQty: prod.stockQty,
      variant: row.variant,
      qty: row.qty
    });
  }
  const totals = calculateOrderTotals(enriched, null);
  return { items: enriched, count: enriched.reduce((s, i) => s + i.qty, 0), totals };
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const guest = req.authUser ? null : ensureGuestToken(req, res);
    const snap = await getCartSnapshot(req.authUser?.id ?? null, guest);
    res.json(snap);
  })
);

router.post(
  '/items',
  asyncHandler(async (req, res) => {
    const data = parseBody(cartItemSchema, req, res);
    if (!data) return;

    const [prod] = await db.select().from(products).where(eq(products.id, data.productId)).limit(1);
    if (!prod || prod.status !== 'Active') {
      res.status(404).json({ error: 'Product is not available.' });
      return;
    }
    if (prod.stockQty <= 0) {
      res.status(409).json({ error: 'This product is currently out of stock.' });
      return;
    }

    const userId = req.authUser?.id ?? null;
    const guest = userId ? null : ensureGuestToken(req, res);
    const variant = data.variant || (Array.isArray(prod.variants) && prod.variants[0]) || 'Standard';

    const whereClause = userId
      ? and(eq(cartItems.userId, userId), eq(cartItems.productId, data.productId), eq(cartItems.variant, variant))
      : and(
          eq(cartItems.guestToken, guest!),
          isNull(cartItems.userId),
          eq(cartItems.productId, data.productId),
          eq(cartItems.variant, variant)
        );

    const [existing] = await db.select().from(cartItems).where(whereClause).limit(1);
    const targetQty = Math.min(prod.stockQty, Math.min(50, (existing?.qty ?? 0) + data.qty));

    if (existing) {
      await db
        .update(cartItems)
        .set({ qty: targetQty, updatedAt: new Date() })
        .where(eq(cartItems.id, existing.id));
    } else {
      await db.insert(cartItems).values({
        userId,
        guestToken: guest,
        productId: data.productId,
        variant,
        qty: Math.min(prod.stockQty, data.qty)
      });
    }

    const snap = await getCartSnapshot(userId, guest);
    res.json(snap);
  })
);

router.patch(
  '/items',
  asyncHandler(async (req, res) => {
    const data = parseBody(cartPatchSchema, req, res);
    if (!data) return;

    const userId = req.authUser?.id ?? null;
    const guest = userId ? null : ensureGuestToken(req, res);

    const whereClause = userId
      ? and(eq(cartItems.userId, userId), eq(cartItems.productId, data.productId), eq(cartItems.variant, data.variant))
      : and(
          eq(cartItems.guestToken, guest!),
          isNull(cartItems.userId),
          eq(cartItems.productId, data.productId),
          eq(cartItems.variant, data.variant)
        );

    if (data.qty <= 0) {
      await db.delete(cartItems).where(whereClause);
    } else {
      const [prod] = await db.select().from(products).where(eq(products.id, data.productId)).limit(1);
      const maxQty = prod ? Math.max(0, Math.min(50, prod.stockQty)) : 0;
      if (maxQty <= 0) {
        await db.delete(cartItems).where(whereClause);
      } else {
        await db
          .update(cartItems)
          .set({ qty: Math.min(maxQty, data.qty), updatedAt: new Date() })
          .where(whereClause);
      }
    }

    const snap = await getCartSnapshot(userId, guest);
    res.json(snap);
  })
);

router.delete(
  '/items',
  asyncHandler(async (req, res) => {
    const data = parseBody(cartDeleteSchema, req, res);
    if (!data) return;

    const userId = req.authUser?.id ?? null;
    const guest = userId ? null : ensureGuestToken(req, res);

    const whereClause = userId
      ? and(eq(cartItems.userId, userId), eq(cartItems.productId, data.productId), eq(cartItems.variant, data.variant))
      : and(
          eq(cartItems.guestToken, guest!),
          isNull(cartItems.userId),
          eq(cartItems.productId, data.productId),
          eq(cartItems.variant, data.variant)
        );

    await db.delete(cartItems).where(whereClause);
    const snap = await getCartSnapshot(userId, guest);
    res.json(snap);
  })
);

router.delete(
  '/',
  asyncHandler(async (req, res) => {
    const userId = req.authUser?.id ?? null;
    const guest = userId ? null : ensureGuestToken(req, res);
    if (userId != null) {
      await db.delete(cartItems).where(eq(cartItems.userId, userId));
    } else if (guest) {
      await db.delete(cartItems).where(and(eq(cartItems.guestToken, guest), isNull(cartItems.userId)));
    }
    res.json({ items: [], count: 0, totals: calculateOrderTotals([], null) });
  })
);

router.post(
  '/promo',
  asyncHandler(async (req, res) => {
    const data = parseBody(promoCheckSchema, req, res);
    if (!data) return;

    const userId = req.authUser?.id ?? null;
    const guest = userId ? null : req.guestToken || null;
    const snap = await getCartSnapshot(userId, guest);
    const [promo] = await db
      .select()
      .from(promoCodes)
      .where(eq(promoCodes.code, data.code.toUpperCase()))
      .limit(1);

    if (!promo) {
      res.status(404).json({ error: 'Invalid promo code.' });
      return;
    }

    const totals = calculateOrderTotals(snap.items, promo);
    if (totals.promoError) {
      res.status(400).json({ error: totals.promoError });
      return;
    }
    res.json({
      promo: {
        code: promo.code,
        type: promo.type,
        value: promo.value,
        minSubtotal: promo.minSubtotal
      },
      totals
    });
  })
);

// Wishlist routes mounted under /api/wishlist separately via export below
export const wishlistRouter = Router();

wishlistRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const rows = await db
      .select({
        id: wishlists.id,
        productId: wishlists.productId,
        createdAt: wishlists.createdAt,
        product: products
      })
      .from(wishlists)
      .innerJoin(products, eq(wishlists.productId, products.id))
      .where(eq(wishlists.userId, req.authUser.id));

    res.json({
      productIds: rows.map((r) => r.productId),
      items: rows.map((r) => ({ ...r.product, savedAt: r.createdAt }))
    });
  })
);

wishlistRouter.post(
  '/toggle',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
    if (!productId) {
      res.status(400).json({ error: 'productId is required.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(wishlists)
      .where(and(eq(wishlists.userId, req.authUser.id), eq(wishlists.productId, productId)))
      .limit(1);

    let saved = false;
    if (existing) {
      await db.delete(wishlists).where(eq(wishlists.id, existing.id));
      saved = false;
    } else {
      const [prod] = await db.select({ id: products.id }).from(products).where(eq(products.id, productId)).limit(1);
      if (!prod) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }
      await db.insert(wishlists).values({ userId: req.authUser.id, productId });
      saved = true;
    }

    const all = await db
      .select({ productId: wishlists.productId })
      .from(wishlists)
      .where(eq(wishlists.userId, req.authUser.id));

    res.json({ saved, productIds: all.map((r) => r.productId) });
  })
);

export default router;
