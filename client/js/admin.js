import { api } from './api.js';
import { CATEGORIES, loadProducts, renderProductVisual } from './catalog.js';
import {
  ORDER_STATUSES,
  SHIPMENT_STATUSES,
  formatDate,
  formatNPR,
  getCurrentUser,
  isAdmin,
  logoutAccount,
  refreshSession
} from './store.js';
import { showToast } from './shell.js';

const LOGO_SVG = `
  <svg width="32" height="32" viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <rect width="40" height="40" rx="10" fill="#F85606"/>
    <path d="M12.5 15.5h15a4.5 4.5 0 0 1 4.44 5.24l-.8 4.8a3.2 3.2 0 0 1-5.6 1.5l-2.34-2.54h-6.4l-2.34 2.54a3.2 3.2 0 0 1-5.6-1.5l-.8-4.8A4.5 4.5 0 0 1 12.5 15.5Z" fill="#FFFFFF"/>
    <rect x="12.2" y="18.6" width="5.2" height="1.8" rx="0.9" fill="#F85606"/>
    <rect x="13.9" y="16.9" width="1.8" height="5.2" rx="0.9" fill="#F85606"/>
    <circle cx="24.5" cy="18.4" r="1.25" fill="#F85606"/>
    <circle cx="27.3" cy="20.4" r="1.25" fill="#F85606"/>
    <circle cx="24.5" cy="22.1" r="1.25" fill="#F85606"/>
  </svg>
`;

const root = document.getElementById('admin-root');
let activeSection = 'overview';
let searchQuery = '';
let orderFilter = 'all';
let shipmentFilter = 'all';

const cache = {
  overview: { stats: {}, salesByCategory: [] },
  products: [],
  orders: [],
  shipments: [],
  customers: [],
  payments: [],
  digitalKeys: [],
  promoCodes: [],
  reviews: [],
  reports: [],
  salesReport: { topProducts: [], byPayment: [] },
  notifications: []
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function statusClass(status) {
  if (status === 'Delivered' || status === 'Paid' || status === 'Active' || status === 'Arrived' || status === 'available') return 'st-delivered';
  if (status === 'Being Shipped' || status === 'In Transit' || status === 'assigned') return 'st-shipped';
  if (status === 'Cancelled' || status === 'Refunded' || status === 'Failed' || status === 'Out of stock') return 'st-cancelled';
  return 'st-warehouse';
}

function renderGate() {
  root.innerHTML = `
    <div class="admin-gate">
      <div class="admin-gate-card">
        <div style="display:flex; justify-content:center;">${LOGO_SVG}</div>
        <h1>Admin sign-in required</h1>
        <p>This workspace is protected by server-side role verification. Sign in with your administrator account to manage products, orders, digital keys, and moderation.</p>
        <div style="display:grid; gap:10px;">
          <a href="/Signin/Signin.html?role=admin&next=/admin.html" class="btn-primary" style="width:100%;">Sign In as Admin</a>
          <a href="/" class="btn-secondary" style="width:100%;">Back to Customer Store</a>
        </div>
      </div>
    </div>
  `;
}

async function refreshAdminData() {
  const [
    overview,
    productsRes,
    ordersRes,
    shipmentsRes,
    customersRes,
    paymentsRes,
    keysRes,
    promosRes,
    reviewsRes,
    reportsRes,
    salesRepRes,
    notifsRes
  ] = await Promise.all([
    api.get('/api/admin/overview').catch(() => ({ stats: {}, salesByCategory: [] })),
    loadProducts({ all: true, force: true }).catch(() => []),
    api.get('/api/admin/orders').catch(() => ({ orders: [] })),
    api.get('/api/admin/shipments').catch(() => ({ shipments: [] })),
    api.get('/api/admin/customers').catch(() => ({ customers: [] })),
    api.get('/api/admin/payments').catch(() => ({ payments: [] })),
    api.get('/api/admin/digital-keys').catch(() => ({ keys: [] })),
    api.get('/api/admin/promo-codes').catch(() => ({ promoCodes: [] })),
    api.get('/api/admin/reviews').catch(() => ({ reviews: [] })),
    api.get('/api/admin/moderation/reports').catch(() => ({ reports: [] })),
    api.get('/api/admin/reports').catch(() => ({ topProducts: [], byPayment: [] })),
    api.get('/api/admin/notifications').catch(() => ({ notifications: [] }))
  ]);

  cache.overview = overview;
  cache.products = Array.isArray(productsRes) ? productsRes : [];
  cache.orders = ordersRes.orders || [];
  cache.shipments = shipmentsRes.shipments || [];
  cache.customers = customersRes.customers || [];
  cache.payments = paymentsRes.payments || [];
  cache.digitalKeys = keysRes.keys || [];
  cache.promoCodes = promosRes.promoCodes || [];
  cache.reviews = reviewsRes.reviews || [];
  cache.reports = (reportsRes.reports || []).filter((r) => r.status === 'open');
  cache.salesReport = salesRepRes;
  cache.notifications = notifsRes.notifications || [];
}

function renderLayout() {
  const pendingCount = cache.orders.filter((o) => o.status === 'In warehouse').length;
  const inRouteCount = cache.shipments.filter((s) => s.status !== 'Arrived').length;
  const unreadNotifs = cache.notifications.filter((n) => !n.read).length;

  const labels = {
    overview: 'Overview',
    products: 'Products',
    orders: 'Orders',
    inventory: 'Inventory',
    keys: 'Digital Keys',
    promos: 'Promo Codes',
    supply: 'Shipments & Supply',
    customers: 'Customers',
    payments: 'Payments',
    reviews: 'Reviews',
    moderation: 'Moderation',
    reports: 'Sales Reports',
    notifications: 'Notifications'
  };

  root.innerHTML = `
    <div class="admin-shell">
      <aside class="admin-sidebar">
        <div class="admin-brand">
          ${LOGO_SVG}
          <div>
            Gaming Portal
            <span class="admin-brand-role">Admin Console</span>
          </div>
        </div>

        <nav class="admin-nav" aria-label="Admin navigation">
          <button type="button" class="admin-nav-btn ${activeSection === 'overview' ? 'active' : ''}" data-section="overview"><span>Overview</span></button>
          <button type="button" class="admin-nav-btn ${activeSection === 'products' ? 'active' : ''}" data-section="products"><span>Products</span><span class="admin-nav-count">${cache.products.length}</span></button>
          <button type="button" class="admin-nav-btn ${activeSection === 'orders' ? 'active' : ''}" data-section="orders"><span>Orders</span><span class="admin-nav-count">${pendingCount}</span></button>
          <button type="button" class="admin-nav-btn ${activeSection === 'inventory' ? 'active' : ''}" data-section="inventory"><span>Inventory</span></button>
          <button type="button" class="admin-nav-btn ${activeSection === 'keys' ? 'active' : ''}" data-section="keys"><span>Digital Keys</span><span class="admin-nav-count">${cache.overview.stats?.digitalKeysAvailable ?? 0}</span></button>
          <button type="button" class="admin-nav-btn ${activeSection === 'promos' ? 'active' : ''}" data-section="promos"><span>Promo Codes</span><span class="admin-nav-count">${cache.promoCodes.length}</span></button>
          <button type="button" class="admin-nav-btn ${activeSection === 'supply' ? 'active' : ''}" data-section="supply"><span>Shipments &amp; Supply</span><span class="admin-nav-count">${inRouteCount}</span></button>
          <button type="button" class="admin-nav-btn ${activeSection === 'customers' ? 'active' : ''}" data-section="customers"><span>Customers</span></button>
          <button type="button" class="admin-nav-btn ${activeSection === 'payments' ? 'active' : ''}" data-section="payments"><span>Payments</span></button>
          <button type="button" class="admin-nav-btn ${activeSection === 'reviews' ? 'active' : ''}" data-section="reviews"><span>Reviews</span><span class="admin-nav-count">${cache.reviews.length}</span></button>
          <button type="button" class="admin-nav-btn ${activeSection === 'moderation' ? 'active' : ''}" data-section="moderation"><span>Moderation</span><span class="admin-nav-count">${cache.reports.length}</span></button>
          <button type="button" class="admin-nav-btn ${activeSection === 'reports' ? 'active' : ''}" data-section="reports"><span>Sales Reports</span></button>
          <button type="button" class="admin-nav-btn ${activeSection === 'notifications' ? 'active' : ''}" data-section="notifications"><span>Notifications</span><span class="admin-nav-count">${unreadNotifs}</span></button>
        </nav>

        <div class="admin-sidebar-foot">
          <div style="font-size:12px;color:#94a3b8;padding:0 12px 6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(getCurrentUser()?.email || '')}">${escapeHtml(getCurrentUser()?.email || '')}</div>
          <a href="/watchlist/tod.html" class="admin-sidebar-link">Order Status Board</a>
          <a href="/community.html" class="admin-sidebar-link">Gaming Community</a>
          <a href="/customer.html" class="admin-sidebar-link">Customer Portal</a>
          <a href="/" class="admin-sidebar-link">View Storefront</a>
          <button type="button" class="admin-sidebar-link" id="admin-logout">Sign Out</button>
        </div>
      </aside>

      <div class="admin-main">
        <header class="admin-topbar">
          <div class="admin-breadcrumb">Admin / <strong>${labels[activeSection]}</strong></div>
          <div class="admin-topbar-actions">
            <input type="search" class="admin-search" id="admin-search" value="${escapeHtml(searchQuery)}" placeholder="Search ${labels[activeSection].toLowerCase()}..." aria-label="Search">
            <button type="button" class="btn-primary" id="admin-add-product">Add Product</button>
          </div>
        </header>
        <main class="admin-content" id="admin-content"></main>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-section]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSection = btn.dataset.section;
      searchQuery = '';
      renderLayout();
    });
  });

  document.getElementById('admin-search').addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderSectionContent();
  });

  document.getElementById('admin-add-product').addEventListener('click', () => openProductModal());
  document.getElementById('admin-logout').addEventListener('click', async () => {
    await logoutAccount();
    window.location.href = '/Signin/Signin.html?role=admin';
  });

  renderSectionContent();
}

function renderSectionContent() {
  const c = document.getElementById('admin-content');
  if (!c) return;
  if (activeSection === 'overview') renderOverview(c);
  if (activeSection === 'products') renderProducts(c);
  if (activeSection === 'orders') renderOrders(c);
  if (activeSection === 'inventory') renderInventory(c);
  if (activeSection === 'keys') renderDigitalKeys(c);
  if (activeSection === 'promos') renderPromoCodes(c);
  if (activeSection === 'supply') renderSupply(c);
  if (activeSection === 'customers') renderCustomers(c);
  if (activeSection === 'payments') renderPayments(c);
  if (activeSection === 'reviews') renderReviews(c);
  if (activeSection === 'moderation') renderModeration(c);
  if (activeSection === 'reports') renderReports(c);
  if (activeSection === 'notifications') renderNotifications(c);
}

function renderOverview(c) {
  const s = cache.overview.stats || {};
  const cats = cache.overview.salesByCategory || [];
  const maxCat = Math.max(...cats.map((x) => Number(x.revenue || 0)), 1);

  c.innerHTML = `
    <div class="panel-head">
      <div>
        <h1>Store Overview</h1>
        <p>${(s.products ?? 0) === 0 ? 'Your PostgreSQL marketplace is live and ready for its first product.' : 'Live metrics queried directly from PostgreSQL.'}</p>
      </div>
      ${(s.products ?? 0) === 0 ? `<button type="button" class="btn-primary" id="ov-first-prod">Add Your First Product</button>` : ''}
    </div>

    <div class="stat-strip">
      <div class="stat-cell"><div class="stat-label">Total Products</div><div class="stat-value tabular">${s.products ?? 0}</div><div class="stat-meta">${s.digitalKeysAvailable ?? 0} digital keys ready</div></div>
      <div class="stat-cell"><div class="stat-label">Total Orders</div><div class="stat-value tabular">${s.orders ?? 0}</div><div class="stat-meta">${s.payments ?? 0} payment records</div></div>
      <div class="stat-cell"><div class="stat-label">Total Customers</div><div class="stat-value tabular">${s.customers ?? 0}</div><div class="stat-meta">${s.communityPosts ?? 0} community posts</div></div>
      <div class="stat-cell"><div class="stat-label">Total Revenue</div><div class="stat-value tabular">${formatNPR(s.revenue ?? 0)}</div><div class="stat-meta">${s.reviews ?? 0} verified/store reviews</div></div>
    </div>

    <div class="admin-split">
      <div class="admin-box" style="padding:0; overflow:hidden;">
        <div style="display:flex; justify-content:space-between; align-items:center; padding:16px 20px; border-bottom:1px solid var(--border);">
          <h2 style="margin:0;">Recent Orders</h2>
          <button type="button" class="link-btn" id="ov-all-orders">Manage all</button>
        </div>
        ${
          cache.orders.length === 0
            ? `<div class="admin-empty-cta"><div style="font-weight:700; font-size:15px;">No orders received yet.</div><p>When customers place orders, they will appear here automatically.</p></div>`
            : `<div class="data-table-wrap" style="border:0; border-radius:0;">
                <table class="data-table">
                  <thead><tr><th>Order</th><th>Customer</th><th>Status</th><th class="num">Total</th></tr></thead>
                  <tbody>
                    ${cache.orders.slice(0, 5).map((o) => `
                      <tr>
                        <td class="tabular"><strong>${escapeHtml(o.orderId)}</strong></td>
                        <td>${escapeHtml(o.customerName)}</td>
                        <td><span class="status-text ${statusClass(o.status)}">${escapeHtml(o.status)}</span></td>
                        <td class="num tabular"><strong>${formatNPR(o.total)}</strong></td>
                      </tr>`).join('')}
                  </tbody>
                </table>
               </div>`
        }
      </div>

      <div class="admin-box">
        <h2>Sales by Category</h2>
        ${
          cats.length === 0
            ? `<div class="chart-empty-box">Sales analytics will appear once your store receives orders.</div>`
            : cats.map((x) => `
              <div class="bar-row">
                <div class="bar-head"><span>${escapeHtml(x.category || 'Other')}</span><strong class="tabular">${formatNPR(x.revenue)}</strong></div>
                <div class="bar-track"><div class="bar-fill" style="width:${Math.round((Number(x.revenue || 0) / maxCat) * 100)}%"></div></div>
              </div>`).join('')
        }
      </div>
    </div>
  `;

  document.getElementById('ov-first-prod')?.addEventListener('click', () => openProductModal());
  document.getElementById('ov-all-orders')?.addEventListener('click', () => {
    activeSection = 'orders';
    renderLayout();
  });
}

function renderProducts(c) {
  const q = searchQuery.trim().toLowerCase();
  const list = cache.products.filter(
    (p) => !q || p.title.toLowerCase().includes(q) || p.brand.toLowerCase().includes(q) || p.platform.toLowerCase().includes(q)
  );
  c.innerHTML = `
    <div class="toolbar-row">
      <div><h1 style="margin:0;font-size:22px;font-weight:800;">Products Management</h1><p class="muted" style="margin:3px 0 0;font-size:13.5px;">Create, edit, upload images, and manage live store catalog.</p></div>
      <button type="button" class="btn-primary" id="prod-add-inline">${cache.products.length === 0 ? 'Add Your First Product' : 'Add Product'}</button>
    </div>
    <div class="data-table-wrap">
      <table class="data-table">
        <thead><tr><th>Image</th><th>Product</th><th>Category</th><th>Type</th><th class="num">Price</th><th>Stock</th><th>Status</th><th class="num">Actions</th></tr></thead>
        <tbody>
          ${
            list.length === 0
              ? `<tr><td colspan="8"><div class="admin-empty-cta"><div style="font-weight:700;font-size:15px;">${cache.products.length === 0 ? 'No products have been added yet.' : 'No matching products.'}</div><p>Add your first game, console, or accessory listing to populate the storefront.</p></div></td></tr>`
              : list.map((p) => `
                <tr>
                  <td><div class="table-thumb">${renderProductVisual(p)}</div></td>
                  <td><div style="font-weight:600;">${escapeHtml(p.title)}</div><div class="muted" style="font-size:12px;">${escapeHtml(p.brand)} · ${escapeHtml(p.platform)}</div></td>
                  <td>${escapeHtml(p.categoryLabel)}</td>
                  <td class="muted">${p.type === 'digital' ? `Digital (${p.availableKeys ?? 0} keys)` : 'Physical'}</td>
                  <td class="num tabular"><strong>${formatNPR(p.price)}</strong>${p.oldPrice ? `<div class="muted" style="font-size:11px;text-decoration:line-through;">${formatNPR(p.oldPrice)}</div>` : ''}</td>
                  <td class="tabular">${p.stockQty}</td>
                  <td><span class="status-text ${statusClass(p.status)}">${escapeHtml(p.status)}</span></td>
                  <td class="num"><div style="display:inline-flex;gap:6px;">
                    <button type="button" class="btn-table" data-edit-prod="${escapeHtml(p.id)}">Edit</button>
                    <button type="button" class="btn-table btn-table-danger" data-del-prod="${escapeHtml(p.id)}">Delete</button>
                  </div></td>
                </tr>`).join('')
          }
        </tbody>
      </table>
    </div>
  `;
  document.getElementById('prod-add-inline')?.addEventListener('click', () => openProductModal());
  c.querySelectorAll('[data-edit-prod]').forEach((b) =>
    b.addEventListener('click', () => {
      const p = cache.products.find((x) => x.id === b.dataset.editProd);
      if (p) openProductModal(p);
    })
  );
  c.querySelectorAll('[data-del-prod]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api.del(`/api/products/${encodeURIComponent(b.dataset.delProd)}`);
        showToast('Product deleted');
        await refreshAdminData();
        renderLayout();
      } catch (err) {
        showToast(err.message);
      }
    })
  );
}

function renderOrders(c) {
  const q = searchQuery.trim().toLowerCase();
  const list = cache.orders.filter(
    (o) =>
      (orderFilter === 'all' || o.status === orderFilter) &&
      (!q || o.orderId.toLowerCase().includes(q) || o.customerName.toLowerCase().includes(q) || o.customerEmail.toLowerCase().includes(q))
  );
  c.innerHTML = `
    <div class="toolbar-row">
      <div><h1 style="margin:0;font-size:22px;font-weight:800;">Orders Management</h1><p class="muted" style="margin:3px 0 0;font-size:13.5px;">Marking an order Paid automatically allocates available digital keys.</p></div>
      <div class="segmented">
        <button type="button" class="${orderFilter === 'all' ? 'active' : ''}" data-of="all">All</button>
        ${ORDER_STATUSES.map((st) => `<button type="button" class="${orderFilter === st ? 'active' : ''}" data-of="${st}">${st}</button>`).join('')}
      </div>
    </div>
    <div class="data-table-wrap">
      <table class="data-table">
        <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Method</th><th class="num">Total</th><th>Payment</th><th>Status</th></tr></thead>
        <tbody>
          ${
            list.length === 0
              ? `<tr><td colspan="7"><div class="admin-empty-cta"><div style="font-weight:700;">No orders yet.</div></div></td></tr>`
              : list.map((o) => `
                <tr>
                  <td class="tabular"><strong>${escapeHtml(o.orderId)}</strong><div class="muted" style="font-size:11px;">${formatDate(o.createdAt)}</div></td>
                  <td><div style="font-weight:600;">${escapeHtml(o.customerName)}</div><div class="muted" style="font-size:12px;">${escapeHtml(o.customerEmail)}</div></td>
                  <td style="max-width:220px;">${escapeHtml((o.items || []).map((i) => `${i.title} ×${i.qty}`).join(', '))}</td>
                  <td class="muted">${escapeHtml(o.paymentMethod)}</td>
                  <td class="num tabular"><strong>${formatNPR(o.total)}</strong></td>
                  <td>
                    <select class="status-select" data-pay-status="${escapeHtml(o.orderId)}">
                      ${['Pending', 'Paid', 'Failed', 'Cancelled', 'Refunded'].map((ps) => `<option value="${ps}" ${o.paymentStatus === ps ? 'selected' : ''}>${ps}</option>`).join('')}
                    </select>
                  </td>
                  <td>
                    <select class="status-select" data-order-status="${escapeHtml(o.orderId)}">
                      ${ORDER_STATUSES.map((st) => `<option value="${st}" ${o.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                    </select>
                  </td>
                </tr>`).join('')
          }
        </tbody>
      </table>
    </div>
  `;
  c.querySelectorAll('[data-of]').forEach((b) =>
    b.addEventListener('click', () => {
      orderFilter = b.dataset.of;
      renderOrders(c);
    })
  );
  c.querySelectorAll('[data-order-status]').forEach((sel) =>
    sel.addEventListener('change', async () => {
      try {
        await api.patch(`/api/admin/orders/${encodeURIComponent(sel.dataset.orderStatus)}/status`, { status: sel.value });
        showToast('Order status updated');
        await refreshAdminData();
        renderLayout();
      } catch (err) {
        showToast(err.message);
        renderLayout();
      }
    })
  );
  c.querySelectorAll('[data-pay-status]').forEach((sel) =>
    sel.addEventListener('change', async () => {
      try {
        const res = await api.patch(`/api/admin/orders/${encodeURIComponent(sel.dataset.payStatus)}/payment-status`, { paymentStatus: sel.value });
        showToast(res.keysAllocated ? `Paid — allocated ${res.keysAllocated} digital key(s)` : 'Payment status updated');
        await refreshAdminData();
        renderLayout();
      } catch (err) {
        showToast(err.message);
        renderLayout();
      }
    })
  );
}

function renderInventory(c) {
  c.innerHTML = `
    <div class="toolbar-row"><div><h1 style="margin:0;font-size:22px;font-weight:800;">Inventory Management</h1></div><button type="button" class="btn-primary" id="inv-add">Add Product</button></div>
    <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Product</th><th>Category</th><th>Type</th><th class="num">Stock</th><th>Status</th><th class="num">Action</th></tr></thead><tbody>
      ${cache.products.length === 0 ? `<tr><td colspan="6" style="text-align:center;padding:32px;" class="muted">No inventory items yet.</td></tr>` : cache.products.map((p) => `<tr><td><strong>${escapeHtml(p.title)}</strong></td><td>${escapeHtml(p.categoryLabel)}</td><td class="muted">${p.type}</td><td class="num tabular">${p.stockQty}</td><td><span class="status-text ${statusClass(p.status)}">${escapeHtml(p.stockLabel || p.status)}</span></td><td class="num"><button type="button" class="btn-table" data-inv-edit="${escapeHtml(p.id)}">Update</button></td></tr>`).join('')}
    </tbody></table></div>`;
  document.getElementById('inv-add')?.addEventListener('click', () => openProductModal());
  c.querySelectorAll('[data-inv-edit]').forEach((b) =>
    b.addEventListener('click', () => {
      const p = cache.products.find((x) => x.id === b.dataset.invEdit);
      if (p) openProductModal(p);
    })
  );
}

function renderDigitalKeys(c) {
  const digitalProds = cache.products.filter((p) => p.type === 'digital');
  c.innerHTML = `
    <div class="toolbar-row">
      <div><h1 style="margin:0;font-size:22px;font-weight:800;">Digital Keys Inventory</h1><p class="muted" style="margin:3px 0 0;font-size:13.5px;">Bulk upload Steam, PSN, Xbox, or top-up keys. Assigned atomically on verified payment.</p></div>
      <button type="button" class="btn-primary" id="upload-keys-btn">Upload Keys</button>
    </div>
    <div class="data-table-wrap">
      <table class="data-table">
        <thead><tr><th>Product</th><th>Variant</th><th>Masked Key</th><th>Status</th><th>Order</th><th>Assigned To</th><th class="num">Action</th></tr></thead>
        <tbody>
          ${
            cache.digitalKeys.length === 0
              ? `<tr><td colspan="7" style="text-align:center;padding:32px;" class="muted">${digitalProds.length === 0 ? 'Add a digital product first, then upload keys here.' : 'No digital keys uploaded yet.'}</td></tr>`
              : cache.digitalKeys.map((k) => `
                <tr>
                  <td><strong>${escapeHtml(k.productId)}</strong></td>
                  <td class="muted">${escapeHtml(k.variant)}</td>
                  <td><code class="order-key-code">${escapeHtml(k.keyPreview)}</code></td>
                  <td><span class="status-text ${statusClass(k.status)}">${escapeHtml(k.status)}</span></td>
                  <td class="tabular muted">${escapeHtml(k.orderId || '—')}</td>
                  <td class="muted">${escapeHtml(k.assignedEmail || '—')}</td>
                  <td class="num">${k.status === 'available' ? `<button type="button" class="btn-table btn-table-danger" data-del-key="${k.id}">Delete</button>` : '—'}</td>
                </tr>`).join('')
          }
        </tbody>
      </table>
    </div>
  `;
  document.getElementById('upload-keys-btn')?.addEventListener('click', openDigitalKeysModal);
  c.querySelectorAll('[data-del-key]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api.del(`/api/admin/digital-keys/${b.dataset.delKey}`);
        showToast('Key removed');
        await refreshAdminData();
        renderLayout();
      } catch (err) {
        showToast(err.message);
      }
    })
  );
}

function renderPromoCodes(c) {
  c.innerHTML = `
    <div class="toolbar-row">
      <div><h1 style="margin:0;font-size:22px;font-weight:800;">Promo Codes</h1><p class="muted" style="margin:3px 0 0;font-size:13.5px;">Create percentage or flat NPR discounts verified server-side during checkout.</p></div>
      <button type="button" class="btn-primary" id="add-promo-btn">Create Promo Code</button>
    </div>
    <div class="data-table-wrap">
      <table class="data-table">
        <thead><tr><th>Code</th><th>Discount</th><th>Min Subtotal</th><th>Used</th><th>Status</th><th class="num">Action</th></tr></thead>
        <tbody>
          ${
            cache.promoCodes.length === 0
              ? `<tr><td colspan="6" style="text-align:center;padding:32px;" class="muted">No promo codes created yet.</td></tr>`
              : cache.promoCodes.map((p) => `
                <tr>
                  <td><strong class="tabular">${escapeHtml(p.code)}</strong></td>
                  <td class="tabular">${p.type === 'percent' ? `${p.value}% off` : `${formatNPR(p.value)} off`}</td>
                  <td class="tabular muted">${formatNPR(p.minSubtotal)}</td>
                  <td class="tabular">${p.usedCount}${p.maxUses ? ` / ${p.maxUses}` : ''}</td>
                  <td><span class="status-text ${p.active ? 'st-delivered' : 'st-cancelled'}">${p.active ? 'Active' : 'Inactive'}</span></td>
                  <td class="num"><button type="button" class="btn-table btn-table-danger" data-del-promo="${p.id}">Delete</button></td>
                </tr>`).join('')
          }
        </tbody>
      </table>
    </div>
  `;
  document.getElementById('add-promo-btn')?.addEventListener('click', openPromoModal);
  c.querySelectorAll('[data-del-promo]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api.del(`/api/admin/promo-codes/${b.dataset.delPromo}`);
        showToast('Promo code deleted');
        await refreshAdminData();
        renderLayout();
      } catch (err) {
        showToast(err.message);
      }
    })
  );
}

function renderSupply(c) {
  const top = cache.salesReport.topProducts || [];
  const filtered = cache.shipments.filter((s) => shipmentFilter === 'all' || s.status === shipmentFilter);
  c.innerHTML = `
    <div class="panel-head">
      <div><h1>Shipments &amp; Supply</h1><p>Track top-grossing products and factory shipments en route to the store.</p></div>
      <button type="button" class="btn-primary" id="log-shipment-btn">Log Shipment</button>
    </div>

    <section class="panel-section">
      <div class="panel-subhead"><h2>Best-Grossing Products</h2></div>
      <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Rank</th><th>Product</th><th class="num">Units</th><th class="num">Revenue</th></tr></thead><tbody>
        ${top.length === 0 ? `<tr><td colspan="4" style="text-align:center;padding:28px;" class="muted">Product performance will appear once orders are placed.</td></tr>` : top.map((r, i) => `<tr><td class="tabular"><strong>#${i + 1}</strong></td><td>${escapeHtml(r.title)}</td><td class="num tabular">${r.units}</td><td class="num tabular"><strong>${formatNPR(r.revenue)}</strong></td></tr>`).join('')}
      </tbody></table></div>
    </section>

    <section class="panel-section">
      <div class="toolbar-row">
        <div><h2 style="margin:0;font-size:16px;font-weight:700;">Factory Shipments</h2><p class="muted" style="margin:3px 0 0;font-size:13px;">Marking a shipment Arrived automatically restocks the product.</p></div>
        <div class="segmented">
          <button type="button" class="${shipmentFilter === 'all' ? 'active' : ''}" data-sf="all">All</button>
          ${SHIPMENT_STATUSES.map((st) => `<button type="button" class="${shipmentFilter === st ? 'active' : ''}" data-sf="${st}">${st}</button>`).join('')}
        </div>
      </div>
      <div class="data-table-wrap"><table class="data-table"><thead><tr><th>ID</th><th>Product</th><th>Route</th><th class="num">Qty</th><th>ETA</th><th>Stage</th><th class="num">Action</th></tr></thead><tbody>
        ${filtered.length === 0 ? `<tr><td colspan="7" style="text-align:center;padding:28px;" class="muted">No shipments scheduled yet.</td></tr>` : filtered.map((s) => `
          <tr>
            <td class="tabular"><strong>${escapeHtml(s.id)}</strong></td>
            <td>${escapeHtml(s.productTitle)}</td>
            <td class="muted">${escapeHtml(s.factory)} &rarr; ${escapeHtml(s.destination)}</td>
            <td class="num tabular">${s.qty}</td>
            <td class="muted">${escapeHtml(s.eta)}</td>
            <td><select class="status-select" data-ship-st="${escapeHtml(s.id)}">${SHIPMENT_STATUSES.map((st) => `<option value="${st}" ${s.status === st ? 'selected' : ''}>${st}</option>`).join('')}</select></td>
            <td class="num"><button type="button" class="btn-table btn-table-danger" data-del-ship="${escapeHtml(s.id)}">Remove</button></td>
          </tr>`).join('')}
      </tbody></table></div>
    </section>
  `;
  document.getElementById('log-shipment-btn')?.addEventListener('click', openShipmentModal);
  c.querySelectorAll('[data-sf]').forEach((b) =>
    b.addEventListener('click', () => {
      shipmentFilter = b.dataset.sf;
      renderSupply(c);
    })
  );
  c.querySelectorAll('[data-ship-st]').forEach((sel) =>
    sel.addEventListener('change', async () => {
      try {
        await api.patch(`/api/admin/shipments/${encodeURIComponent(sel.dataset.shipSt)}`, { status: sel.value });
        showToast(sel.value === 'Arrived' ? 'Shipment arrived — stock replenished' : 'Shipment stage updated');
        await refreshAdminData();
        renderLayout();
      } catch (err) {
        showToast(err.message);
        renderLayout();
      }
    })
  );
  c.querySelectorAll('[data-del-ship]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api.del(`/api/admin/shipments/${encodeURIComponent(b.dataset.delShip)}`);
        showToast('Shipment removed');
        await refreshAdminData();
        renderLayout();
      } catch (err) {
        showToast(err.message);
      }
    })
  );
}

function renderCustomers(c) {
  c.innerHTML = `
    <div class="toolbar-row"><div><h1 style="margin:0;font-size:22px;font-weight:800;">Customers</h1></div></div>
    <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Name</th><th>Email</th><th>City</th><th class="num">Orders</th><th class="num">Total Spent</th></tr></thead><tbody>
      ${cache.customers.length === 0 ? `<tr><td colspan="5" style="text-align:center;padding:32px;" class="muted">No customers registered yet.</td></tr>` : cache.customers.map((u) => `<tr><td><strong>${escapeHtml(u.name)}</strong></td><td class="muted">${escapeHtml(u.email)}</td><td>${escapeHtml(u.city || '—')}</td><td class="num tabular">${u.ordersCount}</td><td class="num tabular"><strong>${formatNPR(u.totalSpent)}</strong></td></tr>`).join('')}
    </tbody></table></div>`;
}

function renderPayments(c) {
  c.innerHTML = `
    <div class="toolbar-row"><div><h1 style="margin:0;font-size:22px;font-weight:800;">Payments Ledger</h1></div></div>
    <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Order</th><th>Provider</th><th>Ref</th><th>Date</th><th>Status</th><th class="num">Amount</th></tr></thead><tbody>
      ${cache.payments.length === 0 ? `<tr><td colspan="6" style="text-align:center;padding:32px;" class="muted">No payment records yet.</td></tr>` : cache.payments.map((p) => `<tr><td class="tabular"><strong>${escapeHtml(p.orderId)}</strong></td><td style="text-transform:uppercase;">${escapeHtml(p.provider)}</td><td class="muted tabular">${escapeHtml(p.gatewayRef || p.transactionUuid)}</td><td class="muted">${formatDate(p.createdAt)}</td><td><span class="status-text ${statusClass(p.status)}">${escapeHtml(p.status)}</span></td><td class="num tabular"><strong>${formatNPR(p.amount)}</strong></td></tr>`).join('')}
    </tbody></table></div>`;
}

function renderReviews(c) {
  c.innerHTML = `
    <div class="toolbar-row"><div><h1 style="margin:0;font-size:22px;font-weight:800;">Review Moderation</h1></div></div>
    <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Product</th><th>Author</th><th>Rating</th><th>Comment</th><th>Verified</th><th class="num">Action</th></tr></thead><tbody>
      ${cache.reviews.length === 0 ? `<tr><td colspan="6" style="text-align:center;padding:32px;" class="muted">No reviews submitted yet.</td></tr>` : cache.reviews.map((r) => `<tr><td><strong>${escapeHtml(r.productTitle || r.productId)}</strong></td><td>${escapeHtml(r.author)}</td><td class="tabular">${r.rating}/5</td><td style="max-width:260px;">${escapeHtml(r.comment)}</td><td>${r.verifiedPurchase ? 'Yes' : 'No'}</td><td class="num"><button type="button" class="btn-table btn-table-danger" data-del-rev="${r.id}">Delete</button></td></tr>`).join('')}
    </tbody></table></div>`;
  c.querySelectorAll('[data-del-rev]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api.del(`/api/admin/reviews/${b.dataset.delRev}`);
        showToast('Review deleted');
        await refreshAdminData();
        renderLayout();
      } catch (err) {
        showToast(err.message);
      }
    })
  );
}

function renderModeration(c) {
  c.innerHTML = `
    <div class="toolbar-row"><div><h1 style="margin:0;font-size:22px;font-weight:800;">Community Moderation</h1></div></div>
    <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Post</th><th>Reason</th><th>Note</th><th>Date</th><th class="num">Actions</th></tr></thead><tbody>
      ${cache.reports.length === 0 ? `<tr><td colspan="5" style="text-align:center;padding:32px;" class="muted">No open community reports.</td></tr>` : cache.reports.map((r) => `<tr><td><strong>${escapeHtml(r.postTitle || r.postId)}</strong></td><td>${escapeHtml(r.reason)}</td><td class="muted">${escapeHtml(r.note || '—')}</td><td class="muted">${formatDate(r.createdAt)}</td><td class="num"><div style="display:inline-flex;gap:6px;"><button type="button" class="btn-table" data-dismiss="${escapeHtml(r.id)}">Dismiss</button><button type="button" class="btn-table btn-table-danger" data-del-post="${escapeHtml(r.postId)}">Delete Post</button></div></td></tr>`).join('')}
    </tbody></table></div>`;
  c.querySelectorAll('[data-dismiss]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api.post(`/api/admin/moderation/reports/${encodeURIComponent(b.dataset.dismiss)}/dismiss`);
        showToast('Report dismissed');
        await refreshAdminData();
        renderLayout();
      } catch (err) {
        showToast(err.message || 'Could not dismiss report');
      }
    })
  );
  c.querySelectorAll('[data-del-post]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api.del(`/api/admin/moderation/posts/${encodeURIComponent(b.dataset.delPost)}`);
        showToast('Post deleted');
        await refreshAdminData();
        renderLayout();
      } catch (err) {
        showToast(err.message || 'Could not delete post');
      }
    })
  );
}

function renderReports(c) {
  const byPay = cache.salesReport.byPayment || [];
  c.innerHTML = `
    <div class="toolbar-row"><div><h1 style="margin:0;font-size:22px;font-weight:800;">Sales Reports</h1></div></div>
    <div class="data-table-wrap"><table class="data-table"><thead><tr><th>Payment Method</th><th class="num">Orders</th><th class="num">Revenue</th></tr></thead><tbody>
      ${byPay.length === 0 ? `<tr><td colspan="3" style="text-align:center;padding:32px;" class="muted">No sales recorded yet.</td></tr>` : byPay.map((r) => `<tr><td><strong>${escapeHtml(r.method)}</strong></td><td class="num tabular">${r.count}</td><td class="num tabular"><strong>${formatNPR(r.total)}</strong></td></tr>`).join('')}
    </tbody></table></div>`;
}

function renderNotifications(c) {
  c.innerHTML = `
    <div class="toolbar-row">
      <div><h1 style="margin:0;font-size:22px;font-weight:800;">Notifications</h1></div>
      <div style="display:flex;gap:8px;">
        <button type="button" class="btn-secondary" id="notif-read-all">Mark all read</button>
        <button type="button" class="btn-table btn-table-danger" id="notif-clear">Clear all</button>
      </div>
    </div>
    <div class="admin-box">
      ${cache.notifications.length === 0 ? `<div class="muted" style="text-align:center;padding:24px;">No notifications yet.</div>` : cache.notifications.map((n) => `<div style="padding:10px 0;border-bottom:1px solid var(--border);"><div style="${n.read ? 'color:var(--ink-secondary);' : 'font-weight:600;'}">${escapeHtml(n.message)}</div><div class="muted" style="font-size:12px;">${formatDate(n.createdAt)}</div></div>`).join('')}
    </div>`;
  document.getElementById('notif-read-all')?.addEventListener('click', async () => {
    try {
      await api.post('/api/admin/notifications/read-all');
      await refreshAdminData();
      renderLayout();
    } catch (err) {
      showToast(err.message || 'Could not mark notifications read');
    }
  });
  document.getElementById('notif-clear')?.addEventListener('click', async () => {
    try {
      await api.del('/api/admin/notifications');
      await refreshAdminData();
      renderLayout();
    } catch (err) {
      showToast(err.message || 'Could not clear notifications');
    }
  });
}

/* Modals */
function ensureModal(id, title, bodyHtml) {
  document.getElementById(id)?.remove();
  const el = document.createElement('div');
  el.id = id;
  el.className = 'modal-backdrop open';
  el.innerHTML = `<div class="modal-card"><div class="modal-head"><h2>${escapeHtml(title)}</h2><button type="button" class="icon-close" data-close-modal aria-label="Close">×</button></div><div class="modal-body">${bodyHtml}</div></div>`;
  document.body.appendChild(el);
  el.querySelector('[data-close-modal]').addEventListener('click', () => el.remove());
  el.addEventListener('click', (e) => {
    if (e.target === el) el.remove();
  });
  return el;
}

function openProductModal(existing = null) {
  let imageUrl = existing?.image || '';
  const modal = ensureModal(
    'admin-prod-modal',
    existing ? 'Edit Product' : 'Add Product',
    `
    <form id="ap-form">
      <div class="form-row">
        <div class="form-field"><label>Title</label><input id="ap-title" required value="${escapeHtml(existing?.title || '')}" placeholder="e.g. DualSense Wireless Controller"></div>
        <div class="form-field"><label>Brand</label><input id="ap-brand" required value="${escapeHtml(existing?.brand || '')}" placeholder="e.g. Sony"></div>
      </div>
      <div class="form-row">
        <div class="form-field"><label>Category</label><select id="ap-cat">${CATEGORIES.filter((c) => c.id !== 'all').map((c) => `<option value="${c.id}" ${existing?.category === c.id ? 'selected' : ''}>${c.label}</option>`).join('')}</select></div>
        <div class="form-field"><label>Type</label><select id="ap-type"><option value="physical" ${existing?.type === 'physical' ? 'selected' : ''}>Physical</option><option value="digital" ${existing?.type === 'digital' ? 'selected' : ''}>Digital Key</option></select></div>
      </div>
      <div class="form-row">
        <div class="form-field"><label>Platform</label><input id="ap-platform" required value="${escapeHtml(existing?.platform || 'PC')}" placeholder="PS5 / PC / Steam"></div>
        <div class="form-field"><label>Status</label><select id="ap-status">${['Active', 'Draft', 'Out of stock', 'Archived'].map((st) => `<option value="${st}" ${existing?.status === st ? 'selected' : ''}>${st}</option>`).join('')}</select></div>
      </div>
      <div class="form-row">
        <div class="form-field"><label>Price (NPR)</label><input id="ap-price" type="number" min="1" required value="${existing?.price ?? ''}"></div>
        <div class="form-field"><label>Old Price (optional)</label><input id="ap-old-price" type="number" min="1" value="${existing?.oldPrice ?? ''}"></div>
      </div>
      <div class="form-row">
        <div class="form-field"><label>Stock Qty</label><input id="ap-stock" type="number" min="0" required value="${existing?.stockQty ?? 10}"></div>
        <div class="form-field"><label>Variants (comma-separated)</label><input id="ap-variants" value="${escapeHtml((existing?.variants || ['Standard']).join(', '))}"></div>
      </div>
      <div class="form-field"><label>Image URL or Upload</label><input id="ap-img-url" value="${escapeHtml(imageUrl)}" placeholder="/uploads/... or https://..."><input id="ap-img-file" type="file" accept="image/*" style="margin-top:6px;"></div>
      <div class="form-field"><label>Description</label><textarea id="ap-desc" rows="3">${escapeHtml(existing?.description || '')}</textarea></div>
      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
        <button type="submit" class="btn-primary">${existing ? 'Save Changes' : 'Create Product'}</button>
      </div>
    </form>
  `
  );

  modal.querySelector('#ap-img-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await api.uploadImage(file);
      imageUrl = res.url;
      modal.querySelector('#ap-img-url').value = res.url;
      showToast('Image uploaded');
    } catch (err) {
      showToast(err.message);
    }
  });

  modal.querySelector('#ap-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      title: modal.querySelector('#ap-title').value.trim(),
      brand: modal.querySelector('#ap-brand').value.trim(),
      category: modal.querySelector('#ap-cat').value,
      type: modal.querySelector('#ap-type').value,
      platform: modal.querySelector('#ap-platform').value.trim(),
      status: modal.querySelector('#ap-status').value,
      price: Number(modal.querySelector('#ap-price').value),
      oldPrice: modal.querySelector('#ap-old-price').value ? Number(modal.querySelector('#ap-old-price').value) : null,
      stockQty: Number(modal.querySelector('#ap-stock').value),
      variants: modal.querySelector('#ap-variants').value.split(',').map((s) => s.trim()).filter(Boolean),
      image: modal.querySelector('#ap-img-url').value.trim() || null,
      description: modal.querySelector('#ap-desc').value.trim()
    };
    try {
      if (existing) await api.put(`/api/products/${encodeURIComponent(existing.id)}`, payload);
      else await api.post('/api/products', payload);
      modal.remove();
      showToast(existing ? 'Product updated' : 'Product created');
      await refreshAdminData();
      renderLayout();
    } catch (err) {
      showToast(err.message);
    }
  });
}

function openDigitalKeysModal() {
  const prods = cache.products.filter((p) => p.type === 'digital');
  if (!prods.length) {
    showToast('Create a Digital Key product first');
    return;
  }
  const modal = ensureModal(
    'admin-keys-modal',
    'Bulk Upload Digital Keys',
    `<form id="ak-form">
      <div class="form-field"><label>Product</label><select id="ak-prod">${prods.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.title)}</option>`).join('')}</select></div>
      <div class="form-field"><label>Variant</label><input id="ak-variant" value="Standard"></div>
      <div class="form-field"><label>Keys (one per line)</label><textarea id="ak-keys" rows="6" required placeholder="XXXX-YYYY-ZZZZ&#10;AAAA-BBBB-CCCC"></textarea></div>
      <div style="display:flex;justify-content:flex-end;"><button type="submit" class="btn-primary">Upload Keys</button></div>
    </form>`
  );
  modal.querySelector('#ak-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const keys = modal.querySelector('#ak-keys').value.split('\n').map((s) => s.trim()).filter(Boolean);
    try {
      const res = await api.post('/api/admin/digital-keys', {
        productId: modal.querySelector('#ak-prod').value,
        variant: modal.querySelector('#ak-variant').value.trim() || 'Standard',
        keys
      });
      modal.remove();
      showToast(`Uploaded ${res.added} key(s) (${res.skipped} duplicate skipped)`);
      await refreshAdminData();
      renderLayout();
    } catch (err) {
      showToast(err.message);
    }
  });
}

function openPromoModal() {
  const modal = ensureModal(
    'admin-promo-modal',
    'Create Promo Code',
    `<form id="prm-form">
      <div class="form-row">
        <div class="form-field"><label>Code</label><input id="prm-code" required placeholder="LAUNCH10"></div>
        <div class="form-field"><label>Type</label><select id="prm-type"><option value="percent">Percent (%)</option><option value="flat">Flat (NPR)</option></select></div>
      </div>
      <div class="form-row">
        <div class="form-field"><label>Value</label><input id="prm-val" type="number" min="1" required></div>
        <div class="form-field"><label>Min Subtotal (NPR)</label><input id="prm-min" type="number" min="0" value="0"></div>
      </div>
      <div style="display:flex;justify-content:flex-end;"><button type="submit" class="btn-primary">Create Code</button></div>
    </form>`
  );
  modal.querySelector('#prm-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/admin/promo-codes', {
        code: modal.querySelector('#prm-code').value.trim().toUpperCase(),
        type: modal.querySelector('#prm-type').value,
        value: Number(modal.querySelector('#prm-val').value),
        minSubtotal: Number(modal.querySelector('#prm-min').value || 0),
        active: true
      });
      modal.remove();
      showToast('Promo code created');
      await refreshAdminData();
      renderLayout();
    } catch (err) {
      showToast(err.message);
    }
  });
}

function openShipmentModal() {
  if (!cache.products.length) {
    showToast('Add a product first');
    return;
  }
  const modal = ensureModal(
    'admin-ship-modal',
    'Log Factory Shipment',
    `<form id="sh-form">
      <div class="form-field"><label>Product</label><select id="sh-prod">${cache.products.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.title)}</option>`).join('')}</select></div>
      <div class="form-row">
        <div class="form-field"><label>Factory</label><input id="sh-factory" required placeholder="Shenzhen Hub"></div>
        <div class="form-field"><label>Destination</label><input id="sh-dest" required value="Kathmandu Store"></div>
      </div>
      <div class="form-row">
        <div class="form-field"><label>Quantity</label><input id="sh-qty" type="number" min="1" required value="20"></div>
        <div class="form-field"><label>ETA</label><input id="sh-eta" type="date" required></div>
      </div>
      <div class="form-field"><label>Stage</label><select id="sh-status">${SHIPMENT_STATUSES.map((s) => `<option value="${s}">${s}</option>`).join('')}</select></div>
      <div style="display:flex;justify-content:flex-end;"><button type="submit" class="btn-primary">Log Shipment</button></div>
    </form>`
  );
  modal.querySelector('#sh-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/admin/shipments', {
        productId: modal.querySelector('#sh-prod').value,
        factory: modal.querySelector('#sh-factory').value.trim(),
        destination: modal.querySelector('#sh-dest').value.trim(),
        qty: Number(modal.querySelector('#sh-qty').value),
        eta: modal.querySelector('#sh-eta').value,
        status: modal.querySelector('#sh-status').value
      });
      modal.remove();
      showToast('Shipment logged');
      await refreshAdminData();
      renderLayout();
    } catch (err) {
      showToast(err.message);
    }
  });
}

(async function boot() {
  root.innerHTML = `<div style="padding:64px;text-align:center;color:var(--ink-muted);">Verifying administrator session...</div>`;
  await refreshSession();
  if (!isAdmin()) {
    renderGate();
    return;
  }
  await refreshAdminData();
  renderLayout();
})();
