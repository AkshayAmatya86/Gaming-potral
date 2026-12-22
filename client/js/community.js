import { api } from './api.js';
import { getProducts, renderProductVisual } from './catalog.js';
import {
  COMMUNITY_CATEGORIES,
  COMMUNITY_GUIDELINES,
  COMMUNITY_NEWS,
  PLATFORM_CATEGORIES,
  POPULAR_TOPICS,
  UPCOMING_RELEASES
} from './communityData.js';
import {
  communityPostsService,
  followService,
  notificationsService,
  profilesService,
  reactionsAndCommentsService
} from './services.js';
import { formatDate, formatRs, getCurrentUser } from './store.js';
import { initShell, openQuickBuy, showToast } from './shell.js';

const shellReady = initShell({ active: 'community' });

const params = new URLSearchParams(window.location.search);
const state = {
  category: params.get('category') || 'all',
  filter: 'latest',
  query: '',
  savedOnly: false,
  openComments: new Set(),
  openReply: null,
  reportingPostId: null,
  attachedImageUrl: ''
};

if (params.get('post')) {
  state.openComments.add(params.get('post'));
}

const catListEl = document.getElementById('comm-cat-list');
const topicsEl = document.getElementById('comm-topics');
const postListEl = document.getElementById('post-list');
const headingEl = document.getElementById('comm-heading');
const searchEl = document.getElementById('comm-search');
const notifCountEl = document.getElementById('notif-count');

let currentPosts = [];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function categoryLabel(id) {
  return COMMUNITY_CATEGORIES.find((c) => c.id === id)?.label || 'General Gaming';
}

function requireSignedIn() {
  if (!getCurrentUser()) {
    showToast('Please sign in to participate in the community');
    return false;
  }
  return true;
}

async function renderNotifCount() {
  if (!getCurrentUser()) {
    notifCountEl.textContent = '0';
    return;
  }
  const list = await notificationsService.list();
  const unread = list.filter((n) => !n.read).length;
  notifCountEl.textContent = String(unread);
}

function renderCategories() {
  catListEl.innerHTML =
    COMMUNITY_CATEGORIES.map(
      (c) => `
      <button type="button" class="cat-nav-btn ${!state.savedOnly && state.category === c.id ? 'active' : ''}" data-cat="${c.id}">
        <span>${escapeHtml(c.label)}</span>
      </button>
    `
    ).join('') +
    `<button type="button" class="cat-nav-btn ${state.savedOnly ? 'active' : ''}" data-saved="1" style="margin-top:6px; border-top:1px solid var(--border); padding-top:10px;">
      <span>Saved Discussions</span>
    </button>`;

  catListEl.querySelectorAll('[data-cat]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.savedOnly = false;
      state.category = btn.dataset.cat;
      renderCategories();
      loadAndRenderPosts();
    })
  );
  catListEl.querySelector('[data-saved]')?.addEventListener('click', () => {
    if (!requireSignedIn()) return;
    state.savedOnly = true;
    state.category = 'all';
    renderCategories();
    loadAndRenderPosts();
  });
}

function renderTopics() {
  if (POPULAR_TOPICS.length === 0) {
    topicsEl.innerHTML = `<div class="muted" style="font-size:12.5px; line-height:1.45;">Popular topics will appear here as discussions grow.</div>`;
    return;
  }
  topicsEl.innerHTML = POPULAR_TOPICS.map(
    (t) => `<button type="button" class="topic-link" data-topic="${escapeHtml(t)}">#${escapeHtml(t)}</button>`
  ).join('');
  topicsEl.querySelectorAll('[data-topic]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.query = btn.dataset.topic.split(' ')[0];
      searchEl.value = state.query;
      loadAndRenderPosts();
    })
  );
}

function renderRightRail() {
  document.getElementById('comm-guidelines').innerHTML = COMMUNITY_GUIDELINES.map(
    (g) => `<li>${escapeHtml(g)}</li>`
  ).join('');

  const newsEl = document.getElementById('comm-news');
  if (COMMUNITY_NEWS.length === 0) {
    newsEl.innerHTML = `<div class="muted" style="font-size:12.5px; line-height:1.45;">No news updates posted yet.</div>`;
  }

  const upcomingEl = document.getElementById('comm-upcoming');
  if (UPCOMING_RELEASES.length === 0) {
    upcomingEl.innerHTML = `<div class="muted" style="font-size:12.5px; line-height:1.45;">Upcoming release highlights will appear here soon.</div>`;
  }

  const picksEl = document.getElementById('comm-popular-games');
  const picks = getProducts().slice(0, 3);
  if (picks.length === 0) {
    picksEl.innerHTML = `<div class="muted" style="font-size:12.5px; line-height:1.45;">No store products available yet. New games and gear are coming soon.</div>`;
  } else {
    picksEl.innerHTML = picks
      .map(
        (p) => `
        <div class="mini-list-item" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
          <div style="min-width:0;">
            <a href="/product.html?id=${encodeURIComponent(p.id)}" class="mini-list-title" style="display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(p.title)}</a>
            <div class="mini-list-meta tabular">${formatRs(p.price)} · ${escapeHtml(p.platform)}</div>
          </div>
          <button type="button" class="btn-table" data-rail-buy="${escapeHtml(p.id)}">Buy</button>
        </div>
      `
      )
      .join('');

    document.querySelectorAll('[data-rail-buy]').forEach((btn) =>
      btn.addEventListener('click', () => openQuickBuy(btn.dataset.railBuy))
    );
  }
}

function renderLinkedProduct(productId) {
  if (!productId) return '';
  const p = getProducts().find((item) => item.id === productId);
  if (!p) return '';
  return `
    <div class="linked-product-row">
      <a href="/product.html?id=${encodeURIComponent(p.id)}" class="lp-thumb">${renderProductVisual(p)}</a>
      <div style="min-width:0;">
        <a href="/product.html?id=${encodeURIComponent(p.id)}" class="lp-title">${escapeHtml(p.title)}</a>
        <div class="lp-sub tabular">${escapeHtml(p.platform)} · ${formatRs(p.price)} · ${escapeHtml(p.stock)}</div>
      </div>
      <div class="lp-actions">
        <a href="/product.html?id=${encodeURIComponent(p.id)}" class="btn-table">Details</a>
        <button type="button" class="btn-primary" style="min-height:32px; padding:5px 12px; font-size:12.5px;" data-post-buy="${escapeHtml(p.id)}">Quick Buy</button>
      </div>
    </div>
  `;
}

async function loadAndRenderPosts() {
  headingEl.textContent = state.savedOnly
    ? 'Saved Discussions'
    : state.category === 'all'
      ? 'Gaming Community'
      : categoryLabel(state.category);

  try {
    currentPosts = await communityPostsService.list({
      category: state.category,
      filter: state.filter,
      query: state.query,
      savedOnly: state.savedOnly
    });
  } catch {
    currentPosts = [];
  }
  renderPosts();
}

function renderPosts() {
  if (currentPosts.length === 0) {
    if (!state.savedOnly && !state.query.trim() && state.category === 'all') {
      postListEl.innerHTML = `
        <div class="comm-welcome-card">
          <div class="empty-state-icon" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          </div>
          <h2>Welcome to the Gaming Community.</h2>
          <p>Be among the first to join discussions, share gaming experiences and connect with fellow gamers.</p>
          <div class="empty-state-actions">
            <button type="button" class="btn-primary" id="empty-new-post">Start a Discussion</button>
            <button type="button" class="btn-secondary" id="empty-explore-cats">Explore Categories</button>
          </div>
          <div class="platform-chip-row" aria-label="Gaming platform categories">
            ${PLATFORM_CATEGORIES.map(
              (pl) => `<button type="button" class="platform-chip" data-platform-jump="${pl.id}">${escapeHtml(pl.label)}</button>`
            ).join('')}
          </div>
        </div>
      `;
      document.getElementById('empty-new-post')?.addEventListener('click', openPostModal);
      document.getElementById('empty-explore-cats')?.addEventListener('click', () => {
        document.getElementById('categories')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      postListEl.querySelectorAll('[data-platform-jump]').forEach((btn) =>
        btn.addEventListener('click', () => {
          state.category = btn.dataset.platformJump;
          state.savedOnly = false;
          renderCategories();
          loadAndRenderPosts();
        })
      );
    } else {
      postListEl.innerHTML = `
        <div class="empty-state">
          <h3>${state.savedOnly ? 'No saved discussions yet' : 'No discussions yet in this view'}</h3>
          <p>${state.savedOnly ? 'Save discussions you want to revisit later.' : 'Start the first discussion in this category or clear your search.'}</p>
          <div class="empty-state-actions">
            <button type="button" class="btn-primary" id="empty-new-post">Start a Discussion</button>
            <button type="button" class="btn-secondary" id="empty-reset-comm">View All Categories</button>
          </div>
        </div>
      `;
      document.getElementById('empty-new-post')?.addEventListener('click', openPostModal);
      document.getElementById('empty-reset-comm')?.addEventListener('click', () => {
        state.category = 'all';
        state.query = '';
        state.savedOnly = false;
        searchEl.value = '';
        renderCategories();
        loadAndRenderPosts();
      });
    }
    return;
  }

  postListEl.innerHTML = currentPosts
    .map((post) => {
      const displayName = post.displayName || post.author;
      const initials = String(displayName || 'GP').slice(0, 2).toUpperCase();
      const comments = post.comments || [];
      const totalComments = comments.reduce((n, c) => n + 1 + (c.replies?.length || 0), 0);
      const expanded = state.openComments.has(post.id);

      return `
        <article class="post-card ${post.pinned ? 'pinned' : ''}" id="${escapeHtml(post.id)}">
          <div class="post-top">
            <div class="post-author">
              <button type="button" class="avatar" style="background:#3f3f46;" data-profile="${escapeHtml(post.author)}" aria-label="View profile of ${escapeHtml(displayName)}">
                ${escapeHtml(initials)}
              </button>
              <div>
                <button type="button" class="author-btn" data-profile="${escapeHtml(post.author)}">${escapeHtml(displayName)}</button>
                <div class="post-meta-line">${escapeHtml(categoryLabel(post.category))} · ${escapeHtml(formatDate(post.createdAt))}</div>
              </div>
            </div>
            ${post.pinned ? `<span class="post-flag">Pinned</span>` : post.featured ? `<span class="post-flag">Featured</span>` : ''}
          </div>

          <h2 class="post-title">${escapeHtml(post.title)}</h2>
          <p class="post-body">${escapeHtml(post.body)}</p>

          ${post.image ? `<div class="post-attachment"><img src="${escapeHtml(post.image)}" alt="Attached discussion image"></div>` : ''}
          ${post.tags?.length ? `<div class="post-tags">${post.tags.map((t) => `#${escapeHtml(t)}`).join(' · ')}</div>` : ''}
          ${post.linkedProductId ? `<div class="linked-products">${renderLinkedProduct(post.linkedProductId)}</div>` : ''}

          <div class="post-actions">
            <button type="button" class="act-btn ${post.liked ? 'active' : ''}" data-like="${escapeHtml(post.id)}">
              ${post.liked ? 'Liked' : 'Like'} <span class="tabular">(${post.likes || 0})</span>
            </button>
            <button type="button" class="act-btn ${expanded ? 'active' : ''}" data-toggle-comments="${escapeHtml(post.id)}">
              Comments <span class="tabular">(${totalComments})</span>
            </button>
            <button type="button" class="act-btn ${post.saved ? 'active' : ''}" data-save="${escapeHtml(post.id)}">
              ${post.saved ? 'Saved' : 'Save'}
            </button>
            <button type="button" class="act-btn report" data-report="${escapeHtml(post.id)}">Report</button>
            ${
              getCurrentUser() && (getCurrentUser().id === post.userId || getCurrentUser().role === 'admin')
                ? `<button type="button" class="act-btn report" data-del-post="${escapeHtml(post.id)}" style="margin-left:auto;">Delete</button>`
                : ''
            }
          </div>

          ${
            expanded
              ? `
            <div class="comments-box">
              ${
                comments.length === 0
                  ? `<div class="muted" style="font-size:13px; padding:4px 0 8px;">No replies yet. Join the conversation.</div>`
                  : comments
                      .map((c) => {
                        const cname = c.displayName || c.author;
                        const replyKey = `${post.id}:${c.id}`;
                        return `
                          <div class="comment-item">
                            <div class="comment-head">
                              <button type="button" class="author-btn" style="font-size:12.5px;" data-profile="${escapeHtml(c.author)}">${escapeHtml(cname)}</button>
                              <span class="muted">${escapeHtml(formatDate(c.createdAt))}</span>
                            </div>
                            <div>${escapeHtml(c.text)}</div>
                            ${
                              c.replies?.length
                                ? `<div class="reply-list">
                                    ${c.replies
                                      .map((r) => `<div class="reply-item"><strong>${escapeHtml(r.displayName || r.author)}:</strong> ${escapeHtml(r.text)} <span class="muted">· ${escapeHtml(formatDate(r.createdAt))}</span></div>`)
                                      .join('')}
                                   </div>`
                                : ''
                            }
                            <button type="button" class="link-btn" style="font-size:12px; margin-top:6px;" data-reply-open="${escapeHtml(replyKey)}">Reply</button>
                            ${
                              state.openReply === replyKey
                                ? `<form class="inline-form" data-reply-form="${escapeHtml(c.id)}">
                                     <input type="text" placeholder="Write a reply..." required>
                                     <button type="submit" class="btn-primary" style="min-height:34px; padding:0 14px; font-size:12.5px;">Post</button>
                                   </form>`
                                : ''
                            }
                          </div>
                        `;
                      })
                      .join('')
              }

              <form class="inline-form" data-comment-form="${escapeHtml(post.id)}">
                <input type="text" placeholder="Add a comment..." required>
                <button type="submit" class="btn-dark" style="min-height:36px; padding:0 14px; font-size:13px;">Comment</button>
              </form>
            </div>
          `
              : ''
          }
        </article>
      `;
    })
    .join('');

  bindPostEvents();
}

function bindPostEvents() {
  postListEl.querySelectorAll('[data-like]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (!requireSignedIn()) return;
      try {
        const res = await reactionsAndCommentsService.toggleLike(btn.dataset.like);
        const post = currentPosts.find((p) => p.id === btn.dataset.like);
        if (post) {
          post.liked = res.liked;
          post.likes = res.likes;
        }
        renderPosts();
      } catch (err) {
        showToast(err.message);
      }
    })
  );

  postListEl.querySelectorAll('[data-save]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (!requireSignedIn()) return;
      try {
        const saved = await communityPostsService.toggleSave(btn.dataset.save);
        const post = currentPosts.find((p) => p.id === btn.dataset.save);
        if (post) post.saved = saved;
        showToast(saved ? 'Discussion saved' : 'Removed from saved');
        renderPosts();
      } catch (err) {
        showToast(err.message);
      }
    })
  );

  postListEl.querySelectorAll('[data-toggle-comments]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggleComments;
      if (state.openComments.has(id)) state.openComments.delete(id);
      else state.openComments.add(id);
      renderPosts();
    })
  );

  postListEl.querySelectorAll('[data-reply-open]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.openReply = state.openReply === btn.dataset.replyOpen ? null : btn.dataset.replyOpen;
      renderPosts();
    })
  );

  postListEl.querySelectorAll('[data-comment-form]').forEach((form) =>
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!requireSignedIn()) return;
      const input = form.querySelector('input');
      try {
        await reactionsAndCommentsService.addComment(form.dataset.commentForm, input.value);
        input.value = '';
        await loadAndRenderPosts();
        renderNotifCount();
      } catch (err) {
        showToast(err.message);
      }
    })
  );

  postListEl.querySelectorAll('[data-reply-form]').forEach((form) =>
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!requireSignedIn()) return;
      const input = form.querySelector('input');
      try {
        await reactionsAndCommentsService.addReply(form.dataset.replyForm, input.value);
        state.openReply = null;
        await loadAndRenderPosts();
      } catch (err) {
        showToast(err.message);
      }
    })
  );

  postListEl.querySelectorAll('[data-profile]').forEach((btn) =>
    btn.addEventListener('click', () => openProfileModal(btn.dataset.profile))
  );

  postListEl.querySelectorAll('[data-report]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (!requireSignedIn()) return;
      openReportModal(btn.dataset.report);
    })
  );

  postListEl.querySelectorAll('[data-post-buy]').forEach((btn) =>
    btn.addEventListener('click', () => openQuickBuy(btn.dataset.postBuy))
  );

  postListEl.querySelectorAll('[data-del-post]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (!requireSignedIn()) return;
      if (btn.dataset.confirm !== '1') {
        btn.dataset.confirm = '1';
        btn.textContent = 'Confirm delete?';
        setTimeout(() => {
          if (btn.isConnected && btn.dataset.confirm === '1') {
            btn.dataset.confirm = '';
            btn.textContent = 'Delete';
          }
        }, 3500);
        return;
      }
      try {
        await communityPostsService.remove(btn.dataset.delPost);
        showToast('Discussion deleted');
        await loadAndRenderPosts();
      } catch (err) {
        showToast(err.message || 'Could not delete discussion');
      }
    })
  );
}

/* Create Post Modal */
const postModal = document.getElementById('post-modal');
const postForm = document.getElementById('post-form');
const imgPreview = document.getElementById('np-img-preview');

function openPostModal() {
  if (!requireSignedIn()) return;
  const catSel = document.getElementById('np-cat');
  catSel.innerHTML = COMMUNITY_CATEGORIES.filter((c) => c.id !== 'all')
    .map((c) => `<option value="${c.id}" ${c.id === state.category ? 'selected' : ''}>${escapeHtml(c.label)}</option>`)
    .join('');

  const prodSel = document.getElementById('np-product');
  const prods = getProducts();
  prodSel.innerHTML =
    `<option value="">${prods.length ? 'None' : 'No products available yet'}</option>` +
    prods.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.title)}</option>`).join('');

  postForm.reset();
  state.attachedImageUrl = '';
  imgPreview.innerHTML = '';
  postModal.classList.add('open');
}

document.getElementById('new-post-btn').addEventListener('click', openPostModal);
document.getElementById('post-modal-close').addEventListener('click', () => postModal.classList.remove('open'));
document.getElementById('post-cancel').addEventListener('click', () => postModal.classList.remove('open'));
postModal.addEventListener('click', (e) => {
  if (e.target === postModal) postModal.classList.remove('open');
});

document.getElementById('np-image').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) {
    state.attachedImageUrl = '';
    imgPreview.innerHTML = '';
    return;
  }
  imgPreview.innerHTML = `<div class="muted" style="font-size:12.5px;">Uploading image...</div>`;
  try {
    const res = await api.uploadImage(file);
    state.attachedImageUrl = res.url;
    imgPreview.innerHTML = `<div class="img-preview"><img src="${escapeHtml(res.url)}" alt="Preview"></div>`;
  } catch (err) {
    state.attachedImageUrl = '';
    imgPreview.innerHTML = `<div class="form-error">${escapeHtml(err.message || 'Image upload failed')}</div>`;
  }
});

postForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = document.getElementById('np-title').value.trim();
  const body = document.getElementById('np-body').value.trim();
  if (!title || !body) return;
  const tags = document
    .getElementById('np-tags')
    .value.split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  try {
    await communityPostsService.create({
      title,
      body,
      category: document.getElementById('np-cat').value,
      tags,
      linkedProductId: document.getElementById('np-product').value,
      imageUrl: state.attachedImageUrl
    });

    postModal.classList.remove('open');
    state.filter = 'latest';
    state.category = 'all';
    state.savedOnly = false;
    document.querySelectorAll('[data-feed]').forEach((b) =>
      b.classList.toggle('active', b.dataset.feed === 'latest')
    );
    renderCategories();
    await loadAndRenderPosts();
    showToast('Discussion published');
  } catch (err) {
    showToast(err.message || 'Could not publish discussion');
  }
});

/* Public Profile Modal */
const profileModal = document.getElementById('profile-modal');
document.getElementById('profile-modal-close').addEventListener('click', () => profileModal.classList.remove('open'));
profileModal.addEventListener('click', (e) => {
  if (e.target === profileModal) profileModal.classList.remove('open');
});

async function openProfileModal(handle) {
  const body = document.getElementById('profile-modal-body');
  body.innerHTML = `<div class="muted" style="padding:20px;text-align:center;">Loading profile...</div>`;
  profileModal.classList.add('open');

  try {
    const res = await profilesService.get(handle);
    const p = res.profile;
    const posts = res.posts || [];
    const initials = String(p.displayName || handle).slice(0, 2).toUpperCase();

    body.innerHTML = `
      <div class="profile-head">
        <div class="profile-avatar" style="background:#3f3f46;">${escapeHtml(initials)}</div>
        <div style="flex:1; min-width:0;">
          <h3 style="margin:0; font-size:18px;">${escapeHtml(p.displayName)}</h3>
          <div class="muted" style="font-size:12.5px;">@${escapeHtml(p.handle)} · Joined ${formatDate(p.joinedAt)}</div>
        </div>
        ${
          getCurrentUser()?.handle !== p.handle
            ? `<button type="button" class="${p.isFollowing ? 'btn-secondary' : 'btn-primary'}" id="profile-follow-btn">
                 ${p.isFollowing ? 'Following' : 'Follow'}
               </button>`
            : ''
        }
      </div>

      <p style="margin:0; font-size:13.5px; color:var(--ink-secondary); line-height:1.55;">${escapeHtml(p.bio || 'No bio added yet.')}</p>

      <div class="profile-stats tabular">
        <div><strong style="display:block; font-size:17px;">${p.postsCount}</strong><span class="muted" style="font-size:12px;">Posts</span></div>
        <div><strong style="display:block; font-size:17px;">${p.followers}</strong><span class="muted" style="font-size:12px;">Followers</span></div>
        <div><strong style="display:block; font-size:17px;">${p.following}</strong><span class="muted" style="font-size:12px;">Following</span></div>
      </div>

      <div style="font-size:13px; display:grid; gap:6px; margin-bottom:14px;">
        <div><strong>Platforms:</strong> <span class="muted">${p.platforms.length ? escapeHtml(p.platforms.join(', ')) : 'None listed yet'}</span></div>
        <div><strong>Favorite Games:</strong> <span class="muted">${p.favoriteGames.length ? escapeHtml(p.favoriteGames.join(', ')) : 'None listed yet'}</span></div>
      </div>

      <div style="border-top:1px solid var(--border); padding-top:12px;">
        <div style="font-size:13px; font-weight:700; margin-bottom:8px;">Published Discussions (${posts.length})</div>
        ${
          posts.length === 0
            ? `<div class="muted" style="font-size:13px;">No discussions yet.</div>`
            : posts
                .map(
                  (post) => `<div style="padding:7px 0; border-bottom:1px solid var(--border); font-size:13px;">
                    <strong>${escapeHtml(post.title)}</strong>
                    <div class="muted" style="font-size:12px;">${escapeHtml(categoryLabel(post.category))} · ${formatDate(post.createdAt)}</div>
                  </div>`
                )
                .join('')
        }
      </div>
    `;

    document.getElementById('profile-follow-btn')?.addEventListener('click', async () => {
      if (!requireSignedIn()) return;
      try {
        await followService.toggle(p.handle);
        openProfileModal(p.handle);
      } catch (err) {
        showToast(err.message);
      }
    });
  } catch (err) {
    body.innerHTML = `<div class="muted" style="padding:20px;text-align:center;">${escapeHtml(err.message || 'Profile unavailable.')}</div>`;
  }
}

/* Notifications Modal */
const notifModal = document.getElementById('notif-modal');
document.getElementById('notif-modal-close').addEventListener('click', () => notifModal.classList.remove('open'));
notifModal.addEventListener('click', (e) => {
  if (e.target === notifModal) notifModal.classList.remove('open');
});

document.getElementById('open-notifs-btn').addEventListener('click', async () => {
  if (!requireSignedIn()) return;
  const list = await notificationsService.list();
  document.getElementById('notif-modal-body').innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
      <span class="muted" style="font-size:12.5px;">Activity notifications</span>
      ${list.length ? `<button type="button" class="link-btn" id="mark-read-btn">Mark all read</button>` : ''}
    </div>
    ${
      list.length === 0
        ? `<div class="muted" style="text-align:center; padding:24px;">No notifications yet.</div>`
        : list
            .map(
              (n) => `<div style="padding:10px 0; border-bottom:1px solid var(--border); font-size:13.5px;">
                <div style="${n.read ? 'color:var(--ink-secondary);' : 'font-weight:600;'}">${escapeHtml(n.message)}</div>
                <div class="muted" style="font-size:12px; margin-top:2px;">${formatDate(n.createdAt)}</div>
              </div>`
            )
            .join('')
    }
  `;
  document.getElementById('mark-read-btn')?.addEventListener('click', async () => {
    await notificationsService.markAllRead();
    renderNotifCount();
    notifModal.classList.remove('open');
    showToast('All notifications marked read');
  });
  notifModal.classList.add('open');
});

/* Report Modal */
const reportModal = document.getElementById('report-modal');
document.getElementById('report-modal-close').addEventListener('click', () => reportModal.classList.remove('open'));
document.getElementById('report-cancel').addEventListener('click', () => reportModal.classList.remove('open'));
reportModal.addEventListener('click', (e) => {
  if (e.target === reportModal) reportModal.classList.remove('open');
});

function openReportModal(postId) {
  state.reportingPostId = postId;
  document.getElementById('report-form').reset();
  reportModal.classList.add('open');
}

document.getElementById('report-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.reportingPostId) return;
  try {
    await communityPostsService.report({
      postId: state.reportingPostId,
      reason: document.getElementById('rep-reason').value,
      note: document.getElementById('rep-note').value
    });
    reportModal.classList.remove('open');
    state.reportingPostId = null;
    showToast('Report submitted for moderation');
  } catch (err) {
    showToast(err.message);
  }
});

/* Filter controls */
document.querySelectorAll('[data-feed]').forEach((btn) =>
  btn.addEventListener('click', () => {
    state.filter = btn.dataset.feed;
    document.querySelectorAll('[data-feed]').forEach((b) =>
      b.classList.toggle('active', b === btn)
    );
    loadAndRenderPosts();
  })
);

let searchDebounce = null;
searchEl.addEventListener('input', () => {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => {
    state.query = searchEl.value;
    loadAndRenderPosts();
  }, 200);
});

window.addEventListener('gp:catalog-change', renderRightRail);

shellReady.then(() => {
  renderNotifCount();
  renderCategories();
  renderTopics();
  renderRightRail();
  loadAndRenderPosts();
});
