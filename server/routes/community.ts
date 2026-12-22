import { Router } from 'express';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  communityComments,
  communityFollows,
  communityPosts,
  communityReactions,
  communityReports,
  communitySaved,
  notifications,
  users
} from '../db/schema.ts';
import { requireAuth } from '../middleware/auth.ts';
import { makeShortId, normalizeHandle } from '../utils/crypto.ts';
import { asyncHandler, paramStr, parseBody } from '../utils/http.ts';
import {
  commentCreateSchema,
  communityPostCreateSchema,
  communityPostUpdateSchema,
  followToggleSchema,
  reportCreateSchema
} from '../validators/schemas.ts';

const router = Router();

async function hydratePosts(
  postRows: Array<typeof communityPosts.$inferSelect>,
  currentUserId: number | null
) {
  if (!postRows.length) return [];
  const postIds = postRows.map((p) => p.id);

  const commentRows = await db
    .select()
    .from(communityComments)
    .where(inArray(communityComments.postId, postIds))
    .orderBy(asc(communityComments.createdAt));

  let likedSet = new Set<string>();
  let savedSet = new Set<string>();
  if (currentUserId != null) {
    const reactions = await db
      .select({ postId: communityReactions.postId })
      .from(communityReactions)
      .where(and(eq(communityReactions.userId, currentUserId), inArray(communityReactions.postId, postIds)));
    likedSet = new Set(reactions.map((r) => r.postId));

    const saved = await db
      .select({ postId: communitySaved.postId })
      .from(communitySaved)
      .where(and(eq(communitySaved.userId, currentUserId), inArray(communitySaved.postId, postIds)));
    savedSet = new Set(saved.map((s) => s.postId));
  }

  const topCommentsMap = new Map<string, Array<any>>();
  const repliesMap = new Map<string, Array<any>>();

  for (const c of commentRows) {
    if (c.parentCommentId) {
      const list = repliesMap.get(c.parentCommentId) || [];
      list.push({
        id: c.id,
        author: c.authorHandle,
        displayName: c.authorDisplayName,
        text: c.text,
        createdAt: c.createdAt.toISOString()
      });
      repliesMap.set(c.parentCommentId, list);
    } else {
      const list = topCommentsMap.get(c.postId) || [];
      list.push({
        id: c.id,
        author: c.authorHandle,
        displayName: c.authorDisplayName,
        text: c.text,
        createdAt: c.createdAt.toISOString(),
        replies: []
      });
      topCommentsMap.set(c.postId, list);
    }
  }

  for (const list of topCommentsMap.values()) {
    for (const comment of list) {
      comment.replies = repliesMap.get(comment.id) || [];
    }
  }

  return postRows.map((p) => ({
    id: p.id,
    userId: p.userId,
    author: p.authorHandle,
    displayName: p.authorDisplayName,
    category: p.category,
    title: p.title,
    body: p.body,
    tags: Array.isArray(p.tags) ? p.tags : [],
    linkedProductId: p.linkedProductId,
    image: p.imageUrl,
    pinned: p.pinned,
    featured: p.featured,
    likes: p.likesCount,
    liked: likedSet.has(p.id),
    saved: savedSet.has(p.id),
    comments: topCommentsMap.get(p.id) || [],
    createdAt: p.createdAt.toISOString()
  }));
}

router.get(
  '/posts',
  asyncHandler(async (req, res) => {
    const category = typeof req.query['category'] === 'string' ? req.query['category'].trim() : '';
    const filter = typeof req.query['filter'] === 'string' ? req.query['filter'].trim() : 'latest';
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
    const productId = typeof req.query['productId'] === 'string' ? req.query['productId'].trim() : '';
    const author = typeof req.query['author'] === 'string' ? normalizeHandle(req.query['author']) : '';
    const savedOnly = req.query['savedOnly'] === 'true';

    const conditions = [];
    if (category && category !== 'all') conditions.push(eq(communityPosts.category, category));
    if (productId) conditions.push(eq(communityPosts.linkedProductId, productId));
    if (author) conditions.push(eq(communityPosts.authorHandle, author));
    if (filter === 'featured') conditions.push(eq(communityPosts.featured, true));
    if (q) {
      const pat = `%${q}%`;
      conditions.push(or(ilike(communityPosts.title, pat), ilike(communityPosts.body, pat), ilike(communityPosts.authorHandle, pat)));
    }

    if (savedOnly) {
      if (!req.authUser) {
        res.json({ posts: [] });
        return;
      }
      const savedRows = await db
        .select({ postId: communitySaved.postId })
        .from(communitySaved)
        .where(eq(communitySaved.userId, req.authUser.id));
      const ids = savedRows.map((s) => s.postId);
      if (!ids.length) {
        res.json({ posts: [] });
        return;
      }
      conditions.push(inArray(communityPosts.id, ids));
    }

    const orderBy =
      filter === 'trending'
        ? [desc(communityPosts.pinned), desc(communityPosts.likesCount), desc(communityPosts.createdAt)]
        : [desc(communityPosts.pinned), desc(communityPosts.createdAt)];

    const rows = await db
      .select()
      .from(communityPosts)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(...orderBy)
      .limit(100);

    const posts = await hydratePosts(rows, req.authUser?.id ?? null);
    res.json({ posts });
  })
);

router.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const [postCount] = await db.select({ count: sql<number>`count(*)::int` }).from(communityPosts);
    const [memberCount] = await db.select({ count: sql<number>`count(*)::int` }).from(users);
    const [commentCount] = await db.select({ count: sql<number>`count(*)::int` }).from(communityComments);
    const categoryRows = await db
      .select({
        category: communityPosts.category,
        count: sql<number>`count(*)::int`
      })
      .from(communityPosts)
      .groupBy(communityPosts.category);
    res.json({
      posts: Number(postCount?.count ?? 0),
      members: Number(memberCount?.count ?? 0),
      comments: Number(commentCount?.count ?? 0),
      categories: Object.fromEntries(categoryRows.map((r) => [r.category, Number(r.count)]))
    });
  })
);

router.post(
  '/posts',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const data = parseBody(communityPostCreateSchema, req, res);
    if (!data) return;

    const id = makeShortId('p');
    const [created] = await db
      .insert(communityPosts)
      .values({
        id,
        userId: req.authUser.id,
        authorHandle: req.authUser.handle,
        authorDisplayName: req.authUser.name,
        category: data.category,
        title: data.title,
        body: data.body,
        tags: data.tags || [],
        linkedProductId: data.linkedProductId || null,
        imageUrl: data.imageUrl || null
      })
      .returning();

    const [hydrated] = created ? await hydratePosts([created], req.authUser.id) : [null];
    res.status(201).json({ post: hydrated });
  })
);

router.patch(
  '/posts/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const id = paramStr(req, 'id');
    const data = parseBody(communityPostUpdateSchema, req, res);
    if (!data) return;

    const [existing] = await db.select().from(communityPosts).where(eq(communityPosts.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    if (existing.userId !== req.authUser.id && req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'You can only edit your own posts.' });
      return;
    }

    const [updated] = await db
      .update(communityPosts)
      .set({
        ...(data.category !== undefined ? { category: data.category } : {}),
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.body !== undefined ? { body: data.body } : {}),
        ...(data.tags !== undefined ? { tags: data.tags } : {}),
        ...(data.linkedProductId !== undefined ? { linkedProductId: data.linkedProductId } : {}),
        ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl } : {}),
        updatedAt: new Date()
      })
      .where(eq(communityPosts.id, id))
      .returning();

    const [hydrated] = updated ? await hydratePosts([updated], req.authUser.id) : [null];
    res.json({ post: hydrated });
  })
);

router.delete(
  '/posts/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const id = paramStr(req, 'id');
    const [existing] = await db.select().from(communityPosts).where(eq(communityPosts.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    if (existing.userId !== req.authUser.id && req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'You can only delete your own posts.' });
      return;
    }
    await db.delete(communityPosts).where(eq(communityPosts.id, id));
    res.json({ ok: true });
  })
);

router.post(
  '/posts/:id/like',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const postId = paramStr(req, 'id');
    const [post] = await db.select().from(communityPosts).where(eq(communityPosts.id, postId)).limit(1);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(communityReactions)
        .where(and(eq(communityReactions.postId, postId), eq(communityReactions.userId, req.authUser!.id)))
        .limit(1);

      let liked: boolean;
      if (existing) {
        await tx.delete(communityReactions).where(eq(communityReactions.id, existing.id));
        liked = false;
      } else {
        await tx.insert(communityReactions).values({ postId, userId: req.authUser!.id });
        liked = true;
      }

      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(communityReactions)
        .where(eq(communityReactions.postId, postId));
      const likes = Number(countRow?.count ?? 0);
      await tx.update(communityPosts).set({ likesCount: likes }).where(eq(communityPosts.id, postId));
      return { liked, likes };
    });

    res.json(result);
  })
);

router.post(
  '/posts/:id/save',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const postId = paramStr(req, 'id');
    const [post] = await db.select({ id: communityPosts.id }).from(communityPosts).where(eq(communityPosts.id, postId)).limit(1);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(communitySaved)
      .where(and(eq(communitySaved.postId, postId), eq(communitySaved.userId, req.authUser.id)))
      .limit(1);

    let saved: boolean;
    if (existing) {
      await db.delete(communitySaved).where(eq(communitySaved.id, existing.id));
      saved = false;
    } else {
      await db.insert(communitySaved).values({ postId, userId: req.authUser.id });
      saved = true;
    }
    res.json({ saved });
  })
);

router.post(
  '/posts/:id/comments',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const postId = paramStr(req, 'id');
    const data = parseBody(commentCreateSchema, req, res);
    if (!data) return;

    const [post] = await db.select().from(communityPosts).where(eq(communityPosts.id, postId)).limit(1);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    const [created] = await db
      .insert(communityComments)
      .values({
        id: makeShortId('c'),
        postId,
        parentCommentId: null,
        userId: req.authUser.id,
        authorHandle: req.authUser.handle,
        authorDisplayName: req.authUser.name,
        text: data.text
      })
      .returning();

    if (post.userId !== req.authUser.id) {
      await db.insert(notifications).values({
        scope: 'user',
        userId: post.userId,
        postId: post.id,
        message: `${req.authUser.name} commented on "${post.title.slice(0, 48)}".`
      });
    }

    res.status(201).json({
      comment: created
        ? {
            id: created.id,
            author: created.authorHandle,
            displayName: created.authorDisplayName,
            text: created.text,
            createdAt: created.createdAt.toISOString(),
            replies: []
          }
        : null
    });
  })
);

router.post(
  '/comments/:id/replies',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const parentId = paramStr(req, 'id');
    const data = parseBody(commentCreateSchema, req, res);
    if (!data) return;

    const [parent] = await db
      .select()
      .from(communityComments)
      .where(eq(communityComments.id, parentId))
      .limit(1);
    if (!parent) {
      res.status(404).json({ error: 'Comment not found.' });
      return;
    }

    const [created] = await db
      .insert(communityComments)
      .values({
        id: makeShortId('r'),
        postId: parent.postId,
        parentCommentId: parent.id,
        userId: req.authUser.id,
        authorHandle: req.authUser.handle,
        authorDisplayName: req.authUser.name,
        text: data.text
      })
      .returning();

    if (parent.userId !== req.authUser.id) {
      await db.insert(notifications).values({
        scope: 'user',
        userId: parent.userId,
        postId: parent.postId,
        message: `${req.authUser.name} replied to your comment.`
      });
    }

    res.status(201).json({
      reply: created
        ? {
            id: created.id,
            author: created.authorHandle,
            displayName: created.authorDisplayName,
            text: created.text,
            createdAt: created.createdAt.toISOString()
          }
        : null
    });
  })
);

router.get(
  '/profiles/:handle',
  asyncHandler(async (req, res) => {
    const handle = normalizeHandle(paramStr(req, 'handle'));
    const [user] = await db.select().from(users).where(eq(users.handle, handle)).limit(1);
    if (!user) {
      res.status(404).json({ error: 'Community profile not found.' });
      return;
    }

    const [followersRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(communityFollows)
      .where(eq(communityFollows.targetHandle, handle));
    const [followingRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(communityFollows)
      .where(eq(communityFollows.followerUserId, user.id));
    const postRows = await db
      .select()
      .from(communityPosts)
      .where(eq(communityPosts.userId, user.id))
      .orderBy(desc(communityPosts.createdAt));

    let isFollowing = false;
    if (req.authUser) {
      const [f] = await db
        .select({ id: communityFollows.id })
        .from(communityFollows)
        .where(and(eq(communityFollows.followerUserId, req.authUser.id), eq(communityFollows.targetHandle, handle)))
        .limit(1);
      isFollowing = Boolean(f);
    }

    const posts = await hydratePosts(postRows, req.authUser?.id ?? null);
    res.json({
      profile: {
        handle: user.handle || handle,
        displayName: user.name,
        bio: user.bio || '',
        platforms: Array.isArray(user.platforms) ? user.platforms : [],
        favoriteGames: Array.isArray(user.favoriteGames) ? user.favoriteGames : [],
        followers: Number(followersRow?.count ?? 0),
        following: Number(followingRow?.count ?? 0),
        postsCount: posts.length,
        joinedAt: user.createdAt,
        isFollowing
      },
      posts
    });
  })
);

router.post(
  '/follows/toggle',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const data = parseBody(followToggleSchema, req, res);
    if (!data) return;
    if (data.targetHandle === req.authUser.handle) {
      res.status(400).json({ error: 'You cannot follow yourself.' });
      return;
    }
    const [targetUser] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.handle, data.targetHandle))
      .limit(1);
    if (!targetUser) {
      res.status(404).json({ error: 'Community profile not found.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(communityFollows)
      .where(
        and(
          eq(communityFollows.followerUserId, req.authUser.id),
          eq(communityFollows.targetHandle, data.targetHandle)
        )
      )
      .limit(1);

    let following: boolean;
    if (existing) {
      await db.delete(communityFollows).where(eq(communityFollows.id, existing.id));
      following = false;
    } else {
      await db.insert(communityFollows).values({
        followerUserId: req.authUser.id,
        targetHandle: data.targetHandle
      });
      following = true;
    }
    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(communityFollows)
      .where(eq(communityFollows.targetHandle, data.targetHandle));
    res.json({ following, followers: Number(countRow?.count ?? 0) });
  })
);

router.post(
  '/posts/:id/report',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const postId = paramStr(req, 'id');
    const data = parseBody(reportCreateSchema, req, res);
    if (!data) return;

    const [post] = await db.select({ id: communityPosts.id, title: communityPosts.title }).from(communityPosts).where(eq(communityPosts.id, postId)).limit(1);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    const [report] = await db
      .insert(communityReports)
      .values({
        id: makeShortId('rep'),
        postId,
        reporterUserId: req.authUser.id,
        reason: data.reason,
        note: data.note || ''
      })
      .returning();

    await db.insert(notifications).values({
      scope: 'admin',
      userId: null,
      postId,
      message: `Community post reported: "${post.title.slice(0, 48)}" (${data.reason}).`
    });

    res.status(201).json({ report });
  })
);

router.get(
  '/notifications',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    const rows = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.scope, 'user'), eq(notifications.userId, req.authUser.id)))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    res.json({ notifications: rows });
  })
);

router.post(
  '/notifications/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.authUser) return;
    await db
      .update(notifications)
      .set({ read: true })
      .where(and(eq(notifications.scope, 'user'), eq(notifications.userId, req.authUser.id)));
    res.json({ ok: true });
  })
);

export default router;
