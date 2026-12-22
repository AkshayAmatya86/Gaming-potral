import 'dotenv/config';

const toInt = (val: string | undefined, fallback: number): number => {
  const n = Number.parseInt(val ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const env = {
  PORT: toInt(process.env['PORT'], 3000),
  NODE_ENV: process.env['NODE_ENV'] || 'development',
  APP_URL: (process.env['APP_URL'] || '').replace(/\/+$/, ''),
  ADMIN_EMAIL: (process.env['ADMIN_EMAIL'] || '').trim().toLowerCase(),
  INITIAL_ADMIN_OWNER_EMAIL: 'akshayamatya60@gmail.com',
  ADMIN_PASSWORD: process.env['ADMIN_PASSWORD'] || '',
  SESSION_TTL_DAYS: toInt(process.env['SESSION_TTL_DAYS'], 14),
  ESEWA_MERCHANT_CODE: (process.env['ESEWA_MERCHANT_CODE'] || '').trim(),
  ESEWA_SECRET_KEY: (process.env['ESEWA_SECRET_KEY'] || '').trim(),
  ESEWA_BASE_URL: (process.env['ESEWA_BASE_URL'] || 'https://rc-epay.esewa.com.np').replace(/\/+$/, ''),
  ESEWA_STATUS_URL: (process.env['ESEWA_STATUS_URL'] || 'https://uat.esewa.com.np').replace(/\/+$/, ''),
  KHALTI_SECRET_KEY: (process.env['KHALTI_SECRET_KEY'] || '').trim(),
  KHALTI_BASE_URL: (process.env['KHALTI_BASE_URL'] || 'https://a.khalti.com/api/v2').replace(/\/+$/, '')
};

export const isEsewaConfigured = (): boolean =>
  Boolean(env.ESEWA_MERCHANT_CODE && env.ESEWA_SECRET_KEY);

export const isKhaltiConfigured = (): boolean =>
  Boolean(env.KHALTI_SECRET_KEY);

export const isAdminEmailMatch = (email: string): boolean => {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  if (env.ADMIN_EMAIL && normalized === env.ADMIN_EMAIL) return true;
  if (!env.ADMIN_EMAIL && normalized === env.INITIAL_ADMIN_OWNER_EMAIL) return true;
  return false;
};
