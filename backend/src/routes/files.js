import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { MAX_UPLOAD_BYTES, MAX_VERSIONS, SHARE_EXPIRY_MINUTES, config } from '../config.js';
import { pool, query, withTransaction } from '../db.js';
import { getMemberTenant, isUuid, requireAuth } from '../middleware/auth.js';
import { deleteObjects, downloadObject, uploadObject } from '../storage.js';
import { logActivity } from '../utils/activity.js';
import { validateUploadedFile } from '../utils/fileValidation.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

router.use(requireAuth);

function requestedTenantId(req) {
  const fromHeader = req.headers['x-tenant-id'];
  const fromQuery = req.query?.tenant_id;
  const fromBody = req.body?.tenant_id;
  const raw = fromHeader || fromQuery || fromBody || '';
  return String(raw).trim() || null;
}

function sendAttachment(res, { fileName, mimeType, buffer }) {
  const fallbackName = fileName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '_');
  res.setHeader('Content-Type', mimeType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', buffer.length);
  return res.end(buffer);
}

async function resolveFileForMember(userId, fileId, reqTenantId) {
  if (!isUuid(fileId)) return null;

  if (reqTenantId) {
    const tenant = await getMemberTenant(userId, reqTenantId);
    if (!tenant) return null;

    const { rows } = await query(
      'SELECT * FROM files WHERE id = $1 AND tenant_id = $2',
      [fileId, tenant.id]
    );
    return rows[0] ? { file: rows[0], tenant } : null;
  }

  const { rows } = await query(
    `SELECT f.*, t.quota_bytes AS tenant_quota_bytes, t.used_bytes AS tenant_used_bytes, t.name AS tenant_name
     FROM files f
     JOIN tenant_members tm ON tm.tenant_id = f.tenant_id
     JOIN tenants t ON t.id = f.tenant_id
     WHERE f.id = $1 AND tm.user_id = $2`,
    [fileId, userId]
  );
  if (!rows[0]) return null;
  return {
    file: rows[0],
    tenant: {
      id: rows[0].tenant_id,
      name: rows[0].tenant_name,
      quota_bytes: Number(rows[0].tenant_quota_bytes),
      used_bytes: Number(rows[0].tenant_used_bytes),
    },
  };
}

router.post('/', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: `File is larger than the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB workspace quota.`,
        });
      }
      return res.status(400).json({ error: err.message });
    }
    if (err) return next(err);
    return next();
  });
}, async (req, res, next) => {
  let uploadedKey = null;

  try {
    const reqTid = requestedTenantId(req);
    const tenant = await getMemberTenant(req.user.id, reqTid);
    if (!tenant) {
      return res.status(reqTid ? 404 : 400).json({
        error: reqTid ? 'Workspace not found.' : 'Create or join a workspace before uploading files.',
      });
    }

    const validation = validateUploadedFile(req.file);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }

    const { cleanName, mimeType } = validation;
    const fileBuffer = req.file.buffer;
    const fileSize = fileBuffer.length;

    let txResult;
    try {
      txResult = await withTransaction(async (client) => {
        // Lock the tenant row so parallel uploads cannot bypass the 15 MB limit.
        const lockedRes = await client.query(
          'SELECT id, quota_bytes, used_bytes FROM tenants WHERE id = $1 FOR UPDATE',
          [tenant.id]
        );
        const lockedTenant = lockedRes.rows[0];
        const quotaBytes = Number(lockedTenant.quota_bytes);
        const currentUsedBytes = Number(lockedTenant.used_bytes);

        const existingRes = await client.query(
          'SELECT * FROM files WHERE tenant_id = $1 AND name = $2 FOR UPDATE',
          [tenant.id, cleanName]
        );
        let fileRow = existingRes.rows[0] || null;
        let isNewVersion = false;
        let nextVersionNo = 1;
        let versionsToPrune = [];
        let prunedBytes = 0;

        if (fileRow) {
          isNewVersion = true;
          const verRes = await client.query(
            `SELECT id, version_no, storage_key, size_bytes
             FROM file_versions
             WHERE file_id = $1
             ORDER BY version_no DESC`,
            [fileRow.id]
          );
          const existingVersions = verRes.rows;
          nextVersionNo = (existingVersions[0]?.version_no || 0) + 1;

          // Keep at most MAX_VERSIONS - 1 existing versions before adding the new one.
          if (existingVersions.length >= MAX_VERSIONS) {
            versionsToPrune = existingVersions.slice(MAX_VERSIONS - 1);
            prunedBytes = versionsToPrune.reduce((sum, v) => sum + Number(v.size_bytes), 0);
          }
        }

        const projectedUsed = currentUsedBytes - prunedBytes + fileSize;
        if (projectedUsed > quotaBytes) {
          const remaining = Math.max(0, quotaBytes - (currentUsedBytes - prunedBytes));
          const err = new Error('Storage quota exceeded.');
          err.status = 413;
          err.payload = {
            error: `Not enough space left. This file needs ${fileSize} bytes, and only ${remaining} bytes would be available after version cleanup.`,
            quota_bytes: quotaBytes,
            used_bytes: currentUsedBytes,
            remaining_bytes: Math.max(0, quotaBytes - currentUsedBytes),
            required_bytes: fileSize,
          };
          throw err;
        }

        if (!fileRow) {
          const insertFile = await client.query(
            `INSERT INTO files (tenant_id, name, mime_type, current_version_no, created_by)
             VALUES ($1, $2, $3, 1, $4)
             RETURNING *`,
            [tenant.id, cleanName, mimeType, req.user.id]
          );
          fileRow = insertFile.rows[0];
        } else {
          const updateFile = await client.query(
            `UPDATE files
             SET mime_type = $1, current_version_no = $2, updated_at = NOW()
             WHERE id = $3
             RETURNING *`,
            [mimeType, nextVersionNo, fileRow.id]
          );
          fileRow = updateFile.rows[0];
        }

        const objectId = crypto.randomUUID();
        const storageKey = `${tenant.id}/${fileRow.id}/v${nextVersionNo}-${objectId}`;

        // Upload before committing; if commit fails we delete uploadedKey in catch.
        await uploadObject(storageKey, fileBuffer, mimeType);
        uploadedKey = storageKey;

        const versionRes = await client.query(
          `INSERT INTO file_versions (file_id, tenant_id, version_no, storage_key, size_bytes, mime_type, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, version_no, size_bytes, mime_type, created_at`,
          [fileRow.id, tenant.id, nextVersionNo, storageKey, fileSize, mimeType, req.user.id]
        );

        const prunedKeys = [];
        if (versionsToPrune.length > 0) {
          const pruneIds = versionsToPrune.map((v) => v.id);
          await client.query('DELETE FROM file_versions WHERE id = ANY($1::uuid[])', [pruneIds]);
          for (const v of versionsToPrune) prunedKeys.push(v.storage_key);
        }

        await client.query('UPDATE tenants SET used_bytes = $1 WHERE id = $2', [
          projectedUsed,
          tenant.id,
        ]);

        await logActivity(client, {
          tenantId: tenant.id,
          userId: req.user.id,
          action: isNewVersion ? 'upload_version' : 'upload_file',
          targetName: fileRow.name,
          details: {
            version_no: nextVersionNo,
            size_bytes: fileSize,
            pruned_versions: versionsToPrune.map((v) => v.version_no),
          },
        });

        return {
          file: fileRow,
          version: versionRes.rows[0],
          isNewVersion,
          prunedKeys,
          usedBytes: projectedUsed,
          quotaBytes,
        };
      });
    } catch (txErr) {
      if (uploadedKey) {
        await deleteObjects([uploadedKey]);
        uploadedKey = null;
      }
      if (txErr.status) {
        return res.status(txErr.status).json(txErr.payload);
      }
      throw txErr;
    }

    // Remove pruned blobs only after the DB commit succeeds.
    if (txResult.prunedKeys.length > 0) {
      deleteObjects(txResult.prunedKeys).catch(() => {});
    }

    return res.status(201).json({
      file: {
        id: txResult.file.id,
        tenant_id: txResult.file.tenant_id,
        name: txResult.file.name,
        mime_type: txResult.file.mime_type,
        current_version_no: txResult.file.current_version_no,
        size_bytes: Number(txResult.version.size_bytes),
        updated_at: txResult.file.updated_at,
      },
      version: {
        id: txResult.version.id,
        version_no: txResult.version.version_no,
        size_bytes: Number(txResult.version.size_bytes),
        created_at: txResult.version.created_at,
      },
      is_new_version: txResult.isNewVersion,
      pruned_count: txResult.prunedKeys.length,
      usage: {
        quota_bytes: txResult.quotaBytes,
        used_bytes: txResult.usedBytes,
        remaining_bytes: Math.max(0, txResult.quotaBytes - txResult.usedBytes),
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const reqTid = requestedTenantId(req);
    const tenant = await getMemberTenant(req.user.id, reqTid);
    if (!tenant) {
      return res.status(reqTid ? 404 : 400).json({
        error: reqTid ? 'Workspace not found.' : 'No workspace selected.',
      });
    }

    const { rows } = await query(
      `SELECT
         f.id,
         f.tenant_id,
         f.name,
         f.mime_type,
         f.current_version_no,
         f.created_at,
         f.updated_at,
         lv.id AS latest_version_id,
         lv.size_bytes AS size_bytes,
         u.name AS uploaded_by_name,
         u.email AS uploaded_by_email,
         stats.version_count,
         stats.total_stored_bytes
       FROM files f
       JOIN file_versions lv
         ON lv.file_id = f.id AND lv.version_no = f.current_version_no
       LEFT JOIN users u ON u.id = lv.uploaded_by
       JOIN (
         SELECT file_id, COUNT(*) AS version_count, COALESCE(SUM(size_bytes), 0) AS total_stored_bytes
         FROM file_versions
         GROUP BY file_id
       ) stats ON stats.file_id = f.id
       WHERE f.tenant_id = $1
       ORDER BY f.updated_at DESC`,
      [tenant.id]
    );

    return res.json({
      tenant_id: tenant.id,
      files: rows.map((r) => ({
        id: r.id,
        tenant_id: r.tenant_id,
        name: r.name,
        mime_type: r.mime_type,
        current_version_no: r.current_version_no,
        latest_version_id: r.latest_version_id,
        size_bytes: Number(r.size_bytes),
        version_count: Number(r.version_count),
        total_stored_bytes: Number(r.total_stored_bytes),
        uploaded_by: r.uploaded_by_name || r.uploaded_by_email || 'Unknown',
        created_at: r.created_at,
        updated_at: r.updated_at,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/download', async (req, res, next) => {
  try {
    const resolved = await resolveFileForMember(req.user.id, req.params.id, requestedTenantId(req));
    if (!resolved) {
      return res.status(404).json({ error: 'File not found.' });
    }

    const versionId = req.query.versionId || req.query.version_id || null;
    let verQuery;
    let verParams;
    if (versionId) {
      if (!isUuid(String(versionId))) {
        return res.status(404).json({ error: 'Version not found.' });
      }
      verQuery = `SELECT * FROM file_versions WHERE id = $1 AND file_id = $2 AND tenant_id = $3`;
      verParams = [String(versionId), resolved.file.id, resolved.tenant.id];
    } else {
      verQuery = `SELECT * FROM file_versions WHERE file_id = $1 AND tenant_id = $2 ORDER BY version_no DESC LIMIT 1`;
      verParams = [resolved.file.id, resolved.tenant.id];
    }

    const { rows } = await query(verQuery, verParams);
    const version = rows[0];
    if (!version) {
      return res.status(404).json({ error: 'File version not found.' });
    }

    const buffer = await downloadObject(version.storage_key);
    return sendAttachment(res, {
      fileName: resolved.file.name,
      mimeType: version.mime_type,
      buffer,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/versions', async (req, res, next) => {
  try {
    const resolved = await resolveFileForMember(req.user.id, req.params.id, requestedTenantId(req));
    if (!resolved) {
      return res.status(404).json({ error: 'File not found.' });
    }

    const { rows } = await query(
      `SELECT fv.id, fv.version_no, fv.size_bytes, fv.mime_type, fv.created_at,
              u.name AS uploaded_by_name, u.email AS uploaded_by_email
       FROM file_versions fv
       LEFT JOIN users u ON u.id = fv.uploaded_by
       WHERE fv.file_id = $1 AND fv.tenant_id = $2
       ORDER BY fv.version_no DESC`,
      [resolved.file.id, resolved.tenant.id]
    );

    return res.json({
      file: {
        id: resolved.file.id,
        name: resolved.file.name,
        current_version_no: resolved.file.current_version_no,
      },
      max_versions: MAX_VERSIONS,
      versions: rows.map((v) => ({
        id: v.id,
        version_no: v.version_no,
        size_bytes: Number(v.size_bytes),
        mime_type: v.mime_type,
        is_current: v.version_no === resolved.file.current_version_no,
        uploaded_by: v.uploaded_by_name || v.uploaded_by_email || 'Unknown',
        created_at: v.created_at,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/versions/:versionId/restore', async (req, res, next) => {
  let uploadedKey = null;

  try {
    const resolved = await resolveFileForMember(req.user.id, req.params.id, requestedTenantId(req));
    if (!resolved || !isUuid(req.params.versionId)) {
      return res.status(404).json({ error: 'File or version not found.' });
    }

    const sourceRes = await query(
      'SELECT * FROM file_versions WHERE id = $1 AND file_id = $2 AND tenant_id = $3',
      [req.params.versionId, resolved.file.id, resolved.tenant.id]
    );
    const sourceVersion = sourceRes.rows[0];
    if (!sourceVersion) {
      return res.status(404).json({ error: 'Version not found.' });
    }

    const sourceBuffer = await downloadObject(sourceVersion.storage_key);
    const fileSize = sourceBuffer.length;

    let txResult;
    try {
      txResult = await withTransaction(async (client) => {
        const lockedRes = await client.query(
          'SELECT id, quota_bytes, used_bytes FROM tenants WHERE id = $1 FOR UPDATE',
          [resolved.tenant.id]
        );
        const lockedTenant = lockedRes.rows[0];
        const quotaBytes = Number(lockedTenant.quota_bytes);
        const currentUsedBytes = Number(lockedTenant.used_bytes);

        const verRes = await client.query(
          `SELECT id, version_no, storage_key, size_bytes
           FROM file_versions
           WHERE file_id = $1
           ORDER BY version_no DESC`,
          [resolved.file.id]
        );
        const existingVersions = verRes.rows;
        const nextVersionNo = (existingVersions[0]?.version_no || 0) + 1;

        let versionsToPrune = [];
        let prunedBytes = 0;
        if (existingVersions.length >= MAX_VERSIONS) {
          versionsToPrune = existingVersions.slice(MAX_VERSIONS - 1);
          prunedBytes = versionsToPrune.reduce((sum, v) => sum + Number(v.size_bytes), 0);
        }

        const projectedUsed = currentUsedBytes - prunedBytes + fileSize;
        if (projectedUsed > quotaBytes) {
          const err = new Error('Storage quota exceeded.');
          err.status = 413;
          err.payload = {
            error: 'Not enough workspace quota to restore this version as the latest copy.',
            quota_bytes: quotaBytes,
            used_bytes: currentUsedBytes,
            remaining_bytes: Math.max(0, quotaBytes - currentUsedBytes),
          };
          throw err;
        }

        const objectId = crypto.randomUUID();
        const storageKey = `${resolved.tenant.id}/${resolved.file.id}/v${nextVersionNo}-${objectId}`;
        await uploadObject(storageKey, sourceBuffer, sourceVersion.mime_type);
        uploadedKey = storageKey;

        const inserted = await client.query(
          `INSERT INTO file_versions (file_id, tenant_id, version_no, storage_key, size_bytes, mime_type, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, version_no, size_bytes, mime_type, created_at`,
          [
            resolved.file.id,
            resolved.tenant.id,
            nextVersionNo,
            storageKey,
            fileSize,
            sourceVersion.mime_type,
            req.user.id,
          ]
        );

        await client.query(
          `UPDATE files
           SET current_version_no = $1, mime_type = $2, updated_at = NOW()
           WHERE id = $3`,
          [nextVersionNo, sourceVersion.mime_type, resolved.file.id]
        );

        const prunedKeys = [];
        if (versionsToPrune.length > 0) {
          await client.query('DELETE FROM file_versions WHERE id = ANY($1::uuid[])', [
            versionsToPrune.map((v) => v.id),
          ]);
          for (const v of versionsToPrune) prunedKeys.push(v.storage_key);
        }

        await client.query('UPDATE tenants SET used_bytes = $1 WHERE id = $2', [
          projectedUsed,
          resolved.tenant.id,
        ]);

        await logActivity(client, {
          tenantId: resolved.tenant.id,
          userId: req.user.id,
          action: 'restore_version',
          targetName: resolved.file.name,
          details: {
            restored_from_version: sourceVersion.version_no,
            new_version_no: nextVersionNo,
          },
        });

        return {
          version: inserted.rows[0],
          prunedKeys,
          usedBytes: projectedUsed,
          quotaBytes,
        };
      });
    } catch (txErr) {
      if (uploadedKey) {
        await deleteObjects([uploadedKey]);
        uploadedKey = null;
      }
      if (txErr.status) {
        return res.status(txErr.status).json(txErr.payload);
      }
      throw txErr;
    }

    if (txResult.prunedKeys.length > 0) {
      deleteObjects(txResult.prunedKeys).catch(() => {});
    }

    return res.status(201).json({
      file_id: resolved.file.id,
      restored_from_version: sourceVersion.version_no,
      version: {
        id: txResult.version.id,
        version_no: txResult.version.version_no,
        size_bytes: Number(txResult.version.size_bytes),
        created_at: txResult.version.created_at,
      },
      usage: {
        quota_bytes: txResult.quotaBytes,
        used_bytes: txResult.usedBytes,
        remaining_bytes: Math.max(0, txResult.quotaBytes - txResult.usedBytes),
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const resolved = await resolveFileForMember(req.user.id, req.params.id, requestedTenantId(req));
    if (!resolved) {
      return res.status(404).json({ error: 'File not found.' });
    }

    const txResult = await withTransaction(async (client) => {
      const lockedRes = await client.query(
        'SELECT id, quota_bytes, used_bytes FROM tenants WHERE id = $1 FOR UPDATE',
        [resolved.tenant.id]
      );
      const lockedTenant = lockedRes.rows[0];

      const versionsRes = await client.query(
        'SELECT storage_key, size_bytes FROM file_versions WHERE file_id = $1 AND tenant_id = $2',
        [resolved.file.id, resolved.tenant.id]
      );
      const keys = versionsRes.rows.map((v) => v.storage_key);
      const freedBytes = versionsRes.rows.reduce((sum, v) => sum + Number(v.size_bytes), 0);

      const deletedFile = await client.query(
        'DELETE FROM files WHERE id = $1 AND tenant_id = $2 RETURNING id, name',
        [resolved.file.id, resolved.tenant.id]
      );
      if (!deletedFile.rows[0]) {
        return null;
      }

      const nextUsedBytes = Math.max(0, Number(lockedTenant.used_bytes) - freedBytes);
      await client.query('UPDATE tenants SET used_bytes = $1 WHERE id = $2', [
        nextUsedBytes,
        resolved.tenant.id,
      ]);

      await logActivity(client, {
        tenantId: resolved.tenant.id,
        userId: req.user.id,
        action: 'delete_file',
        targetName: resolved.file.name,
        details: { freed_bytes: freedBytes, versions_deleted: keys.length },
      });

      return {
        keys,
        freedBytes,
        quotaBytes: Number(lockedTenant.quota_bytes),
        usedBytes: nextUsedBytes,
      };
    });

    if (!txResult) {
      return res.status(404).json({ error: 'File not found.' });
    }

    deleteObjects(txResult.keys).catch(() => {});

    return res.json({
      deleted: true,
      file_id: resolved.file.id,
      freed_bytes: txResult.freedBytes,
      usage: {
        quota_bytes: txResult.quotaBytes,
        used_bytes: txResult.usedBytes,
        remaining_bytes: Math.max(0, txResult.quotaBytes - txResult.usedBytes),
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/share', async (req, res, next) => {
  try {
    const resolved = await resolveFileForMember(req.user.id, req.params.id, requestedTenantId(req));
    if (!resolved) {
      return res.status(404).json({ error: 'File not found.' });
    }

    const latestRes = await query(
      `SELECT id, version_no FROM file_versions
       WHERE file_id = $1 AND tenant_id = $2
       ORDER BY version_no DESC
       LIMIT 1`,
      [resolved.file.id, resolved.tenant.id]
    );
    const latest = latestRes.rows[0];
    if (!latest) {
      return res.status(404).json({ error: 'File version not found.' });
    }

    const token = crypto.randomBytes(24).toString('base64url');
    const { rows } = await query(
      `INSERT INTO share_links (token, file_id, tenant_id, version_id, created_by, expires_at)
       VALUES ($1, $2, $3, $4, $5, NOW() + make_interval(mins => $6))
       RETURNING token, expires_at`,
      [token, resolved.file.id, resolved.tenant.id, latest.id, req.user.id, SHARE_EXPIRY_MINUTES]
    );

    await logActivity(pool, {
      tenantId: resolved.tenant.id,
      userId: req.user.id,
      action: 'create_share_link',
      targetName: resolved.file.name,
      details: { version_no: latest.version_no, expires_at: rows[0].expires_at },
    });

    const baseUrl = config.publicApiUrl || `${req.protocol}://${req.get('host')}`;
    const url = `${baseUrl.replace(/\/$/, '')}/s/${rows[0].token}`;

    return res.status(201).json({
      token: rows[0].token,
      url,
      expires_at: rows[0].expires_at,
      expires_in_seconds: SHARE_EXPIRY_MINUTES * 60,
      version_no: latest.version_no,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
