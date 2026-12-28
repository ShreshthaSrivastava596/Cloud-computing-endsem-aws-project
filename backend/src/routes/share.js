import express from 'express';
import { query } from '../db.js';
import { downloadObject } from '../storage.js';

const router = express.Router();

router.get('/:token', async (req, res, next) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) {
      return res.status(404).json({ error: 'Share link not found.' });
    }

    const { rows } = await query(
      `SELECT s.expires_at, f.name, fv.storage_key, fv.mime_type
       FROM share_links s
       JOIN files f ON f.id = s.file_id
       JOIN file_versions fv ON fv.id = s.version_id
       WHERE s.token = $1`,
      [token]
    );

    const link = rows[0];
    if (!link) {
      return res.status(404).json({ error: 'Share link not found.' });
    }

    if (new Date(link.expires_at).getTime() <= Date.now()) {
      return res.status(410).json({ error: 'This share link has expired.' });
    }

    const buffer = await downloadObject(link.storage_key);
    const fallbackName = link.name.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '_');

    res.setHeader('Content-Type', link.mime_type);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(link.name)}`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Length', buffer.length);
    return res.end(buffer);
  } catch (err) {
    return next(err);
  }
});

export default router;
