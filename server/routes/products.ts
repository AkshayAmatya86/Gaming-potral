import { Router } from 'express';
import { and, asc, desc, eq, ilike, isNotNull, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { digitalKeys, orderItems, orders, products, reviews } from '../db/schema.ts';
import { requireAdmin } from '../middleware/auth.ts';
import { safeSlug } from '../utils/crypto.ts';
import { asyncHandler, CATEGORY_LABELS, paramStr, parseBody } from '../utils/http.ts';
import { productSchema, productUpdateSchema } from '../validators/schemas.ts';

const router = Router();

const stockLabelFor = (qty: number): string => {
  if (qty <= 0) return 'Out of stock';
  if (qty <= 5) return 'Low stock';
  return 'In stock';
};

async function enrichProducts(rows: Array<typeof products.$inferSelect>) {
  if (!rows.length) return [];

  const reviewStats = await db
    .select({
      productId: reviews.productId,
      count: sql<number>`count(*)::int`,
      avg: sql<number>`round(avg(${reviews.rating})::numeric, 1)::float`
    })
    .from(reviews)
    .groupBy(reviews.productId);
  const reviewMap = new Map(reviewStats.map((r) => [r.productId, { count: Number(r.count), avg: Number(r.avg) }]));

  const keyStats = await db
    .select({
      productId: digitalKeys.productId,
      available: sql<number>`count(*)::int`
    })
    .from(digitalKeys)
    .where(eq(digitalKeys.status, 'available'))
    .groupBy(digitalKeys.productId);
  const keyMap = new Map(keyStats.map((k) => [k.productId, Number(k.available)]));

  const soldStats = await db
    .select({
      productId: orderItems.productId,
      sold: sql<number>`coalesce(sum(${orderItems.qty}), 0)::int`
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderDbId, orders.id))
    .where(sql`${orders.status} <> 'Cancelled'`)
    .groupBy(orderItems.productId);
  const soldMap = new Map(soldStats.map((s) => [s.productId, Number(s.sold)]));

  return rows.map((p) => {
    const rev = reviewMap.get(p.id);
    const availableKeys = p.type === 'digital' ? (keyMap.get(p.id) ?? 0) : 0;
    return {
      ...p,
      rating: rev ? rev.avg : null,
      reviewCount: rev ? rev.count : 0,
      reviews: rev ? rev.count : 0,
      sold: soldMap.get(p.id) ?? 0,
      availableKeys
    };
  });
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const isAdmin = req.authUser?.role === 'admin';
    const includeAll = isAdmin && req.query['all'] === 'true';
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
    const category = typeof req.query['category'] === 'string' ? req.query['category'].trim() : '';
    const type = typeof req.query['type'] === 'string' ? req.query['type'].trim() : '';
    const sale = req.query['sale'] === 'true';
    const sort = typeof req.query['sort'] === 'string' ? req.query['sort'].trim() : 'newest';

    const conditions = [];
    if (!includeAll) {
      conditions.push(eq(products.status, 'Active'));
    }
    if (category && category !== 'all') {
      conditions.push(eq(products.category, category));
    }
    if (type === 'digital' || type === 'physical') {
      conditions.push(eq(products.type, type));
    }
    if (sale) {
      conditions.push(and(isNotNull(products.oldPrice), sql`${products.oldPrice} > ${products.price}`));
    }
    if (q) {
      const pattern = `%${q}%`;
      conditions.push(
        or(
          ilike(products.title, pattern),
          ilike(products.brand, pattern),
          ilike(products.platform, pattern),
          ilike(products.categoryLabel, pattern),
          ilike(products.description, pattern)
        )
      );
    }

    let orderByClause = desc(products.createdAt);
    if (sort === 'price_asc') orderByClause = asc(products.price);
    else if (sort === 'price_desc') orderByClause = desc(products.price);

    const rows = await db
      .select()
      .from(products)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(orderByClause);

    let enriched = await enrichProducts(rows);
    if (sort === 'discount') {
      enriched = enriched.sort((a, b) => {
        const da = a.oldPrice && a.oldPrice > a.price ? (a.oldPrice - a.price) / a.oldPrice : 0;
        const dbPct = b.oldPrice && b.oldPrice > b.price ? (b.oldPrice - b.price) / b.oldPrice : 0;
        return dbPct - da;
      });
    } else if (sort === 'popular') {
      enriched = enriched.sort((a, b) => b.sold - a.sold);
    } else if (sort === 'rating') {
      enriched = enriched.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    }

    res.json({ products: enriched });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = paramStr(req, 'id');
    const [prod] = await db.select().from(products).where(eq(products.id, id)).limit(1);
    if (!prod || (prod.status !== 'Active' && req.authUser?.role !== 'admin')) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const [enriched] = await enrichProducts([prod]);
    const revRows = await db
      .select()
      .from(reviews)
      .where(eq(reviews.productId, id))
      .orderBy(desc(reviews.createdAt));

    res.json({
      product: {
        ...enriched,
        reviewsList: revRows.map((r) => ({
          id: r.id,
          productId: r.productId,
          userId: r.userId,
          author: r.author,
          rating: r.rating,
          comment: r.comment,
          verifiedPurchase: r.verifiedPurchase,
          date: r.createdAt
        }))
      }
    });
  })
);

router.post(
  '/',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const data = parseBody(productSchema, req, res);
    if (!data) return;

    const baseId = data.id || safeSlug(data.title, 36);
    const existing = await db.select({ id: products.id }).from(products).where(eq(products.id, baseId)).limit(1);
    const finalId = existing[0] ? `${baseId}-${Date.now().toString(36).slice(-4)}` : baseId;
    const oldPrice =
      data.oldPrice === '' || data.oldPrice == null ? null : Math.max(data.price, data.oldPrice);
    const stockQty = Math.max(0, data.stockQty);
    const status = stockQty === 0 && data.status === 'Active' ? 'Out of stock' : data.status;
    const image = data.image || (data.images && data.images[0]) || null;

    const [created] = await db
      .insert(products)
      .values({
        id: finalId,
        title: data.title,
        brand: data.brand,
        category: data.category,
        categoryLabel: CATEGORY_LABELS[data.category] || data.category,
        type: data.type,
        platform: data.platform,
        price: data.price,
        oldPrice,
        stockQty,
        stockLabel: stockLabelFor(stockQty),
        status,
        image,
        images: data.images || (image ? [image] : []),
        contain: Boolean(data.contain),
        variants: data.variants?.length ? data.variants : ['Standard'],
        description: data.description || '',
        specs: data.specs || {}
      })
      .returning();

    const [enriched] = created ? await enrichProducts([created]) : [null];
    res.status(201).json({ product: enriched });
  })
);

router.put(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = paramStr(req, 'id');
    const data = parseBody(productUpdateSchema, req, res);
    if (!data) return;

    const [existing] = await db.select().from(products).where(eq(products.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.title !== undefined) patch['title'] = data.title;
    if (data.brand !== undefined) patch['brand'] = data.brand;
    if (data.category !== undefined) {
      patch['category'] = data.category;
      patch['categoryLabel'] = CATEGORY_LABELS[data.category] || data.category;
    }
    if (data.type !== undefined) patch['type'] = data.type;
    if (data.platform !== undefined) patch['platform'] = data.platform;
    if (data.price !== undefined) patch['price'] = data.price;
    if (data.oldPrice !== undefined) {
      patch['oldPrice'] = data.oldPrice === '' || data.oldPrice == null ? null : data.oldPrice;
    }
    if (data.stockQty !== undefined) {
      patch['stockQty'] = Math.max(0, data.stockQty);
      patch['stockLabel'] = stockLabelFor(Math.max(0, data.stockQty));
    }
    if (data.status !== undefined) patch['status'] = data.status;
    if (data.image !== undefined) patch['image'] = data.image;
    if (data.images !== undefined) patch['images'] = data.images;
    if (data.contain !== undefined) patch['contain'] = data.contain;
    if (data.variants !== undefined) patch['variants'] = data.variants;
    if (data.description !== undefined) patch['description'] = data.description;
    if (data.specs !== undefined) patch['specs'] = data.specs;

    const [updated] = await db.update(products).set(patch).where(eq(products.id, id)).returning();
    const [enriched] = updated ? await enrichProducts([updated]) : [null];
    res.json({ product: enriched });
  })
);

router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = paramStr(req, 'id');
    const [deleted] = await db.delete(products).where(eq(products.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.json({ ok: true, id: deleted.id });
  })
);

export default router;
