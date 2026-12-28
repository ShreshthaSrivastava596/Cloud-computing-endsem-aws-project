import express from 'express';
import { MAX_VERSIONS, QUOTA_BYTES, SHARE_EXPIRY_MINUTES } from '../config.js';
import { query, withTransaction } from '../db.js';
import { getMemberTenant, requireAuth } from '../middleware/auth.js';
import { logActivity } from '../utils/activity.js';
import { generateInviteCode } from '../utils/inviteCode.js';

const router = express.Router();

router.use(requireAuth);

router.post('/', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: 'Workspace name must be between 2 and 80 characters.' });
    }

    const tenant = await withTransaction(async (client) => {
      let created = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const inviteCode = generateInviteCode();
        try {
          const { rows } = await client.query(
            `INSERT INTO tenants (name, invite_code, quota_bytes, used_bytes, created_by)
             VALUES ($1, $2, $3, 0, $4)
             RETURNING id, name, invite_code, quota_bytes, used_bytes, created_at`,
            [name, inviteCode, QUOTA_BYTES, req.user.id]
          );
          created = rows[0];
          break;
        } catch (err) {
          if (err.code !== '23505') throw err;
        }
      }

      if (!created) {
        throw new Error('Could not generate a unique invite code.');
      }

      await client.query(
        `INSERT INTO tenant_members (tenant_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [created.id, req.user.id]
      );

      await logActivity(client, {
        tenantId: created.id,
        userId: req.user.id,
        action: 'create_tenant',
        targetName: created.name,
        details: { quota_bytes: Number(created.quota_bytes) },
      });

      return created;
    });

    return res.status(201).json({
      id: tenant.id,
      name: tenant.name,
      invite_code: tenant.invite_code,
      quota_bytes: Number(tenant.quota_bytes),
      used_bytes: Number(tenant.used_bytes),
      remaining_bytes: Number(tenant.quota_bytes) - Number(tenant.used_bytes),
      role: 'owner',
      created_at: tenant.created_at,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/join', async (req, res, next) => {
  try {
    const rawCode = req.body?.inviteCode ?? req.body?.invite_code ?? '';
    const inviteCode = String(rawCode).trim().toUpperCase();

    if (!inviteCode) {
      return res.status(400).json({ error: 'Invite code is required.' });
    }

    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT id, name, invite_code, quota_bytes, used_bytes, created_at
         FROM tenants
         WHERE invite_code = $1`,
        [inviteCode]
      );
      const tenant = rows[0];
      if (!tenant) {
        return { notFound: true };
      }

      const existing = await client.query(
        'SELECT role FROM tenant_members WHERE tenant_id = $1 AND user_id = $2',
        [tenant.id, req.user.id]
      );

      if (existing.rows.length > 0) {
        return {
          tenant,
          role: existing.rows[0].role,
          alreadyMember: true,
        };
      }

      await client.query(
        `INSERT INTO tenant_members (tenant_id, user_id, role)
         VALUES ($1, $2, 'member')`,
        [tenant.id, req.user.id]
      );

      await logActivity(client, {
        tenantId: tenant.id,
        userId: req.user.id,
        action: 'join_tenant',
        targetName: tenant.name,
        details: { role: 'member' },
      });

      return {
        tenant,
        role: 'member',
        alreadyMember: false,
      };
    });

    if (result.notFound) {
      return res.status(404).json({ error: 'Invalid invite code. No workspace found.' });
    }

    const t = result.tenant;
    return res.status(result.alreadyMember ? 200 : 201).json({
      id: t.id,
      name: t.name,
      invite_code: t.invite_code,
      quota_bytes: Number(t.quota_bytes),
      used_bytes: Number(t.used_bytes),
      remaining_bytes: Number(t.quota_bytes) - Number(t.used_bytes),
      role: result.role,
      already_member: result.alreadyMember,
      created_at: t.created_at,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/usage', async (req, res, next) => {
  try {
    const tenant = await getMemberTenant(req.user.id, req.params.id);
    if (!tenant) {
      return res.status(404).json({ error: 'Workspace not found.' });
    }

    const countsRes = await query(
      `SELECT
         COUNT(DISTINCT f.id) AS file_count,
         COUNT(fv.id) AS version_count,
         COALESCE(SUM(fv.size_bytes), 0) AS stored_bytes,
         (SELECT COUNT(*) FROM tenant_members WHERE tenant_id = $1) AS member_count
       FROM files f
       LEFT JOIN file_versions fv ON fv.file_id = f.id
       WHERE f.tenant_id = $1`,
      [tenant.id]
    );

    const counts = countsRes.rows[0];
    const quotaBytes = Number(tenant.quota_bytes);
    const usedBytes = Number(counts.stored_bytes);
    const remainingBytes = Math.max(0, quotaBytes - usedBytes);

    return res.json({
      tenant_id: tenant.id,
      name: tenant.name,
      invite_code: tenant.invite_code,
      role: tenant.role,
      quota_bytes: quotaBytes,
      used_bytes: usedBytes,
      remaining_bytes: remainingBytes,
      percentage: quotaBytes > 0 ? Math.min(100, Number(((usedBytes / quotaBytes) * 100).toFixed(1))) : 0,
      file_count: Number(counts.file_count),
      version_count: Number(counts.version_count),
      member_count: Number(counts.member_count),
      max_versions: MAX_VERSIONS,
      share_expiry_minutes: SHARE_EXPIRY_MINUTES,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/activity', async (req, res, next) => {
  try {
    const tenant = await getMemberTenant(req.user.id, req.params.id);
    if (!tenant) {
      return res.status(404).json({ error: 'Workspace not found.' });
    }

    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const { rows } = await query(
      `SELECT a.id, a.action, a.target_name, a.details, a.created_at,
              u.id AS user_id, u.name AS user_name, u.email AS user_email
       FROM activity_logs a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.tenant_id = $1
       ORDER BY a.created_at DESC
       LIMIT $2`,
      [tenant.id, limit]
    );

    return res.json({
      tenant_id: tenant.id,
      activity: rows.map((r) => ({
        id: r.id,
        action: r.action,
        target_name: r.target_name,
        details: r.details || {},
        created_at: r.created_at,
        user: r.user_id ? { id: r.user_id, name: r.user_name, email: r.user_email } : null,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
