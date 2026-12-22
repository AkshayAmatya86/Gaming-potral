export const FREE_DELIVERY_THRESHOLD = 10000;
export const STANDARD_DELIVERY_FEE = 200;

export interface PricedLine {
  productId: string;
  title: string;
  price: number;
  type: string;
  variant: string;
  qty: number;
}

export interface PromoInput {
  code: string;
  type: string;
  value: number;
  minSubtotal: number;
  active: boolean;
  maxUses?: number | null;
  usedCount?: number;
  expiresAt?: Date | string | null;
}

export interface OrderTotals {
  subtotal: number;
  discount: number;
  promoCode: string | null;
  promoError: string | null;
  deliveryFee: number;
  hasPhysical: boolean;
  total: number;
}

export function isPromoUsable(promo: PromoInput | null | undefined, subtotal: number): { ok: boolean; reason?: string } {
  if (!promo) return { ok: false, reason: 'Invalid promo code.' };
  if (!promo.active) return { ok: false, reason: 'This promo code is no longer active.' };
  if (promo.expiresAt) {
    const exp = promo.expiresAt instanceof Date ? promo.expiresAt : new Date(promo.expiresAt);
    if (Number.isFinite(exp.getTime()) && exp.getTime() < Date.now()) {
      return { ok: false, reason: 'This promo code has expired.' };
    }
  }
  if (promo.maxUses != null && (promo.usedCount ?? 0) >= promo.maxUses) {
    return { ok: false, reason: 'This promo code has reached its usage limit.' };
  }
  if (subtotal < promo.minSubtotal) {
    return { ok: false, reason: `Minimum order of Rs. ${promo.minSubtotal.toLocaleString('en-IN')} required.` };
  }
  return { ok: true };
}

export function calculateOrderTotals(lines: PricedLine[], promo?: PromoInput | null): OrderTotals {
  let subtotal = 0;
  let hasPhysical = false;

  for (const line of lines) {
    const qty = Math.max(0, Math.floor(Number(line.qty) || 0));
    const price = Math.max(0, Math.round(Number(line.price) || 0));
    subtotal += price * qty;
    if (line.type === 'physical' && qty > 0) hasPhysical = true;
  }

  let discount = 0;
  let appliedCode: string | null = null;
  let promoError: string | null = null;

  if (promo) {
    const check = isPromoUsable(promo, subtotal);
    if (!check.ok) {
      promoError = check.reason || 'Promo code cannot be applied.';
    } else {
      if (promo.type === 'percent') {
        const pct = Math.min(100, Math.max(0, Number(promo.value) || 0));
        discount = Math.round((subtotal * pct) / 100);
      } else {
        discount = Math.min(subtotal, Math.max(0, Math.round(Number(promo.value) || 0)));
      }
      appliedCode = promo.code.toUpperCase();
    }
  }

  const afterDiscount = Math.max(0, subtotal - discount);
  const deliveryFee =
    !hasPhysical || afterDiscount === 0 || afterDiscount >= FREE_DELIVERY_THRESHOLD
      ? 0
      : STANDARD_DELIVERY_FEE;

  return {
    subtotal,
    discount,
    promoCode: appliedCode,
    promoError,
    deliveryFee,
    hasPhysical,
    total: afterDiscount + deliveryFee
  };
}
