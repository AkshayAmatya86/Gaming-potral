import { api } from './api.js';

export const FREE_DELIVERY_THRESHOLD = 10000;
export const STANDARD_DELIVERY_FEE = 200;

export const ORDER_STATUSES = [
  'In warehouse',
  'Being Shipped',
  'Delivered',
  'Cancelled'
];

export const SHIPMENT_STATUSES = [
  'Ordered',
  'At Factory',
  'In Transit',
  'Customs',
  'Arrived'
];

// Clean up any legacy localStorage state so backend DB is the single source of truth
try {
  if (typeof localStorage !== 'undefined') {
    [
      'gp_cart_v1', 'gp_cart_v2',
      'gp_user_v1', 'gp_accounts_v2', 'gp_profile_v1',
      'gp_wishlist_v1', 'gp_wishlist_v2',
      'gp_orders_v1', 'gp_orders_v2',
      'gp_tracker_v1', 'gp_tracker_v2',
      'gp_shipments_v1', 'gp_shipments_v2',
      'gp_promo_v1', 'gp_promo_v2',
      'gp_reviews_v2', 'gp_admin_notifs_v2'
    ].forEach((k) => localStorage.removeItem(k));
  }
} catch {
  // Ignore
}

let sessionUser = null;
let cartState = {
  items: [],
  count: 0,
  totals: { subtotal: 0, discount: 0, promoCode: null, deliveryFee: 0, hasPhysical: false, total: 0 }
};
let appliedPromo = null;
let wishlistIds = [];
let gatewayStatus = {
  cod: { configured: true, label: 'Cash on Delivery' },
  esewa: { configured: false, label: 'eSewa ePay v2', mode: 'sandbox' },
  khalti: { configured: false, label: 'Khalti ePayment v2', mode: 'sandbox' }
};

export function formatRs(amount) {
  return 'Rs. ' + Number(amount || 0).toLocaleString('en-IN');
}

export function formatNPR(amount) {
  return 'NPR ' + Number(amount || 0).toLocaleString('en-IN');
}

export function formatDate(iso) {
  try {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  } catch {
    return '—';
  }
}

export function getDiscountPct(price, oldPrice) {
  if (!oldPrice || oldPrice <= price) return 0;
  return Math.round(((oldPrice - price) / oldPrice) * 100);
}

/* Auth & Session */
export function getCurrentUser() {
  return sessionUser;
}

export function isAdmin() {
  return sessionUser?.role === 'admin';
}

export async function refreshSession() {
  try {
    const res = await api.get('/api/auth/me');
    sessionUser = res?.user || null;
  } catch {
    sessionUser = null;
  }
  window.dispatchEvent(new CustomEvent('gp:auth-change', { detail: sessionUser }));
  return sessionUser;
}

export async function refreshPaymentStatus() {
  try {
    const res = await api.get('/api/payments/status');
    if (res?.gateways) gatewayStatus = res.gateways;
  } catch {
    // Keep defaults
  }
  return gatewayStatus;
}

export function getGatewayStatus() {
  return gatewayStatus;
}

export async function loginAccount({ email, password, role = 'customer' }) {
  try {
    const res = await api.post('/api/auth/login', { email, password, role });
    sessionUser = res.user;
    await refreshCart();
    if (sessionUser) await refreshWishlist();
    window.dispatchEvent(new CustomEvent('gp:auth-change', { detail: sessionUser }));
    return { ok: true, user: sessionUser };
  } catch (err) {
    return { ok: false, error: err.message || 'Sign in failed.' };
  }
}

export async function registerAccount({ name, email, password }) {
  try {
    const res = await api.post('/api/auth/register', { name, email, password });
    sessionUser = res.user;
    await refreshCart();
    await refreshWishlist();
    window.dispatchEvent(new CustomEvent('gp:auth-change', { detail: sessionUser }));
    return { ok: true, user: sessionUser };
  } catch (err) {
    return { ok: false, error: err.message || 'Registration failed.' };
  }
}

export async function loginWithFirebaseToken(idToken) {
  try {
    const res = await api.post('/api/auth/firebase', { idToken });
    sessionUser = res.user;
    await refreshCart();
    await refreshWishlist();
    window.dispatchEvent(new CustomEvent('gp:auth-change', { detail: sessionUser }));
    return { ok: true, user: sessionUser };
  } catch (err) {
    return { ok: false, error: err.message || 'Google sign-in failed.' };
  }
}

export async function logoutAccount() {
  try {
    await api.post('/api/auth/logout');
  } catch {
    // Ignore
  }
  sessionUser = null;
  wishlistIds = [];
  await refreshCart();
  window.dispatchEvent(new CustomEvent('gp:auth-change', { detail: null }));
  window.dispatchEvent(new CustomEvent('gp:wishlist-change', { detail: [] }));
}

export function getCustomerProfile() {
  return {
    name: sessionUser?.name || '',
    email: sessionUser?.email || '',
    phone: sessionUser?.phone || '',
    city: sessionUser?.city || 'Kathmandu',
    address: sessionUser?.address || '',
    handle: sessionUser?.handle || '',
    bio: sessionUser?.bio || '',
    platforms: sessionUser?.platforms || [],
    favoriteGames: sessionUser?.favoriteGames || []
  };
}

export async function saveCustomerProfile(profile) {
  const res = await api.patch('/api/auth/profile', profile);
  sessionUser = res.user;
  window.dispatchEvent(new CustomEvent('gp:auth-change', { detail: sessionUser }));
  return sessionUser;
}

/* Cart */
function applyCartSnapshot(snap) {
  const items = Array.isArray(snap?.items)
    ? snap.items.map((i) => ({ ...i, id: i.productId || i.id }))
    : [];
  cartState = {
    items,
    count: Number(snap?.count ?? items.reduce((s, i) => s + i.qty, 0)),
    totals: snap?.totals || {
      subtotal: 0,
      discount: 0,
      promoCode: null,
      deliveryFee: 0,
      hasPhysical: false,
      total: 0
    }
  };
  window.dispatchEvent(new CustomEvent('gp:cart-change', { detail: items }));
  return items;
}

export async function refreshCart() {
  try {
    const snap = await api.get('/api/cart');
    return applyCartSnapshot(snap);
  } catch {
    return cartState.items;
  }
}

export function getCart() {
  return cartState.items;
}

export async function addToCart(productId, variant = 'Standard', qty = 1) {
  const snap = await api.post('/api/cart/items', { productId, variant, qty });
  return applyCartSnapshot(snap);
}

export async function updateCartQty(productId, variant = 'Standard', delta = 1) {
  const current = cartState.items.find((i) => i.productId === productId && i.variant === variant);
  const nextQty = Math.max(0, (current?.qty ?? 0) + delta);
  const snap = await api.patch('/api/cart/items', { productId, variant, qty: nextQty });
  return applyCartSnapshot(snap);
}

export async function removeFromCart(productId, variant = 'Standard') {
  const snap = await api.del('/api/cart/items', { productId, variant });
  return applyCartSnapshot(snap);
}

export async function clearCart() {
  const snap = await api.del('/api/cart');
  appliedPromo = null;
  return applyCartSnapshot(snap);
}

export function getAppliedPromo() {
  return appliedPromo;
}

export async function applyPromoCode(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return { ok: false, error: 'Enter a discount code.' };
  try {
    const res = await api.post('/api/cart/promo', { code });
    appliedPromo = res.promo;
    cartState.totals = res.totals;
    window.dispatchEvent(new CustomEvent('gp:cart-change', { detail: cartState.items }));
    return { ok: true, promo: res.promo };
  } catch (err) {
    return { ok: false, error: err.message || 'Invalid promo code.' };
  }
}

export function clearPromoCode() {
  appliedPromo = null;
  window.dispatchEvent(new CustomEvent('gp:cart-change', { detail: cartState.items }));
  refreshCart();
}

export function getCartTotals() {
  const base = cartState.totals || {
    subtotal: 0,
    discount: 0,
    promoCode: null,
    deliveryFee: 0,
    hasPhysical: false,
    total: 0
  };
  let discount = Number(base.discount || 0);
  let promoCode = base.promoCode || null;
  const subtotal = Number(base.subtotal || 0);
  if (appliedPromo && subtotal >= (appliedPromo.minSubtotal || 0)) {
    discount =
      appliedPromo.type === 'percent'
        ? Math.round((subtotal * appliedPromo.value) / 100)
        : Math.min(appliedPromo.value, subtotal);
    promoCode = appliedPromo.code;
  }
  const afterDiscount = Math.max(0, subtotal - discount);
  const hasPhysical = Boolean(base.hasPhysical);
  const deliveryFee =
    !hasPhysical || subtotal === 0 || afterDiscount >= FREE_DELIVERY_THRESHOLD
      ? 0
      : STANDARD_DELIVERY_FEE;
  return {
    subtotal,
    discount,
    promoCode,
    itemCount: cartState.count || cartState.items.reduce((s, i) => s + i.qty, 0),
    hasPhysical,
    deliveryFee,
    total: afterDiscount + deliveryFee
  };
}

/* Wishlist */
export async function refreshWishlist() {
  if (!sessionUser) {
    wishlistIds = [];
    return wishlistIds;
  }
  try {
    const res = await api.get('/api/wishlist');
    wishlistIds = Array.isArray(res?.productIds) ? res.productIds : [];
    window.dispatchEvent(new CustomEvent('gp:wishlist-change', { detail: wishlistIds }));
    return wishlistIds;
  } catch {
    return wishlistIds;
  }
}

export function getWishlist() {
  return wishlistIds;
}

export function isWishlisted(productId) {
  return wishlistIds.includes(productId);
}

export async function toggleWishlist(productId) {
  const res = await api.post('/api/wishlist/toggle', { productId });
  wishlistIds = Array.isArray(res?.productIds) ? res.productIds : [];
  window.dispatchEvent(new CustomEvent('gp:wishlist-change', { detail: wishlistIds }));
  return Boolean(res?.saved);
}

/* Orders & Checkout */
export async function placeOrder({ customer, paymentMethod, directItem, idempotencyKey }) {
  const key =
    idempotencyKey ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `ord-${crypto.randomUUID()}`
      : `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  const res = await api.post('/api/orders/checkout', {
    customer,
    paymentMethod,
    promoCode: appliedPromo?.code || null,
    directItem: directItem || undefined,
    idempotencyKey: key
  });
  appliedPromo = null;
  await refreshCart();
  window.dispatchEvent(new CustomEvent('gp:orders-change', { detail: res.order }));
  return res;
}

export async function fetchMyOrders() {
  if (!sessionUser) return [];
  const res = await api.get('/api/orders/my');
  return Array.isArray(res?.orders) ? res.orders : [];
}

export async function fetchMyDigitalKeys() {
  if (!sessionUser) return [];
  const res = await api.get('/api/orders/my-keys');
  return Array.isArray(res?.keys) ? res.keys : [];
}

/* Reviews */
export async function fetchReviewsByProduct(productId) {
  const res = await api.get(`/api/reviews?productId=${encodeURIComponent(productId)}`);
  return Array.isArray(res?.reviews) ? res.reviews : [];
}

export async function addProductReview({ productId, rating, comment }) {
  const res = await api.post(`/api/reviews/product/${encodeURIComponent(productId)}`, {
    rating: Number(rating),
    comment
  });
  window.dispatchEvent(new CustomEvent('gp:reviews-change', { detail: res.review }));
  return res.review;
}

export async function deleteProductReview(reviewId) {
  await api.del(`/api/reviews/${encodeURIComponent(reviewId)}`);
  window.dispatchEvent(new CustomEvent('gp:reviews-change'));
}

/* Tracker Items */
export async function fetchTrackerItems() {
  if (!sessionUser) return [];
  const res = await api.get('/api/tracker');
  return Array.isArray(res?.items) ? res.items : [];
}

export async function addTrackerItem(payload) {
  const res = await api.post('/api/tracker', payload);
  return res.item;
}

export async function updateTrackerItem(id, payload) {
  const res = await api.patch(`/api/tracker/${encodeURIComponent(id)}`, payload);
  return res.item;
}

export async function deleteTrackerItem(id) {
  await api.del(`/api/tracker/${encodeURIComponent(id)}`);
}
