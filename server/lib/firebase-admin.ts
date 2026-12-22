import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

export interface PublicFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  storageBucket: string;
  messagingSenderId: string;
}

function loadFirebaseConfig(): PublicFirebaseConfig | null {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<PublicFirebaseConfig>;
      if (raw.projectId && raw.apiKey) {
        return {
          projectId: String(raw.projectId),
          appId: String(raw.appId || ''),
          apiKey: String(raw.apiKey),
          authDomain: String(raw.authDomain || ''),
          storageBucket: String(raw.storageBucket || ''),
          messagingSenderId: String(raw.messagingSenderId || '')
        };
      }
    }
  } catch (err) {
    console.warn('Could not load firebase-applet-config.json:', err instanceof Error ? err.message : 'unknown');
  }

  const projectId = (process.env['FIREBASE_PROJECT_ID'] || '').trim();
  const apiKey = (process.env['FIREBASE_API_KEY'] || '').trim();
  if (projectId && apiKey) {
    return {
      projectId,
      appId: (process.env['FIREBASE_APP_ID'] || '').trim(),
      apiKey,
      authDomain: (process.env['FIREBASE_AUTH_DOMAIN'] || '').trim(),
      storageBucket: (process.env['FIREBASE_STORAGE_BUCKET'] || '').trim(),
      messagingSenderId: (process.env['FIREBASE_MESSAGING_SENDER_ID'] || '').trim()
    };
  }
  return null;
}

export const publicFirebaseConfig: PublicFirebaseConfig | null = loadFirebaseConfig();

let resolvedAdminAuth: Auth | null = null;
if (publicFirebaseConfig?.projectId) {
  try {
    const adminApp = getApps().length
      ? getApp()
      : initializeApp({ projectId: publicFirebaseConfig.projectId });
    resolvedAdminAuth = getAuth(adminApp);
  } catch (err) {
    console.warn('Firebase Admin initialization skipped:', err instanceof Error ? err.message : 'unknown');
    resolvedAdminAuth = null;
  }
}

export const adminAuth: Auth | null = resolvedAdminAuth;
export const isFirebaseConfigured = (): boolean => Boolean(publicFirebaseConfig && adminAuth);
