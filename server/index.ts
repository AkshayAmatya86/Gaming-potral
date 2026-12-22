import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

import { env } from './config/env.ts';
import { csrfGuard, optionalAuth } from './middleware/auth.ts';
import { resolveSafeUploadPath, UPLOADS_DIR } from './middleware/upload.ts';
import authRouter from './routes/auth.ts';
import productsRouter from './routes/products.ts';
import cartRouter, { wishlistRouter } from './routes/cart.ts';
import ordersRouter, { trackerRouter } from './routes/orders.ts';
import paymentsRouter from './routes/payments.ts';
import reviewsRouter from './routes/reviews.ts';
import communityRouter from './routes/community.ts';
import adminRouter from './routes/admin.ts';
import uploadsRouter from './routes/uploads.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_DIR = path.resolve(__dirname, '..', 'client');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security headers — never emit X-Frame-Options because app renders inside AI Studio iframe
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    frameguard: false
  })
);

app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Rate limits
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again shortly.' }
});

const apiWriteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded. Please slow down.' }
});

// Parse optional session / Firebase bearer token on API routes
app.use('/api', optionalAuth, csrfGuard);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'gaming-portal' });
});

app.use('/api/auth', authLimiter, authRouter);
app.use('/api/products', apiWriteLimiter, productsRouter);
app.use('/api/cart', apiWriteLimiter, cartRouter);
app.use('/api/wishlist', apiWriteLimiter, wishlistRouter);
app.use('/api/orders', apiWriteLimiter, ordersRouter);
app.use('/api/tracker', apiWriteLimiter, trackerRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/reviews', apiWriteLimiter, reviewsRouter);
app.use('/api/community', apiWriteLimiter, communityRouter);
app.use('/api/admin', apiWriteLimiter, adminRouter);
app.use('/api/uploads', apiWriteLimiter, uploadsRouter);

// Serve uploaded images safely confined to UPLOADS_DIR
app.get('/uploads/:filename', (req, res) => {
  const safePath = resolveSafeUploadPath(String(req.params['filename'] || ''));
  if (!safePath || !fs.existsSync(safePath)) {
    res.status(404).send('Not found');
    return;
  }
  res.sendFile(safePath);
});

// Explicit static asset mounts ONLY from client/ (never serve root or server/ directories)
const staticMounts: Array<[string, string]> = [
  ['/css', path.join(CLIENT_DIR, 'css')],
  ['/js', path.join(CLIENT_DIR, 'js')],
  ['/assets/images', path.join(CLIENT_DIR, 'assets', 'images')],
  ['/src/assets/images', path.join(CLIENT_DIR, 'assets', 'images')],
  ['/Images2', path.join(CLIENT_DIR, 'Images2')],
  ['/Signin', path.join(CLIENT_DIR, 'Signin')],
  ['/watchlist', path.join(CLIENT_DIR, 'watchlist')]
];

for (const [mountPath, dirPath] of staticMounts) {
  if (fs.existsSync(dirPath)) {
    app.use(mountPath, express.static(dirPath, { dotfiles: 'ignore', index: false }));
  }
}

// Explicit HTML page routes
const htmlPages = new Map<string, string>([
  ['/', 'Gamingportal.html'],
  ['/index.html', 'Gamingportal.html'],
  ['/Gamingportal.html', 'Gamingportal.html'],
  ['/product.html', 'product.html'],
  ['/customer.html', 'customer.html'],
  ['/admin.html', 'admin.html'],
  ['/community.html', 'community.html']
]);

for (const [routePath, filename] of htmlPages.entries()) {
  app.get(routePath, (_req, res) => {
    res.sendFile(path.join(CLIENT_DIR, filename));
  });
}

// Clean convenience routes for sub-pages
app.get('/Signin/Signin.html', (_req, res) => {
  res.sendFile(path.join(CLIENT_DIR, 'Signin', 'Signin.html'));
});
app.get('/watchlist/tod.html', (_req, res) => {
  res.sendFile(path.join(CLIENT_DIR, 'watchlist', 'tod.html'));
});
app.get('/watchlist/tic.html', (_req, res) => {
  res.sendFile(path.join(CLIENT_DIR, 'watchlist', 'tic.html'));
});

// 404 for unknown API paths
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Fallback 404 for non-existent paths (do not leak directory structure or server files)
app.use((_req, res) => {
  res.status(404).send('Not found');
});

// Sanitized error handler
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const errObj = err as { code?: string; message?: string; cause?: { code?: string } } | null;
  const code = errObj?.code || errObj?.cause?.code || '';
  console.error('Server error:', code || '', err instanceof Error ? err.message : err);
  if (res.headersSent) return;

  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'ETIMEDOUT' || code === '28P01' || code === '3D000' || code === '57P01') {
    res.status(503).json({ error: 'Database service is temporarily unavailable. Check SQL_* connection settings.' });
    return;
  }
  if (code === '23505') {
    res.status(409).json({ error: 'A record with that unique value already exists.' });
    return;
  }
  if (code === '23503') {
    res.status(400).json({ error: 'Referenced record does not exist.' });
    return;
  }
  res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
});

// Confirm uploads directory ready (no DB connection probe at startup!)
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

app.listen(env.PORT, '0.0.0.0', () => {
  console.log(`Gaming Portal server listening on http://0.0.0.0:${env.PORT}`);
});
