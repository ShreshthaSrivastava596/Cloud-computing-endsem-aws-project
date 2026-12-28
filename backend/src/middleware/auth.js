import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, name: user.name },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid authorization token' });
  }

  const token = header.slice(7).trim();
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    req.user = { id: payload.sub, email: payload.email, name: payload.name };
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export async function getMemberTenant(userId, requestedTenantId) {
  if (requestedTenantId) {
    if (!isUuid(requestedTenantId)) {
      return null;
    }
    const { rows } = await query(
      `SELECT t.id, t.name, t.invite_code, t.quota_bytes, t.used_bytes, t.created_at, tm.role
       FROM tenant_members tm
       JOIN tenants t ON t.id = tm.tenant_id
       WHERE tm.user_id = $1 AND tm.tenant_id = $2`,
      [userId, requestedTenantId]
    );
    return rows[0] || null;
  }

  // Fallback to earliest joined workspace when client omits X-Tenant-Id
  const { rows } = await query(
    `SELECT t.id, t.name, t.invite_code, t.quota_bytes, t.used_bytes, t.created_at, tm.role
     FROM tenant_members tm
     JOIN tenants t ON t.id = tm.tenant_id
     WHERE tm.user_id = $1
     ORDER BY tm.joined_at ASC
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}
