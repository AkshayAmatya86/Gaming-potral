import { api } from './api.js';

export const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'games', label: 'Digital Games' },
  { id: 'controllers', label: 'Controllers' },
  { id: 'audio', label: 'Audio' },
  { id: 'peripherals', label: 'Keyboards & Mice' },
  { id: 'consoles', label: 'Consoles' },
  { id: 'giftcards', label: 'Gift Cards' }
];

// Clean legacy localStorage catalog keys once
try {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('gp_products_v1');
    localStorage.removeItem('gp_products_v2');
  }
} catch {
  // Ignore
}

let catalogCache = [];
let catalogLoaded = false;
let loadPromise = null;

function normalizeProduct(p) {
  if (!p) return null;
  return {
    ...p,
    stock: p.stockLabel || p.stock || (p.stockQty > 0 ? 'In stock' : 'Out of stock'),
    reviews: Number(p.reviewCount ?? p.reviews ?? 0),
    rating: p.rating != null ? Number(p.rating) : null
  };
}

export async function loadProducts({ force = false, all = false } = {}) {
  if (!force && !all && catalogLoaded) return catalogCache;
  if (!force && !all && loadPromise) return loadPromise;

  const query = all ? '?all=true' : '';
  const promise = api
    .get(`/api/products${query}`)
    .then((res) => {
      const list = Array.isArray(res?.products) ? res.products.map(normalizeProduct) : [];
      if (!all) {
        catalogCache = list;
        catalogLoaded = true;
      }
      window.dispatchEvent(new CustomEvent('gp:catalog-change', { detail: list }));
      return list;
    })
    .catch(() => (all ? [] : catalogCache))
    .finally(() => {
      if (!all) loadPromise = null;
    });

  if (!all) loadPromise = promise;
  return promise;
}

export async function fetchProductById(id) {
  if (!id) return null;
  try {
    const res = await api.get(`/api/products/${encodeURIComponent(id)}`);
    return res?.product ? normalizeProduct(res.product) : null;
  } catch {
    return null;
  }
}

export async function searchProductsApi(params = {}) {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.type) qs.set('type', params.type);
  if (params.sale) qs.set('sale', 'true');
  if (params.sort) qs.set('sort', params.sort);
  const res = await api.get(`/api/products?${qs.toString()}`);
  return Array.isArray(res?.products) ? res.products.map(normalizeProduct) : [];
}

export function getProducts() {
  return catalogCache;
}

export function setCatalogCache(list) {
  catalogCache = Array.isArray(list) ? list.map(normalizeProduct) : [];
  catalogLoaded = true;
  window.dispatchEvent(new CustomEvent('gp:catalog-change', { detail: catalogCache }));
}

export const PRODUCTS = catalogCache;

export function getProductById(id) {
  if (!id) return null;
  return catalogCache.find((p) => p.id === id) || null;
}

export function getCategoryLabel(categoryId) {
  return CATEGORIES.find((c) => c.id === categoryId)?.label || 'Digital Games';
}

export function renderCoverSVG(glyph) {
  const shapes = {
    ring: '<svg class="game-cover-shape" viewBox="0 0 120 120" fill="none"><circle cx="60" cy="60" r="44" stroke="white" stroke-width="10"/><circle cx="60" cy="60" r="24" stroke="white" stroke-width="4"/></svg>',
    grid: '<svg class="game-cover-shape" viewBox="0 0 120 120" fill="none"><rect x="18" y="18" width="38" height="38" stroke="white" stroke-width="6"/><rect x="64" y="18" width="38" height="38" stroke="white" stroke-width="6"/><rect x="18" y="64" width="38" height="38" stroke="white" stroke-width="6"/><rect x="64" y="64" width="38" height="38" fill="white"/></svg>',
    hex: '<svg class="game-cover-shape" viewBox="0 0 120 120" fill="none"><polygon points="60,12 104,36 104,84 60,108 16,84 16,36" stroke="white" stroke-width="8"/></svg>',
    diamond: '<svg class="game-cover-shape" viewBox="0 0 120 120" fill="none"><polygon points="60,10 110,60 60,110 10,60" fill="white"/></svg>',
    cube: '<svg class="game-cover-shape" viewBox="0 0 120 120" fill="none"><rect x="20" y="20" width="80" height="80" stroke="white" stroke-width="10"/><rect x="44" y="44" width="32" height="32" fill="white"/></svg>',
    spade: '<svg class="game-cover-shape" viewBox="0 0 120 120" fill="none"><circle cx="60" cy="48" r="28" fill="white"/><polygon points="60,64 84,104 36,104" fill="white"/></svg>'
  };
  return shapes[glyph] || shapes.ring;
}

function escapeCoverText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderProductVisual(product) {
  if (!product) {
    return `
      <div class="game-cover" style="background:linear-gradient(145deg, #27272a 0%, #3f3f46 100%)">
        <div class="game-cover-top">No image</div>
        ${renderCoverSVG('cube')}
        <div class="game-cover-bottom">
          <div class="game-cover-title">Gaming Portal</div>
          <div class="game-cover-sub">Image pending</div>
        </div>
      </div>
    `;
  }
  if (product.image) {
    return `<img src="${escapeCoverText(product.image)}" alt="${escapeCoverText(product.title || 'Product')}" loading="lazy" referrerpolicy="no-referrer">`;
  }
  const c = product.cover || {
    bg: 'linear-gradient(145deg, #27272a 0%, #3f3f46 100%)',
    tag: product.platform || 'Product',
    title: product.title || 'Untitled',
    sub: product.brand || 'Gaming Portal',
    glyph: 'ring'
  };
  return `
    <div class="game-cover" style="background:${escapeCoverText(c.bg)}">
      <div class="game-cover-top">${escapeCoverText(c.tag)}</div>
      ${renderCoverSVG(c.glyph)}
      <div class="game-cover-bottom">
        <div class="game-cover-title">${escapeCoverText(c.title)}</div>
        <div class="game-cover-sub">${escapeCoverText(c.sub)}</div>
      </div>
    </div>
  `;
}

export function renderEmptyState({
  title = 'No items yet.',
  message = '',
  icon = 'box',
  actionsHTML = ''
} = {}) {
  const icons = {
    box: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
    chat: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    star: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    bag: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>'
  };
  return `
    <div class="empty-state">
      <div class="empty-state-icon" aria-hidden="true">${icons[icon] || icons.box}</div>
      <h3>${escapeCoverText(title)}</h3>
      ${message ? `<p>${escapeCoverText(message)}</p>` : ''}
      ${actionsHTML ? `<div class="empty-state-actions">${actionsHTML}</div>` : ''}
    </div>
  `;
}
