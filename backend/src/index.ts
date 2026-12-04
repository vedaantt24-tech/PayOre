import { createApp } from './app.js';
import { env } from './config/env.js';
import { pool } from './db/pool.js';

async function main() {
  try {
    await pool.query('SELECT 1');
  } catch (err: any) {
    console.error(`\nCannot connect to MariaDB at ${env.db.host}:${env.db.port} (database "${env.db.database}").`);
    console.error(`Reason: ${err.message}`);
    console.error('Check that MariaDB is running and that backend/.env has the right DB_* values. Then run: npm run db:init\n');
    process.exit(1);
  }
  const [rows] = await pool.query("SHOW TABLES LIKE 'employees'");
  if (!(rows as unknown[]).length) {
    console.error('\nThe database has no PayOre tables yet. Run: npm run db:init\n');
    process.exit(1);
  }
  createApp().listen(env.port, () => {
    console.log(`PayOre API running on http://localhost:${env.port}  (${env.nodeEnv})`);
  });
}
main();
