/**
 * End-to-end API tests against a real, disposable MariaDB database (DB_NAME_TEST, default payore_test).
 * The test database is dropped and recreated on every run. Never point DB_NAME_TEST at real data.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

process.env.NODE_ENV = 'test';
const { env } = await import('../src/config/env.js');
if (env.db.database === (process.env.DB_NAME ?? 'payore')) throw new Error('Refusing to run tests against the main database');

let app: any;
let pool: any;

// A 1x1 PNG used as a receipt upload
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

async function agent() {
  const a = request.agent(app);
  const { body } = await a.get('/api/auth/csrf');
  return { a, csrf: body.csrfToken as string };
}
async function login(email: string, password: string) {
  const s = await agent();
  const res = await s.a.post('/api/auth/login').set('X-CSRF-Token', s.csrf).send({ email, password });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { a: s.a, csrf: res.body.csrfToken as string };
}
type S = Awaited<ReturnType<typeof login>>;
const post = (s: S, url: string, body: unknown = {}) => s.a.post(url).set('X-CSRF-Token', s.csrf).send(body as object);
const put = (s: S, url: string, body: unknown = {}) => s.a.put(url).set('X-CSRF-Token', s.csrf).send(body as object);

beforeAll(async () => {
  const c = await mysql.createConnection({ host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined });
  await c.query(`DROP DATABASE IF EXISTS \`${env.db.database}\``);
  await c.query(`CREATE DATABASE \`${env.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await c.end();
  const { runMigrations } = await import('../src/db/migrator.js');
  await runMigrations({ log: () => undefined });
  app = (await import('../src/app.js')).createApp();
  pool = (await import('../src/db/pool.js')).pool;
});

afterAll(async () => {
  await (app as any)?.sessionStore?.close?.();
  await pool?.end();
});

const TRIGGERS = process.env.DB_NO_TRIGGERS !== 'true'; // false when testing hosts without trigger support (TiDB)
let admin: S; let emp: S; let other: S;
const ids: Record<string, number> = {};
let empPassword = '';

describe('single-company setup & authentication', () => {
  it('has no public registration; the owner sets up the one company once', async () => {
    const s = await agent();
    expect((await s.a.get('/api/auth/status')).body.setupRequired).toBe(true);
    expect([401, 404]).toContain((await post(s as any, '/api/auth/register', { companyName: 'X', fullName: 'Y Z', email: 'x@test.local', password: 'Admin12345' })).status);
    const bcrypt = (await import('bcryptjs')).default;
    await pool.query('INSERT INTO owner_accounts (email, password_hash, full_name) VALUES (?, ?, ?)', ['owner@api.test', await bcrypt.hash('OwnerPass12345', 10), 'Owner']);
    const os = await agent();
    const ol = await os.a.post('/api/owner/auth/login').set('X-CSRF-Token', os.csrf).send({ email: 'owner@api.test', password: 'OwnerPass12345' });
    expect(ol.status).toBe(200);
    const owner = { a: os.a, csrf: ol.body.csrfToken as string };
    const made = await post(owner, '/api/owner/company', { companyName: 'Test Pvt Ltd', adminName: 'Admin User', adminEmail: 'admin@test.local' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await post(owner, '/api/owner/company', { companyName: 'Second Co', adminName: 'Other Admin', adminEmail: 'other@test.local' })).status).toBe(409);
    expect((await s.a.get('/api/auth/status')).body.setupRequired).toBe(false);
    const first = await login('admin@test.local', made.body.tempPassword);
    expect((await post(first, '/api/auth/change-password', { currentPassword: made.body.tempPassword, newPassword: 'short' })).status).toBe(400);
    expect((await post(first, '/api/auth/change-password', { currentPassword: made.body.tempPassword, newPassword: 'Admin12345' })).status).toBe(200);
  });
  it('rejects wrong passwords and requests without CSRF token', async () => {
    const s = await agent();
    expect((await post(s as any, '/api/auth/login', { email: 'admin@test.local', password: 'wrong' })).status).toBe(401);
    expect((await s.a.post('/api/auth/login').send({ email: 'admin@test.local', password: 'Admin12345' })).status).toBe(403);
    admin = await login('admin@test.local', 'Admin12345');
    const me = await admin.a.get('/api/auth/me');
    expect(me.body.user.roles).toContain('super_admin');
  });
  it('blocks unauthenticated access', async () => {
    expect((await request(app).get('/api/employees')).status).toBe(401);
  });
});

describe('employees', () => {
  it('creates departments and employees with validation', async () => {
    ids.dept = (await post(admin, '/api/org/departments', { name: 'Engineering', code: 'ENG' })).body.id;
    const bad = await post(admin, '/api/employees', { first_name: 'Bad', email: 'bad@test.local', date_of_joining: '2026-01-01', pan: 'NOTAPAN' });
    expect(bad.status).toBe(400);
    expect(bad.body.fields.pan).toBeTruthy();
    const a = await post(admin, '/api/employees', { first_name: 'Asha', last_name: 'Rao', email: 'asha@test.local', date_of_joining: '2026-01-01', date_of_birth: '1995-05-10',
      department_id: ids.dept, pan: 'ABCDE1234F', aadhaar: '123412341234', create_login: true });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(a.body.employee_code).toBe('EMP0001');
    ids.asha = a.body.id; empPassword = a.body.tempPassword;
    const b = await post(admin, '/api/employees', { first_name: 'Ravi', last_name: 'Kumar', email: 'ravi@test.local', date_of_joining: '2026-11-16', department_id: ids.dept, create_login: true });
    ids.ravi = b.body.id;
    const dup = await post(admin, '/api/employees', { first_name: 'Dup', email: 'asha@test.local', date_of_joining: '2026-01-01' });
    expect(dup.status).toBe(409);
    other = await login('ravi@test.local', b.body.tempPassword);
  });
  it('masks sensitive data and encrypts it at rest', async () => {
    const res = await admin.a.get(`/api/employees/${ids.asha}`);
    expect(res.body.pan_masked).toBe('XXXX234F');
    expect(res.body.pan_enc).toBeUndefined();
    const [rows] = await pool.query('SELECT pan_enc FROM employees WHERE id = ?', [ids.asha]);
    expect(rows[0].pan_enc).not.toContain('ABCDE1234F');
    const sens = await admin.a.get(`/api/employees/${ids.asha}/sensitive`);
    expect(sens.body.pan).toBe('ABCDE1234F');
  });
  it('updates employees and records an audit trail', async () => {
    const cur = (await admin.a.get(`/api/employees/${ids.asha}`)).body;
    const res = await put(admin, `/api/employees/${ids.asha}`, { ...cur, phone: '9876543210', pan: null, aadhaar: null, department_id: ids.dept, manager_id: null, designation_id: null, work_schedule_id: cur.work_schedule_id,
      pf_applicable: true, esi_applicable: true, pt_applicable: true });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const [audit] = await pool.query("SELECT * FROM audit_logs WHERE module = 'employees' AND action = 'update' AND record_id = ?", [String(ids.asha)]);
    expect(audit.length).toBe(1);
    expect(JSON.parse(audit[0].new_value).phone).toBe('9876543210');
    await put(admin, `/api/employees/${ids.asha}/bank`, { account_holder: 'Asha Rao', bank_name: 'Test Bank', account_number: '123456789012', ifsc: 'HDFC0001234' });
    await post(admin, `/api/employees/${ids.asha}/activate`);
    await post(admin, `/api/employees/${ids.ravi}/activate`);
  });
  it('enforces role-based access on the backend', async () => {
    emp = await login('asha@test.local', empPassword);
    expect((await emp.a.get('/api/employees')).status).toBe(403);
    expect((await emp.a.get(`/api/employees/${ids.asha}`)).status).toBe(200);
    expect((await emp.a.get(`/api/employees/${ids.ravi}`)).status).toBe(403);
    expect((await post(emp, '/api/payroll/runs', { period_month: '2026-11' })).status).toBe(403);
    expect((await emp.a.get('/api/audit')).status).toBe(403);
    expect((await emp.a.get(`/api/employees/${ids.asha}/sensitive`)).status).toBe(403);
  });
});

describe('salary, leave and payroll', () => {
  it('assigns salary', async () => {
    const st = (await admin.a.get('/api/salary/structures')).body[0];
    ids.structure = st.id;
    for (const [id, ctc] of [[ids.asha, '600000'], [ids.ravi, '600000']] as const) {
      const r = await post(admin, '/api/salary/assignments', { employee_id: id, structure_id: st.id, annual_ctc: ctc, effective_from: '2026-01-01' });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.requiresApproval).toBe(false);
    }
  });
  it('approves an unpaid leave through the approval workflow', async () => {
    const types = (await emp.a.get('/api/leave/types')).body;
    const lop = types.find((t: any) => t.code === 'LOP');
    const res = await post(emp, '/api/leave/requests', { leave_type_id: lop.id, from_date: '2026-11-02', to_date: '2026-11-03', reason: 'Personal work' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.days).toBe(2);
    const overlap = await post(emp, '/api/leave/requests', { leave_type_id: lop.id, from_date: '2026-11-03', to_date: '2026-11-03', reason: 'Again' });
    expect(overlap.status).toBe(409);
    // employee cannot approve own request
    const mine = (await emp.a.get('/api/approvals')).body;
    expect(mine.length).toBe(0);
    const pending = (await admin.a.get('/api/approvals')).body;
    expect(pending.length).toBe(1);
    const noReason = await post(admin, `/api/approvals/${pending[0].id}/decide`, { action: 'reject' });
    expect(noReason.status).toBe(400);
    expect((await post(admin, `/api/approvals/${pending[0].id}/decide`, { action: 'approve' })).status).toBe(200);
    const reqs = (await emp.a.get('/api/leave/requests')).body;
    expect(reqs[0].status).toBe('approved');
  });
  it('calculates payroll with LOP and mid-month joiner, and prevents duplicates', async () => {
    const run = await post(admin, '/api/payroll/runs', { period_month: '2026-11' });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    ids.run = run.body.id;
    expect(run.body.count).toBe(2);
    const detail = (await admin.a.get(`/api/payroll/runs/${ids.run}`)).body;
    const asha = detail.records.find((r: any) => r.employee_id === ids.asha);
    const ravi = detail.records.find((r: any) => r.employee_id === ids.ravi);
    expect(Number(asha.lop_days)).toBe(2);
    expect(asha.gross_earnings).toBe('44986.00');
    expect(Number(ravi.eligible_days)).toBe(15);
    expect(ravi.gross_earnings).toBe('24100.00');
    const dup = await post(admin, '/api/payroll/runs', { period_month: '2026-11' });
    expect(dup.status).toBe(409);
    const future = await post(admin, '/api/payroll/runs', { period_month: '2027-06' });
    expect(future.status).toBe(400);
  });
  it('requires approval before finalization and generates payslips', async () => {
    expect((await post(admin, `/api/payroll/runs/${ids.run}/finalize`)).status).toBe(400);
    expect((await post(admin, `/api/payroll/runs/${ids.run}/submit`)).status).toBe(200);
    const ap = (await admin.a.get('/api/approvals')).body.find((x: any) => x.request_type === 'payroll');
    expect((await post(admin, `/api/approvals/${ap.id}/decide`, { action: 'approve' })).status).toBe(200);
    const fin = await post(admin, `/api/payroll/runs/${ids.run}/finalize`);
    expect(fin.status, JSON.stringify(fin.body)).toBe(200);
    expect(fin.body.payslips).toBe(2);
    expect(fin.body.failed).toBe(0);
    const recalc = await post(admin, `/api/payroll/runs/${ids.run}/calculate`);
    expect(recalc.status).toBe(400);
    const [comp] = await pool.query('SELECT compliance_type FROM compliance_records WHERE payroll_run_id = ?', [ids.run]);
    expect(comp.map((c: any) => c.compliance_type)).toContain('PF');
  });
  it('lets employees download only their own payslips', async () => {
    const mine = (await emp.a.get('/api/payslips')).body;
    expect(mine.length).toBe(1);
    const dl = await emp.a.get(`/api/payslips/${mine[0].id}/download`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(dl.status).toBe(200);
    expect((dl.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    expect((await other.a.get(`/api/payslips/${mine[0].id}/download`)).status).toBe(403);
    const regen = await post(admin, `/api/payslips/${mine[0].id}/regenerate`);
    expect(regen.body.version).toBe(2);
  });
  it('locks attendance for finalized months', async () => {
    const r = await put(admin, '/api/attendance/records', { employee_id: ids.asha, att_date: '2026-11-10', status: 'absent' });
    expect(r.status).toBe(409);
  });
  it('exports bank file and records payments', async () => {
    const bank = await admin.a.get(`/api/payroll/runs/${ids.run}/bank-file`);
    expect(bank.status).toBe(200);
    expect(bank.text).toContain('123456789012');
    const detail = (await admin.a.get(`/api/payroll/runs/${ids.run}`)).body;
    const rec = detail.records.find((r: any) => r.employee_id === ids.asha);
    expect((await post(admin, `/api/payroll/records/${rec.id}/payment`, { status: 'paid' })).status).toBe(400); // reference required
    expect((await post(admin, `/api/payroll/records/${rec.id}/payment`, { status: 'paid', reference: 'UTR123', date: '2026-11-30' })).status).toBe(200);
    // reversal is blocked while a payment is marked paid
    expect((await post(admin, `/api/payroll/runs/${ids.run}/reverse`, { reason: 'Testing reversal guard' })).status).toBe(400);
    await post(admin, `/api/payroll/records/${rec.id}/payment`, { status: 'failed', reference: 'UTR123' });
  });
  it('creates arrears for a back-dated salary revision after approval', async () => {
    const res = await post(admin, '/api/salary/assignments', { employee_id: ids.asha, structure_id: ids.structure, annual_ctc: '720000', effective_from: '2026-11-01', revision_reason: 'Annual increment' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.requiresApproval).toBe(true);
    const ap = (await admin.a.get('/api/approvals')).body.find((x: any) => x.request_type === 'salary_revision');
    expect((await post(admin, `/api/approvals/${ap.id}/decide`, { action: 'approve' })).status).toBe(200);
    const [adj] = await pool.query("SELECT * FROM payroll_adjustments WHERE employee_id = ? AND category = 'arrears'", [ids.asha]);
    expect(adj.length).toBe(1);
    expect(adj[0].payroll_month).toBe('2026-12-01');
    // Nov at 7.2L with 2 LOP days: structure earnings 53,986 vs 44,986 paid = 9,000 (rounded per component)
    expect(Number(adj[0].amount)).toBeGreaterThan(8900);
  });
  it('reverses a finalized payroll and allows a fresh run for the month', async () => {
    const short = await post(admin, `/api/payroll/runs/${ids.run}/reverse`, { reason: 'short' });
    expect(short.status).toBe(400);
    const rev = await post(admin, `/api/payroll/runs/${ids.run}/reverse`, { reason: 'Attendance correction needed for November' });
    expect(rev.status, JSON.stringify(rev.body)).toBe(200);
    const [recs] = await pool.query('SELECT is_void FROM payroll_records WHERE payroll_run_id = ?', [ids.run]);
    expect(recs.every((r: any) => r.is_void === 1)).toBe(true);
    const again = await post(admin, '/api/payroll/runs', { period_month: '2026-11' });
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    // the new run picks up the revised salary for November
    const d = (await admin.a.get(`/api/payroll/runs/${again.body.id}`)).body;
    expect(Number(d.records.find((r: any) => r.employee_id === ids.asha).annual_ctc)).toBe(720000);
  });
});

describe('reimbursements, reports and audit', () => {
  it('runs the reimbursement approval workflow with receipt upload', async () => {
    const noReceipt = await emp.a.post('/api/reimbursements').set('X-CSRF-Token', emp.csrf).field('category', 'Travel').field('amount', '1500').field('expense_date', '2026-12-01').field('description', 'Cab to client');
    expect(noReceipt.status).toBe(400);
    const badFile = await emp.a.post('/api/reimbursements').set('X-CSRF-Token', emp.csrf).field('category', 'Travel').field('amount', '1500').field('expense_date', '2026-12-01').field('description', 'Cab to client')
      .attach('receipts', Buffer.from('<script>alert(1)</script>'), 'evil.png');
    expect(badFile.status).toBe(400);
    const ok = await emp.a.post('/api/reimbursements').set('X-CSRF-Token', emp.csrf).field('category', 'Travel').field('amount', '1500').field('expense_date', '2026-12-01').field('description', 'Cab to client')
      .attach('receipts', PNG, 'receipt.png');
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const claim = (await emp.a.get(`/api/reimbursements/${ok.body.id}`)).body;
    expect(claim.status).toBe('pending_finance'); // no manager: goes straight to finance
    const ap = (await admin.a.get('/api/approvals')).body.find((x: any) => x.request_type === 'reimbursement');
    await post(admin, `/api/approvals/${ap.id}/decide`, { action: 'approve' });
    expect((await emp.a.get(`/api/reimbursements/${ok.body.id}`)).body.status).toBe('approved');
    expect((await other.a.get(`/api/reimbursements/${ok.body.id}`)).status).toBe(403);
  });
  it('exports reports as CSV, Excel and PDF', async () => {
    for (const format of ['json', 'csv', 'xlsx', 'pdf']) {
      const r = await admin.a.get(`/api/reports/employee_directory?format=${format}`);
      expect(r.status, format).toBe(200);
    }
    expect((await emp.a.get('/api/reports/salary_register')).status).toBe(403);
  });
  it('keeps audit logs append-only at the database level', async () => {
    if (TRIGGERS) {
      await expect(pool.query('UPDATE audit_logs SET action = "tampered"')).rejects.toThrow(/append-only/);
      await expect(pool.query('DELETE FROM audit_logs')).rejects.toThrow(/append-only/);
    }
    const logs = await admin.a.get('/api/audit');
    expect(logs.body.total).toBeGreaterThan(10);
  });
  it('links every employee-related record to the company (triggers or application)', async () => {
    const tables = ['attendance_records', 'leave_balances', 'leave_requests', 'employee_salary_assignments', 'payroll_records', 'payslips', 'reimbursements', 'tax_calculations', 'payroll_adjustments'];
    let withRows = 0;
    for (const t of tables) {
      const [[r]] = await pool.query(`SELECT COUNT(*) total, COALESCE(SUM(x.company_id = e.company_id), 0) ok FROM ${t} x JOIN employees e ON e.id = x.employee_id`);
      if (Number(r.total) > 0) withRows++;
      expect(Number(r.ok), t).toBe(Number(r.total));
    }
    expect(withRows).toBeGreaterThanOrEqual(6);
  });
  it('builds the dashboard from real data', async () => {
    const d = (await admin.a.get('/api/dashboard')).body;
    expect(d.company.employees.active).toBe(2);
    expect(d.company.payroll.trend.length).toBeGreaterThan(0);
    const e = (await emp.a.get('/api/dashboard')).body;
    expect(e.company).toBeUndefined();
    expect(e.me.leaveBalances.length).toBeGreaterThan(0);
  });
});

afterAll(() => {
  // remove generated test PDFs/receipts from storage
  for (const dir of ['generated/payslips/2026-11']) fs.rmSync(path.join(env.storageDir, dir), { recursive: true, force: true });
});
