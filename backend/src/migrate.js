import { initSchema, pool } from './db.js';

async function main() {
  try {
    await initSchema();
    console.log('Database schema applied.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
