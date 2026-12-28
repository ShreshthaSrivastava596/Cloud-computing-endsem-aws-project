import 'dotenv/config';
import { execSync } from 'node:child_process';

function readGitCommit() {
  if (process.env.GIT_COMMIT && process.env.GIT_COMMIT.trim()) {
    return process.env.GIT_COMMIT.trim();
  }
  if (process.env.RENDER_GIT_COMMIT) {
    return process.env.RENDER_GIT_COMMIT.slice(0, 7);
  }
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'local';
  }
}

export const PROBLEM_NUMBER = 3;
export const QUOTA_BYTES = 15 * 1024 * 1024; // 15 MB per tenant (15,728,640 bytes)
export const SHARE_EXPIRY_MINUTES = 10;
export const MAX_VERSIONS = 3;
export const MAX_UPLOAD_BYTES = QUOTA_BYTES;

export const ALLOWED_FILE_TYPES = {
  pdf: {
    ext: '.pdf',
    mimes: ['application/pdf'],
    canonicalMime: 'application/pdf',
    label: 'PDF',
  },
  png: {
    ext: '.png',
    mimes: ['image/png'],
    canonicalMime: 'image/png',
    label: 'PNG',
  },
  jpg: {
    ext: '.jpg',
    mimes: ['image/jpeg', 'image/jpg'],
    canonicalMime: 'image/jpeg',
    label: 'JPG',
  },
  jpeg: {
    ext: '.jpeg',
    mimes: ['image/jpeg', 'image/jpg'],
    canonicalMime: 'image/jpeg',
    label: 'JPG',
  },
  docx: {
    ext: '.docx',
    mimes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/octet-stream',
    ],
    canonicalMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    label: 'DOCX',
  },
};

export const config = {
  port: Number(process.env.PORT) || 4000,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  databaseUrl: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/campusdrive',
  supabaseUrl: (process.env.SUPABASE_URL || '').trim(),
  supabaseServiceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  supabaseBucket: (process.env.SUPABASE_BUCKET || 'campusdrive').trim(),
  jwtSecret: process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-local-secret-change-in-prod'),
  jwtExpiresIn: '7d',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  publicApiUrl: (process.env.PUBLIC_API_URL || '').trim(),
  rollNo: (process.env.ROLL_NO || '<YOUR ROLL NUMBER>').trim(),
  gitCommit: readGitCommit(),
};
