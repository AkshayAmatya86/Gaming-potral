import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { env } from '../config/env.ts';

export const CATEGORY_LABELS: Record<string, string> = {
  games: 'Games',
  accessories: 'Accessories',
  hardware: 'PC Hardware',
  subscriptions: 'Subscriptions',
  giftcards: 'Gift Cards',
  controllers: 'Controllers',
  audio: 'Audio',
  peripherals: 'Keyboards & Mice',
  consoles: 'Consoles'
};

export function parseBody<T>(schema: ZodType<T>, req: Request, res: Response): T | null {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const first = result.error.issues[0];
    const field = first?.path?.length ? `${first.path.join('.')}: ` : '';
    res.status(400).json({
      error: `${field}${first?.message || 'Invalid request data.'}`
    });
    return null;
  }
  return result.data;
}

export function getPublicBaseUrl(req: Request): string {
  if (env.APP_URL) return env.APP_URL;
  const protoHeader = (req.headers['x-forwarded-proto'] || req.protocol || 'https').toString();
  const proto = protoHeader.split(',')[0]?.trim() || 'https';
  const hostHeader = (req.headers['x-forwarded-host'] || req.headers.host || `localhost:${env.PORT}`).toString();
  const host = hostHeader.split(',')[0]?.trim() || `localhost:${env.PORT}`;
  return `${proto}://${host}`;
}

export function paramStr(req: Request, name: string): string {
  const val = req.params[name];
  if (Array.isArray(val)) return String(val[0] ?? '');
  return String(val ?? '');
}

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
