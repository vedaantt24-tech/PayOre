/**
 * Restores a backup file into the configured database. THIS REPLACES CURRENT DATA.
 * Usage: npm run db:restore -- ../storage/backups/payore-payore-2026-01-01-10-00-00.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { restoreBackup } from '../services/backup.js';
import { env } from '../config/env.js';

async function main() {
  const file = process.argv[2];
  if (!file || !fs.existsSync(file)) throw new Error('Usage: npm run db:restore -- <path-to-backup.sql>');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ans = await rl.question(`This will overwrite data in database "${env.db.database}" with ${path.basename(file)}. Type RESTORE to continue: `);
  rl.close();
  if (ans.trim() !== 'RESTORE') { console.log('Cancelled.'); return; }
  await restoreBackup(path.resolve(file));
  console.log('Restore complete. Restart the PayOre server.');
}
main().then(() => process.exit(0)).catch((e) => { console.error(`Restore failed: ${e.message}`); process.exit(1); });
