import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').unique(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    handle: text('handle').unique(),
    passwordHash: text('password_hash'),
    role: text('role').notNull().default('customer'), // 'customer' | 'admin'
    emailVerified: boolean('email_verified').notNull().default(false),
    phone: text('phone').notNull().default(''),
    city: text('city').notNull().default('Kathmandu'),
    address: text('address').notNull().default(''),
    bio: text('bio').notNull().default(''),
    platforms: jsonb('platforms').$type<string[]>().notNull().default([]),
    favoriteGames: jsonb('favorite_games').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
  },
  (t) => ({
    emailIdx: index('users_email_idx').on(t.email),
    roleIdx: index('users_role_idx').on(t.role)
  })
);

export const sessions = pgTable(
  'sessions',
  {
    id: serial('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull()
  },
  (t) => ({
    userIdx: index('sessions_user_idx').on(t.userId),
    expiresIdx: index('sessions_expires_idx').on(t.expiresAt)
  })
);

export const authTokens = pgTable(
  'auth_tokens',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(), // 'verify_email' | 'password_reset'
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull()
  },
  (t) => ({
    userTypeIdx: index('auth_tokens_user_type_idx').on(t.userId, t.type)
  })
);

export const products = pgTable(
  'products',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    brand: text('brand').notNull(),
    category: text('category').notNull(),
    categoryLabel: text('category_label').notNull(),
    type: text('type').notNull().default('physical'), // 'physical' | 'digital'
    platform: text('platform').notNull(),
    price: integer('price').notNull(),
    oldPrice: integer('old_price'),
    stockLabel: text('stock_label').notNull().default('In stock'),
    stockQty: integer('stock_qty').notNull().default(0),
    status: text('status').notNull().default('Active'), // 'Active' | 'Draft' | 'Out of stock' | 'Archived'
    image: text('image'),
    images: jsonb('images').$type<string[]>().notNull().default([]),
    contain: boolean('contain').notNull().default(false),
    cover: jsonb('cover').$type<{
      bg: string;
      tag: string;
      title: string;
      sub: string;
      glyph: string;
    } | null>(),
    variants: jsonb('variants').$type<string[]>().notNull().default(['Standard']),
    description: text('description').notNull().default(''),
    specs: jsonb('specs').$type<Record<string, string>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
  },
  (t) => ({
    catIdx: index('products_category_idx').on(t.category),
    statusIdx: index('products_status_idx').on(t.status),
    typeIdx: index('products_type_idx').on(t.type)
  })
);

export const digitalKeys = pgTable(
  'digital_keys',
  {
    id: serial('id').primaryKey(),
    productId: text('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    variant: text('variant').notNull().default('Standard'),
    keyValue: text('key_value').notNull().unique(),
    status: text('status').notNull().default('available'), // 'available' | 'assigned'
    orderId: text('order_id'),
    assignedUserId: integer('assigned_user_id').references(() => users.id, { onDelete: 'set null' }),
    assignedEmail: text('assigned_email'),
    assignedAt: timestamp('assigned_at'),
    createdAt: timestamp('created_at').defaultNow().notNull()
  },
  (t) => ({
    prodStatusIdx: index('digital_keys_prod_status_idx').on(t.productId, t.status),
    orderIdx: index('digital_keys_order_idx').on(t.orderId),
    userIdx: index('digital_keys_user_idx').on(t.assignedUserId)
  })
);

export const cartItems = pgTable(
  'cart_items',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    guestToken: text('guest_token'),
    productId: text('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    variant: text('variant').notNull().default('Standard'),
    qty: integer('qty').notNull().default(1),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
  },
  (t) => ({
    userIdx: index('cart_items_user_idx').on(t.userId),
    guestIdx: index('cart_items_guest_idx').on(t.guestToken)
  })
);

export const wishlists = pgTable(
  'wishlists',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    productId: text('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull()
  },
  (t) => ({
    userProdUniq: uniqueIndex('wishlists_user_prod_uniq').on(t.userId, t.productId)
  })
);

export const promoCodes = pgTable('promo_codes', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  type: text('type').notNull(), // 'percent' | 'flat'
  value: integer('value').notNull(),
  minSubtotal: integer('min_subtotal').notNull().default(0),
  active: boolean('active').notNull().default(true),
  maxUses: integer('max_uses'),
  usedCount: integer('used_count').notNull().default(0),
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').defaultNow().notNull()
});

export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    orderId: text('order_id').notNull().unique(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    guestToken: text('guest_token'),
    customerName: text('customer_name').notNull(),
    customerEmail: text('customer_email').notNull(),
    customerPhone: text('customer_phone').notNull(),
    customerCity: text('customer_city').notNull(),
    customerAddress: text('customer_address').notNull(),
    paymentMethod: text('payment_method').notNull(), // 'Cash on Delivery' | 'eSewa' | 'Khalti'
    paymentStatus: text('payment_status').notNull().default('Pending'), // 'Pending' | 'Paid' | 'Failed' | 'Cancelled' | 'Refunded'
    status: text('status').notNull().default('In warehouse'), // 'In warehouse' | 'Being Shipped' | 'Delivered' | 'Cancelled'
    subtotal: integer('subtotal').notNull(),
    discount: integer('discount').notNull().default(0),
    promoCode: text('promo_code'),
    deliveryFee: integer('delivery_fee').notNull().default(0),
    total: integer('total').notNull(),
    hasPhysical: boolean('has_physical').notNull().default(false),
    idempotencyKey: text('idempotency_key').unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
  },
  (t) => ({
    userIdx: index('orders_user_idx').on(t.userId),
    emailIdx: index('orders_email_idx').on(t.customerEmail),
    statusIdx: index('orders_status_idx').on(t.status)
  })
);

export const orderItems = pgTable(
  'order_items',
  {
    id: serial('id').primaryKey(),
    orderDbId: integer('order_db_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    productId: text('product_id').notNull(),
    title: text('title').notNull(),
    price: integer('price').notNull(),
    type: text('type').notNull(),
    variant: text('variant').notNull(),
    qty: integer('qty').notNull()
  },
  (t) => ({
    orderIdx: index('order_items_order_idx').on(t.orderDbId)
  })
);

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    orderDbId: integer('order_db_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    orderId: text('order_id').notNull(),
    provider: text('provider').notNull(), // 'esewa' | 'khalti' | 'cod'
    transactionUuid: text('transaction_uuid').notNull().unique(),
    gatewayRef: text('gateway_ref'),
    amount: integer('amount').notNull(),
    status: text('status').notNull().default('Pending'), // 'Pending' | 'Paid' | 'Failed' | 'Cancelled' | 'Refunded'
    rawPayload: jsonb('raw_payload').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
  },
  (t) => ({
    orderIdx: index('payments_order_idx').on(t.orderDbId),
    statusIdx: index('payments_status_idx').on(t.status)
  })
);

export const shipments = pgTable(
  'shipments',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    productTitle: text('product_title').notNull(),
    factory: text('factory').notNull(),
    destination: text('destination').notNull(),
    qty: integer('qty').notNull(),
    eta: text('eta').notNull(),
    status: text('status').notNull().default('In Transit'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
  },
  (t) => ({
    statusIdx: index('shipments_status_idx').on(t.status)
  })
);

export const reviews = pgTable(
  'reviews',
  {
    id: serial('id').primaryKey(),
    productId: text('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    author: text('author').notNull(),
    rating: integer('rating').notNull(),
    comment: text('comment').notNull(),
    verifiedPurchase: boolean('verified_purchase').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
  },
  (t) => ({
    prodIdx: index('reviews_prod_idx').on(t.productId),
    userIdx: index('reviews_user_idx').on(t.userId)
  })
);

export const communityPosts = pgTable(
  'community_posts',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    authorHandle: text('author_handle').notNull(),
    authorDisplayName: text('author_display_name').notNull(),
    category: text('category').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    linkedProductId: text('linked_product_id'),
    imageUrl: text('image_url'),
    pinned: boolean('pinned').notNull().default(false),
    featured: boolean('featured').notNull().default(false),
    likesCount: integer('likes_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
  },
  (t) => ({
    catIdx: index('comm_posts_cat_idx').on(t.category),
    userIdx: index('comm_posts_user_idx').on(t.userId),
    prodIdx: index('comm_posts_prod_idx').on(t.linkedProductId)
  })
);

export const communityComments = pgTable(
  'community_comments',
  {
    id: text('id').primaryKey(),
    postId: text('post_id')
      .references(() => communityPosts.id, { onDelete: 'cascade' })
      .notNull(),
    parentCommentId: text('parent_comment_id'),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    authorHandle: text('author_handle').notNull(),
    authorDisplayName: text('author_display_name').notNull(),
    text: text('text').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull()
  },
  (t) => ({
    postIdx: index('comm_comments_post_idx').on(t.postId)
  })
);

export const communityReactions = pgTable(
  'community_reactions',
  {
    id: serial('id').primaryKey(),
    postId: text('post_id')
      .references(() => communityPosts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull()
  },
  (t) => ({
    uniq: uniqueIndex('comm_reactions_uniq').on(t.postId, t.userId)
  })
);

export const communitySaved = pgTable(
  'community_saved',
  {
    id: serial('id').primaryKey(),
    postId: text('post_id')
      .references(() => communityPosts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull()
  },
  (t) => ({
    uniq: uniqueIndex('comm_saved_uniq').on(t.postId, t.userId)
  })
);

export const communityFollows = pgTable(
  'community_follows',
  {
    id: serial('id').primaryKey(),
    followerUserId: integer('follower_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    targetHandle: text('target_handle').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull()
  },
  (t) => ({
    uniq: uniqueIndex('comm_follows_uniq').on(t.followerUserId, t.targetHandle)
  })
);

export const communityReports = pgTable(
  'community_reports',
  {
    id: text('id').primaryKey(),
    postId: text('post_id')
      .references(() => communityPosts.id, { onDelete: 'cascade' })
      .notNull(),
    reporterUserId: integer('reporter_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reason: text('reason').notNull(),
    note: text('note').notNull().default(''),
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at').defaultNow().notNull()
  },
  (t) => ({
    statusIdx: index('comm_reports_status_idx').on(t.status)
  })
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull().default('user'), // 'user' | 'admin'
    message: text('message').notNull(),
    postId: text('post_id'),
    read: boolean('read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull()
  },
  (t) => ({
    scopeUserIdx: index('notifs_scope_user_idx').on(t.scope, t.userId)
  })
);

export const trackerItems = pgTable(
  'tracker_items',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    status: text('status').notNull().default('In warehouse'),
    orderId: text('order_id'),
    createdAt: timestamp('created_at').defaultNow().notNull()
  },
  (t) => ({
    userIdx: index('tracker_items_user_idx').on(t.userId)
  })
);
