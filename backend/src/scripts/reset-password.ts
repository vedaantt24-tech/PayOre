/**
 * Secure local password reset (run on the server by an administrator).
 * Usage: npm run admin:reset-password -- user@company.com
 * Prints a temporary password; the user must change it at next sign-in.
 */
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { execute, pool, queryOne } from '../db/pool.js';

async function main() {
  const email = (process.argv[2] ?? '').trim().toLowerCase();
  if (!email) throw new Error('Usage: npm run admin:reset-password -- user@company.com');
  const u = await queryOne<{ id: number }>('SELECT id FROM users WHERE email = ?', [email]);
  if (!u) throw new Error(`No user with email ${email}`);
  const temp = `Po${crypto.randomBytes(4).toString('hex')}8`;
  await execute('UPDATE users SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL, is_active = 1 WHERE id = ?', [await bcrypt.hash(temp, 12), u.id]);
  await execute("INSERT INTO audit_logs (user_email, action, module, record_id) VALUES ('cli', 'reset_password', 'users', ?)", [String(u.id)]);
  console.log(`\nTemporary password for ${email}: ${temp}\nAsk the user to sign in and change it immediately.`);
}
main().then(() => pool.end()).catch(async (e) => { console.error(`\nError: ${e.message}`); await pool.end(); process.exit(1); });
