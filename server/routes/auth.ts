import crypto from 'node:crypto';
import { Router } from 'express';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { authTokens, cartItems, sessions, users } from '../db/schema.ts';
import { adminAuth, isFirebaseConfigured, publicFirebaseConfig } from '../lib/firebase-admin.ts';
import { env } from '../config/env.ts';
import {
  clearSessionCookie,
  createDbSession,
  requireAuth,
  setSessionCookie
} from '../middleware/auth.ts';
import {
  generateToken,
  hashPassword,
  hashToken,
  normalizeHandle,
  sanitizeUser,
  verifyPassword
} from '../utils/crypto.ts';
import { asyncHandler, parseBody } from '../utils/http.ts';
import {
  adminBootstrapSchema,
  firebaseAuthSchema,
  forgotPasswordSchema,
  loginSchema,
  profileUpdateSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema
} from '../validators/schemas.ts';

const router = Router();

async function mergeGuestCartIntoUser(guestToken: string | undefined, userId: number): Promise<void> {
  if (!guestToken) return;
  const guestRows = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.guestToken, guestToken), isNull(cartItems.userId)));
  for (const row of guestRows) {
    const existing = await db
      .select()
      .from(cartItems)
      .where(
        and(
          eq(cartItems.userId, userId),
          eq(cartItems.productId, row.productId),
          eq(cartItems.variant, row.variant)
        )
      )
      .limit(1);
    if (existing[0]) {
      await db
        .update(cartItems)
        .set({ qty: Math.min(50, existing[0].qty + row.qty), updatedAt: new Date() })
        .where(eq(cartItems.id, existing[0].id));
      await db.delete(cartItems).where(eq(cartItems.id, row.id));
    } else {
      await db
        .update(cartItems)
        .set({ userId, guestToken: null, updatedAt: new Date() })
        .where(eq(cartItems.id, row.id));
    }
  }
}

async function generateUniqueHandle(seed: string): Promise<string> {
  const base = normalizeHandle(seed);
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.handle, base)).limit(1);
  if (!existing[0]) return base;
  return `${base.slice(0, 18)}_${generateToken(3).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 4)}`;
}

// Public Firebase client config for Google Sign-In popup (safe non-secret browser config)
router.get('/config', (_req, res) => {
  res.json({
    firebase: publicFirebaseConfig,
    firebaseEnabled: isFirebaseConfigured(),
    adminBootstrapAllowed: !env.ADMIN_PASSWORD
  });
});

// Check whether initial one-time admin account setup is needed
router.get(
  '/admin-status',
  asyncHandler(async (_req, res) => {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'admin'));
    const adminCount = Number(row?.count ?? 0);
    res.json({
      needsSetup: adminCount === 0 && !env.ADMIN_PASSWORD,
      envConfigured: Boolean(env.ADMIN_EMAIL && env.ADMIN_PASSWORD)
    });
  })
);

// Atomic one-time first-admin bootstrap (locks immediately once any admin exists)
router.post(
  '/admin/bootstrap',
  asyncHandler(async (req, res) => {
    if (env.ADMIN_PASSWORD) {
      res.status(403).json({ error: 'Administrator credentials are already managed via environment configuration.' });
      return;
    }
    const data = parseBody(adminBootstrapSchema, req, res);
    if (!data) return;

    const passwordHash = await hashPassword(data.password);
    const handle = await generateUniqueHandle(data.email.split('@')[0] || data.name);

    const created = await db.transaction(async (tx) => {
      // Advisory lock prevents concurrent first-admin creation race
      await tx.execute(sql`SELECT pg_advisory_xact_lock(904215)`);
      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(users)
        .where(eq(users.role, 'admin'));
      if (Number(countRow?.count ?? 0) > 0) {
        return { error: 'An administrator account already exists.', status: 409 as const };
      }

      const [existingEmail] = await tx
        .select()
        .from(users)
        .where(eq(users.email, data.email))
        .limit(1);

      if (existingEmail) {
        const [promoted] = await tx
          .update(users)
          .set({
            name: data.name,
            role: 'admin',
            passwordHash,
            emailVerified: true,
            updatedAt: new Date()
          })
          .where(eq(users.id, existingEmail.id))
          .returning();
        return { user: promoted };
      }

      const [inserted] = await tx
        .insert(users)
        .values({
          name: data.name,
          email: data.email,
          handle,
          passwordHash,
          role: 'admin',
          emailVerified: true
        })
        .returning();
      return { user: inserted };
    });

    if ('error' in created) {
      res.status(created.status ?? 409).json({ error: created.error });
      return;
    }
    if (!created.user) {
      res.status(500).json({ error: 'Could not initialize administrator account.' });
      return;
    }

    const token = await createDbSession(created.user.id);
    setSessionCookie(res, token, req);
    res.status(201).json({ user: sanitizeUser(created.user) });
  })
);

router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const data = parseBody(registerSchema, req, res);
    if (!data) return;

    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, data.email)).limit(1);
    if (existing[0]) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = await hashPassword(data.password);
    const displayName = data.name || data.email.split('@')[0] || 'Gamer';
    const handle = await generateUniqueHandle(data.email.split('@')[0] || displayName);

    const [created] = await db
      .insert(users)
      .values({
        name: displayName,
        email: data.email,
        handle,
        passwordHash,
        role: 'customer',
        emailVerified: false,
        phone: data.phone || '',
        city: data.city || 'Kathmandu',
        address: data.address || ''
      })
      .returning();

    if (!created) {
      res.status(500).json({ error: 'Could not create account.' });
      return;
    }

    const verifyRaw = generateToken(24);
    await db.insert(authTokens).values({
      userId: created.id,
      type: 'verify_email',
      tokenHash: hashToken(verifyRaw),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
    });

    await mergeGuestCartIntoUser(req.guestToken, created.id);
    const sessionToken = await createDbSession(created.id);
    setSessionCookie(res, sessionToken, req);

    res.status(201).json({
      user: sanitizeUser(created),
      message: 'Account created successfully.'
    });
  })
);

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const data = parseBody(loginSchema, req, res);
    if (!data) return;

    // Optional env-driven admin login bootstrap when ADMIN_EMAIL and ADMIN_PASSWORD are provided
    if (data.role === 'admin' && env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
      const emailMatch = data.email === env.ADMIN_EMAIL;
      const providedHash = crypto.createHash('sha256').update(data.password).digest();
      const expectedHash = crypto.createHash('sha256').update(env.ADMIN_PASSWORD).digest();
      const pwMatch = crypto.timingSafeEqual(providedHash, expectedHash);
      if (emailMatch && pwMatch) {
        const [existingAdmin] = await db.select().from(users).where(eq(users.email, data.email)).limit(1);
        let adminRow = existingAdmin;
        if (!adminRow) {
          const passwordHash = await hashPassword(env.ADMIN_PASSWORD);
          const handle = await generateUniqueHandle(data.email.split('@')[0] || 'admin');
          const [inserted] = await db
            .insert(users)
            .values({
              name: 'Store Admin',
              email: data.email,
              handle,
              passwordHash,
              role: 'admin',
              emailVerified: true
            })
            .returning();
          adminRow = inserted;
        } else if (adminRow.role !== 'admin') {
          const [updated] = await db
            .update(users)
            .set({ role: 'admin', updatedAt: new Date() })
            .where(eq(users.id, adminRow.id))
            .returning();
          adminRow = updated;
        }
        if (adminRow) {
          const sessionToken = await createDbSession(adminRow.id);
          setSessionCookie(res, sessionToken, req);
          res.json({ user: sanitizeUser(adminRow) });
          return;
        }
      }
    }

    const [user] = await db.select().from(users).where(eq(users.email, data.email)).limit(1);
    if (!user || !(await verifyPassword(data.password, user.passwordHash))) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (data.role === 'admin' && user.role !== 'admin') {
      res.status(403).json({ error: 'This account does not have administrator access.' });
      return;
    }

    await mergeGuestCartIntoUser(req.guestToken, user.id);
    const sessionToken = await createDbSession(user.id);
    setSessionCookie(res, sessionToken, req);

    res.json({ user: sanitizeUser(user) });
  })
);

router.post(
  '/firebase',
  asyncHandler(async (req, res) => {
    const data = parseBody(firebaseAuthSchema, req, res);
    if (!data) return;

    if (!isFirebaseConfigured() || !adminAuth) {
      res.status(503).json({ error: 'Google sign-in is not configured on this server.' });
      return;
    }

    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(data.idToken);
    } catch {
      res.status(401).json({ error: 'Invalid or expired sign-in token.' });
      return;
    }

    const email = (decoded.email || '').trim().toLowerCase();
    if (!decoded.uid || !email) {
      res.status(400).json({ error: 'Google account must include a verified email address.' });
      return;
    }

    const emailVerified = Boolean(decoded.email_verified);
    const displayName = decoded.name || email.split('@')[0] || 'Gamer';

    const [byUid] = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
    let userRow = byUid;

    if (userRow?.role === 'admin') {
      res.status(403).json({
        error: 'Google sign-in is disabled for administrator accounts. Please sign in with your admin email and password.'
      });
      return;
    }

    if (!userRow) {
      const [byEmail] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (byEmail) {
        if (byEmail.role === 'admin') {
          res.status(403).json({
            error: 'Google sign-in is disabled for administrator accounts. Please sign in with your admin email and password.'
          });
          return;
        }
        if (!emailVerified) {
          res.status(403).json({ error: 'Please verify your email address before linking this account.' });
          return;
        }
        const [updated] = await db
          .update(users)
          .set({
            uid: decoded.uid,
            emailVerified: true,
            updatedAt: new Date()
          })
          .where(eq(users.id, byEmail.id))
          .returning();
        userRow = updated;
      } else {
        const handle = await generateUniqueHandle(email.split('@')[0] || displayName);
        const [inserted] = await db
          .insert(users)
          .values({
            uid: decoded.uid,
            email,
            name: displayName,
            handle,
            role: 'customer',
            emailVerified
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: { updatedAt: new Date() }
          })
          .returning();
        userRow = inserted;
      }
    }

    if (!userRow) {
      res.status(500).json({ error: 'Unable to complete sign-in.' });
      return;
    }

    await mergeGuestCartIntoUser(req.guestToken, userRow.id);
    const sessionToken = await createDbSession(userRow.id);
    setSessionCookie(res, sessionToken, req);

    res.json({ user: sanitizeUser(userRow) });
  })
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    if (req.sessionId != null) {
      await db.delete(sessions).where(eq(sessions.id, req.sessionId));
    }
    clearSessionCookie(res, req);
    res.json({ ok: true });
  })
);

router.get('/me', (req, res) => {
  res.json({ user: req.authUser || null });
});

router.patch(
  '/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const data = parseBody(profileUpdateSchema, req, res);
    if (!data || !req.authUser) return;

    if (data.handle && data.handle !== req.authUser.handle) {
      const conflict = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.handle, data.handle))
        .limit(1);
      if (conflict[0] && conflict[0].id !== req.authUser.id) {
        res.status(409).json({ error: 'That handle is already taken.' });
        return;
      }
    }

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.name !== undefined) patch['name'] = data.name;
    if (data.handle !== undefined) patch['handle'] = data.handle;
    if (data.phone !== undefined) patch['phone'] = data.phone;
    if (data.city !== undefined) patch['city'] = data.city;
    if (data.address !== undefined) patch['address'] = data.address;
    if (data.bio !== undefined) patch['bio'] = data.bio;
    if (data.platforms !== undefined) patch['platforms'] = data.platforms;
    if (data.favoriteGames !== undefined) patch['favoriteGames'] = data.favoriteGames;

    const [updated] = await db
      .update(users)
      .set(patch)
      .where(eq(users.id, req.authUser.id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    res.json({ user: sanitizeUser(updated) });
  })
);

router.post(
  '/forgot-password',
  asyncHandler(async (req, res) => {
    const data = parseBody(forgotPasswordSchema, req, res);
    if (!data) return;

    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, data.email)).limit(1);
    if (user) {
      const raw = generateToken(24);
      await db.insert(authTokens).values({
        userId: user.id,
        type: 'password_reset',
        tokenHash: hashToken(raw),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000)
      });
    }
    // Always return generic response to prevent account enumeration
    res.json({
      ok: true,
      message: 'If an account matches that email, a password reset link has been queued. Email delivery requires SMTP configuration.'
    });
  })
);

router.post(
  '/reset-password',
  asyncHandler(async (req, res) => {
    const data = parseBody(resetPasswordSchema, req, res);
    if (!data) return;

    const tokenHash = hashToken(data.token);
    const [tok] = await db
      .select()
      .from(authTokens)
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.type, 'password_reset'),
          isNull(authTokens.usedAt),
          gt(authTokens.expiresAt, new Date())
        )
      )
      .limit(1);

    if (!tok) {
      res.status(400).json({ error: 'Invalid or expired reset token.' });
      return;
    }

    const passwordHash = await hashPassword(data.password);
    await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, tok.userId));
      await tx.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, tok.id));
      await tx.delete(sessions).where(eq(sessions.userId, tok.userId));
    });

    res.json({ ok: true, message: 'Password updated. Please sign in.' });
  })
);

router.post(
  '/verify-email',
  asyncHandler(async (req, res) => {
    const data = parseBody(verifyEmailSchema, req, res);
    if (!data) return;

    const tokenHash = hashToken(data.token);
    const [tok] = await db
      .select()
      .from(authTokens)
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.type, 'verify_email'),
          isNull(authTokens.usedAt),
          gt(authTokens.expiresAt, new Date())
        )
      )
      .limit(1);

    if (!tok) {
      res.status(400).json({ error: 'Invalid or expired verification token.' });
      return;
    }

    await db.transaction(async (tx) => {
      await tx.update(users).set({ emailVerified: true, updatedAt: new Date() }).where(eq(users.id, tok.userId));
      await tx.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, tok.id));
    });

    res.json({ ok: true, message: 'Email verified successfully.' });
  })
);

export default router;
