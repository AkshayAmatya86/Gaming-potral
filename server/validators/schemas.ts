import { z } from 'zod';
import { isSafeUrl } from '../utils/crypto.ts';

const safeUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => isSafeUrl(v), { message: 'Only relative or http(s) URLs are allowed.' });

export const emailSchema = z.string().trim().toLowerCase().email().max(180);

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  email: emailSchema,
  password: z.string().min(8).max(128),
  phone: z.string().trim().max(30).optional(),
  city: z.string().trim().max(60).optional(),
  address: z.string().trim().max(240).optional()
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
  role: z.enum(['customer', 'admin']).optional()
});

export const adminBootstrapSchema = z.object({
  name: z.string().trim().min(2).max(80).default('Store Admin'),
  email: emailSchema,
  password: z.string().min(10).max(128)
});

export const firebaseAuthSchema = z.object({
  idToken: z.string().min(20).max(4096)
});

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  handle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,24}$/, 'Handle must be 3-24 lowercase letters, numbers, or underscores.')
    .optional(),
  phone: z.string().trim().max(30).optional(),
  city: z.string().trim().max(60).optional(),
  address: z.string().trim().max(240).optional(),
  bio: z.string().trim().max(300).optional(),
  platforms: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
  favoriteGames: z.array(z.string().trim().min(1).max(60)).max(12).optional()
});

export const forgotPasswordSchema = z.object({
  email: emailSchema
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16).max(200),
  password: z.string().min(8).max(128)
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16).max(200)
});

export const productSchema = z.object({
  id: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/).optional(),
  title: z.string().trim().min(2).max(140),
  brand: z.string().trim().min(1).max(80),
  category: z.enum(['games', 'accessories', 'hardware', 'subscriptions', 'giftcards', 'controllers', 'audio', 'peripherals', 'consoles']),
  type: z.enum(['physical', 'digital']).default('physical'),
  platform: z.string().trim().min(1).max(80),
  price: z.coerce.number().int().min(1).max(10_000_000),
  oldPrice: z.union([z.coerce.number().int().min(1).max(10_000_000), z.null(), z.literal('')]).optional(),
  stockQty: z.coerce.number().int().min(0).max(100_000).default(0),
  status: z.enum(['Active', 'Draft', 'Out of stock', 'Archived']).default('Active'),
  image: safeUrlSchema.nullable().optional(),
  images: z.array(safeUrlSchema).max(8).optional(),
  contain: z.boolean().optional(),
  variants: z.array(z.string().trim().min(1).max(60)).min(1).max(12).optional(),
  description: z.string().trim().max(4000).default(''),
  specs: z.record(z.string().trim().max(60), z.string().trim().max(240)).optional()
});

export const productUpdateSchema = productSchema.partial();

export const digitalKeysBulkSchema = z.object({
  productId: z.string().trim().min(1).max(80),
  variant: z.string().trim().min(1).max(60).default('Standard'),
  keys: z.array(z.string().trim().min(3).max(200)).min(1).max(500)
});

export const cartItemSchema = z.object({
  productId: z.string().trim().min(1).max(80),
  variant: z.string().trim().min(1).max(60).default('Standard'),
  qty: z.coerce.number().int().min(1).max(50).default(1)
});

export const cartPatchSchema = z.object({
  productId: z.string().trim().min(1).max(80),
  variant: z.string().trim().min(1).max(60).default('Standard'),
  qty: z.coerce.number().int().min(0).max(50)
});

export const cartDeleteSchema = z.object({
  productId: z.string().trim().min(1).max(80),
  variant: z.string().trim().min(1).max(60).default('Standard')
});

export const promoCheckSchema = z.object({
  code: z.string().trim().min(1).max(40)
});

export const promoCreateSchema = z.object({
  code: z.string().trim().toUpperCase().min(2).max(32).regex(/^[A-Z0-9_-]+$/),
  type: z.enum(['percent', 'flat']),
  value: z.coerce.number().int().min(1).max(1_000_000),
  minSubtotal: z.coerce.number().int().min(0).max(10_000_000).default(0),
  active: z.boolean().default(true),
  maxUses: z.coerce.number().int().min(1).max(1_000_000).nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional()
});

export const checkoutSchema = z.object({
  customer: z.object({
    name: z.string().trim().min(2).max(100),
    email: emailSchema,
    phone: z.string().trim().min(7).max(30),
    city: z.string().trim().min(2).max(60),
    address: z.string().trim().min(4).max(240)
  }),
  paymentMethod: z.enum(['Cash on Delivery', 'eSewa', 'Khalti']).default('Cash on Delivery'),
  promoCode: z.string().trim().max(40).nullable().optional(),
  directItem: z
    .object({
      productId: z.string().trim().min(1).max(80),
      variant: z.string().trim().min(1).max(60).default('Standard'),
      qty: z.coerce.number().int().min(1).max(50).default(1)
    })
    .optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional()
});

export const orderStatusSchema = z.object({
  status: z.enum(['In warehouse', 'Being Shipped', 'Delivered', 'Cancelled'])
});

export const paymentStatusSchema = z.object({
  paymentStatus: z.enum(['Pending', 'Paid', 'Failed', 'Cancelled', 'Refunded'])
});

export const shipmentSchema = z.object({
  productId: z.string().trim().min(1).max(80),
  factory: z.string().trim().min(2).max(120),
  destination: z.string().trim().min(2).max(120),
  qty: z.coerce.number().int().min(1).max(100_000),
  eta: z.string().trim().min(4).max(40),
  status: z.enum(['Ordered', 'At Factory', 'In Transit', 'Customs', 'Arrived']).default('In Transit')
});

export const shipmentUpdateSchema = z.object({
  status: z.enum(['Ordered', 'At Factory', 'In Transit', 'Customs', 'Arrived']).optional(),
  eta: z.string().trim().min(4).max(40).optional(),
  destination: z.string().trim().min(2).max(120).optional()
});

export const reviewCreateSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().min(3).max(1500)
});

export const reviewUpdateSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5).optional(),
  comment: z.string().trim().min(3).max(1500).optional()
});

export const communityPostCreateSchema = z.object({
  category: z.string().trim().min(2).max(60),
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(5).max(5000),
  tags: z.array(z.string().trim().min(1).max(32)).max(8).default([]),
  linkedProductId: z.string().trim().max(80).nullable().optional(),
  imageUrl: safeUrlSchema.nullable().optional()
});

export const communityPostUpdateSchema = communityPostCreateSchema.partial();

export const commentCreateSchema = z.object({
  text: z.string().trim().min(1).max(1500)
});

export const followToggleSchema = z.object({
  targetHandle: z.string().trim().toLowerCase().min(2).max(30)
});

export const reportCreateSchema = z.object({
  reason: z.string().trim().min(2).max(80),
  note: z.string().trim().max(500).default('')
});

export const trackerCreateSchema = z.object({
  title: z.string().trim().min(2).max(140),
  status: z.enum(['In warehouse', 'Being Shipped', 'Delivered']).default('In warehouse'),
  orderId: z.string().trim().max(60).nullable().optional()
});

export const trackerUpdateSchema = z.object({
  title: z.string().trim().min(2).max(140).optional(),
  status: z.enum(['In warehouse', 'Being Shipped', 'Delivered']).optional()
});

export const paymentVerifyEsewaSchema = z.object({
  data: z.string().min(4).max(8192).optional(),
  orderId: z.string().trim().min(3).max(60).optional()
});

export const paymentVerifyKhaltiSchema = z.object({
  pidx: z.string().trim().min(4).max(200),
  orderId: z.string().trim().min(3).max(60).optional()
});
