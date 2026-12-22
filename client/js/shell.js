import {
  CATEGORIES,
  fetchProductById,
  getProductById,
  getProducts,
  loadProducts,
  renderProductVisual,
  searchProductsApi
} from './catalog.js';
import {
  FREE_DELIVERY_THRESHOLD,
  addToCart,
  applyPromoCode,
  clearPromoCode,
  formatRs,
  getAppliedPromo,
  getCart,
  getCartTotals,
  getCurrentUser,
  getCustomerProfile,
  getDiscountPct,
  getGatewayStatus,
  logoutAccount,
  placeOrder,
  refreshCart,
  refreshPaymentStatus,
  refreshSession,
  refreshWishlist,
  removeFromCart,
  updateCartQty
} from './store.js';

const LOGO_SVG = `
  <svg class="gp-brand-mark" viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <rect width="40" height="40" rx="10" fill="#F85606"/>
    <path d="M12.5 15.5h15a4.5 4.5 0 0 1 4.44 5.24l-.8 4.8a3.2 3.2 0 0 1-5.6 1.5l-2.34-2.54h-6.4l-2.34 2.54a3.2 3.2 0 0 1-5.6-1.5l-.8-4.8A4.5 4.5 0 0 1 12.5 15.5Z" fill="#FFFFFF"/>
    <rect x="12.2" y="18.6" width="5.2" height="1.8" rx="0.9" fill="#F85606"/>
    <rect x="13.9" y="16.9" width="1.8" height="5.2" rx="0.9" fill="#F85606"/>
    <circle cx="24.5" cy="18.4" r="1.25" fill="#F85606"/>
    <circle cx="27.3" cy="20.4" r="1.25" fill="#F85606"/>
    <circle cx="24.5" cy="22.1" r="1.25" fill="#F85606"/>
  </svg>
`;

const ICONS = {
  search: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  cart: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="20" r="1.5"/><circle cx="17" cy="20" r="1.5"/><path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.5L21 8H6"/></svg>',
  user: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/></svg>',
  menu: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  chevron: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  check: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg>'
};

export function showToast(message) {
  let toast = document.getElementById('gp-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'gp-toast';
    toast.className = 'gp-toast';
    toast.setAttribute('role', 'status');
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(window.__gpToastTimer);
  window.__gpToastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 2600);
}

let shellReadyPromise = null;
export function waitForShellReady() {
  return shellReadyPromise || Promise.resolve();
}

export function initShell({ active = 'home' } = {}) {
  const headerMount = document.getElementById('gp-header-mount');
  const footerMount = document.getElementById('gp-footer-mount');

  if (headerMount) {
    const catLinks = CATEGORIES.filter((c) => c.id !== 'all')
      .map((c) => `<a href="/?category=${encodeURIComponent(c.id)}#catalog">${escapeHtml(c.label)}</a>`)
      .join('');

    headerMount.innerHTML = `
      <header class="gp-header">
        <div class="gp-container gp-header-inner">
          <a href="/" class="gp-brand">
            ${LOGO_SVG}
            <span>Gaming Portal</span>
          </a>

          <div class="gp-search-wrap" data-search-wrap>
            <form class="gp-search-form" data-search-form role="search">
              <input
                type="search"
                class="gp-search-input"
                data-search-input
                placeholder="Search games, gear, platforms..."
                aria-label="Search products"
                autocomplete="off"
              />
              <button type="submit" class="gp-search-btn" aria-label="Search">
                ${ICONS.search}
              </button>
            </form>
            <div class="gp-search-results" data-search-results></div>
          </div>

          <nav class="gp-nav" id="gp-nav" aria-label="Primary">
            <a href="/" class="gp-nav-link ${active === 'home' ? 'active' : ''}">Home</a>
            <a href="/#catalog" class="gp-nav-link ${active === 'shop' ? 'active' : ''}">Store</a>
            <div class="gp-cat-drop" id="gp-cat-drop">
              <button type="button" class="gp-nav-link gp-cat-trigger" id="gp-cat-trigger" aria-expanded="false">
                Categories ${ICONS.chevron}
              </button>
              <div class="gp-cat-menu" id="gp-cat-menu">
                ${catLinks}
              </div>
            </div>
            <a href="/community.html" class="gp-nav-link ${active === 'community' ? 'active' : ''}">Community</a>
            <a href="/#deals" class="gp-nav-link ${active === 'deals' ? 'active' : ''}">Deals</a>
          </nav>

          <div class="gp-header-actions">
            <div class="gp-account-wrap" id="gp-account-wrap"></div>
            <button type="button" class="gp-cart-btn" id="gp-cart-open" aria-label="Open cart">
              ${ICONS.cart}
              <span>Cart</span>
              <span class="gp-cart-count" id="gp-cart-count">0</span>
            </button>
            <button type="button" class="gp-mobile-toggle" id="gp-mobile-toggle" aria-label="Toggle menu">
              ${ICONS.menu}
            </button>
          </div>
        </div>

        <div class="gp-mobile-search" data-search-wrap>
          <form class="gp-search-form" data-search-form role="search">
            <input type="search" class="gp-search-input" data-search-input placeholder="Search games and gear..." aria-label="Search products">
            <button type="submit" class="gp-search-btn" aria-label="Search">${ICONS.search}</button>
          </form>
          <div class="gp-search-results" data-search-results></div>
        </div>
      </header>
    `;
  }

  if (footerMount) {
    footerMount.innerHTML = `
      <footer class="gp-footer">
        <div class="gp-container">
          <div class="gp-footer-grid">
            <div class="gp-footer-col">
              <a href="/" class="gp-brand">
                ${LOGO_SVG}
                <span>Gaming Portal</span>
              </a>
              <p class="gp-footer-note">
                Digital game keys, controllers, headsets, and consoles with clear compatibility, fast local delivery, and an integrated gaming community.
              </p>
            </div>
            <div class="gp-footer-col">
              <h4>Store</h4>
              <a href="/#catalog">All Products</a>
              <a href="/#deals">On Sale &amp; Deals</a>
              <a href="/?category=games#catalog">Digital Games</a>
              <a href="/?category=controllers#catalog">Controllers</a>
              <a href="/?category=audio#catalog">Headsets &amp; Audio</a>
            </div>
            <div class="gp-footer-col">
              <h4>Community &amp; Account</h4>
              <a href="/community.html">Gaming Community</a>
              <a href="/customer.html">Customer Portal</a>
              <a href="/admin.html">Admin Console</a>
              <a href="/watchlist/tod.html">Orders &amp; Watchlist</a>
              <a href="/watchlist/tic.html">Tic Tac Toe Trial</a>
            </div>
            <div class="gp-footer-col">
              <h4>Shopping Info</h4>
              <a href="/#trust">Digital Delivery &amp; Regions</a>
              <a href="/#trust">Cash on Delivery Info</a>
              <a href="/#trust">7-Day Returns</a>
              <a href="/Signin/Signin.html">Log In / Register</a>
            </div>
          </div>
          <div class="gp-footer-bottom">
            <span>&copy; ${new Date().getFullYear()} Gaming Portal</span>
            <span>Secure PostgreSQL Marketplace · eSewa, Khalti &amp; COD</span>
          </div>
        </div>
      </footer>
    `;
  }

  injectDrawers();
  bindSearch();
  bindCategoryDropdown();
  bindAccountUI();
  bindCartDrawer();
  renderCart();

  window.addEventListener('gp:cart-change', renderCart);
  window.addEventListener('gp:auth-change', bindAccountUI);

  const mobileToggle = document.getElementById('gp-mobile-toggle');
  const nav = document.getElementById('gp-nav');
  if (mobileToggle && nav) {
    mobileToggle.addEventListener('click', () => {
      nav.classList.toggle('mobile-open');
    });
  }

  // Hydrate session, catalog, cart, wishlist & payment status in background
  shellReadyPromise = (async () => {
    await Promise.all([refreshSession(), loadProducts(), refreshPaymentStatus()]);
    await Promise.all([refreshCart(), refreshWishlist()]);
    bindAccountUI();
    renderCart();
  })();
  return shellReadyPromise;
}

function bindCategoryDropdown() {
  const drop = document.getElementById('gp-cat-drop');
  const trigger = document.getElementById('gp-cat-trigger');
  const menu = document.getElementById('gp-cat-menu');
  if (!drop || !trigger || !menu) return;

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.classList.toggle('open');
    trigger.setAttribute('aria-expanded', String(open));
  });

  document.addEventListener('click', (e) => {
    if (!drop.contains(e.target)) {
      menu.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
    }
  });
}

function injectDrawers() {
  if (document.getElementById('gp-cart-drawer')) return;

  const wrapper = document.createElement('div');
  wrapper.innerHTML = `
    <div class="drawer-backdrop" id="gp-drawer-backdrop"></div>
    <aside class="cart-drawer" id="gp-cart-drawer" aria-label="Shopping cart">
      <div class="drawer-head">
        <h2 class="drawer-title">Your Cart</h2>
        <button type="button" class="icon-close" id="gp-cart-close" aria-label="Close cart">${ICONS.close}</button>
      </div>
      <div class="drawer-body" id="gp-cart-body"></div>
      <div class="drawer-foot" id="gp-cart-foot"></div>
    </aside>

    <div class="modal-backdrop" id="gp-quick-modal" role="dialog" aria-modal="true" aria-labelledby="gp-quick-title">
      <div class="modal-card" id="gp-quick-card" style="max-width:620px;">
        <div class="modal-head">
          <h2 id="gp-quick-title">Quick Preview</h2>
          <button type="button" class="icon-close" id="gp-quick-close" aria-label="Close">${ICONS.close}</button>
        </div>
        <div class="modal-body" id="gp-quick-body"></div>
      </div>
    </div>

    <div class="modal-backdrop" id="gp-checkout-modal" role="dialog" aria-modal="true" aria-labelledby="gp-checkout-title">
      <div class="modal-card">
        <div class="modal-head">
          <h2 id="gp-checkout-title">Checkout</h2>
          <button type="button" class="icon-close" id="gp-checkout-close" aria-label="Close checkout">${ICONS.close}</button>
        </div>
        <div class="modal-body" id="gp-checkout-body"></div>
      </div>
    </div>
  `;
  document.body.appendChild(wrapper);
}

function bindAccountUI() {
  const wrap = document.getElementById('gp-account-wrap');
  if (!wrap) return;
  const user = getCurrentUser();
  if (!user) {
    const returnUrl = encodeURIComponent(window.location.pathname + window.location.search);
    wrap.innerHTML = `
      <a href="/Signin/Signin.html?next=${returnUrl}" class="gp-account-btn">
        ${ICONS.user}
        <span>Log In</span>
      </a>
    `;
    return;
  }

  const firstName = String(user.name || 'Account').split(' ')[0];
  wrap.innerHTML = `
    <button type="button" class="gp-account-btn" id="gp-account-trigger" aria-expanded="false">
      ${ICONS.user}
      <span>${escapeHtml(firstName)}</span>
    </button>
    <div class="gp-account-menu" id="gp-account-menu">
      <div class="gp-account-menu-head">
        <div class="gp-account-menu-name">${escapeHtml(user.name)}</div>
        <div class="gp-account-menu-email">${escapeHtml(user.email)}</div>
      </div>
      ${user.role === 'admin' ? `<a href="/admin.html">Admin Console</a>` : ''}
      <a href="/customer.html">My Account</a>
      <a href="/customer.html#orders">My Orders</a>
      <a href="/customer.html#watchlist">Watchlist</a>
      <a href="/community.html">Community</a>
      <button type="button" id="gp-logout-btn">Log Out</button>
    </div>
  `;

  const trigger = document.getElementById('gp-account-trigger');
  const menu = document.getElementById('gp-account-menu');
  const logoutBtn = document.getElementById('gp-logout-btn');

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.classList.toggle('open');
    trigger.setAttribute('aria-expanded', String(open));
  });

  logoutBtn.addEventListener('click', async () => {
    await logoutAccount();
    showToast('Signed out');
  });

  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) {
      menu.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
    }
  });
}

function bindSearch() {
  document.querySelectorAll('[data-search-wrap]').forEach((wrap) => {
    const form = wrap.querySelector('[data-search-form]');
    const input = wrap.querySelector('[data-search-input]');
    const results = wrap.querySelector('[data-search-results]');
    let debounceTimer = null;

    const renderMatches = (matches, query) => {
      if (matches.length === 0) {
        results.innerHTML = `<div class="gp-search-item"><span class="gp-search-sub">No products found for "${escapeHtml(query)}"</span></div>`;
      } else {
        results.innerHTML = matches
          .slice(0, 6)
          .map(
            (p) => `
            <a href="/product.html?id=${encodeURIComponent(p.id)}" class="gp-search-item">
              <div class="gp-search-thumb">${renderProductVisual(p)}</div>
              <div class="gp-search-meta">
                <div class="gp-search-title">${escapeHtml(p.title)}</div>
                <div class="gp-search-sub">${escapeHtml(p.categoryLabel)} · ${escapeHtml(p.platform)}</div>
              </div>
              <span class="gp-search-price tabular">${formatRs(p.price)}</span>
            </a>
          `
          )
          .join('');
      }
      results.classList.add('open');
    };

    const runSearch = async (query) => {
      const q = query.trim();
      if (!q) {
        results.classList.remove('open');
        results.innerHTML = '';
        return;
      }
      try {
        const matches = await searchProductsApi({ q });
        renderMatches(matches, q);
      } catch {
        const lower = q.toLowerCase();
        const fallback = getProducts().filter(
          (p) =>
            p.title.toLowerCase().includes(lower) ||
            p.brand.toLowerCase().includes(lower) ||
            p.platform.toLowerCase().includes(lower)
        );
        renderMatches(fallback, q);
      }
    };

    input.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => runSearch(input.value), 180);
      window.dispatchEvent(new CustomEvent('gp:search-query', { detail: input.value }));
    });

    input.addEventListener('focus', () => {
      if (input.value.trim()) runSearch(input.value);
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = input.value.trim();
      const onHome =
        window.location.pathname === '/' ||
        window.location.pathname.endsWith('Gamingportal.html') ||
        window.location.pathname.endsWith('index.html');
      if (onHome && document.getElementById('catalog')) {
        results.classList.remove('open');
        window.dispatchEvent(new CustomEvent('gp:search-query', { detail: q }));
        document.getElementById('catalog').scrollIntoView({ behavior: 'smooth' });
      } else {
        window.location.href = `/?q=${encodeURIComponent(q)}#catalog`;
      }
    });

    document.addEventListener('click', (e) => {
      if (!wrap.contains(e.target)) {
        results.classList.remove('open');
      }
    });
  });
}

function bindCartDrawer() {
  const openBtn = document.getElementById('gp-cart-open');
  const closeBtn = document.getElementById('gp-cart-close');
  const backdrop = document.getElementById('gp-drawer-backdrop');
  const checkoutModal = document.getElementById('gp-checkout-modal');
  const checkoutClose = document.getElementById('gp-checkout-close');
  const quickModal = document.getElementById('gp-quick-modal');
  const quickClose = document.getElementById('gp-quick-close');

  if (openBtn) openBtn.addEventListener('click', openCartDrawer);
  if (closeBtn) closeBtn.addEventListener('click', closeCartDrawer);
  if (backdrop) backdrop.addEventListener('click', closeCartDrawer);
  if (checkoutClose) {
    checkoutClose.addEventListener('click', () => checkoutModal.classList.remove('open'));
  }
  if (checkoutModal) {
    checkoutModal.addEventListener('click', (e) => {
      if (e.target === checkoutModal) checkoutModal.classList.remove('open');
    });
  }
  if (quickClose) {
    quickClose.addEventListener('click', () => quickModal.classList.remove('open'));
  }
  if (quickModal) {
    quickModal.addEventListener('click', (e) => {
      if (e.target === quickModal) quickModal.classList.remove('open');
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeCartDrawer();
      checkoutModal?.classList.remove('open');
      quickModal?.classList.remove('open');
    }
  });
}

export function openCartDrawer() {
  renderCart();
  refreshCart();
  document.getElementById('gp-cart-drawer')?.classList.add('open');
  document.getElementById('gp-drawer-backdrop')?.classList.add('open');
}

export function closeCartDrawer() {
  document.getElementById('gp-cart-drawer')?.classList.remove('open');
  document.getElementById('gp-drawer-backdrop')?.classList.remove('open');
}

export function openQuickPreview(productId) {
  openProductModal(productId, 'preview');
}

export function openQuickBuy(productId) {
  openProductModal(productId, 'buy');
}

async function openProductModal(productId, mode = 'preview') {
  const product = getProductById(productId) || (await fetchProductById(productId));
  if (!product) {
    showToast('Product not available');
    return;
  }
  const modal = document.getElementById('gp-quick-modal');
  const titleEl = document.getElementById('gp-quick-title');
  const bodyEl = document.getElementById('gp-quick-body');
  if (!modal || !bodyEl) return;

  let variant = product.variants?.[0] || 'Standard';
  let qty = 1;
  const disc = getDiscountPct(product.price, product.oldPrice);
  const isDigital = product.type === 'digital';
  const region = product.specs?.Region || 'Global';
  const outOfStock = Number(product.stockQty || 0) <= 0;

  titleEl.textContent = mode === 'buy' ? 'Quick Buy' : 'Quick Preview';

  const render = () => {
    const lineTotal = product.price * qty;
    bodyEl.innerHTML = `
      <div class="quick-grid">
        <div class="quick-media ${product.contain ? 'contain' : ''}">
          ${renderProductVisual(product)}
        </div>
        <div class="quick-info">
          <div class="product-meta">${escapeHtml(product.brand)} · ${escapeHtml(product.platform)}</div>
          <h3 class="quick-title">${escapeHtml(product.title)}</h3>
          <div class="product-price-row" style="margin-top:8px;">
            <span class="product-price tabular">${formatRs(product.price)}</span>
            ${product.oldPrice ? `<span class="product-old-price tabular">${formatRs(product.oldPrice)}</span>` : ''}
            ${disc > 0 ? `<span class="product-discount deal-pct tabular">-${disc}%</span>` : ''}
          </div>
          <p class="quick-compat">
            ${
              isDigital
                ? `<strong>Digital Product</strong> · Region: ${escapeHtml(region)} · Instant key delivery once payment is confirmed.`
                : `<strong>Physical Product</strong> · ${escapeHtml(product.stock)} (${product.stockQty} left) · Cash on Delivery available.`
            }
          </p>
          ${mode === 'preview' ? `<p class="quick-desc">${escapeHtml(product.description)}</p>` : ''}

          ${
            product.variants?.length
              ? `
            <div class="variant-group" style="margin:12px 0;">
              <div class="variant-label">Option</div>
              <div class="variant-btns">
                ${product.variants
                  .map(
                    (v) => `<button type="button" class="variant-btn ${v === variant ? 'active' : ''}" data-qv="${escapeHtml(v)}">${escapeHtml(v)}</button>`
                  )
                  .join('')}
              </div>
            </div>
          `
              : ''
          }

          <div class="quick-total-row">
            <div class="qty-stepper">
              <button type="button" id="q-dec" aria-label="Decrease quantity">−</button>
              <span class="tabular">${qty}</span>
              <button type="button" id="q-inc" aria-label="Increase quantity">+</button>
            </div>
            <div style="text-align:right;">
              <div style="font-size:12px; color:var(--ink-muted);">Final Price</div>
              <strong class="tabular" style="font-size:18px; color:var(--ink);">${formatRs(lineTotal)}</strong>
            </div>
          </div>

          <div class="quick-actions">
            ${
              outOfStock
                ? `<button type="button" class="btn-outline" disabled style="flex:1; opacity:.6;">Out of Stock</button>`
                : mode === 'buy'
                  ? `<button type="button" class="btn-primary" id="q-checkout" style="flex:1;">Continue to Checkout</button>`
                  : `<button type="button" class="btn-primary" id="q-add" style="flex:1;">Add to Cart</button>
                     <button type="button" class="btn-dark" id="q-checkout">Quick Buy</button>`
            }
          </div>
          <div style="margin-top:10px; font-size:12.5px;">
            <a href="/product.html?id=${encodeURIComponent(product.id)}" class="link-btn">View full details &amp; community discussions &rarr;</a>
          </div>
        </div>
      </div>
    `;

    bodyEl.querySelectorAll('[data-qv]').forEach((btn) =>
      btn.addEventListener('click', () => {
        variant = btn.dataset.qv;
        render();
      })
    );
    document.getElementById('q-dec')?.addEventListener('click', () => {
      if (qty > 1) {
        qty -= 1;
        render();
      }
    });
    document.getElementById('q-inc')?.addEventListener('click', () => {
      if (qty < Math.max(1, product.stockQty || 1)) {
        qty += 1;
        render();
      }
    });
    document.getElementById('q-add')?.addEventListener('click', async () => {
      try {
        await addToCart(product.id, variant, qty);
        modal.classList.remove('open');
        showToast(`Added ${qty} × ${product.title}`);
      } catch (err) {
        showToast(err.message || 'Could not add to cart');
      }
    });
    document.getElementById('q-checkout')?.addEventListener('click', async () => {
      try {
        await addToCart(product.id, variant, qty);
        modal.classList.remove('open');
        openCheckoutModal();
      } catch (err) {
        showToast(err.message || 'Could not add to cart');
      }
    });
  };

  render();
  modal.classList.add('open');
}

function renderCart() {
  const cart = getCart();
  const totals = getCartTotals();
  const applied = getAppliedPromo();
  const countEl = document.getElementById('gp-cart-count');
  if (countEl) countEl.textContent = String(totals.itemCount);

  const body = document.getElementById('gp-cart-body');
  const foot = document.getElementById('gp-cart-foot');
  if (!body || !foot) return;

  if (cart.length === 0) {
    body.innerHTML = `
      <div class="empty-state" style="border:0; padding:48px 12px;">
        <h3>Your cart is empty</h3>
        <p>Add digital game keys or gaming gear to check out in seconds.</p>
        <a href="/#catalog" class="btn-primary" id="gp-empty-shop-btn">Browse Store</a>
      </div>
    `;
    document.getElementById('gp-empty-shop-btn')?.addEventListener('click', closeCartDrawer);
    foot.innerHTML = '';
    return;
  }

  let deliveryBanner = '';
  if (!totals.hasPhysical) {
    deliveryBanner = `<div class="cart-note free">Digital order — instant code delivery after payment confirmation.</div>`;
  } else if (totals.deliveryFee === 0) {
    deliveryBanner = `<div class="cart-note free">Free standard delivery unlocked.</div>`;
  } else {
    const remaining = FREE_DELIVERY_THRESHOLD - Math.max(0, totals.subtotal - totals.discount);
    deliveryBanner = `<div class="cart-note">Add <strong class="tabular">${formatRs(remaining)}</strong> more for free delivery.</div>`;
  }

  body.innerHTML =
    deliveryBanner +
    cart
      .map((item) => {
        const product = getProducts().find((p) => p.id === item.productId) || item;
        return `
          <div class="cart-item">
            <div class="cart-item-thumb">${renderProductVisual(product)}</div>
            <div>
              <div class="cart-item-name">${escapeHtml(item.title)}</div>
              <div class="cart-item-variant">${escapeHtml(item.variant)} · ${item.type === 'digital' ? 'Digital key' : 'Physical'}</div>
              <div class="qty-stepper">
                <button type="button" data-qty-dec data-id="${escapeHtml(item.productId)}" data-variant="${escapeHtml(item.variant)}" aria-label="Decrease quantity">−</button>
                <span class="tabular">${item.qty}</span>
                <button type="button" data-qty-inc data-id="${escapeHtml(item.productId)}" data-variant="${escapeHtml(item.variant)}" aria-label="Increase quantity">+</button>
              </div>
            </div>
            <div class="cart-item-right">
              <div class="cart-item-price tabular">${formatRs(item.price * item.qty)}</div>
              <button type="button" class="cart-remove" data-remove data-id="${escapeHtml(item.productId)}" data-variant="${escapeHtml(item.variant)}">Remove</button>
            </div>
          </div>
        `;
      })
      .join('');

  body.querySelectorAll('[data-qty-dec]').forEach((btn) =>
    btn.addEventListener('click', () =>
      updateCartQty(btn.dataset.id, btn.dataset.variant, -1).catch((e) => showToast(e.message))
    )
  );
  body.querySelectorAll('[data-qty-inc]').forEach((btn) =>
    btn.addEventListener('click', () =>
      updateCartQty(btn.dataset.id, btn.dataset.variant, 1).catch((e) => showToast(e.message))
    )
  );
  body.querySelectorAll('[data-remove]').forEach((btn) =>
    btn.addEventListener('click', () =>
      removeFromCart(btn.dataset.id, btn.dataset.variant).catch((e) => showToast(e.message))
    )
  );

  foot.innerHTML = `
    <form class="promo-form" id="gp-promo-form">
      <input
        type="text"
        id="gp-promo-input"
        placeholder="Enter discount code"
        value="${applied ? escapeHtml(applied.code) : ''}"
        aria-label="Discount code"
      />
      ${
        totals.promoCode
          ? `<button type="button" class="btn-promo-clear" id="gp-promo-clear">Remove</button>`
          : `<button type="submit" class="btn-promo-apply">Apply</button>`
      }
    </form>
    <div id="gp-promo-msg" class="promo-msg"></div>

    <div class="summary-line" style="margin-top:10px;">
      <span>Subtotal (${totals.itemCount} ${totals.itemCount === 1 ? 'item' : 'items'})</span>
      <span class="tabular">${formatRs(totals.subtotal)}</span>
    </div>
    ${
      totals.discount > 0
        ? `
      <div class="summary-line" style="color:var(--success);">
        <span>Discount (${escapeHtml(totals.promoCode)})</span>
        <span class="tabular">−${formatRs(totals.discount)}</span>
      </div>
    `
        : ''
    }
    <div class="summary-line">
      <span>Delivery</span>
      <span class="tabular">${totals.deliveryFee === 0 ? 'Free' : formatRs(totals.deliveryFee)}</span>
    </div>
    <div class="summary-total">
      <span>Total</span>
      <span class="tabular">${formatRs(totals.total)}</span>
    </div>
    <button type="button" class="btn-primary" style="width:100%" id="gp-proceed-checkout">
      Proceed to Checkout
    </button>
  `;

  document.getElementById('gp-promo-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await applyPromoCode(document.getElementById('gp-promo-input').value);
    const msg = document.getElementById('gp-promo-msg');
    if (!res.ok) {
      msg.textContent = res.error;
      msg.className = 'promo-msg error';
    } else {
      showToast(`Applied ${res.promo.code}`);
    }
  });

  document.getElementById('gp-promo-clear')?.addEventListener('click', () => {
    clearPromoCode();
    showToast('Discount code removed');
  });

  document.getElementById('gp-proceed-checkout')?.addEventListener('click', () => {
    closeCartDrawer();
    openCheckoutModal();
  });
}

function submitPostForm(actionUrl, fields) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = actionUrl;
  Object.entries(fields).forEach(([k, v]) => {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = k;
    input.value = String(v);
    form.appendChild(input);
  });
  document.body.appendChild(form);
  form.submit();
}

export async function openCheckoutModal() {
  const cart = getCart();
  if (cart.length === 0) {
    showToast('Your cart is empty');
    return;
  }
  await refreshPaymentStatus();
  const gateways = getGatewayStatus();
  const totals = getCartTotals();
  const profile = getCustomerProfile();
  const user = getCurrentUser();
  const modal = document.getElementById('gp-checkout-modal');
  const title = document.getElementById('gp-checkout-title');
  const body = document.getElementById('gp-checkout-body');
  if (!modal || !body) return;

  const checkoutIdempotencyKey =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `ord-${crypto.randomUUID()}`
      : `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  title.textContent = totals.hasPhysical ? 'Checkout' : 'Digital Checkout';
  body.innerHTML = `
    <form id="gp-checkout-form" novalidate>
      <div class="checkout-grid">
        <div>
          <div id="gp-checkout-error" class="form-error" style="display:none;"></div>

          <div class="co-step">
            <h3 class="co-step-title">1. Customer Information</h3>
            <p class="co-step-note">${user ? `Signed in as ${escapeHtml(user.email)}` : 'Guest checkout enabled — no account required.'}</p>
            <div class="form-row">
              <div class="form-field">
                <label for="co-name">Full Name</label>
                <input id="co-name" type="text" autocomplete="name" value="${escapeHtml(profile.name || user?.name || '')}" placeholder="Your full name" required>
              </div>
              <div class="form-field">
                <label for="co-phone">Phone Number</label>
                <input id="co-phone" type="tel" autocomplete="tel" value="${escapeHtml(profile.phone || '')}" placeholder="98XXXXXXXX" required>
              </div>
            </div>
            <div class="form-field" style="margin-bottom:0;">
              <label for="co-email">Email ${totals.hasPhysical ? '(for receipt & digital keys)' : '(instant digital delivery)'}</label>
              <input id="co-email" type="email" autocomplete="email" value="${escapeHtml(profile.email || user?.email || '')}" placeholder="you@example.com" required>
            </div>
          </div>

          ${
            totals.hasPhysical
              ? `
            <div class="co-step">
              <h3 class="co-step-title">2. Delivery Information</h3>
              <div class="form-row">
                <div class="form-field" style="margin-bottom:0;">
                  <label for="co-city">City</label>
                  <select id="co-city" autocomplete="address-level2">
                    ${['Kathmandu', 'Lalitpur', 'Bhaktapur', 'Pokhara', 'Biratnagar', 'Butwal']
                      .map((c) => `<option value="${c}" ${profile.city === c ? 'selected' : ''}>${c}</option>`)
                      .join('')}
                  </select>
                </div>
                <div class="form-field" style="margin-bottom:0;">
                  <label for="co-address">Street / Area</label>
                  <input id="co-address" type="text" autocomplete="street-address" value="${escapeHtml(profile.address || '')}" placeholder="Ward, Tole, Landmark" required>
                </div>
              </div>
            </div>
          `
              : `<div class="cart-note free" style="margin:12px 0;">Digital-only order — shipping address skipped.</div>`
          }

          <div class="co-step" style="margin-bottom:0; border-bottom:0; padding-bottom:0;">
            <h3 class="co-step-title">${totals.hasPhysical ? '3' : '2'}. Payment Method</h3>
            <div class="pay-options">
              <label class="pay-option">
                <input type="radio" name="pay" value="Cash on Delivery" checked>
                Cash on Delivery (COD)
              </label>
              <label class="pay-option" style="${gateways.esewa.configured ? '' : 'opacity:0.75;'}">
                <input type="radio" name="pay" value="eSewa" ${gateways.esewa.configured ? '' : 'disabled'}>
                eSewa ePay v2 ${gateways.esewa.configured ? `(${gateways.esewa.mode})` : '— Merchant credentials required'}
              </label>
              <label class="pay-option" style="${gateways.khalti.configured ? '' : 'opacity:0.75;'}">
                <input type="radio" name="pay" value="Khalti" ${gateways.khalti.configured ? '' : 'disabled'}>
                Khalti ePayment v2 ${gateways.khalti.configured ? `(${gateways.khalti.mode})` : '— Merchant credentials required'}
              </label>
            </div>
          </div>
        </div>

        <div class="checkout-summary">
          <h3>${totals.hasPhysical ? '4' : '3'}. Order Review</h3>
          ${cart
            .map(
              (item) => `
              <div class="co-item">
                <span>${escapeHtml(item.title)} × ${item.qty} <span class="muted">(${item.type === 'digital' ? 'Digital' : 'Physical'})</span></span>
                <strong class="tabular">${formatRs(item.price * item.qty)}</strong>
              </div>
            `
            )
            .join('')}
          <div class="summary-line" style="margin-top:12px;">
            <span>Subtotal</span>
            <span class="tabular">${formatRs(totals.subtotal)}</span>
          </div>
          ${
            totals.discount > 0
              ? `
            <div class="summary-line" style="color:var(--success);">
              <span>Promo (${escapeHtml(totals.promoCode)})</span>
              <span class="tabular">−${formatRs(totals.discount)}</span>
            </div>
          `
              : ''
          }
          <div class="summary-line">
            <span>Delivery</span>
            <span class="tabular">${totals.deliveryFee === 0 ? 'Free' : formatRs(totals.deliveryFee)}</span>
          </div>
          <div class="summary-total">
            <span>Total</span>
            <span class="tabular">${formatRs(totals.total)}</span>
          </div>
          <button type="submit" class="btn-primary" id="gp-place-order-btn" style="width:100%">
            Place Order · ${formatRs(totals.total)}
          </button>
          <p style="font-size:12px; color:var(--ink-muted); margin:10px 0 0; text-align:center;">
            Prices, stock &amp; discounts are verified server-side.
          </p>
        </div>
      </div>
    </form>
  `;

  modal.classList.add('open');

  document.getElementById('gp-checkout-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('gp-checkout-error');
    const submitBtn = document.getElementById('gp-place-order-btn');
    errEl.style.display = 'none';

    const name = document.getElementById('co-name').value.trim();
    const phone = document.getElementById('co-phone').value.trim();
    const email = document.getElementById('co-email').value.trim();
    const city = document.getElementById('co-city')?.value || 'Digital Delivery';
    const address = document.getElementById('co-address')?.value.trim() || 'Instant Email';
    const paymentMethod =
      document.querySelector('input[name="pay"]:checked')?.value || 'Cash on Delivery';

    if (!name || phone.length < 7 || !email.includes('@')) {
      errEl.textContent = 'Please enter a valid name, phone number, and email address.';
      errEl.style.display = 'block';
      return;
    }
    if (totals.hasPhysical && !address) {
      errEl.textContent = 'Please enter your delivery street or area.';
      errEl.style.display = 'block';
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Processing order...';

    try {
      const result = await placeOrder({
        customer: { name, phone, email, city, address },
        paymentMethod,
        idempotencyKey: checkoutIdempotencyKey
      });

      if (result.paymentAction?.type === 'esewa_form') {
        submitPostForm(result.paymentAction.actionUrl, result.paymentAction.fields);
        return;
      }
      if (result.paymentAction?.type === 'redirect') {
        window.location.href = result.paymentAction.url;
        return;
      }

      const order = result.order;
      title.textContent = 'Order Confirmed';
      body.innerHTML = `
        <div class="order-confirm">
          <div class="order-confirm-icon">${ICONS.check}</div>
          <h3 style="margin:0 0 6px; font-size:21px;">Thank you, ${escapeHtml(name)}</h3>
          <p style="margin:0; color:var(--ink-secondary); font-size:14px;">
            Order <strong class="tabular">${escapeHtml(order.orderId)}</strong> placed via ${escapeHtml(paymentMethod)}.
            Total: <strong class="tabular">${formatRs(order.total)}</strong>.
          </p>
          <p style="font-size:13.5px; color:var(--ink-muted); margin-top:14px;">
            Payment status: <strong>${escapeHtml(order.paymentStatus)}</strong>.
            ${order.hasPhysical ? `Delivery address: ${escapeHtml(address)}, ${escapeHtml(city)}.` : 'Digital keys are assigned automatically once payment is marked Paid.'}
          </p>
          <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap; margin-top:20px;">
            <a href="/customer.html#orders" class="btn-dark">View in My Orders</a>
            <button type="button" class="btn-primary" id="gp-done-btn">Continue Shopping</button>
          </div>
        </div>
      `;

      document.getElementById('gp-done-btn')?.addEventListener('click', () => {
        modal.classList.remove('open');
      });
    } catch (err) {
      errEl.textContent = err.message || 'Could not place order. Please try again.';
      errEl.style.display = 'block';
      submitBtn.disabled = false;
      submitBtn.textContent = `Place Order · ${formatRs(totals.total)}`;
    }
  });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
