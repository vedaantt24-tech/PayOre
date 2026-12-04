import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import { ensureCsrfToken } from '../middleware/csrf.js';
import { loadUser, requireAuth, type AuthUser } from '../middleware/auth.js';
import { HttpError, badRequest } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { getSetting } from '../services/settings.js';
import { env, BACKEND_ROOT } from '../config/env.js';
import { storagePath } from '../middleware/upload.js';
import fs from 'node:fs';
import path from 'node:path';
import { maybeCid, runWithCompany } from '../tenancy.js';
import { provisionCompany, registrationAllowed } from '../services/provisioning.js';
import { getEntitlements, FEATURES } from '../services/entitlements.js';
import { notifyOwner } from '../services/ownerNotify.js';
import { trackUsage } from '../services/usage.js';

const r = Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: env.isTest ? 10000 : 20, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' } });

export function publicUser(u: AuthUser) {
  return { id: u.id, email: u.email, fullName: u.fullName, employeeId: u.employeeId, roles: u.roles,
    permissions: [...u.permissions], mustChangePassword: u.mustChangePassword, hasReports: u.hasReports };
}

export async function validatePassword(pw: string, companyId: number | null = maybeCid()) {
  const sec = companyId ? await getSetting('security', companyId) : { minPasswordLength: 8 };
  if (pw.length < sec.minPasswordLength) throw badRequest(`Password must be at least ${sec.minPasswordLength} characters`);
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) throw badRequest('Password must contain letters and numbers');
}

r.get('/csrf', (req, res) => {
  const token = ensureCsrfToken(req);
  req.session.save(() => res.json({ csrfToken: token }));
});

/** Public info for the sign-in page. */
r.get('/status', async (req, res) => {
  const allow = await withTransaction((conn) => registrationAllowed(conn));
  res.json({ allowRegistration: allow, csrfToken: ensureCsrfToken(req) });
});

/** PayOre logo for public pages (company logos are served only to signed-in users). */
r.get('/logo', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(BACKEND_ROOT, 'assets', 'payore-logo.jpg'));
});

const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: env.isTest ? 10000 : 10, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many registrations from this network. Please try again later.' } });

/** Self-service registration: creates a new, isolated customer company and its first administrator. */
r.post('/register', registerLimiter, async (req, res) => {
  const body = z.object({
    companyName: z.string().trim().min(2, 'Enter your company name').max(200),
    fullName: z.string().trim().min(2, 'Enter your name').max(160),
    email: z.string().trim().toLowerCase().email('Enter a valid email'),
    phone: z.string().trim().max(20).optional().nullable(),
    password: z.string().min(1).max(200),
  }).parse(req.body);
  await validatePassword(body.password, null);
  const result = await withTransaction(async (conn) => {
    if (!(await registrationAllowed(conn))) throw new HttpError(403, 'New registrations are currently closed. Please contact PayOre.');
    return provisionCompany(conn, { companyName: body.companyName, adminName: body.fullName, adminEmail: body.email, password: body.password, phone: body.phone ?? null, source: 'self' });
  });
  await runWithCompany(result.companyId, () => audit(req, { action: 'register', module: 'auth', recordId: result.userId, newValue: { company: body.companyName, email: body.email } }));
  res.status(201).json({ ok: true, companyCode: result.companyCode, plan: result.planName });
});

r.post('/login', loginLimiter, async (req, res) => {
  const body = z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email'), password: z.string().min(1, 'Enter your password') }).parse(req.body);
  const u = await queryOne<any>(`SELECT u.id, u.company_id, u.password_hash, u.is_active, u.failed_attempts, (u.locked_until IS NOT NULL AND u.locked_until > NOW()) AS is_locked,
      c.status AS company_status, c.name AS company_name FROM users u JOIN companies c ON c.id = u.company_id WHERE u.email = ?`, [body.email]);
  const generic = new HttpError(401, 'Incorrect email or password');
  if (!u) { await bcrypt.compare(body.password, '$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali'); throw generic; }
  await runWithCompany(u.company_id, async () => {
    const sec = await getSetting('security');
    if (!u.is_active) throw new HttpError(403, 'This account has been deactivated. Contact your administrator.');
    if (Number(u.is_locked)) throw new HttpError(423, 'Account temporarily locked after too many failed attempts. Try again later.');
    const ok = await bcrypt.compare(body.password, u.password_hash);
    if (!ok) {
      const attempts = u.failed_attempts + 1;
      const lock = attempts >= sec.maxLoginAttempts;
      await execute(`UPDATE users SET failed_attempts = ?, locked_until = ${lock ? 'DATE_ADD(NOW(), INTERVAL ? MINUTE)' : 'NULL'} WHERE id = ?`,
        lock ? [0, sec.lockMinutes, u.id] : [attempts, u.id]);
      await audit(req, { action: 'login_failed', module: 'auth', recordId: u.id });
      if (lock) await notifyOwner({ type: 'unusual_activity', title: `Account locked at ${u.company_name}`, message: `${body.email} was locked after ${attempts} failed sign-in attempts`, companyId: u.company_id, dedupeKey: `lock-${u.id}-${new Date().toISOString().slice(0, 13)}` });
      throw generic;
    }
    if (u.company_status !== 'active') throw new HttpError(403, 'Your company account is suspended or inactive. Please contact PayOre support.');
    await execute('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = NOW() WHERE id = ?', [u.id]);
    // regenerate the session id to prevent session fixation
    await new Promise<void>((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
    req.session.userId = u.id;
    req.session.cookie.maxAge = sec.sessionTimeoutMinutes * 60 * 1000;
    const csrfToken = ensureCsrfToken(req);
    const user = (await loadUser(u.id))!;
    req.user = user;
    await audit(req, { action: 'login', module: 'auth', recordId: u.id });
    await trackUsage(u.company_id, 'logins');
    await new Promise<void>((resolve) => req.session.save(() => resolve()));
    res.json({ user: publicUser(user), csrfToken });
  });
});

r.post('/logout', async (req, res) => {
  if (req.session.userId) {
    const user = await loadUser(req.session.userId).catch(() => null);
    if (user) { req.user = user; await audit(req, { action: 'logout', module: 'auth', recordId: user.id }); }
  }
  req.session.destroy(() => {
    res.clearCookie('payore.sid');
    res.json({ ok: true });
  });
});

r.get('/me', requireAuth, async (req, res) => {
  const company = await queryOne<any>('SELECT name, company_code FROM companies WHERE id = ?', [req.user!.companyId]);
  const unread = await queryOne<{ n: number }>('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', [req.user!.id]);
  const ent = await getEntitlements(req.user!.companyId);
  res.json({ user: publicUser(req.user!), csrfToken: ensureCsrfToken(req), companyName: company?.name, companyCode: company?.company_code, unreadNotifications: Number(unread?.n ?? 0),
    plan: { name: ent.planName, code: ent.planCode, status: ent.status, sponsored: ent.sponsored, features: ent.features, employeeLimit: ent.employeeLimit, userLimit: ent.userLimit, expiryDate: ent.expiryDate, fallback: ent.fallback },
    featureCatalog: FEATURES });
});

r.post('/change-password', requireAuth, async (req, res) => {
  const body = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(1).max(200) }).parse(req.body);
  const u = await queryOne<any>('SELECT password_hash FROM users WHERE id = ?', [req.user!.id]);
  if (!(await bcrypt.compare(body.currentPassword, u.password_hash))) throw badRequest('Current password is incorrect');
  if (body.currentPassword === body.newPassword) throw badRequest('New password must be different');
  await validatePassword(body.newPassword);
  await execute('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [await bcrypt.hash(body.newPassword, 12), req.user!.id]);
  // end other sessions of this user
  await query("DELETE FROM sessions WHERE data REGEXP ? AND session_id <> ?", [`"userId":${req.user!.id}[,}]`, req.sessionID]).catch(() => undefined);
  await audit(req, { action: 'change_password', module: 'auth', recordId: req.user!.id });
  res.json({ ok: true });
});

export default r;
