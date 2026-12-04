/**
 * Owner Control Center authentication.
 * Owners live in owner_accounts (not users), so no customer account or role can ever become an owner.
 * A browser session holds either a customer userId or an ownerId, never both (the session is regenerated on login).
 */
import { Router, type NextFunction, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { execute, queryOne } from '../db/pool.js';
import { ensureCsrfToken } from '../middleware/csrf.js';
import { HttpError, badRequest } from '../utils/http.js';
import { env } from '../config/env.js';

declare module 'express-session' {
  interface SessionData { ownerId?: number }
}
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { owner?: { id: number; email: string; username: string | null; fullName: string; mustChangePassword: boolean } } }
}

const OWNER_SESSION_MINUTES = 30;

/** Signed-in owner session (used by the owner auth routes: me, change-password). */
export async function requireOwnerSession(req: Request, _res: Response, next: NextFunction) {
  try {
    const id = req.session?.ownerId;
    if (!id) return next(new HttpError(401, 'Owner sign-in required'));
    const o = await queryOne<any>('SELECT id, email, username, full_name, is_active, must_change_password FROM owner_accounts WHERE id = ?', [id]);
    if (!o?.is_active) { req.session.destroy(() => undefined); return next(new HttpError(401, 'Owner session ended')); }
    req.owner = { id: o.id, email: o.email ?? '', username: o.username, fullName: o.full_name, mustChangePassword: !!o.must_change_password };
    next();
  } catch (e) { next(e); }
}

/** Every owner data/management API: signed-in owner who has already replaced the initial password. */
export async function requireOwner(req: Request, res: Response, next: NextFunction) {
  await requireOwnerSession(req, res, (err?: unknown) => {
    if (err) return next(err);
    if (req.owner?.mustChangePassword) return next(new HttpError(403, 'Change your initial owner password before continuing.', { mustChangePassword: true }));
    next();
  });
}

const publicOwner = (o: any) => ({ id: o.id, email: o.email ?? '', username: o.username ?? null, fullName: o.full_name ?? o.fullName, mustChangePassword: !!(o.must_change_password ?? o.mustChangePassword) });

/** Append-only owner audit trail. */
export async function ownerAudit(req: Request, e: { action: string; entity: string; entityId?: string | number | null; companyId?: number | null; oldValue?: unknown; newValue?: unknown }, conn?: any) {
  await execute(`INSERT INTO owner_audit_logs (owner_id, owner_email, action, entity, entity_id, company_id, old_value, new_value, ip_address, user_agent)
    VALUES (?,?,?,?,?,?,?,?,?,?)`, [req.owner?.id ?? null, req.owner?.email ?? null, e.action, e.entity, e.entityId == null ? null : String(e.entityId), e.companyId ?? null,
    e.oldValue === undefined ? null : JSON.stringify(e.oldValue), e.newValue === undefined ? null : JSON.stringify(e.newValue), req.ip ?? null, (req.get('user-agent') ?? '').slice(0, 255) || null], conn);
}

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: env.isTest ? 10000 : 10, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many owner sign-in attempts. Wait 15 minutes.' } });

const r = Router();

r.post('/login', limiter, async (req, res) => {
  // owners sign in with their username (or email); the field name stays generic so nothing reveals which exists
  const b = z.object({ username: z.string().trim().min(1).max(190).optional(), email: z.string().trim().max(190).optional(), password: z.string().min(1).max(200) })
    .refine((x) => !!(x.username || x.email), 'Enter your username').parse(req.body);
  const login = (b.username || b.email)!;
  const o = await queryOne<any>('SELECT *, (locked_until IS NOT NULL AND locked_until > NOW()) AS is_locked FROM owner_accounts WHERE username = ? OR email = ? LIMIT 1', [login, login.toLowerCase()]);
  const generic = new HttpError(401, 'Incorrect username or password');
  if (!o) { await bcrypt.compare(b.password, '$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali'); throw generic; }
  if (!o.is_active) throw generic;
  if (Number(o.is_locked)) throw new HttpError(423, 'Owner account locked after failed attempts. Try again in 30 minutes.');
  if (!(await bcrypt.compare(b.password, o.password_hash))) {
    const attempts = o.failed_attempts + 1;
    await execute(`UPDATE owner_accounts SET failed_attempts = ?, locked_until = ${attempts >= 5 ? 'DATE_ADD(NOW(), INTERVAL 30 MINUTE)' : 'NULL'} WHERE id = ?`, [attempts >= 5 ? 0 : attempts, o.id]);
    await execute("INSERT INTO owner_audit_logs (owner_id, owner_email, action, entity, ip_address) VALUES (?, ?, 'login_failed', 'owner', ?)", [o.id, o.email ?? o.username, req.ip ?? null]);
    throw generic;
  }
  await execute('UPDATE owner_accounts SET failed_attempts = 0, locked_until = NULL, last_login_at = NOW() WHERE id = ?', [o.id]);
  await new Promise<void>((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
  req.session.ownerId = o.id;
  req.session.cookie.maxAge = OWNER_SESSION_MINUTES * 60 * 1000;
  const csrfToken = ensureCsrfToken(req);
  req.owner = publicOwner(o);
  await ownerAudit(req, { action: 'login', entity: 'owner', entityId: o.id });
  req.session.save(() => res.json({ owner: req.owner, csrfToken }));
});

r.post('/logout', async (req, res) => {
  req.session.destroy(() => { res.clearCookie('payore.sid'); res.json({ ok: true }); });
});

r.get('/me', requireOwnerSession, (req, res) => res.json({ owner: req.owner, csrfToken: ensureCsrfToken(req) }));

export function validateOwnerPassword(pw: string, username?: string | null) {
  if (pw.length < 12) throw badRequest('Owner password must be at least 12 characters');
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw) || !/[^A-Za-z0-9]/.test(pw)) throw badRequest('Use upper and lower case letters, a number and a symbol');
  if (username && pw.toLowerCase().includes(username.toLowerCase())) throw badRequest('The password must not contain your username');
}

r.post('/change-password', requireOwnerSession, async (req, res) => {
  const b = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(1).max(200) }).parse(req.body);
  const o = await queryOne<any>('SELECT password_hash, username FROM owner_accounts WHERE id = ?', [req.owner!.id]);
  if (!(await bcrypt.compare(b.currentPassword, o.password_hash))) throw badRequest('Current password is incorrect');
  if (b.currentPassword === b.newPassword || (await bcrypt.compare(b.newPassword, o.password_hash))) throw badRequest('Choose a new password that is different from the current one');
  validateOwnerPassword(b.newPassword, o.username);
  await execute('UPDATE owner_accounts SET password_hash = ?, must_change_password = 0, password_changed_at = NOW() WHERE id = ?', [await bcrypt.hash(b.newPassword, 12), req.owner!.id]);
  // end every other session of this owner, and issue a fresh session id for this one
  await execute('DELETE FROM sessions WHERE data REGEXP ? AND session_id <> ?', [`"ownerId":${req.owner!.id}[,}]`, req.sessionID]).catch(() => undefined);
  const ownerId = req.owner!.id;
  await new Promise<void>((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
  req.session.ownerId = ownerId;
  req.session.cookie.maxAge = OWNER_SESSION_MINUTES * 60 * 1000;
  const csrfToken = ensureCsrfToken(req);
  await ownerAudit(req, { action: 'change_password', entity: 'owner', entityId: ownerId });
  req.session.save(() => res.json({ ok: true, csrfToken }));
});

export default r;
