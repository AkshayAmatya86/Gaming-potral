import { getProducts, renderProductVisual } from './catalog.js';
import {
  addToCart,
  fetchMyDigitalKeys,
  fetchMyOrders,
  formatDate,
  formatRs,
  getCartTotals,
  getCurrentUser,
  getCustomerProfile,
  getWishlist,
  logoutAccount,
  saveCustomerProfile,
  toggleWishlist
} from './store.js';
import { initShell, openCartDrawer, openCheckoutModal, showToast } from './shell.js';

const shellReady = initShell({ active: 'account' });

const userHead = document.getElementById('cust-user-head');
const content = document.getElementById('cust-content');
const navBtns = document.querySelectorAll('.cust-nav-btn');

const VALID_TABS = ['overview', 'orders', 'keys', 'watchlist', 'profile'];
const params = new URLSearchParams(window.location.search);
const queryTab = params.get('tab');
let activeTab = VALID_TABS.includes(queryTab)
  ? queryTab
  : VALID_TABS.includes(location.hash.slice(1))
    ? location.hash.slice(1)
    : 'overview';

let ordersCache = [];
let keysCache = [];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function statusClass(status) {
  if (status === 'Delivered' || status === 'Paid') return 'st-delivered';
  if (status === 'Being Shipped') return 'st-shipped';
  if (status === 'Cancelled' || status === 'Failed' || status === 'Refunded') return 'st-cancelled';
  return 'st-warehouse';
}

function showPaymentBannerIfPresent() {
  const payState = params.get('payment');
  const orderRef = params.get('order');
  if (!payState) return '';
  if (payState === 'success') {
    return `<div class="cart-note free" style="margin-bottom:16px;">Payment confirmed for order <strong>${escapeHtml(orderRef || '')}</strong>. Any digital keys are ready under Digital Keys.</div>`;
  }
  if (payState === 'pending') {
    return `<div class="cart-note" style="margin-bottom:16px;">Payment verification is still pending for order <strong>${escapeHtml(orderRef || '')}</strong>. Please refresh in a moment or contact support if already charged.</div>`;
  }
  if (payState === 'notfound') {
    return `<div class="form-error" style="margin-bottom:16px;">We could not match that payment reference to an order. Please check My Orders or contact support.</div>`;
  }
  if (payState === 'failed' || payState === 'invalid') {
    return `<div class="form-error" style="margin-bottom:16px;">Payment could not be verified for order <strong>${escapeHtml(orderRef || '')}</strong>. Please try again or contact support.</div>`;
  }
  return '';
}

function renderSidebarUser() {
  const user = getCurrentUser();
  if (!user) {
    userHead.innerHTML = `
      <div class="cust-user-name">Guest Shopper</div>
      <div class="cust-user-email">Sign in to sync your account</div>
      <a href="/Signin/Signin.html?next=/customer.html" class="btn-primary" style="width:100%; margin-top:12px;">Log In</a>
    `;
    return;
  }
  userHead.innerHTML = `
    <div class="cust-user-name">${escapeHtml(user.name)}</div>
    <div class="cust-user-email">${escapeHtml(user.email)}</div>
    <div style="display:flex; gap:10px; margin-top:10px; font-size:12.5px;">
      ${user.role === 'admin' ? `<a href="/admin.html" class="link-btn">Admin Console</a>` : ''}
      <button type="button" class="link-btn" id="cust-logout" style="color:var(--ink-muted);">Log out</button>
    </div>
  `;
  document.getElementById('cust-logout')?.addEventListener('click', async () => {
    await logoutAccount();
    ordersCache = [];
    keysCache = [];
    showToast('Signed out');
    renderAll();
  });
}

async function refreshCustomerData() {
  if (!getCurrentUser()) {
    ordersCache = [];
    keysCache = [];
    return;
  }
  const [orders, keys] = await Promise.all([
    fetchMyOrders().catch(() => []),
    fetchMyDigitalKeys().catch(() => [])
  ]);
  ordersCache = orders;
  keysCache = keys;
}

function renderOverview() {
  const user = getCurrentUser();
  const wishCount = getWishlist().length;
  const cartCount = getCartTotals().itemCount;

  content.innerHTML = `
    ${showPaymentBannerIfPresent()}
    <div class="panel-head">
      <div>
        <h1>${user ? `Welcome back, ${escapeHtml(user.name.split(' ')[0])}` : 'Customer Dashboard'}</h1>
        <p>Manage orders, digital game codes, saved gear, and delivery details.</p>
      </div>
      <button type="button" class="btn-primary" id="ov-open-cart">Open Cart (${cartCount})</button>
    </div>

    <div class="stat-strip">
      <div class="stat-cell">
        <div class="stat-label">Orders</div>
        <div class="stat-value tabular">${ordersCache.length}</div>
      </div>
      <div class="stat-cell">
        <div class="stat-label">Digital Keys</div>
        <div class="stat-value tabular">${keysCache.length}</div>
      </div>
      <div class="stat-cell">
        <div class="stat-label">Watchlist</div>
        <div class="stat-value tabular">${wishCount}</div>
      </div>
      <div class="stat-cell">
        <div class="stat-label">Cart Items</div>
        <div class="stat-value tabular">${cartCount}</div>
      </div>
    </div>

    <div class="panel-section">
      <div class="panel-subhead">
        <h2>Recent Orders</h2>
        <button type="button" class="link-btn" data-jump="orders">View all</button>
      </div>
      ${
        !user
          ? `<div class="empty-inline"><a href="/Signin/Signin.html?next=/customer.html" class="link-btn">Sign in</a> to view your orders and digital keys.</div>`
          : ordersCache.length === 0
            ? `<div class="empty-inline">No orders yet. <a href="/#catalog" class="link-btn">Browse the store</a></div>`
            : `
          <div class="data-table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Date</th>
                  <th>Items</th>
                  <th>Status</th>
                  <th class="num">Total</th>
                </tr>
              </thead>
              <tbody>
                ${ordersCache
                  .slice(0, 4)
                  .map(
                    (o) => `
                    <tr>
                      <td class="tabular"><strong>${escapeHtml(o.orderId)}</strong></td>
                      <td class="muted">${formatDate(o.createdAt)}</td>
                      <td>${escapeHtml((o.items || []).map((i) => `${i.title} ×${i.qty}`).join(', '))}</td>
                      <td><span class="status-text ${statusClass(o.status)}">${escapeHtml(o.status)}</span></td>
                      <td class="num tabular"><strong>${formatRs(o.total)}</strong></td>
                    </tr>
                  `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
      }
    </div>
  `;

  document.getElementById('ov-open-cart')?.addEventListener('click', openCartDrawer);
  content.querySelectorAll('[data-jump]').forEach((b) =>
    b.addEventListener('click', () => setTab(b.dataset.jump))
  );
}

function renderOrders() {
  const user = getCurrentUser();
  content.innerHTML = `
    ${showPaymentBannerIfPresent()}
    <div class="panel-head">
      <div>
        <h1>My Orders</h1>
        <p>Live status synced directly from the Gaming Portal database.</p>
      </div>
      <a href="/#catalog" class="btn-secondary">Shop More</a>
    </div>

    ${
      !user
        ? `<div class="empty-inline"><a href="/Signin/Signin.html?next=/customer.html#orders" class="link-btn">Sign in</a> to view your order history.</div>`
        : ordersCache.length === 0
          ? `<div class="empty-inline">You haven't placed any orders yet.</div>`
          : ordersCache
              .map(
                (o) => `
                <article class="order-card">
                  <div class="order-card-head">
                    <div>
                      <strong class="tabular">${escapeHtml(o.orderId)}</strong>
                      <span class="sep">·</span>
                      <span class="muted">${formatDate(o.createdAt)}</span>
                      <span class="sep">·</span>
                      <span class="muted">${escapeHtml(o.paymentMethod)} (${escapeHtml(o.paymentStatus)})</span>
                    </div>
                    <span class="status-text ${statusClass(o.status)}">${escapeHtml(o.status)}</span>
                  </div>
                  <div class="order-card-items">
                    ${(o.items || [])
                      .map(
                        (i) => `
                        <div class="order-card-item">
                          <span>${escapeHtml(i.title)} <span class="muted">(${escapeHtml(i.variant)}) × ${i.qty}</span></span>
                          <span class="tabular">${formatRs(i.price * i.qty)}</span>
                        </div>
                      `
                      )
                      .join('')}
                  </div>
                  <div class="order-card-foot">
                    <span class="muted">${escapeHtml(o.customerAddress || '')}${o.customerCity ? `, ${escapeHtml(o.customerCity)}` : ''}</span>
                    <strong class="tabular">Total: ${formatRs(o.total)}</strong>
                  </div>
                </article>
              `
              )
              .join('')
    }
  `;
}

function renderKeys() {
  const user = getCurrentUser();
  const products = getProducts();
  content.innerHTML = `
    <div class="panel-head">
      <div>
        <h1>Digital Keys</h1>
        <p>Your Steam, PSN, Xbox, and top-up PIN codes ready to redeem.</p>
      </div>
    </div>

    ${
      !user
        ? `<div class="empty-inline"><a href="/Signin/Signin.html?next=/customer.html#keys" class="link-btn">Sign in</a> to access your assigned digital keys.</div>`
        : keysCache.length === 0
          ? `<div class="empty-inline">No digital keys assigned yet. Purchased digital codes appear here automatically once payment is confirmed.</div>`
          : `
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Game / Product</th>
                <th>Order</th>
                <th>Assigned</th>
                <th>Code</th>
                <th class="num">Action</th>
              </tr>
            </thead>
            <tbody>
              ${keysCache
                .map((k) => {
                  const prod = products.find((p) => p.id === k.productId);
                  return `
                    <tr>
                      <td>
                        <div style="font-weight:600;">${escapeHtml(prod?.title || k.productId)}</div>
                        <div class="muted" style="font-size:12px;">${escapeHtml(k.variant)}</div>
                      </td>
                      <td class="tabular muted">${escapeHtml(k.orderId || '—')}</td>
                      <td class="muted">${formatDate(k.assignedAt || k.createdAt)}</td>
                      <td><code class="order-key-code">${escapeHtml(k.keyValue)}</code></td>
                      <td class="num">
                        <button type="button" class="btn-table" data-copy="${escapeHtml(k.keyValue)}">Copy</button>
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `
    }
  `;

  content.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copy);
        showToast('Key copied to clipboard');
      } catch {
        showToast(`Key: ${btn.dataset.copy}`);
      }
    });
  });
}

function renderWatchlist() {
  const user = getCurrentUser();
  const savedIds = getWishlist();
  const products = getProducts().filter((p) => savedIds.includes(p.id));
  content.innerHTML = `
    <div class="panel-head">
      <div>
        <h1>Watchlist</h1>
        <p>${products.length} saved ${products.length === 1 ? 'item' : 'items'} ready for quick checkout.</p>
      </div>
    </div>

    ${
      !user
        ? `<div class="empty-inline"><a href="/Signin/Signin.html?next=/customer.html#watchlist" class="link-btn">Sign in</a> to view your saved watchlist.</div>`
        : products.length === 0
          ? `<div class="empty-inline">Your watchlist is empty. <a href="/#catalog" class="link-btn">Browse the store</a></div>`
          : `
        <div class="cust-wish-grid">
          ${products
            .map(
              (p) => `
              <article class="product-card">
                <a href="/product.html?id=${encodeURIComponent(p.id)}" class="product-media ${p.contain ? 'contain' : ''}">
                  ${renderProductVisual(p)}
                </a>
                <div class="product-body">
                  <div class="product-meta">${escapeHtml(p.categoryLabel)} · ${escapeHtml(p.platform)}</div>
                  <h3 class="product-title"><a href="/product.html?id=${encodeURIComponent(p.id)}">${escapeHtml(p.title)}</a></h3>
                  <div class="product-price-row">
                    <span class="product-price tabular">${formatRs(p.price)}</span>
                  </div>
                  <div class="product-actions">
                    <button type="button" class="btn-card-add" data-wl-add="${escapeHtml(p.id)}">Add to Cart</button>
                    <button type="button" class="btn-card-buy" data-wl-buy="${escapeHtml(p.id)}">Buy</button>
                  </div>
                  <button type="button" class="cart-remove" style="margin-top:8px; align-self:flex-start;" data-wl-rem="${escapeHtml(p.id)}">Remove</button>
                </div>
              </article>
            `
            )
            .join('')}
        </div>
      `
    }
  `;

  content.querySelectorAll('[data-wl-add]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await addToCart(b.dataset.wlAdd);
        showToast('Added to cart');
      } catch (err) {
        showToast(err.message);
      }
    })
  );
  content.querySelectorAll('[data-wl-buy]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await addToCart(b.dataset.wlBuy);
        openCheckoutModal();
      } catch (err) {
        showToast(err.message);
      }
    })
  );
  content.querySelectorAll('[data-wl-rem]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await toggleWishlist(b.dataset.wlRem);
        renderWatchlist();
        showToast('Removed from watchlist');
      } catch (err) {
        showToast(err.message);
      }
    })
  );
}

function renderProfile() {
  const user = getCurrentUser();
  if (!user) {
    content.innerHTML = `<div class="empty-inline"><a href="/Signin/Signin.html?next=/customer.html#profile" class="link-btn">Sign in</a> to manage your profile and community bio.</div>`;
    return;
  }
  const profile = getCustomerProfile();
  content.innerHTML = `
    <div class="panel-head">
      <div>
        <h1>Profile &amp; Address</h1>
        <p>Saved details auto-fill checkout and power your public community profile.</p>
      </div>
    </div>

    <form id="profile-form" style="max-width:560px;">
      <div class="form-row">
        <div class="form-field">
          <label for="pf-name">Full Name</label>
          <input id="pf-name" type="text" value="${escapeHtml(profile.name)}" placeholder="Your full name" required>
        </div>
        <div class="form-field">
          <label for="pf-handle">Community Handle</label>
          <input id="pf-handle" type="text" value="${escapeHtml(profile.handle)}" placeholder="your_handle" required>
        </div>
      </div>
      <div class="form-row">
        <div class="form-field">
          <label for="pf-phone">Phone Number</label>
          <input id="pf-phone" type="tel" value="${escapeHtml(profile.phone)}" placeholder="98XXXXXXXX">
        </div>
        <div class="form-field">
          <label for="pf-email">Email Address</label>
          <input id="pf-email" type="email" value="${escapeHtml(profile.email)}" readonly style="opacity:.75;">
        </div>
      </div>
      <div class="form-row">
        <div class="form-field">
          <label for="pf-city">Default City</label>
          <select id="pf-city">
            ${['Kathmandu', 'Lalitpur', 'Bhaktapur', 'Pokhara', 'Biratnagar', 'Butwal']
              .map(
                (city) =>
                  `<option value="${city}" ${profile.city === city ? 'selected' : ''}>${city}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-field">
          <label for="pf-address">Street / Area</label>
          <input id="pf-address" type="text" value="${escapeHtml(profile.address)}" placeholder="Ward, Tole, Landmark">
        </div>
      </div>
      <div class="form-field">
        <label for="pf-bio">Short Community Bio</label>
        <textarea id="pf-bio" rows="2" placeholder="Share what you play...">${escapeHtml(profile.bio)}</textarea>
      </div>
      <div class="form-row">
        <div class="form-field">
          <label for="pf-platforms">Favorite Platforms (comma-separated)</label>
          <input id="pf-platforms" type="text" value="${escapeHtml((profile.platforms || []).join(', '))}" placeholder="PC, PS5, Nintendo">
        </div>
        <div class="form-field">
          <label for="pf-games">Favorite Games (comma-separated)</label>
          <input id="pf-games" type="text" value="${escapeHtml((profile.favoriteGames || []).join(', '))}" placeholder="eFootball, Elden Ring">
        </div>
      </div>
      <button type="submit" class="btn-primary">Save Details</button>
    </form>
  `;

  document.getElementById('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await saveCustomerProfile({
        name: document.getElementById('pf-name').value.trim(),
        handle: document.getElementById('pf-handle').value.trim().toLowerCase(),
        phone: document.getElementById('pf-phone').value.trim(),
        city: document.getElementById('pf-city').value,
        address: document.getElementById('pf-address').value.trim(),
        bio: document.getElementById('pf-bio').value.trim(),
        platforms: document.getElementById('pf-platforms').value.split(',').map((s) => s.trim()).filter(Boolean),
        favoriteGames: document.getElementById('pf-games').value.split(',').map((s) => s.trim()).filter(Boolean)
      });
      renderSidebarUser();
      showToast('Profile saved');
    } catch (err) {
      showToast(err.message || 'Could not update profile');
    }
  });
}

function setTab(tab) {
  activeTab = VALID_TABS.includes(tab) ? tab : 'overview';
  history.replaceState(null, '', `#${activeTab}`);
  navBtns.forEach((btn) =>
    btn.classList.toggle('active', btn.dataset.tab === activeTab)
  );
  if (activeTab === 'overview') renderOverview();
  if (activeTab === 'orders') renderOrders();
  if (activeTab === 'keys') renderKeys();
  if (activeTab === 'watchlist') renderWatchlist();
  if (activeTab === 'profile') renderProfile();
}

async function renderAll() {
  renderSidebarUser();
  await refreshCustomerData();
  setTab(activeTab);
}

navBtns.forEach((btn) =>
  btn.addEventListener('click', () => setTab(btn.dataset.tab))
);

window.addEventListener('gp:cart-change', () => {
  if (activeTab === 'overview') renderOverview();
});
window.addEventListener('gp:orders-change', async () => {
  await refreshCustomerData();
  if (activeTab === 'overview' || activeTab === 'orders' || activeTab === 'keys') {
    setTab(activeTab);
  }
});

shellReady.then(renderAll);
