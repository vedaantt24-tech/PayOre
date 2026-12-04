/**
 * Creates a Super Admin from the command line.
 * Usage: npm run admin:create            (asks questions)
 *        npm run admin:create -- --email admin@company.com --name "Asha Rao" --password "Secret123"
 */
import readline from 'node:readline/promises';
import bcrypt from 'bcryptjs';
import { execute, pool, queryOne } from '../db/pool.js';

function arg(name: string) { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; }

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const email = (arg('email') ?? (await rl.question('Admin email: '))).trim().toLowerCase();
  const name = (arg('name') ?? (await rl.question('Full name: '))).trim();
  const password = arg('password') ?? (await rl.question('Password (min 8 chars, letters and numbers): '));
  rl.close();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Invalid email');
  if (name.length < 2) throw new Error('Name is too short');
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) throw new Error('Password must be at least 8 characters with letters and numbers');
  const exists = await queryOne<{ id: number }>('SELECT id FROM users WHERE email = ?', [email]);
  if (exists) throw new Error('A user with this email already exists. Use npm run admin:reset-password instead.');
  const u = await execute('INSERT INTO users (email, password_hash, full_name) VALUES (?, ?, ?)', [email, await bcrypt.hash(password, 12), name]);
  await execute("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = 'super_admin'", [u.insertId]);
  await execute("INSERT INTO audit_logs (user_email, action, module, record_id) VALUES ('cli', 'create_admin', 'users', ?)", [String(u.insertId)]);
  console.log(`\nSuper Admin ${email} created. You can now sign in.`);
}
main().then(() => pool.end()).catch(async (e) => { console.error(`\nError: ${e.message}`); await pool.end(); process.exit(1); });
