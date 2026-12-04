/**
 * PayOre Owner Control Center API (single-company edition). Mounted at /api/owner behind requireOwner + CSRF.
 * Shows the company profile, usage analytics, notifications, the owner audit trail and backups.
 * It never returns payroll amounts, salaries or employee personal data.
 */
import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import { badRequest, notFound } from '../utils/http.js';
import { idParam, paging } from '../utils/validate.js';
import { ownerAudit } from './auth.js';
import { employeeAnalytics, parseRange, payrollAnalytics, usageAnalytics, userAnalytics } from './analytics.js';
import { getCompany, provisionCompany } from '../services/provisioning.js';
import { validatePassword } from '../modules/auth.js';
import { randomToken } from '../utils/crypto.js';
import { BACKUP_DIR, createBackup, listBackups } from '../services/backup.js';
import { env } from '../config/env.js';

const r = Router();

// ================= Overview =================
r.get('/overview', async (req, res) => {
  const range = parseRange(req.query);
  const company = await getCompany();
  if (!company) return res.json({ range, setupRequired: true });
  const [users, employees, usage, payroll] = await Promise.all([userAnalytics(), employeeAnalytics(range), usageAnalytics(range), payrollAnalytics()]);
  const lastActivity = await queryOne<any>('SELECT last_activity_at FROM companies WHERE id = ?', [company.id]);
  res.json({ range, setupRequired: false, company: { ...company, last_activity_at: lastActivity?.last_activity_at ?? null }, users, employees, usage, payroll });
});

r.get('/usage', async (req, res) => res.json(await usageAnalytics(parseRange(req.query))));

// ================= The company =================
r.get('/company', async (req, res) => {
  const one = await getCompany();
  if (!one) return res.json({ setupRequired: true });
  const id = one.id;
  const c = await queryOne<any>(`SELECT id, company_code, name, legal_name, email, phone, contact_name, address_line1, address_line2, city, state, pincode, gstin, pan, tan,
    pf_registration, esi_registration, status, created_at, last_activity_at FROM companies WHERE id = ?`, [id]);
  const admins = await query(`SELECT u.id, u.full_name, u.email, u.last_login_at, u.is_active FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
    WHERE u.company_id = ? AND r.code = 'super_admin'`, [id]);
  const usage30 = await queryOne(`SELECT COALESCE(SUM(logins),0) logins, COALESCE(SUM(payroll_runs_completed),0) payroll_runs, COALESCE(SUM(payslips_generated),0) payslips,
    COALESCE(SUM(attendance_records),0) attendance, COALESCE(SUM(leave_requests),0) leave_requests, COALESCE(SUM(employees_added),0) employees_added
    FROM company_usage_analytics WHERE company_id = ? AND activity_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)`, [id]);
  const activeUsers30 = await queryOne<any>('SELECT COUNT(DISTINCT user_id) n FROM user_daily_activity WHERE company_id = ? AND activity_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)', [id]);
  const totals = await queryOne<any>(`SELECT (SELECT COUNT(*) FROM users WHERE company_id = ?) users,
    (SELECT COUNT(*) FROM employees WHERE company_id = ? AND status IN ('onboarding','active','on_notice')) employees_active,
    (SELECT COUNT(*) FROM employees WHERE company_id = ?) employees_all`, [id, id, id]);
  await ownerAudit(req, { action: 'view_company', entity: 'company', entityId: id, companyId: id });
  res.json({ setupRequired: false, ...c, admins, usage30, activeUsers30: Number(activeUsers30?.n ?? 0), totals });
});

/** One-time setup: creates the company and its first Super Admin (temporary password shown once, must be changed). */
r.post('/company', async (req, res) => {
  const b = z.object({ companyName: z.string().trim().min(2).max(200), adminName: z.string().trim().min(2).max(160), adminEmail: z.string().trim().toLowerCase().email(), phone: z.string().max(20).optional().nullable() }).parse(req.body);
  const temp = `Po${randomToken(5)}3`;
  await validatePassword(temp, null);
  const out = await withTransaction(async (conn) => {
    const o = await provisionCompany(conn, { companyName: b.companyName, adminName: b.adminName, adminEmail: b.adminEmail, password: temp, phone: b.phone ?? null, mustChangePassword: true });
    await ownerAudit(req, { action: 'create_company', entity: 'company', entityId: o.companyId, companyId: o.companyId, newValue: b }, conn);
    return o;
  });
  res.status(201).json({ ...out, tempPassword: temp });
});

// ================= Notifications, audit, backups =================
r.get('/notifications', async (_req, res) => {
  const items = await query('SELECT * FROM owner_notifications ORDER BY id DESC LIMIT 100');
  const unread = await queryOne<any>('SELECT COUNT(*) n FROM owner_notifications WHERE is_read = 0');
  res.json({ items, unread: Number(unread?.n ?? 0) });
});
r.post('/notifications/read-all', async (_req, res) => { await execute('UPDATE owner_notifications SET is_read = 1'); res.json({ ok: true }); });
r.post('/notifications/:id/read', async (req, res) => { await execute('UPDATE owner_notifications SET is_read = 1 WHERE id = ?', [idParam(req.params.id)]); res.json({ ok: true }); });

r.get('/audit', async (req, res) => {
  const { page, pageSize, offset } = paging(req.query, 50);
  const params: unknown[] = []; let w = 'WHERE 1=1';
  if (req.query.entity) { w += ' AND entity = ?'; params.push(String(req.query.entity)); }
  const total = await queryOne<any>(`SELECT COUNT(*) n FROM owner_audit_logs ${w}`, params);
  res.json({ data: await query(`SELECT * FROM owner_audit_logs ${w} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]), total: Number(total?.n ?? 0), page, pageSize });
});

r.get('/backups', (_req, res) => res.json(env.serverless ? [] : listBackups()));
r.post('/backups', async (req, res) => {
  if (env.serverless) throw badRequest('On Vercel, backups are made by your database provider. Use npm run db:backup from your computer for an extra copy.');
  try {
    const file = await createBackup();
    await ownerAudit(req, { action: 'backup', entity: 'database', entityId: path.basename(file) });
    res.json({ ok: true, name: path.basename(file) });
  } catch (e: any) { throw badRequest(`Backup failed: ${e.code === 'ENOENT' ? 'mariadb-dump not found. Set MARIADB_BIN_DIR in backend/.env' : e.message}`); }
});
r.get('/backups/:name', async (req, res) => {
  const name = path.basename(String(req.params.name));
  const file = path.join(BACKUP_DIR, name);
  if (!name.endsWith('.sql') || !fs.existsSync(file)) throw notFound('Backup');
  await ownerAudit(req, { action: 'download_backup', entity: 'database', entityId: name });
  res.download(file, name);
});

export default r;
