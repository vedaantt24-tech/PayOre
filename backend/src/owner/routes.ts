/**
 * PayOre Owner Control Center API. Mounted at /api/owner behind requireOwner + CSRF.
 * Exposes account-level business data only: counts, subscriptions and billing. It never returns
 * customer payroll records, salaries or employee personal data.
 */
import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import { badRequest, notFound } from '../utils/http.js';
import { idParam, paging, zDate, zMoney } from '../utils/validate.js';
import { todayIST } from '../utils/dates.js';
import { ownerAudit } from './auth.js';
import { companyAnalytics, employeeAnalytics, parseRange, revenueBreakdowns, revenueSummary, usageAnalytics, userAnalytics } from './analytics.js';
import {
  assignSubscription, cancelSubscription, changePaymentStatus, convertSponsorship, createInvoice, extendSponsorship, extendSubscription, grantSponsorship,
  recordPayment, recordRefund, runBillingChecks, setCompanySuspended, setSponsorshipStatus, updateSponsorship,
} from './billing.js';
import { FEATURES, FEATURE_KEYS, getEntitlements, invalidateEntitlements, usage } from '../services/entitlements.js';
import { provisionCompany } from '../services/provisioning.js';
import { validatePassword } from '../modules/auth.js';
import { randomToken } from '../utils/crypto.js';
import { renderTablePdf } from '../services/pdf.js';
import { BACKUP_DIR, createBackup, listBackups } from '../services/backup.js';
import { D } from '../utils/money.js';
import { env } from '../config/env.js';

const r = Router();
const tx = withTransaction;

// ================= Overview =================
r.get('/overview', async (req, res) => {
  const range = parseRange(req.query);
  await tx((c) => runBillingChecks(c));
  const [companies, users, employees, revenue, breakdown] = await Promise.all([companyAnalytics(range), userAnalytics(), employeeAnalytics(range), revenueSummary(range), revenueBreakdowns(range)]);
  const plans = await query(`SELECT p.name, p.code, COUNT(cs.id) companies FROM subscription_plans p LEFT JOIN company_subscriptions cs ON cs.plan_id = p.id
    AND cs.status NOT IN ('cancelled','expired') GROUP BY p.id, p.name, p.code, p.sort_order ORDER BY p.sort_order`);
  const growth = await query(`SELECT DATE_FORMAT(created_at, '%Y-%m-01') month, COUNT(*) companies FROM companies WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH) GROUP BY month ORDER BY month`);
  const expiring = await query(`SELECT c.id, c.name, c.company_code, p.name plan, cs.status, cs.expiry_date FROM company_subscriptions cs JOIN companies c ON c.id = cs.company_id
    JOIN subscription_plans p ON p.id = cs.plan_id WHERE cs.status IN ('active','trial','past_due') AND cs.expiry_date IS NOT NULL AND cs.expiry_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY) ORDER BY cs.expiry_date LIMIT 10`);
  const recent = await query(`SELECT h.id, h.action, h.created_at, c.id company_id, c.name company, p.name plan, h.to_status FROM subscription_history h JOIN companies c ON c.id = h.company_id
    LEFT JOIN subscription_plans p ON p.id = h.to_plan_id ORDER BY h.id DESC LIMIT 10`);
  const newest = await query('SELECT id, name, company_code, created_at, registration_source FROM companies ORDER BY id DESC LIMIT 6');
  res.json({ range, companies, users, employees, revenue, breakdown, plans, growth, expiring, recent, newest });
});

r.get('/revenue', async (req, res) => {
  const range = parseRange(req.query);
  res.json({ summary: await revenueSummary(range), ...(await revenueBreakdowns(range)) });
});

r.get('/usage', async (req, res) => res.json(await usageAnalytics(parseRange(req.query))));

// ================= Companies =================
r.get('/companies', async (req, res) => {
  const { page, pageSize, offset } = paging(req.query, 25);
  const params: unknown[] = [todayIST()]; let w = 'WHERE 1=1';
  if (req.query.q) { w += ' AND (c.name LIKE ? OR c.company_code LIKE ? OR c.email LIKE ?)'; params.push(...Array(3).fill(`%${req.query.q}%`)); }
  if (req.query.status) { w += ' AND c.status = ?'; params.push(String(req.query.status)); }
  if (req.query.plan) { w += ' AND p.code = ?'; params.push(String(req.query.plan)); }
  if (req.query.sub_status === 'owner_sponsored') w += ' AND sp.id IS NOT NULL';
  else if (req.query.sub_status) { w += ' AND cs.status = ? AND sp.id IS NULL'; params.push(String(req.query.sub_status)); }
  const base = `FROM companies c LEFT JOIN company_subscriptions cs ON cs.company_id = c.id LEFT JOIN subscription_plans p ON p.id = cs.plan_id
    LEFT JOIN sponsored_companies sp ON sp.company_id = c.id AND sp.status = 'active' AND (sp.expiry_date IS NULL OR sp.expiry_date >= ?) ${w}`;
  const total = await queryOne<any>(`SELECT COUNT(*) n ${base}`, params);
  const rows = await query(`SELECT c.id, c.company_code, c.name, c.email, c.status, c.created_at, c.last_activity_at, p.name plan, p.code plan_code, cs.status sub_status,
      cs.agreed_price, cs.billing_cycle, cs.expiry_date, sp.id sponsorship_id, sp.expiry_date sponsor_expiry,
      (SELECT COUNT(*) FROM employees e WHERE e.company_id = c.id AND e.status IN ('active','onboarding','on_notice')) employees,
      (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id AND u.is_active = 1) users,
      (SELECT COALESCE(SUM(t.amount),0) FROM payment_transactions t WHERE t.company_id = c.id AND t.status = 'success') collected
    ${base} ORDER BY c.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]);
  res.json({ data: rows, total: Number(total?.n ?? 0), page, pageSize });
});

r.get('/companies/lookup', async (req, res) => {
  const q = String(req.query.q ?? '');
  res.json(await query(`SELECT c.id, c.name, c.company_code, c.status FROM companies c WHERE c.name LIKE ? OR c.company_code LIKE ? ORDER BY c.name LIMIT 20`, [`%${q}%`, `%${q}%`]));
});

r.get('/companies/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const c = await queryOne<any>('SELECT id, company_code, name, legal_name, email, phone, contact_name, address_line1, city, state, pincode, gstin, status, suspended_reason, created_at, last_activity_at, registration_source FROM companies WHERE id = ?', [id]);
  if (!c) throw notFound('Company');
  const admins = await query(`SELECT u.id, u.full_name, u.email, u.last_login_at, u.is_active FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
    WHERE u.company_id = ? AND r.code = 'super_admin'`, [id]);
  const sub = await queryOne(`SELECT cs.*, p.name plan_name, p.code plan_code FROM company_subscriptions cs JOIN subscription_plans p ON p.id = cs.plan_id WHERE cs.company_id = ?`, [id]);
  const sponsorships = await query('SELECT sp.*, p.name plan_name FROM sponsored_companies sp JOIN subscription_plans p ON p.id = sp.plan_id WHERE sp.company_id = ? ORDER BY sp.id DESC', [id]);
  const history = await query(`SELECT h.*, fp.name from_plan, tp.name to_plan, o.full_name owner_name FROM subscription_history h LEFT JOIN subscription_plans fp ON fp.id = h.from_plan_id
    LEFT JOIN subscription_plans tp ON tp.id = h.to_plan_id LEFT JOIN owner_accounts o ON o.id = h.owner_id WHERE h.company_id = ? ORDER BY h.id DESC LIMIT 100`, [id]);
  const invoices = await query('SELECT * FROM subscription_invoices WHERE company_id = ? ORDER BY id DESC', [id]);
  const payments = await query(`SELECT t.*, i.invoice_number, (SELECT COALESCE(SUM(amount),0) FROM payment_refunds r WHERE r.payment_id = t.id) refunded
    FROM payment_transactions t LEFT JOIN subscription_invoices i ON i.id = t.invoice_id WHERE t.company_id = ? ORDER BY t.payment_date DESC, t.id DESC`, [id]);
  const usage30 = await queryOne(`SELECT COALESCE(SUM(logins),0) logins, COALESCE(SUM(payroll_runs_completed),0) payroll_runs, COALESCE(SUM(payslips_generated),0) payslips,
    COALESCE(SUM(attendance_records),0) attendance, COALESCE(SUM(leave_requests),0) leave_requests, COALESCE(SUM(employees_added),0) employees_added
    FROM company_usage_analytics WHERE company_id = ? AND activity_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)`, [id]);
  const activeUsers30 = await queryOne<any>('SELECT COUNT(DISTINCT user_id) n FROM user_daily_activity WHERE company_id = ? AND activity_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)', [id]);
  const counts = await usage(id);
  const totals = await queryOne<any>(`SELECT (SELECT COUNT(*) FROM users WHERE company_id = ?) users, (SELECT COUNT(*) FROM employees WHERE company_id = ?) employees_all`, [id, id]);
  await ownerAudit(req, { action: 'view_company', entity: 'company', entityId: id, companyId: id });
  res.json({ ...c, admins, subscription: sub, sponsorships, history, invoices, payments, usage30, activeUsers30: Number(activeUsers30?.n ?? 0), counts, totals, entitlements: await getEntitlements(id) });
});

r.post('/companies', async (req, res) => {
  const b = z.object({ companyName: z.string().trim().min(2).max(200), adminName: z.string().trim().min(2).max(160), adminEmail: z.string().trim().toLowerCase().email(), phone: z.string().max(20).optional().nullable() }).parse(req.body);
  const temp = `Po${randomToken(5)}3`;
  await validatePassword(temp, null);
  const out = await tx(async (conn) => {
    const o = await provisionCompany(conn, { companyName: b.companyName, adminName: b.adminName, adminEmail: b.adminEmail, password: temp, phone: b.phone ?? null, source: 'owner', mustChangePassword: true });
    await ownerAudit(req, { action: 'create_company', entity: 'company', entityId: o.companyId, companyId: o.companyId, newValue: b }, conn);
    return o;
  });
  res.status(201).json({ ...out, tempPassword: temp });
});

r.post('/companies/:id/suspend', async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ reason: z.string().trim().min(5, 'Give a reason').max(255) }).parse(req.body);
  await tx(async (c) => { await setCompanySuspended(c, id, true, b.reason, req.owner!.id); await ownerAudit(req, { action: 'suspend_company', entity: 'company', entityId: id, companyId: id, newValue: b }, c); });
  res.json({ ok: true });
});
r.post('/companies/:id/reactivate', async (req, res) => {
  const id = idParam(req.params.id);
  await tx(async (c) => { await setCompanySuspended(c, id, false, null, req.owner!.id); await ownerAudit(req, { action: 'reactivate_company', entity: 'company', entityId: id, companyId: id }, c); });
  res.json({ ok: true });
});

// ================= Plans & discounts =================
r.get('/features', (_req, res) => res.json(FEATURES));

r.get('/plans', async (_req, res) => {
  const plans = await query<any>(`SELECT p.*, (SELECT COUNT(*) FROM company_subscriptions cs WHERE cs.plan_id = p.id AND cs.status NOT IN ('cancelled','expired')) companies
    FROM subscription_plans p ORDER BY p.sort_order, p.id`);
  const feats = await query<any>('SELECT plan_id, feature_key FROM plan_features');
  res.json(plans.map((p) => ({ ...p, features: feats.filter((f) => f.plan_id === p.id).map((f) => f.feature_key) })));
});

const planSchema = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{2,30}$/, 'Use lowercase letters, numbers, underscore'),
  name: z.string().trim().min(2).max(100), description: z.string().max(500).optional().nullable(),
  is_custom_pricing: z.boolean().default(false), monthly_price: zMoney.optional().nullable(), annual_price: zMoney.optional().nullable(),
  employee_limit: z.coerce.number().int().min(1).max(1000000).optional().nullable(), user_limit: z.coerce.number().int().min(1).max(100000).optional().nullable(),
  trial_days: z.coerce.number().int().min(0).max(365).default(0), is_active: z.boolean().default(true), is_public: z.boolean().default(true),
  sort_order: z.coerce.number().int().min(0).max(1000).default(100), features: z.array(z.string()).default([]),
});
async function savePlan(conn: any, b: z.infer<typeof planSchema>, id?: number) {
  const bad = b.features.filter((f) => !FEATURE_KEYS.includes(f));
  if (bad.length) throw badRequest(`Unknown feature(s): ${bad.join(', ')}`);
  if (!b.is_custom_pricing && (b.monthly_price === null || b.monthly_price === undefined)) throw badRequest('Enter a monthly price or mark the plan as custom pricing');
  const vals = [b.code, b.name, b.description ?? null, b.is_custom_pricing ? null : b.monthly_price, b.is_custom_pricing ? null : b.annual_price ?? null, +b.is_custom_pricing,
    b.employee_limit ?? null, b.user_limit ?? null, b.trial_days, +b.is_active, +b.is_public, b.sort_order];
  if (id) await execute('UPDATE subscription_plans SET code=?, name=?, description=?, monthly_price=?, annual_price=?, is_custom_pricing=?, employee_limit=?, user_limit=?, trial_days=?, is_active=?, is_public=?, sort_order=? WHERE id = ?', [...vals, id], conn);
  else id = (await execute('INSERT INTO subscription_plans (code, name, description, monthly_price, annual_price, is_custom_pricing, employee_limit, user_limit, trial_days, is_active, is_public, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', vals, conn)).insertId;
  await execute('DELETE FROM plan_features WHERE plan_id = ?', [id], conn);
  for (const f of new Set(b.features)) await execute('INSERT INTO plan_features (plan_id, feature_key) VALUES (?, ?)', [id, f], conn);
  invalidateEntitlements();
  return id;
}
r.post('/plans', async (req, res) => {
  const b = planSchema.parse(req.body);
  const id = await tx(async (c) => { const id = await savePlan(c, b); await ownerAudit(req, { action: 'create_plan', entity: 'plan', entityId: id, newValue: b }, c); return id; });
  res.status(201).json({ id });
});
r.put('/plans/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const b = planSchema.parse(req.body);
  const old = await queryOne('SELECT * FROM subscription_plans WHERE id = ?', [id]);
  if (!old) throw notFound('Plan');
  await tx(async (c) => { await savePlan(c, b, id); await ownerAudit(req, { action: 'update_plan', entity: 'plan', entityId: id, oldValue: old, newValue: b }, c); });
  // Existing subscriptions keep their locked agreed_price; only new assignments use the new price.
  res.json({ ok: true });
});

r.get('/discounts', async (_req, res) => res.json(await query('SELECT d.*, p.name plan_name FROM promotional_discounts d LEFT JOIN subscription_plans p ON p.id = d.plan_id ORDER BY d.id DESC')));
const discSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,40}$/, 'Use 3-40 letters, numbers, - or _'), description: z.string().max(255).optional().nullable(),
  discount_type: z.enum(['percent', 'fixed']), value: zMoney, plan_id: z.number().int().positive().optional().nullable(),
  valid_from: zDate.optional().nullable(), valid_to: zDate.optional().nullable(), max_redemptions: z.coerce.number().int().min(1).optional().nullable(), is_active: z.boolean().default(true),
});
r.post('/discounts', async (req, res) => {
  const b = discSchema.parse(req.body);
  if (b.discount_type === 'percent' && D(b.value).gt(100)) throw badRequest('Percentage cannot exceed 100');
  const ins = await execute('INSERT INTO promotional_discounts (code, description, discount_type, value, plan_id, valid_from, valid_to, max_redemptions, is_active) VALUES (?,?,?,?,?,?,?,?,?)',
    [b.code, b.description ?? null, b.discount_type, b.value, b.plan_id ?? null, b.valid_from ?? null, b.valid_to ?? null, b.max_redemptions ?? null, +b.is_active]);
  await ownerAudit(req, { action: 'create_discount', entity: 'discount', entityId: ins.insertId, newValue: b });
  res.status(201).json({ id: ins.insertId });
});
r.put('/discounts/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const b = discSchema.parse(req.body);
  await execute('UPDATE promotional_discounts SET code=?, description=?, discount_type=?, value=?, plan_id=?, valid_from=?, valid_to=?, max_redemptions=?, is_active=? WHERE id = ?',
    [b.code, b.description ?? null, b.discount_type, b.value, b.plan_id ?? null, b.valid_from ?? null, b.valid_to ?? null, b.max_redemptions ?? null, +b.is_active, id]);
  await ownerAudit(req, { action: 'update_discount', entity: 'discount', entityId: id, newValue: b });
  res.json({ ok: true });
});

// ================= Subscriptions =================
r.get('/subscriptions', async (req, res) => {
  const params: unknown[] = [todayIST()]; let w = 'WHERE 1=1';
  if (req.query.status === 'owner_sponsored') w += ' AND sp.id IS NOT NULL';
  else if (req.query.status) { w += ' AND cs.status = ?'; params.push(String(req.query.status)); }
  if (req.query.plan) { w += ' AND p.code = ?'; params.push(String(req.query.plan)); }
  if (req.query.q) { w += ' AND (c.name LIKE ? OR c.company_code LIKE ?)'; params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  res.json(await query(`SELECT cs.*, c.name company, c.company_code, c.status company_status, p.name plan_name, p.code plan_code, sp.id sponsorship_id,
      (SELECT COUNT(*) FROM employees e WHERE e.company_id = c.id AND e.status IN ('active','onboarding','on_notice')) employees,
      (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id AND u.is_active = 1) users,
      (SELECT COALESCE(SUM(i.net_amount - i.paid_amount),0) FROM subscription_invoices i WHERE i.company_id = c.id AND i.status IN ('pending','partially_paid')) balance_due,
      (SELECT MIN(i.due_date) FROM subscription_invoices i WHERE i.company_id = c.id AND i.status IN ('pending','partially_paid')) next_due
    FROM company_subscriptions cs JOIN companies c ON c.id = cs.company_id JOIN subscription_plans p ON p.id = cs.plan_id
    LEFT JOIN sponsored_companies sp ON sp.company_id = c.id AND sp.status = 'active' AND (sp.expiry_date IS NULL OR sp.expiry_date >= ?)
    ${w} ORDER BY c.name LIMIT 1000`, params));
});

const assignSchema = z.object({
  plan_id: z.number().int().positive(), billing_cycle: z.enum(['none', 'monthly', 'annual', 'custom']).default('monthly'), status: z.enum(['free', 'trial', 'active']),
  start_date: zDate, periods: z.coerce.number().int().min(1).max(60).default(1), expiry_date: zDate.optional().nullable(),
  price: zMoney.optional().nullable(), discount_code: z.string().trim().max(40).optional().nullable(), discount_amount: zMoney.optional().nullable(),
  employee_limit: z.coerce.number().int().min(1).optional().nullable(), user_limit: z.coerce.number().int().min(1).optional().nullable(),
  create_invoice: z.boolean().default(true), notes: z.string().max(500).optional().nullable(),
});
r.post('/companies/:id/subscription', async (req, res) => {
  const id = idParam(req.params.id);
  const b = assignSchema.parse(req.body);
  const out = await tx(async (c) => { const o = await assignSubscription(c, id, b as any, req.owner!.id); await ownerAudit(req, { action: `subscription_${o.action}`, entity: 'subscription', entityId: id, companyId: id, newValue: { ...b, result: o } }, c); return o; });
  res.json(out);
});
r.post('/companies/:id/subscription/extend', async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ periods: z.coerce.number().int().min(1).max(60).optional(), until: zDate.optional().nullable(), create_invoice: z.boolean().default(true) }).parse(req.body);
  const out = await tx(async (c) => { const o = await extendSubscription(c, id, b, req.owner!.id); await ownerAudit(req, { action: 'subscription_extended', entity: 'subscription', entityId: id, companyId: id, newValue: { ...b, result: o } }, c); return o; });
  res.json(out);
});
r.post('/companies/:id/subscription/cancel', async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ reason: z.string().trim().min(3).max(255) }).parse(req.body);
  await tx(async (c) => { await cancelSubscription(c, id, b.reason, req.owner!.id); await ownerAudit(req, { action: 'subscription_cancelled', entity: 'subscription', entityId: id, companyId: id, newValue: b }, c); });
  res.json({ ok: true });
});

// ================= Sponsored companies =================
r.get('/sponsorships', async (req, res) => {
  const params: unknown[] = []; let w = '';
  if (req.query.status) { w = 'WHERE sp.status = ?'; params.push(String(req.query.status)); }
  res.json(await query(`SELECT sp.*, c.name company, c.company_code, c.status company_status, p.name plan_name, o.full_name granted_by_name,
      (SELECT COUNT(*) FROM employees e WHERE e.company_id = c.id AND e.status IN ('active','onboarding','on_notice')) employees
    FROM sponsored_companies sp JOIN companies c ON c.id = sp.company_id JOIN subscription_plans p ON p.id = sp.plan_id LEFT JOIN owner_accounts o ON o.id = sp.granted_by
    ${w} ORDER BY FIELD(sp.status, 'active', 'suspended', 'expired', 'converted', 'revoked'), sp.id DESC`, params));
});
r.get('/sponsorships/:id/history', async (req, res) => {
  res.json(await query('SELECT h.*, o.full_name owner_name FROM sponsored_access_history h LEFT JOIN owner_accounts o ON o.id = h.owner_id WHERE h.sponsorship_id = ? ORDER BY h.id DESC', [idParam(req.params.id)]));
});
const durations = z.enum(['7d', '30d', '3m', '6m', '1y', 'lifetime', 'custom']);
r.post('/sponsorships', async (req, res) => {
  const b = z.object({
    company_id: z.number().int().positive(), plan_id: z.number().int().positive(), features: z.array(z.string()).optional().nullable(),
    employee_limit: z.coerce.number().int().min(1).optional().nullable(), user_limit: z.coerce.number().int().min(1).optional().nullable(),
    duration: durations, custom_expiry: zDate.optional().nullable(), monthly_value: zMoney.optional().nullable(), note: z.string().trim().max(500).optional().nullable(),
  }).parse(req.body);
  const out = await tx(async (c) => { const o = await grantSponsorship(c, b, req.owner!.id); await ownerAudit(req, { action: 'grant_free_access', entity: 'sponsorship', entityId: o.id, companyId: b.company_id, newValue: b }, c); return o; });
  res.status(201).json(out);
});
r.post('/sponsorships/:id/extend', async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ duration: durations, custom_expiry: zDate.optional().nullable() }).parse(req.body);
  const out = await tx(async (c) => { const o = await extendSponsorship(c, id, b.duration, b.custom_expiry, req.owner!.id); await ownerAudit(req, { action: 'extend_free_access', entity: 'sponsorship', entityId: id, newValue: { ...b, ...o } }, c); return o; });
  res.json(out);
});
r.put('/sponsorships/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ plan_id: z.number().int().positive().optional(), features: z.array(z.string()).optional(), employee_limit: z.coerce.number().int().min(1).optional().nullable(),
    user_limit: z.coerce.number().int().min(1).optional().nullable(), monthly_value: zMoney.optional(), note: z.string().max(500).optional().nullable() }).parse(req.body);
  await tx(async (c) => { await updateSponsorship(c, id, b, req.owner!.id); await ownerAudit(req, { action: 'change_free_access', entity: 'sponsorship', entityId: id, newValue: b }, c); });
  res.json({ ok: true });
});
for (const action of ['suspend', 'resume', 'revoke'] as const) {
  r.post(`/sponsorships/:id/${action}`, async (req, res) => {
    const id = idParam(req.params.id);
    const b = z.object({ reason: z.string().trim().max(255).optional().nullable() }).parse(req.body ?? {});
    if (action === 'revoke' && !b.reason) throw badRequest('Give a reason for revoking free access');
    await tx(async (c) => { await setSponsorshipStatus(c, id, action, b.reason ?? null, req.owner!.id); await ownerAudit(req, { action: `${action}_free_access`, entity: 'sponsorship', entityId: id, newValue: b }, c); });
    res.json({ ok: true });
  });
}
r.post('/sponsorships/:id/convert', async (req, res) => {
  const id = idParam(req.params.id);
  const b = assignSchema.parse({ ...req.body, status: 'active' });
  const out = await tx(async (c) => { const o = await convertSponsorship(c, id, b as any, req.owner!.id); await ownerAudit(req, { action: 'convert_to_paid', entity: 'sponsorship', entityId: id, newValue: { ...b, result: o } }, c); return o; });
  res.json(out);
});

// ================= Invoices, payments, refunds =================
r.get('/invoices', async (req, res) => {
  const params: unknown[] = [todayIST()]; let w = 'WHERE 1=1';
  if (req.query.status === 'overdue') { w += " AND i.status IN ('pending','partially_paid') AND i.due_date < ?"; params.push(todayIST()); }
  else if (req.query.status) { w += ' AND i.status = ?'; params.push(String(req.query.status)); }
  if (req.query.company_id) { w += ' AND i.company_id = ?'; params.push(Number(req.query.company_id)); }
  res.json(await query(`SELECT i.*, c.name company, c.company_code, p.name plan_name, (i.status IN ('pending','partially_paid') AND i.due_date < ?) is_overdue
    FROM subscription_invoices i JOIN companies c ON c.id = i.company_id LEFT JOIN subscription_plans p ON p.id = i.plan_id ${w} ORDER BY i.id DESC LIMIT 1000`, params));
});
r.post('/invoices', async (req, res) => {
  const b = z.object({ company_id: z.number().int().positive(), plan_id: z.number().int().positive().optional().nullable(), description: z.string().trim().min(3).max(255),
    amount: zMoney, discount_amount: zMoney.default('0'), due_date: zDate.optional(), period_start: zDate.optional().nullable(), period_end: zDate.optional().nullable(), notes: z.string().max(500).optional().nullable() }).parse(req.body);
  if (D(b.discount_amount).gt(b.amount)) throw badRequest('Discount cannot exceed the amount');
  const out = await tx(async (c) => {
    if (!(await queryOne('SELECT id FROM companies WHERE id = ?', [b.company_id], c))) throw notFound('Company');
    const o = await createInvoice(c, { companyId: b.company_id, planId: b.plan_id ?? null, description: b.description, amount: b.amount, discount: b.discount_amount, dueDate: b.due_date, periodStart: b.period_start, periodEnd: b.period_end, notes: b.notes });
    await ownerAudit(req, { action: 'create_invoice', entity: 'invoice', entityId: o.id, companyId: b.company_id, newValue: b }, c);
    return o;
  });
  res.status(201).json(out);
});
r.post('/invoices/:id/cancel', async (req, res) => {
  const id = idParam(req.params.id);
  const inv = await queryOne<any>('SELECT * FROM subscription_invoices WHERE id = ?', [id]);
  if (!inv) throw notFound('Invoice');
  if (D(inv.paid_amount).gt(0) || inv.status === 'cancelled') throw badRequest('Only unpaid invoices can be cancelled');
  await execute("UPDATE subscription_invoices SET status = 'cancelled' WHERE id = ?", [id]);
  await ownerAudit(req, { action: 'cancel_invoice', entity: 'invoice', entityId: id, companyId: inv.company_id, oldValue: inv });
  res.json({ ok: true });
});

r.get('/payments', async (req, res) => {
  const params: unknown[] = []; let w = 'WHERE 1=1';
  if (req.query.status) { w += ' AND t.status = ?'; params.push(String(req.query.status)); }
  if (req.query.method) { w += ' AND t.method = ?'; params.push(String(req.query.method)); }
  if (req.query.company_id) { w += ' AND t.company_id = ?'; params.push(Number(req.query.company_id)); }
  if (req.query.range) { const rg = parseRange(req.query); w += ' AND t.payment_date BETWEEN ? AND ?'; params.push(rg.from, rg.to); }
  res.json(await query(`SELECT t.*, c.name company, c.company_code, i.invoice_number, o.full_name recorded_by_name,
      (SELECT COALESCE(SUM(r.amount),0) FROM payment_refunds r WHERE r.payment_id = t.id) refunded
    FROM payment_transactions t JOIN companies c ON c.id = t.company_id LEFT JOIN subscription_invoices i ON i.id = t.invoice_id LEFT JOIN owner_accounts o ON o.id = t.recorded_by
    ${w} ORDER BY t.payment_date DESC, t.id DESC LIMIT 1000`, params));
});
r.post('/payments', async (req, res) => {
  const b = z.object({ company_id: z.number().int().positive(), invoice_id: z.number().int().positive().optional().nullable(), amount: zMoney, payment_date: zDate,
    method: z.enum(['bank_transfer', 'upi', 'cash', 'other', 'gateway']), reference: z.string().trim().max(100).optional().nullable(),
    status: z.enum(['success', 'pending', 'failed']).default('success'), notes: z.string().max(500).optional().nullable() }).parse(req.body);
  const out = await tx(async (c) => { const o = await recordPayment(c, b, req.owner!.id); await ownerAudit(req, { action: 'record_payment', entity: 'payment', entityId: o.id, companyId: b.company_id, newValue: b }, c); return o; });
  res.status(201).json(out);
});
r.post('/payments/:id/status', async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ status: z.enum(['success', 'failed']) }).parse(req.body);
  await tx(async (c) => { const old = await changePaymentStatus(c, id, b.status, req.owner!.id); await ownerAudit(req, { action: 'payment_status', entity: 'payment', entityId: id, companyId: old.company_id, oldValue: { status: old.status }, newValue: b }, c); });
  res.json({ ok: true });
});
r.get('/refunds', async (_req, res) => res.json(await query(`SELECT r.*, t.transaction_code, c.name company FROM payment_refunds r JOIN payment_transactions t ON t.id = r.payment_id JOIN companies c ON c.id = r.company_id ORDER BY r.id DESC LIMIT 500`)));
r.post('/payments/:id/refund', async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ amount: zMoney, refund_date: zDate, reason: z.string().trim().min(3).max(500), reference: z.string().max(100).optional().nullable() }).parse(req.body);
  const out = await tx(async (c) => { const o = await recordRefund(c, id, b, req.owner!.id); await ownerAudit(req, { action: 'record_refund', entity: 'payment', entityId: id, newValue: b }, c); return o; });
  res.status(201).json(out);
});

// ================= Financial reports (PDF / CSV / Excel) =================
type Col = { key: string; label: string; money?: boolean };
async function financialReport(key: string, q: Record<string, unknown>): Promise<{ title: string; columns: Col[]; rows: any[] }> {
  const range = parseRange(q);
  if (key === 'payments') return { title: `Payment register (${range.label})`, columns: [{ key: 'transaction_code', label: 'Transaction' }, { key: 'company', label: 'Company' }, { key: 'invoice_number', label: 'Invoice' },
    { key: 'amount', label: 'Amount', money: true }, { key: 'refunded', label: 'Refunded', money: true }, { key: 'payment_date', label: 'Date' }, { key: 'method', label: 'Method' }, { key: 'reference', label: 'Reference' }, { key: 'status', label: 'Status' }],
    rows: await query(`SELECT t.transaction_code, c.name company, i.invoice_number, t.amount, (SELECT COALESCE(SUM(r.amount),0) FROM payment_refunds r WHERE r.payment_id = t.id) refunded, t.payment_date, t.method, t.reference, t.status
      FROM payment_transactions t JOIN companies c ON c.id = t.company_id LEFT JOIN subscription_invoices i ON i.id = t.invoice_id WHERE t.payment_date BETWEEN ? AND ? ORDER BY t.payment_date`, [range.from, range.to]) };
  if (key === 'invoices') return { title: `Invoices (${range.label})`, columns: [{ key: 'invoice_number', label: 'Invoice' }, { key: 'company', label: 'Company' }, { key: 'issue_date', label: 'Issued' }, { key: 'due_date', label: 'Due' },
    { key: 'amount', label: 'Amount', money: true }, { key: 'discount_amount', label: 'Discount', money: true }, { key: 'net_amount', label: 'Net', money: true }, { key: 'paid_amount', label: 'Paid', money: true }, { key: 'status', label: 'Status' }],
    rows: await query('SELECT i.*, c.name company FROM subscription_invoices i JOIN companies c ON c.id = i.company_id WHERE i.issue_date BETWEEN ? AND ? ORDER BY i.issue_date', [range.from, range.to]) };
  if (key === 'revenue_by_company') return { title: `Revenue by company (${range.label})`, columns: [{ key: 'name', label: 'Company' }, { key: 'company_code', label: 'ID' }, { key: 'collected', label: 'Collected', money: true }, { key: 'refunds', label: 'Refunds', money: true }],
    rows: (await revenueBreakdowns(range)).byCompany };
  if (key === 'revenue_summary') {
    const s = await revenueSummary(range);
    const rows = [['Money collected', s.collected], ['Refunds', s.refunds], ['Net collected revenue', s.netCollected], ['Money pending (unpaid invoices)', s.pending], ['Overdue', s.overdue],
      ['Discounts given', s.discounts], ['Complimentary access value (not revenue)', s.complimentaryValue], ['MRR', s.mrr], ['ARR', s.arr]].map(([metric, value]) => ({ metric, value }));
    return { title: `Revenue summary (${range.label})`, columns: [{ key: 'metric', label: 'Metric' }, { key: 'value', label: 'Amount', money: true }], rows };
  }
  if (key === 'subscriptions') return { title: 'Subscriptions', columns: [{ key: 'company', label: 'Company' }, { key: 'plan', label: 'Plan' }, { key: 'status', label: 'Status' }, { key: 'billing_cycle', label: 'Cycle' },
    { key: 'agreed_price', label: 'Price', money: true }, { key: 'start_date', label: 'Start' }, { key: 'expiry_date', label: 'Expiry' }],
    rows: await query('SELECT c.name company, p.name plan, cs.status, cs.billing_cycle, cs.agreed_price, cs.start_date, cs.expiry_date FROM company_subscriptions cs JOIN companies c ON c.id = cs.company_id JOIN subscription_plans p ON p.id = cs.plan_id ORDER BY c.name') };
  if (key === 'sponsored') return { title: 'Sponsored companies', columns: [{ key: 'company', label: 'Company' }, { key: 'plan', label: 'Plan' }, { key: 'status', label: 'Status' }, { key: 'start_date', label: 'Start' },
    { key: 'expiry', label: 'Expiry' }, { key: 'monthly_value', label: 'Monthly value', money: true }, { key: 'note', label: 'Note' }],
    rows: await query("SELECT c.name company, p.name plan, sp.status, sp.start_date, COALESCE(sp.expiry_date, 'Lifetime') expiry, sp.monthly_value, sp.note FROM sponsored_companies sp JOIN companies c ON c.id = sp.company_id JOIN subscription_plans p ON p.id = sp.plan_id ORDER BY sp.id DESC") };
  throw badRequest('Unknown report');
}
r.get('/reports/:key', async (req, res) => {
  const rep = await financialReport(req.params.key, req.query as any);
  const format = String(req.query.format ?? 'json');
  if (format === 'json') return res.json(rep);
  await ownerAudit(req, { action: `export_${format}`, entity: 'report', entityId: req.params.key });
  const name = `payore-${req.params.key}-${todayIST()}`;
  if (format === 'csv') {
    const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; };
    res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
    return res.send('﻿' + [rep.columns.map((c) => esc(c.label)).join(','), ...rep.rows.map((r2) => rep.columns.map((c) => esc(r2[c.key])).join(','))].join('\r\n'));
  }
  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook(); wb.creator = 'PayOre Owner'; const ws = wb.addWorksheet('Report');
    ws.columns = rep.columns.map((c) => ({ header: c.label, key: c.key, width: Math.max(14, c.label.length + 4), style: c.money ? { numFmt: '#,##0.00' } : {} }));
    rep.rows.forEach((r2) => ws.addRow(Object.fromEntries(rep.columns.map((c) => [c.key, c.money ? Number(r2[c.key] ?? 0) : r2[c.key]]))));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }; ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF9CAF88' } };
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
    await wb.xlsx.write(res); return res.end();
  }
  if (format === 'pdf') {
    const buf = await renderTablePdf(rep.title, 'PayOre Owner Control Center', rep.columns, rep.rows, { name: 'PayOre', address: 'Owner Control Center', logoFile: null });
    res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${name}.pdf"`); return res.send(buf);
  }
  throw badRequest('Unknown format');
});

// ================= Notifications, audit, platform settings, backups =================
r.get('/notifications', async (_req, res) => {
  await tx((c) => runBillingChecks(c));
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
  if (req.query.company_id) { w += ' AND company_id = ?'; params.push(Number(req.query.company_id)); }
  const total = await queryOne<any>(`SELECT COUNT(*) n FROM owner_audit_logs ${w}`, params);
  res.json({ data: await query(`SELECT * FROM owner_audit_logs ${w} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]), total: Number(total?.n ?? 0), page, pageSize });
});

r.get('/platform-settings', async (_req, res) => {
  const rows = await query<any>('SELECT setting_key, setting_value FROM platform_settings');
  res.json(Object.fromEntries(rows.map((x) => [x.setting_key, JSON.parse(x.setting_value)])));
});
r.put('/platform-settings', async (req, res) => {
  const b = z.object({
    registration: z.object({ allowSelfRegistration: z.boolean(), defaultPlanCode: z.string().max(30), startTrial: z.boolean() }),
    billing: z.object({ invoicePrefix: z.string().trim().regex(/^[A-Z0-9-]{2,12}$/, 'Use 2-12 capital letters/numbers'), paymentTermsDays: z.coerce.number().int().min(0).max(120), gstNote: z.string().max(200).default('') }),
  }).parse(req.body);
  if (!(await queryOne('SELECT id FROM subscription_plans WHERE code = ? AND is_active = 1', [b.registration.defaultPlanCode]))) throw badRequest('Default plan must be an active plan code');
  for (const [k, v] of Object.entries(b)) await execute('INSERT INTO platform_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)', [k, JSON.stringify(v)]);
  await ownerAudit(req, { action: 'update_platform_settings', entity: 'settings', newValue: b });
  res.json({ ok: true });
});

r.get('/backups', (_req, res) => res.json(env.serverless ? [] : listBackups()));
r.post('/backups', async (req, res) => {
  if (env.serverless) throw badRequest('On Vercel, backups are made by your database provider (for example Aiven daily backups). Use npm run db:backup from your computer for an extra copy.');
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
