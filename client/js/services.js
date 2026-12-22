import { api } from './api.js';
import { getProductById, getProducts } from './catalog.js';
import {
  addProductReview,
  addToCart,
  clearCart,
  deleteProductReview,
  fetchMyOrders,
  fetchReviewsByProduct,
  getCart,
  getCartTotals,
  placeOrder,
  removeFromCart,
  updateCartQty
} from './store.js';

export const communityPostsService = {
  async list({ category = 'all', filter = 'latest', query = '', savedOnly = false, productId = '', author = '' } = {}) {
    const qs = new URLSearchParams();
    if (category && category !== 'all') qs.set('category', category);
    if (filter) qs.set('filter', filter);
    if (query.trim()) qs.set('q', query.trim());
    if (savedOnly) qs.set('savedOnly', 'true');
    if (productId) qs.set('productId', productId);
    if (author) qs.set('author', author);
    const res = await api.get(`/api/community/posts?${qs.toString()}`);
    return Array.isArray(res?.posts) ? res.posts : [];
  },

  async stats() {
    try {
      return await api.get('/api/community/stats');
    } catch {
      return { posts: 0, members: 0, comments: 0, categories: {} };
    }
  },

  async listByProduct(productId) {
    if (!productId) return [];
    return this.list({ productId, filter: 'latest' });
  },

  async create({ title, body, category, tags = [], linkedProductId = '', imageUrl = '' }) {
    const res = await api.post('/api/community/posts', {
      title,
      body,
      category,
      tags: Array.isArray(tags) ? tags : [],
      linkedProductId: linkedProductId || null,
      imageUrl: imageUrl || null
    });
    window.dispatchEvent(new CustomEvent('gp:comm-change'));
    return res.post;
  },

  async remove(postId) {
    await api.del(`/api/community/posts/${encodeURIComponent(postId)}`);
    window.dispatchEvent(new CustomEvent('gp:comm-change'));
  },

  async toggleSave(postId) {
    const res = await api.post(`/api/community/posts/${encodeURIComponent(postId)}/save`);
    return Boolean(res?.saved);
  },

  async report({ postId, reason, note }) {
    const res = await api.post(`/api/community/posts/${encodeURIComponent(postId)}/report`, {
      reason,
      note
    });
    window.dispatchEvent(new CustomEvent('gp:comm-reports-change'));
    return res.report;
  }
};

export const reactionsAndCommentsService = {
  async toggleLike(postId) {
    return api.post(`/api/community/posts/${encodeURIComponent(postId)}/like`);
  },
  async addComment(postId, text) {
    const res = await api.post(`/api/community/posts/${encodeURIComponent(postId)}/comments`, { text });
    return res.comment;
  },
  async addReply(commentId, text) {
    const res = await api.post(`/api/community/comments/${encodeURIComponent(commentId)}/replies`, { text });
    return res.reply;
  }
};

export const profilesService = {
  async get(handle) {
    return api.get(`/api/community/profiles/${encodeURIComponent(handle)}`);
  }
};

export const followService = {
  async toggle(targetHandle) {
    return api.post('/api/community/follows/toggle', { targetHandle });
  }
};

export const notificationsService = {
  async list() {
    try {
      const res = await api.get('/api/community/notifications');
      return Array.isArray(res?.notifications) ? res.notifications : [];
    } catch {
      return [];
    }
  },
  async markAllRead() {
    await api.post('/api/community/notifications/read-all');
    window.dispatchEvent(new CustomEvent('gp:notifs-change'));
  }
};

export const reviewsService = {
  listByProduct: (productId) => fetchReviewsByProduct(productId),
  create: (payload) => addProductReview(payload),
  remove: (reviewId) => deleteProductReview(reviewId)
};

export const productDiscoveryService = {
  list: () => getProducts(),
  getById: (id) => getProductById(id)
};

export const cartService = {
  get: () => getCart(),
  add: (id, variant, qty) => addToCart(id, variant, qty),
  updateQty: (id, variant, delta) => updateCartQty(id, variant, delta),
  remove: (id, variant) => removeFromCart(id, variant),
  clear: () => clearCart(),
  totals: (cart) => getCartTotals(cart)
};

export const checkoutService = {
  placeOrder: (payload) => placeOrder(payload)
};

export const ordersService = {
  list: () => fetchMyOrders()
};
