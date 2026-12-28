import express from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../db.js';
import { requireAuth, signToken } from '../middleware/auth.js';

const router = express.Router();

async function fetchUserTenants(userId) {
  const { rows } = await query(
    `SELECT t.id, t.name, t.invite_code, t.quota_bytes, t.used_bytes, t.created_at, tm.role
     FROM tenant_members tm
     JOIN tenants t ON t.id = tm.tenant_id
     WHERE tm.user_id = $1
     ORDER BY tm.joined_at ASC`,
    [userId]
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    invite_code: row.invite_code,
    quota_bytes: Number(row.quota_bytes),
    used_bytes: Number(row.used_bytes),
    role: row.role,
    created_at: row.created_at,
  }));
}

router.post('/register', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (name.length < 2) {
      return res.status(400).json({ error: 'Name must be at least 2 characters.' });
    }
    if (!email || !email.includes('@') || !email.includes('.')) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const { rows } = await query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, created_at`,
      [name, email, passwordHash]
    );

    const user = rows[0];
    const token = signToken(user);

    return res.status(201).json({
      token,
      user: { id: user.id, name: user.name, email: user.email, created_at: user.created_at },
      tenants: [],
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    return next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const { rows } = await query(
      'SELECT id, name, email, password_hash, created_at FROM users WHERE email = $1',
      [email]
    );
    const user = rows[0];
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const tenants = await fetchUserTenants(user.id);
    const token = signToken(user);

    return res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, created_at: user.created_at },
      tenants,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await query(
      'SELECT id, name, email, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    if (!rows[0]) {
      return res.status(401).json({ error: 'Account not found.' });
    }
    const tenants = await fetchUserTenants(req.user.id);
    return res.json({ user: rows[0], tenants });
  } catch (err) {
    return next(err);
  }
});

export default router;
