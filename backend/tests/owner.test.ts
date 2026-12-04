/**
 * Multi-company isolation, plan gating and the Owner Control Center (real MariaDB test database, recreated each run).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
const { env } = await import('../src/config/env.js');
if (env.db.database === (process.env.DB_NAME ?? 'payore')) throw new Error('Refusing to run tests against the main database');
const { complimentaryValue, monthlyEquivalent } = await import('../src/owner/analytics.js');
const { listPrice, termEnd, sponsorExpiry } = await import('../src/owner/billing.js');
const { D } = await import('../src/utils/money.js');
const { todayIST, addDays } = await import('../src/utils/dates.js');

let app: any; let pool: any;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
type S = { a: any; csrf: string };
async function agent(): Promise<S> { const a = request.agent(app); const { body } = await a.get('/api/auth/csrf'); return { a, csrf: body.csrfToken }; }
async function login(email: string, password: string, owner = false): Promise<S> {
  const s = await agent();
  const res = await s.a.post(owner ? '/api/owner/auth/login' : '/api/auth/login').set('X-CSRF-Token', s.csrf).send({ email, password });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { a: s.a, csrf: res.body.csrfToken };
}
const post = (s: S, url: string, body: unknown = {}) => s.a.post(url).set('X-CSRF-Token', s.csrf).send(body as object);
const put = (s: S, url: string, body: unknown = {}) => s.a.put(url).set('X-CSRF-Token', s.csrf).send(body as object);

beforeAll(async () => {
  const c = await mysql.createConnection({ host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password });
  await c.query(`DROP DATABASE IF EXISTS \`${env.db.database}\``);
  await c.query(`CREATE DATABASE \`${env.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await c.end();
  await (await import('../src/db/migrator.js')).runMigrations({ log: () => undefined });
  app = (await import('../src/app.js')).createApp();
  pool = (await import('../src/db/pool.js')).pool;
  await pool.query('INSERT INTO owner_accounts (email, password_hash, full_name) VALUES (?, ?, ?)', ['owner@payore.test', await bcrypt.hash('OwnerPass12345', 10), 'Test Owner']);
});
afterAll(async () => { await (app as any)?.sessionStore?.close?.(); await pool?.end(); });

let A: S; let B: S; let owner: S;
const ids: Record<string, number> = {};

describe('pure billing maths', () => {
  it('computes monthly equivalents for MRR', () => {
    expect(monthlyEquivalent('999', 'monthly').toFixed(2)).toBe('999.00');
    expect(monthlyEquivalent('9990', 'annual').toFixed(2)).toBe('832.50');
    expect(monthlyEquivalent('500', 'none').toFixed(2)).toBe('0.00');
  });
  it('values complimentary access by overlapping days only', () => {
    const v = complimentaryValue([{ monthly_value: '999', start: '2026-01-01', end: '2026-12-31' }], { from: '2026-06-01', to: '2026-06-30' });
    expect(v.toFixed(2)).toBe(D(999).times(30).times(12).dividedBy(365).toDecimalPlaces(2).toFixed(2));
    expect(complimentaryValue([{ monthly_value: '999', start: '2027-01-01', end: '2027-02-01' }], { from: '2026-06-01', to: '2026-06-30' }).toFixed(2)).toBe('0.00');
  });
  it('prices plans per cycle and computes terms', () => {
    expect(listPrice({ monthly_price: '999', annual_price: '9990', is_custom_pricing: 0 }, 'annual').toFixed(2)).toBe('9990.00');
    expect(listPrice({ monthly_price: '999', annual_price: null, is_custom_pricing: 0 }, 'annual').toFixed(2)).toBe('11988.00');
    expect(() => listPrice({ monthly_price: null, is_custom_pricing: 1 }, 'monthly')).toThrow(/custom pricing/);
    expect(termEnd('2026-04-01', 'monthly', 1)).toBe('2026-04-30');
    expect(termEnd('2026-04-01', 'annual', 1)).toBe('2027-03-31');
    expect(sponsorExpiry('2026-01-01', 'lifetime')).toBeNull();
    expect(sponsorExpiry('2026-01-01', '30d')).toBe('2026-01-30');
  });
});

describe('multi-company isolation', () => {
  it('registers two independent companies', async () => {
    for (const [name, email] of [['Alpha Ltd', 'admin@alpha.test'], ['Beta Ltd', 'admin@beta.test']]) {
      const s = await agent();
      expect((await post(s, '/api/auth/register', { companyName: name, fullName: `${name} Admin`, email, password: 'Secret12345' })).status).toBe(201);
    }
    A = await login('admin@alpha.test', 'Secret12345');
    B = await login('admin@beta.test', 'Secret12345');
    const me = await A.a.get('/api/auth/me');
    expect(me.body.plan.code).toBe('free');
    expect(me.body.companyName).toBe('Alpha Ltd');
  });
  it('gives each company its own defaults with identical codes allowed', async () => {
    const ea = await post(A, '/api/employees', { first_name: 'Ann', email: 'ann@alpha.test', date_of_joining: '2026-01-05' });
    const eb = await post(B, '/api/employees', { first_name: 'Ben', email: 'ben@beta.test', date_of_joining: '2026-01-05' });
    expect(ea.status, JSON.stringify(ea.body)).toBe(201);
    expect(eb.body.employee_code).toBe('EMP0001'); // same code is fine in another company
    ids.annA = ea.body.id; ids.benB = eb.body.id;
    const leaveA = (await A.a.get('/api/leave/types')).body; const leaveB = (await B.a.get('/api/leave/types')).body;
    expect(leaveA.length).toBe(5); expect(leaveB.length).toBe(5);
    expect(leaveA.map((l: any) => l.id)).not.toEqual(leaveB.map((l: any) => l.id));
  });
  it('never exposes another company\'s records', async () => {
    expect((await A.a.get(`/api/employees/${ids.benB}`)).status).toBe(404);
    expect((await put(A, `/api/employees/${ids.benB}`, { first_name: 'Hacked', email: 'x@x.test', date_of_joining: '2026-01-01' })).status).toBe(404);
    expect((await A.a.get(`/api/employees/${ids.benB}/documents`)).status).toBe(404);
    expect((await post(A, `/api/employees/${ids.benB}/deactivate`)).status).toBe(404);
    const listA = (await A.a.get('/api/employees')).body;
    expect(listA.data.map((e: any) => e.id)).toEqual([ids.annA]);
    const deptB = (await post(B, '/api/org/departments', { name: 'Secret Dept' })).body.id;
    expect((await A.a.get('/api/org/departments')).body.some((d: any) => d.id === deptB)).toBe(false);
    expect((await put(A, `/api/org/departments/${deptB}`, { name: 'Pwned' })).status).toBe(404);
    // cannot attach another company's department to own employee
    const bad = await put(A, `/api/employees/${ids.annA}`, { first_name: 'Ann', email: 'ann@alpha.test', date_of_joining: '2026-01-05', department_id: deptB });
    expect(bad.status).toBe(400);
    // salary structures and assignments are separate
    const stB = (await B.a.get('/api/salary/structures')).body[0].id;
    const cross = await post(A, '/api/salary/assignments', { employee_id: ids.annA, structure_id: stB, annual_ctc: '300000', effective_from: '2026-01-05' });
    expect(cross.status).toBe(400);
    const crossEmp = await post(A, '/api/salary/assignments', { employee_id: ids.benB, structure_id: (await A.a.get('/api/salary/structures')).body[0].id, annual_ctc: '300000', effective_from: '2026-01-05' });
    expect(crossEmp.status).toBe(404);
    // dashboards only count own data
    expect((await A.a.get('/api/dashboard')).body.company.employees.total).toBe(1);
    // audit logs are per company
    const [rows] = await pool.query("SELECT DISTINCT company_id FROM audit_logs WHERE module = 'employees' AND action = 'create'");
    expect(rows.length).toBe(2);
  });
  it('isolates payroll runs between companies', async () => {
    for (const [s, emp] of [[A, ids.annA], [B, ids.benB]] as const) {
      const st = (await s.a.get('/api/salary/structures')).body[0].id;
      expect((await post(s, '/api/salary/assignments', { employee_id: emp, structure_id: st, annual_ctc: '300000', effective_from: '2026-01-05' })).status).toBe(201);
    }
    const runA = await post(A, '/api/payroll/runs', { period_month: '2026-11' });
    const runB = await post(B, '/api/payroll/runs', { period_month: '2026-11' }); // same month in another company is allowed
    expect(runA.status).toBe(201); expect(runB.status).toBe(201);
    expect(runA.body.count).toBe(1);
    expect((await A.a.get(`/api/payroll/runs/${runB.body.id}`)).status).toBe(404);
    expect((await post(A, `/api/payroll/runs/${runB.body.id}/calculate`)).status).toBe(404);
    expect((await A.a.get('/api/payroll/runs')).body.length).toBe(1);
    ids.runB = runB.body.id;
  });
});

describe('plan limits and features', () => {
  it('blocks features outside the plan (Free plan has no reimbursements)', async () => {
    const r = await A.a.get('/api/reimbursements?scope=all');
    expect(r.status).toBe(402);
    expect((await A.a.get('/api/reports/employee_directory?format=csv')).status).toBe(402);
  });
  it('enforces the employee limit', async () => {
    for (let i = 2; i <= 5; i++) expect((await post(A, '/api/employees', { first_name: `E${i}`, email: `e${i}@alpha.test`, date_of_joining: '2026-02-01' })).status).toBe(201);
    const sixth = await post(A, '/api/employees', { first_name: 'Six', email: 'six@alpha.test', date_of_joining: '2026-02-01' });
    expect(sixth.status).toBe(402);
    expect(sixth.body.error).toMatch(/5 active employees/);
  });
  it('enforces the admin user limit', async () => {
    const r = await post(A, '/api/users', { email: 'hr@alpha.test', full_name: 'HR Person', roles: ['hr_admin'] });
    expect(r.status).toBe(402);
    const emp = await post(A, '/api/users', { email: 'staff@alpha.test', full_name: 'Staff Login', roles: ['employee'] });
    expect(emp.status).toBe(201); // employee self-service logins are not limited
  });
});

describe('Owner Control Center authorization', () => {
  it('rejects customers and anonymous visitors', async () => {
    expect((await request(app).get('/api/owner/overview')).status).toBe(401);
    expect((await A.a.get('/api/owner/overview')).status).toBe(401);
    expect((await post(A, '/api/owner/sponsorships', { company_id: 1, plan_id: 1, duration: '30d' })).status).toBe(401);
    // a customer password cannot open the owner login
    const s = await agent();
    expect((await post(s, '/api/owner/auth/login', { email: 'admin@alpha.test', password: 'Secret12345' })).status).toBe(401);
  });
  it('signs the owner in separately and keeps owner sessions out of customer APIs', async () => {
    owner = await login('owner@payore.test', 'OwnerPass12345', true);
    expect((await owner.a.get('/api/owner/auth/me')).body.owner.email).toBe('owner@payore.test');
    expect((await owner.a.get('/api/employees')).status).toBe(401);
  });
  it('shows real analytics', async () => {
    const o = (await owner.a.get('/api/owner/overview?range=all')).body;
    expect(o.companies.total).toBe(2);
    expect(o.companies.freePlan).toBe(2);
    expect(o.employees.active).toBe(6);
    expect(o.revenue.netCollected).toBe('0.00');
    const n = (await owner.a.get('/api/owner/notifications')).body;
    expect(n.items.some((x: any) => x.type === 'company_registered')).toBe(true);
  });
});

describe('sponsored free access', () => {
  it('grants free access without creating payments', async () => {
    const companies = (await owner.a.get('/api/owner/companies?q=Alpha')).body.data;
    ids.alpha = companies[0].id;
    const growth = (await owner.a.get('/api/owner/plans')).body.find((p: any) => p.code === 'growth');
    const g = await post(owner, '/api/owner/sponsorships', { company_id: ids.alpha, plan_id: growth.id, duration: '3m', employee_limit: 20, note: 'Friend\'s startup' });
    expect(g.status, JSON.stringify(g.body)).toBe(201);
    ids.sp = g.body.id;
    const again = await post(owner, '/api/owner/sponsorships', { company_id: ids.alpha, plan_id: growth.id, duration: '30d' });
    expect(again.status).toBe(409);
    const me = (await A.a.get('/api/auth/me')).body;
    expect(me.plan.status).toBe('owner_sponsored');
    expect(me.plan.features).toContain('reimbursements');
    expect((await A.a.get('/api/reimbursements?scope=all')).status).toBe(200);
    expect((await post(A, '/api/employees', { first_name: 'Six', email: 'six@alpha.test', date_of_joining: '2026-02-01' })).status).toBe(201);
    const [pays] = await pool.query('SELECT COUNT(*) n FROM payment_transactions');
    expect(pays[0].n).toBe(0);
    const o = (await owner.a.get('/api/owner/overview?range=all')).body;
    expect(o.companies.sponsored).toBe(1);
    expect(o.revenue.netCollected).toBe('0.00');
    expect(Number(o.revenue.complimentaryMonthlyValue)).toBe(999);
  });
  it('suspends, resumes, extends and changes sponsored access with history', async () => {
    expect((await post(owner, `/api/owner/sponsorships/${ids.sp}/suspend`, { reason: 'test' })).status).toBe(200);
    expect((await A.a.get('/api/auth/me')).body.plan.status).toBe('free');
    expect((await post(owner, `/api/owner/sponsorships/${ids.sp}/resume`)).status).toBe(200);
    const ext = await post(owner, `/api/owner/sponsorships/${ids.sp}/extend`, { duration: '1y' });
    expect(ext.status).toBe(200);
    expect(ext.body.expiry > addDays(todayIST(), 300)).toBe(true);
    expect((await put(owner, `/api/owner/sponsorships/${ids.sp}`, { features: ['contractors'], employee_limit: 50 })).status).toBe(200);
    expect((await A.a.get('/api/contractors')).status).toBe(200);
    expect((await A.a.get('/api/reimbursements?scope=all')).status).toBe(402); // feature removed
    const h = (await owner.a.get(`/api/owner/sponsorships/${ids.sp}/history`)).body.map((x: any) => x.action);
    expect(h).toEqual(expect.arrayContaining(['granted', 'suspended', 'resumed', 'extended', 'changed']));
    expect((await post(owner, `/api/owner/sponsorships/${ids.sp}/revoke`, {})).status).toBe(400); // reason required
    expect((await post(owner, `/api/owner/sponsorships/${ids.sp}/revoke`, { reason: 'Ended' })).status).toBe(200);
    expect((await A.a.get('/api/auth/me')).body.plan.code).toBe('free');
  });
});

describe('subscriptions, invoices, payments and revenue', () => {
  it('assigns a paid plan with a locked price and pending invoice (not revenue)', async () => {
    const companies = (await owner.a.get('/api/owner/companies?q=Beta')).body.data;
    ids.beta = companies[0].id;
    const growth = (await owner.a.get('/api/owner/plans')).body.find((p: any) => p.code === 'growth');
    ids.growth = growth.id;
    await post(owner, '/api/owner/discounts', { code: 'LAUNCH10', discount_type: 'percent', value: '10', is_active: true });
    const a = await post(owner, `/api/owner/companies/${ids.beta}/subscription`, { plan_id: growth.id, billing_cycle: 'monthly', status: 'active', start_date: todayIST(), periods: 1, discount_code: 'LAUNCH10' });
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.agreedPrice).toBe('899.10');
    expect(a.body.invoice.net).toBe('899.10');
    ids.inv = a.body.invoice.id;
    const s = (await owner.a.get('/api/owner/revenue?range=all')).body.summary;
    expect(s.collected).toBe('0.00');
    expect(s.pending).toBe('899.10');
    expect(s.mrr).toBe('899.10');
    expect(s.discounts).toBe('99.90');
    // changing the plan price later does not change the agreed price
    await put(owner, `/api/owner/plans/${growth.id}`, { ...growth, monthly_price: '1299', annual_price: '12990', description: growth.description, features: growth.features, is_custom_pricing: false, is_active: true, is_public: true });
    const subs = (await owner.a.get('/api/owner/subscriptions')).body;
    expect(subs.find((x: any) => x.company_id === ids.beta).agreed_price).toBe('899.10');
    expect((await B.a.get('/api/auth/me')).body.plan.code).toBe('growth');
  });
  it('records payments, partial payments and refunds correctly', async () => {
    expect((await post(owner, '/api/owner/payments', { company_id: ids.beta, invoice_id: ids.inv, amount: '1000', payment_date: todayIST(), method: 'upi' })).status).toBe(400); // more than due
    const p1 = await post(owner, '/api/owner/payments', { company_id: ids.beta, invoice_id: ids.inv, amount: '400', payment_date: todayIST(), method: 'upi', reference: 'UPI123' });
    expect(p1.status).toBe(201);
    let inv = (await owner.a.get(`/api/owner/invoices?company_id=${ids.beta}`)).body[0];
    expect(inv.status).toBe('partially_paid');
    const p2 = await post(owner, '/api/owner/payments', { company_id: ids.beta, invoice_id: ids.inv, amount: '499.10', payment_date: todayIST(), method: 'bank_transfer', reference: 'UTR9' });
    inv = (await owner.a.get(`/api/owner/invoices?company_id=${ids.beta}`)).body[0];
    expect(inv.status).toBe('paid');
    const failed = await post(owner, '/api/owner/payments', { company_id: ids.beta, amount: '5000', payment_date: todayIST(), method: 'cash', status: 'failed' });
    expect(failed.status).toBe(201);
    const ref = await post(owner, `/api/owner/payments/${p2.body.id}/refund`, { amount: '100', refund_date: todayIST(), reason: 'Goodwill' });
    expect(ref.status).toBe(201);
    expect((await post(owner, `/api/owner/payments/${p2.body.id}/refund`, { amount: '1000', refund_date: todayIST(), reason: 'Too much' })).status).toBe(400);
    const s = (await owner.a.get('/api/owner/revenue?range=all')).body.summary;
    expect(s.collected).toBe('899.10');     // failed payment excluded
    expect(s.refunds).toBe('100.00');
    expect(s.netCollected).toBe('799.10');
    expect(s.pending).toBe('0.00');
    for (const f of ['csv', 'xlsx', 'pdf']) expect((await owner.a.get(`/api/owner/reports/payments?range=all&format=${f}`)).status).toBe(200);
  });
  it('suspends a company (blocking its users) and reactivates it', async () => {
    expect((await post(owner, `/api/owner/companies/${ids.beta}/suspend`, { reason: 'Payment dispute' })).status).toBe(200);
    expect((await B.a.get('/api/employees')).status).toBe(401);
    const s = await agent();
    expect((await post(s, '/api/auth/login', { email: 'admin@beta.test', password: 'Secret12345' })).status).toBe(403);
    expect((await post(owner, `/api/owner/companies/${ids.beta}/reactivate`)).status).toBe(200);
    B = await login('admin@beta.test', 'Secret12345');
    expect((await B.a.get('/api/auth/me')).body.plan.status).toBe('active');
  });
  it('extends and cancels subscriptions with full history', async () => {
    const e = await post(owner, `/api/owner/companies/${ids.beta}/subscription/extend`, { periods: 2, create_invoice: true });
    expect(e.status, JSON.stringify(e.body)).toBe(200);
    expect(e.body.invoice).toBeTruthy();
    expect((await post(owner, `/api/owner/companies/${ids.beta}/subscription/cancel`, { reason: 'Customer request' })).status).toBe(200);
    const profile = (await owner.a.get(`/api/owner/companies/${ids.beta}`)).body;
    expect(profile.history.map((h: any) => h.action)).toEqual(expect.arrayContaining(['registered', 'upgraded', 'suspended', 'reactivated', 'renewed', 'cancelled']));
    expect(profile.payments.length).toBe(3);
    expect(profile).not.toHaveProperty('employees_list');
    // cancelled plan falls back to Free features but payroll data stays reachable
    const me = (await B.a.get('/api/auth/me')).body;
    expect(me.plan.fallback).toBe(true);
    expect((await B.a.get(`/api/payroll/runs/${ids.runB}`)).status).toBe(200);
  });
  it('keeps the owner audit log append-only', async () => {
    const [rows] = await pool.query('SELECT COUNT(*) n FROM owner_audit_logs');
    expect(rows[0].n).toBeGreaterThan(15);
    await expect(pool.query('DELETE FROM owner_audit_logs')).rejects.toThrow(/append-only/);
  });
});

describe('private owner login', () => {
  const U = 'OwnerUser2008';
  it('signs in by username and forces a password change before any owner API works', async () => {
    await pool.query('INSERT INTO owner_accounts (username, password_hash, must_change_password, full_name) VALUES (?, ?, 1, ?)', [U, await bcrypt.hash('InitialPass2008', 10), 'Second Owner']);
    const s = await agent();
    const bad = await s.a.post('/api/owner/auth/login').set('X-CSRF-Token', s.csrf).send({ username: U, password: 'wrong-pass' });
    expect(bad.status).toBe(401);
    expect(JSON.stringify(bad.body)).not.toMatch(/hash|InitialPass/);
    const res = await s.a.post('/api/owner/auth/login').set('X-CSRF-Token', s.csrf).send({ username: U, password: 'InitialPass2008' });
    expect(res.status).toBe(200);
    expect(res.body.owner.mustChangePassword).toBe(true);
    expect(JSON.stringify(res.body)).not.toMatch(/password_hash|InitialPass/);
    const o: S = { a: s.a, csrf: res.body.csrfToken };
    expect((await o.a.get('/api/owner/overview')).status).toBe(403);
    expect((await post(o, '/api/owner/sponsorships', { company_id: 1, plan_id: 1, duration: '30d' })).status).toBe(403);
    expect((await o.a.get('/api/owner/auth/me')).body.owner.mustChangePassword).toBe(true);
    expect((await post(o, '/api/owner/auth/change-password', { currentPassword: 'InitialPass2008', newPassword: 'InitialPass2008' })).status).toBe(400);
    expect((await post(o, '/api/owner/auth/change-password', { currentPassword: 'InitialPass2008', newPassword: 'alllowercase123' })).status).toBe(400);
    expect((await post(o, '/api/owner/auth/change-password', { currentPassword: 'InitialPass2008', newPassword: `${U}-X!a1` })).status).toBe(400);
    const ok = await post(o, '/api/owner/auth/change-password', { currentPassword: 'InitialPass2008', newPassword: 'N3w-Secure#Pass' });
    expect(ok.status).toBe(200);
    const o2: S = { a: o.a, csrf: ok.body.csrfToken };
    expect((await o2.a.get('/api/owner/overview?range=all')).status).toBe(200);
    const [[row]] = await pool.query('SELECT password_hash, must_change_password FROM owner_accounts WHERE username = ?', [U]);
    expect(row.must_change_password).toBe(0);
    expect(row.password_hash.startsWith('$2')).toBe(true);
    const old = await agent();
    expect((await old.a.post('/api/owner/auth/login').set('X-CSRF-Token', old.csrf).send({ username: U, password: 'InitialPass2008' })).status).toBe(401);
    expect((await post(o2, '/api/owner/auth/logout')).status).toBe(200);
    expect((await o2.a.get('/api/owner/overview')).status).toBe(401);
  });
  it('locks the owner account after repeated wrong passwords', async () => {
    const s = await agent();
    for (let i = 0; i < 5; i++) await s.a.post('/api/owner/auth/login').set('X-CSRF-Token', s.csrf).send({ username: U, password: 'nope' });
    const locked = await s.a.post('/api/owner/auth/login').set('X-CSRF-Token', s.csrf).send({ username: U, password: 'N3w-Secure#Pass' });
    expect(locked.status).toBe(423);
  });
  it('gives customer sessions no access to owner account functions', async () => {
    const c = await login('admin@alpha.test', 'Secret12345');
    expect((await c.a.get('/api/owner/auth/me')).status).toBe(401);
    expect((await post(c, '/api/owner/auth/change-password', { currentPassword: 'x', newPassword: 'Y' })).status).toBe(401);
  });
});
