import { Router } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { imageUpload } from '../middleware/upload.ts';

const router = Router();

router.post('/image', requireAuth, (req, res) => {
  imageUpload.single('file')(req, res, (err: unknown) => {
    if (err) {
      const msg = err instanceof Error ? err.message : 'Image upload failed.';
      res.status(400).json({ error: msg });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Please select an image file to upload.' });
      return;
    }
    res.status(201).json({
      url: `/uploads/${req.file.filename}`,
      filename: req.file.filename,
      size: req.file.size
    });
  });
});

export default router;
