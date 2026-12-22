import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { sessions, users } from '../db/schema.ts';
import { adminAuth, isFirebaseConfigured } from '../lib/firebase-admin.ts';
import { env } from '../config/env.ts';
import { generateToken, hashToken, normalizeHandle, sanitizeUser, type PublicUser } from '../utils/crypto.ts';

export const SESSION_COOKIE_NAME = 'gp_session';
export const GUEST_COOKIE_NAME = 'gp_guest';

declare global {
  namespace Express {
    interface Request {
      authUser?: PublicUser;
      sessionId?: number;
      guestToken?: string;
    }
  }
}

export const isSecureRequest = (req?: Request): boolean => {
  if (!req) return env.NODE_ENV === 'production';
  const protoHeader = (req.headers['x-forwarded-proto'] || '').toString().split(',')[0]?.trim().toLowerCase();
  if (protoHeader === 'https') return true;
  if (protoHeader === 'http') return false;
  if (req.secure) return true;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(':')[0]?.trim().toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') return false;
  return env.NODE_ENV === 'production';
};

export const cookieOptions = (maxAgeMs: number, req?: Request) => {
  const secure = isSecureRequest(req);
  if (secure) {
    return {
      httpOnly: true,
      secure: true,
      sameSite: 'none' as const,
      partitioned: true,
      path: '/',
      maxAge: maxAgeMs
    };
  }
  return {
    httpOnly: true,
    secure: false,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: maxAgeMs
  };
};

export const setSessionCookie = (res: Response, rawToken: string, req?: Request): void => {
  const maxAge = env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
  res.cookie(SESSION_COOKIE_NAME, rawToken, cookieOptions(maxAge, req));
};

export const clearSessionCookie = (res: Response, req?: Request): void => {
  const opts = cookieOptions(0, req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    ...(opts.secure ? { partitioned: true } : {}),
    path: '/'
  });
};

export const ensureGuestToken = (req: Request, res: Response): string => {
  const existing = req.cookies?.[GUEST_COOKIE_NAME];
  if (typeof existing === 'string' && existing.length >= 16 && existing.length <= 128) {
    req.guestToken = existing;
    return existing;
  }
  const token = generateToken(24);
  req.guestToken = token;
  res.cookie(GUEST_COOKIE_NAME, token, cookieOptions(30 * 24 * 60 * 60 * 1000, req));
  return token;
};

export const createDbSession = async (userId: number): Promise<string> => {
  const rawToken = generateToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await db.insert(sessions).values({
    tokenHash,
    userId,
    expiresAt
  });
  return rawToken;
};

const extractBearerToken = (req: Request): string | null => {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  const tok = header.slice(7).trim();
  return tok.length > 0 ? tok : null;
};

export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof rawCookie === 'string' && rawCookie.length >= 16) {
      const tokenHash = hashToken(rawCookie);
      const rows = await db
        .select({
          sessionId: sessions.id,
          user: users
        })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
        .limit(1);

      if (rows[0]) {
        req.authUser = sanitizeUser(rows[0].user);
        req.sessionId = rows[0].sessionId;
        if (typeof req.cookies?.[GUEST_COOKIE_NAME] === 'string') {
          req.guestToken = req.cookies[GUEST_COOKIE_NAME];
        }
        return next();
      }
    }

    const bearer = extractBearerToken(req);
    if (bearer && isFirebaseConfigured() && adminAuth) {
      const decoded = await adminAuth.verifyIdToken(bearer);
      if (decoded?.uid && decoded.email) {
        const email = decoded.email.toLowerCase();
        const emailVerified = Boolean(decoded.email_verified);
        const baseHandle = normalizeHandle(email.split('@')[0] || decoded.name || 'gamer');
        const rows = await db
          .select()
          .from(users)
          .where(eq(users.uid, decoded.uid))
          .limit(1);
        if (rows[0]) {
          // Google/Firebase authentication is disabled for admin accounts
          if (rows[0].role !== 'admin') {
            req.authUser = sanitizeUser(rows[0]);
          }
          return next();
        }
        // Only link an existing non-admin local email account when Firebase confirms the email is verified
        if (emailVerified) {
          const byEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
          if (byEmail[0]) {
            if (byEmail[0].role === 'admin') {
              return next();
            }
            const [updated] = await db
              .update(users)
              .set({
                uid: decoded.uid,
                emailVerified: true,
                updatedAt: new Date()
              })
              .where(eq(users.id, byEmail[0].id))
              .returning();
            if (updated) {
              req.authUser = sanitizeUser(updated);
              return next();
            }
          }
        }
        const uniqueHandle = `${baseHandle}_${decoded.uid.slice(0, 4).toLowerCase()}`;
        const [inserted] = await db
          .insert(users)
          .values({
            uid: decoded.uid,
            email,
            name: decoded.name || email.split('@')[0] || 'Gamer',
            handle: uniqueHandle,
            role: 'customer',
            emailVerified
          })
          .onConflictDoNothing()
          .returning();
        if (inserted) req.authUser = sanitizeUser(inserted);
      }
    }

    if (typeof req.cookies?.[GUEST_COOKIE_NAME] === 'string') {
      req.guestToken = req.cookies[GUEST_COOKIE_NAME];
    }
    next();
  } catch (err) {
    console.warn('optionalAuth verification failed:', err instanceof Error ? err.message : 'unknown');
    next();
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Administrator sign-in required.' });
    return;
  }
  if (req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Access denied. Administrator permissions required.' });
    return;
  }
  next();
}

export function csrfGuard(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }
  // Bearer-authenticated API requests are not subject to ambient cookie CSRF
  if (extractBearerToken(req)) return next();

  // Payment gateway callbacks may hit without custom header (req.path strips /api mount prefix)
  const fullPath = `${req.baseUrl || ''}${req.path || ''}`;
  if (
    fullPath.startsWith('/api/payments/esewa/callback') ||
    fullPath.startsWith('/api/payments/khalti/callback') ||
    req.path.startsWith('/payments/esewa/callback') ||
    req.path.startsWith('/payments/khalti/callback')
  ) {
    return next();
  }

  const customHeader = req.headers['x-requested-with'];
  if (customHeader === 'GamingPortal') {
    return next();
  }

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0]?.trim();
  if (typeof origin === 'string' && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return next();
    } catch {
      // fall through
    }
  }
  if (env.APP_URL && typeof origin === 'string') {
    try {
      if (new URL(origin).origin === new URL(env.APP_URL).origin) return next();
    } catch {
      // fall through
    }
  }

  if (!req.cookies?.[SESSION_COOKIE_NAME]) {
    return next();
  }

  res.status(403).json({ error: 'Cross-site request blocked.' });
}
