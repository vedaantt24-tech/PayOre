/**
 * Creates the PayOre Owner Control Center account (run on the server by the software owner).
 * Usage: npm run owner:create            (asks questions)
 *        npm run owner:create -- --username YourName --name "Your Name" --password "Initial-Pass-123" [--email you@example.com]
 * New owners must change the initial password at first sign-in. There is no owner registration in the web app.
 */
import readline from 'node:readline/promises';
import bcrypt from 'bcryptjs';
import { execute, pool, queryOne } from '../db/pool.js';

function arg(name: string) { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; }

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const username = (arg('username') ?? (await rl.question('Owner username: '))).trim();
  const name = (arg('name') ?? (await rl.question('Owner full name: '))).trim() || username;
  const emailRaw = arg('email') ?? '';
  const password = arg('password') ?? process.env.OWNER_INITIAL_PASSWORD ?? (await rl.question('Initial password (12+ characters, letters and numbers): '));
  rl.close();
  const email = emailRaw.trim().toLowerCase() || null;
  if (!/^[A-Za-z0-9._-]{4,60}$/.test(username)) throw new Error('Username: 4-60 letters, numbers, dot, dash or underscore');
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Invalid email');
  if (password.length < 12 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) throw new Error('Initial password must be 12+ characters with letters and numbers');
  if (await queryOne('SELECT id FROM owner_accounts WHERE username = ? OR (email IS NOT NULL AND email = ?)', [username, email])) throw new Error('This owner already exists (use --reset to set a new initial password)');
  const r = await execute('INSERT INTO owner_accounts (username, email, password_hash, must_change_password, full_name) VALUES (?, ?, ?, 1, ?)', [username, email, await bcrypt.hash(password, 12), name]);
  await execute("INSERT INTO owner_audit_logs (owner_id, owner_email, action, entity, entity_id) VALUES (?, ?, 'created_via_cli', 'owner', ?)", [r.insertId, username, String(r.insertId)]);
  console.log(`\nOwner "${username}" created. Sign in at /owner/login — you will be asked to set a new password.`);
}

async function reset() {
  const login = (arg('username') ?? arg('email') ?? '').trim();
  const password = arg('password') ?? '';
  if (password.length < 12 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) throw new Error('Password must be 12+ characters with letters and numbers');
  const r = await execute('UPDATE owner_accounts SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL WHERE username = ? OR email = ?', [await bcrypt.hash(password, 12), login, login.toLowerCase()]);
  if (!r.affectedRows) throw new Error('No owner with that username/email');
  await execute('DELETE FROM sessions WHERE data LIKE ?', ['%"ownerId":%']).catch(() => undefined);
  await execute("INSERT INTO owner_audit_logs (owner_email, action, entity) VALUES (?, 'password_reset_via_cli', 'owner')", [login]);
  console.log('Temporary owner password set. It must be changed at the next sign-in.');
}

(process.argv.includes('--reset') ? reset() : main()).then(() => pool.end()).catch(async (e) => { console.error(`\nError: ${e.message}`); await pool.end(); process.exit(1); });
