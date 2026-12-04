#!/usr/bin/env node
/**
 * PayOre first-time setup helper.
 * Creates backend/.env with secure random secrets and your MariaDB connection details.
 * Run from the project root:  npm run setup
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, 'backend', '.env');
const examplePath = path.join(root, 'backend', '.env.example');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = async (q, def) => ((await rl.question(`${q}${def !== undefined ? ` [${def}]` : ''}: `)).trim() || def || '');

console.log('\n=== PayOre setup ===\n');
if (fs.existsSync(envPath)) {
  const again = await ask('backend/.env already exists. Overwrite it? (yes/no)', 'no');
  if (!/^y(es)?$/i.test(again)) { console.log('Keeping the existing backend/.env. Nothing changed.'); rl.close(); process.exit(0); }
  fs.copyFileSync(envPath, `${envPath}.backup-${Date.now()}`);
  console.log('Old file backed up next to it (keep DATA_ENCRYPTION_KEY if you already stored data!).');
}

const host = await ask('MariaDB host', '127.0.0.1');
const port = await ask('MariaDB port', '3306');
const user = await ask('MariaDB user for PayOre', 'payore');
const password = await ask('MariaDB password for that user');
const db = await ask('Database name', 'payore');
const appPort = await ask('PayOre server port', '4000');
const bin = await ask('Folder containing mariadb-dump (for backups, blank if on PATH)', process.platform === 'win32' ? 'C:\Program Files\MariaDB 11.4\bin' : '');
rl.close();

let text = fs.readFileSync(examplePath, 'utf8');
const set = (k, v) => { text = text.replace(new RegExp(`^${k}=.*$`, 'm'), `${k}=${v}`); };
set('PORT', appPort); set('DB_HOST', host); set('DB_PORT', port); set('DB_USER', user); set('DB_PASSWORD', password); set('DB_NAME', db);
set('SESSION_SECRET', crypto.randomBytes(48).toString('hex'));
set('DATA_ENCRYPTION_KEY', crypto.randomBytes(32).toString('hex'));
set('MARIADB_BIN_DIR', bin);
fs.writeFileSync(envPath, text, { mode: 0o600 });

console.log(`\nSaved ${path.relative(root, envPath)}.`);
console.log('IMPORTANT: back up DATA_ENCRYPTION_KEY somewhere safe. Without it, encrypted PAN/Aadhaar/bank data cannot be read.\n');
console.log('Next steps:');
console.log('  1. npm run db:init     (creates tables)');
console.log('  2. npm run dev         (starts PayOre)');
console.log('  3. Open http://localhost:5173 and create your Super Admin account.\n');
