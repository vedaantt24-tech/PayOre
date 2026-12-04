import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import { requirePerm } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { randomToken } from '../utils/crypto.js';
import { badRequest, conflict, notFound } from '../utils/http.js';
import { idParam } from '../utils/validate.js';
import { validatePassword } from './auth.js';
import { cid } from '../tenancy.js';
import { ADMIN_ROLES, assertUserCapacity, requireFeature } from '../services/entitlements.js';

/** 404 unless the user belongs to the caller's company. */
async function ownUser(id: number) {
  const u = await queryOne<any>('SELECT * FROM users WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!u) throw notFound('User');
  return u;
}

const r = Router();
r.use(requirePerm('users.manage'));

r.get('/', async (_req, res) => {
  const users = await query<any>(`SELECT u.id, u.email, u.full_name, u.employee_id, u.is_active, u.must_change_password, u.last_login_at, u.locked_until, u.created_at,
      e.employee_code, GROUP_CONCAT(r.code ORDER BY r.id) AS roles
    FROM users u LEFT JOIN employees e ON e.id = u.employee_id LEFT JOIN user_roles ur ON ur.user_id = u.id LEFT JOIN roles r ON r.id = ur.role_id
    WHERE u.company_id = ? GROUP BY u.id ORDER BY u.full_name`, [cid()]);
  res.json(users.map((u) => ({ ...u, roles: u.roles ? u.roles.split(',') : [] })));
});

r.get('/roles', async (_req, res) => {
  const roles = await query<any>('SELECT * FROM roles ORDER BY id');
  const perms = await query<any>('SELECT * FROM permissions ORDER BY module, id');
  const links = await query<any>('SELECT role_id, permission_id FROM role_permissions WHERE company_id = ?', [cid()]);
  res.json({ roles: roles.map((r2) => ({ ...r2, permissions: links.filter((l) => l.role_id === r2.id).map((l) => l.permission_id) })), permissions: perms });
});

/** Configurable permissions per role. Super Admin always keeps every permission. */
r.put('/roles/:id/permissions', requireFeature('advanced_permissions'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ permission_ids: z.array(z.number().int().positive()) }).parse(req.body);
  const role = await queryOne<any>('SELECT * FROM roles WHERE id = ?', [id]);
  if (!role) throw notFound('Role');
  if (role.code === 'super_admin') throw badRequest('Super Admin permissions cannot be reduced');
  const old = await query<any>('SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ? AND rp.company_id = ?', [id, cid()]);
  await withTransaction(async (conn) => {
    await execute('DELETE FROM role_permissions WHERE role_id = ? AND company_id = ?', [id, cid()], conn);
    for (const p of b.permission_ids) await execute('INSERT INTO role_permissions (company_id, role_id, permission_id) SELECT ?, ?, id FROM permissions WHERE id = ?', [cid(), id, p], conn);
    const now = await query<any>('SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ? AND rp.company_id = ?', [id, cid()], conn);
    await audit(req, { action: 'update_permissions', module: 'roles', recordId: role.code, oldValue: old.map((o) => o.code), newValue: now.map((o) => o.code) }, conn);
  });
  res.json({ ok: true });
});

const roleCodes = z.array(z.enum(['super_admin', 'hr_admin', 'finance_admin', 'manager', 'employee'])).min(1, 'Choose at least one role');

r.post('/', async (req, res) => {
  const b = z.object({ email: z.string().trim().toLowerCase().email(), full_name: z.string().trim().min(2).max(160), employee_id: z.number().int().positive().optional().nullable(), roles: roleCodes }).parse(req.body);
  if (await queryOne('SELECT id FROM users WHERE email = ?', [b.email])) throw conflict('A user with this email already exists');
  if (b.employee_id && !(await queryOne('SELECT id FROM employees WHERE id = ? AND company_id = ?', [b.employee_id, cid()]))) throw badRequest('Employee not found');
  if (b.employee_id && (await queryOne('SELECT id FROM users WHERE employee_id = ?', [b.employee_id]))) throw conflict('This employee already has a user account');
  await assertUserCapacity(cid(), b.roles.some((x) => ADMIN_ROLES.includes(x)));
  const temp = `Po${randomToken(4)}7`;
  const id = await withTransaction(async (conn) => {
    const ins = await execute('INSERT INTO users (company_id, email, password_hash, full_name, employee_id, must_change_password) VALUES (?,?,?,?,?,1)', [cid(), b.email, await bcrypt.hash(temp, 12), b.full_name, b.employee_id ?? null], conn);
    for (const code of b.roles) await execute('INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = ?', [ins.insertId, code], conn);
    await audit(req, { action: 'create', module: 'users', recordId: ins.insertId, newValue: { email: b.email, roles: b.roles, employee_id: b.employee_id } }, conn);
    return ins.insertId;
  });
  res.status(201).json({ id, tempPassword: temp });
});

r.put('/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ full_name: z.string().trim().min(2).max(160), employee_id: z.number().int().positive().optional().nullable(), roles: roleCodes, is_active: z.boolean() }).parse(req.body);
  const u = await ownUser(id);
  if (id === req.user!.id && (!b.is_active || !b.roles.includes('super_admin')) && req.user!.roles.includes('super_admin')) throw badRequest('You cannot remove your own Super Admin access or deactivate yourself');
  if (b.employee_id && !(await queryOne('SELECT id FROM employees WHERE id = ? AND company_id = ?', [b.employee_id, cid()]))) throw badRequest('Employee not found');
  if (b.employee_id && (await queryOne('SELECT id FROM users WHERE employee_id = ? AND id <> ?', [b.employee_id, id]))) throw conflict('This employee is linked to another user');
  const oldRoles = await query<any>('SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?', [id]);
  const wasAdmin = oldRoles.some((x) => ADMIN_ROLES.includes(x.code)) && u.is_active;
  await assertUserCapacity(cid(), !wasAdmin && b.is_active && b.roles.some((x) => ADMIN_ROLES.includes(x)));
  if (oldRoles.some((x) => x.code === 'super_admin') && !b.roles.includes('super_admin')) {
    const n = await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.code = 'super_admin' AND u.is_active = 1 AND u.company_id = ?", [cid()]);
    if (Number(n?.n) <= 1) throw badRequest('At least one active Super Admin is required');
  }
  await withTransaction(async (conn) => {
    await execute('UPDATE users SET full_name = ?, employee_id = ?, is_active = ? WHERE id = ?', [b.full_name, b.employee_id ?? null, +b.is_active, id], conn);
    await execute('DELETE FROM user_roles WHERE user_id = ?', [id], conn);
    for (const code of b.roles) await execute('INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = ?', [id, code], conn);
    if (!b.is_active) await execute('DELETE FROM sessions WHERE data REGEXP ?', [`"userId":${id}[,}]`], conn).catch(() => undefined);
    await audit(req, { action: 'update', module: 'users', recordId: id, oldValue: { roles: oldRoles.map((x) => x.code), is_active: u.is_active, employee_id: u.employee_id }, newValue: b }, conn);
  });
  res.json({ ok: true });
});

/** Administrative password reset: issues a one-time temporary password the user must change at next sign-in. */
r.post('/:id/reset-password', async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ password: z.string().max(200).optional() }).parse(req.body ?? {});
  await ownUser(id);
  const temp = b.password || `Po${randomToken(4)}5`;
  if (b.password) await validatePassword(b.password);
  await execute('UPDATE users SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL WHERE id = ?', [await bcrypt.hash(temp, 12), id]);
  await execute('DELETE FROM sessions WHERE data REGEXP ?', [`"userId":${id}[,}]`]).catch(() => undefined);
  await audit(req, { action: 'reset_password', module: 'users', recordId: id });
  res.json({ ok: true, tempPassword: temp });
});

r.post('/:id/unlock', async (req, res) => {
  const id = idParam(req.params.id);
  await ownUser(id);
  await execute('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?', [id]);
  await audit(req, { action: 'unlock', module: 'users', recordId: id });
  res.json({ ok: true });
});

export default r;
