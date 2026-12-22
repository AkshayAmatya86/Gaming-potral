import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';

export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif'
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = ALLOWED_MIME_EXT[file.mimetype] || '.jpg';
    cb(null, `${crypto.randomUUID()}${ext}`);
  }
});

export const imageUpload = multer({
  storage,
  limits: {
    fileSize: 4 * 1024 * 1024, // 4 MB
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_MIME_EXT, file.mimetype)) {
      cb(new Error('Only JPG, PNG, WEBP, and GIF images are allowed.'));
      return;
    }
    cb(null, true);
  }
});

export const resolveSafeUploadPath = (filename: string): string | null => {
  const safeBase = path.basename(filename);
  const full = path.resolve(UPLOADS_DIR, safeBase);
  if (!full.startsWith(UPLOADS_DIR + path.sep)) return null;
  return full;
};
