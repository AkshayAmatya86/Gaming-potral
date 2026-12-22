import crypto from 'node:crypto';
import type { users } from '../db/schema.ts';

type UserRow = typeof users.$inferSelect;

export interface PublicUser {
  id: number;
  uid: string | null;
  name: string;
  email: string;
  handle: string;
  role: string;
  emailVerified: boolean;
  phone: string;
  city: string;
  address: string;
  bio: string;
  platforms: string[];
  favoriteGames: string[];
  createdAt: Date;
}

export const generateToken = (bytes = 32): string =>
  crypto.randomBytes(bytes).toString('base64url');

export const hashToken = (token: string): string =>
  crypto.createHash('sha256').update(token).digest('hex');

export const hashPassword = (password: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`scrypt:${salt}:${derivedKey.toString('hex')}`);
    });
  });

export const verifyPassword = (password: string, stored: string | null | undefined): Promise<boolean> =>
  new Promise((resolve) => {
    if (!stored || !password) return resolve(false);
    const parts = stored.split(':');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return resolve(false);
    const [, salt, keyHex] = parts;
    if (!salt || !keyHex) return resolve(false);
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) return resolve(false);
      const expected = Buffer.from(keyHex, 'hex');
      if (expected.length !== derivedKey.length) return resolve(false);
      resolve(crypto.timingSafeEqual(expected, derivedKey));
    });
  });

export const safeSlug = (input: string, maxLen = 40): string =>
  String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen) || 'item';

export const normalizeHandle = (input: string): string =>
  String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 24) || 'gamer';

export const isSafeUrl = (url: string | null | undefined): boolean => {
  if (!url) return true;
  const trimmed = String(url).trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

export const sanitizeUser = (user: UserRow): PublicUser => ({
  id: user.id,
  uid: user.uid,
  name: user.name,
  email: user.email,
  handle: user.handle || normalizeHandle(user.email.split('@')[0] || user.name),
  role: user.role,
  emailVerified: user.emailVerified,
  phone: user.phone || '',
  city: user.city || 'Kathmandu',
  address: user.address || '',
  bio: user.bio || '',
  platforms: Array.isArray(user.platforms) ? user.platforms : [],
  favoriteGames: Array.isArray(user.favoriteGames) ? user.favoriteGames : [],
  createdAt: user.createdAt
});

export const makeOrderId = (): string => {
  const num = crypto.randomInt(100000, 999999);
  const stamp = Date.now().toString(36).slice(-4).toUpperCase();
  return `GP-${stamp}${num}`;
};

export const makeShortId = (prefix: string): string =>
  `${prefix}-${crypto.randomBytes(5).toString('hex')}`;
