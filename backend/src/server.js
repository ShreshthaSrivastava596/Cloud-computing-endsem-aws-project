import express from 'express';
import cors from 'cors';
import { PROBLEM_NUMBER, config } from './config.js';
import { initSchema } from './db.js';
import { getStorageMode } from './storage.js';
import authRoutes from './routes/auth.js';
import tenantRoutes from './routes/tenants.js';
import fileRoutes from './routes/files.js';
import shareRoutes from './routes/share.js';

if (config.isProd && !config.jwtSecret) {
  throw new Error('JWT_SECRET must be set in production.');
}

const app = express();
app.set('trust proxy', 1);

const allowedOrigins = config.frontendUrl
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

if (!config.isProd) {
  for (const devOrigin of ['http://localhost:5173', 'http://127.0.0.1:5173']) {
    if (!allowedOrigins.includes(devOrigin)) {
      allowedOrigins.push(devOrigin);
    }
  }
}

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin.replace(/\/$/, ''))) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    exposedHeaders: ['Content-Disposition'],
  })
);

app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => {
  res.json({
    roll_no: config.rollNo,
    problem: PROBLEM_NUMBER,
    commit: config.gitCommit,
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/tenants', tenantRoutes);
app.use('/api/files', fileRoutes);
app.use('/s', shareRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found.' });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  const status = err.status || 500;
  const message = status >= 500 ? 'Internal server error.' : err.message;
  res.status(status).json({ error: message });
});

async function start() {
  await initSchema();
  app.listen(config.port, () => {
    console.log(
      `CampusDrive API listening on http://localhost:${config.port} (storage: ${getStorageMode()})`
    );
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
