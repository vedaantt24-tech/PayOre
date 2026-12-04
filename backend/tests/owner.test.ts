/**
 * Single-company edition: owner setup, Owner Control Center analytics and authorization, removed SaaS features,
 * and the private owner login (real MariaDB test database, recreated each run).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
const { env } = await import('../src/config/env.js');
if (env.db.database === (process.env.DB_NAME ?? 'payore')) throw new Error('Refusing to run tests against the main database');

let app: any; let pool: any;
type S = { a: any; csrf: string };
async function agent(): Promise<S> { const a = request.agent(app); const { body } = await a.get('/api/auth/csrf'); return { a, csrf: body.csrfToken }; }
async function login(email: string, password: string, owner = false): Promise<S> {
  const s = await agent();
  const res = await s.a.post(owner ? '/api/owner/auth/login' : '/api/auth/login').set('X-CSRF-Token', s.csrf).send({ email, password });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { a: s.a, csrf: res.body.csrfToken };
}
const post = (s: S, url: string, body: unknown = {}) => s.a.post(url).set('X-CSRF-Token', s.csrf).send(body as object);

beforeAll(async () => {
  const c = await mysql.createConnection({ host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined });
  await c.query(`DROP DATABASE IF EXISTS \`${env.db.database}\``);
  await c.query(`CREATE DATABASE \`${env.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await c.end();
  await (await import('../src/db/migrator.js')).runMigrations({ log: () => undefined });
  app = (await import('../src/app.js')).createApp();
  pool = (await import('../src/db/pool.js')).pool;
  await pool.query('INSERT INTO owner_accounts (email, password_hash, full_name) VALUES (?, ?, ?)', ['owner@payore.test', await bcrypt.hash('OwnerPass12345', 10), 'Test Owner']);
});
afterAll(async () => { await (app as any)?.sessionStore?.close?.(); await pool?.end(); });

const TRIGGERS = process.env.DB_NO_TRIGGERS !== 'true'; // false when testing hosts without trigger support (TiDB)
let A: S; let owner: S;

describe('owner sets up the single company', () => {
  it('shows setup is required before any company exists', async () => {
    owner = await login('owner@payore.test', 'OwnerPass12345', true);
    expect((await owner.a.get('/api/owner/overview')).body.setupRequired).toBe(true);
    expect((await owner.a.get('/api/owner/company')).body.setupRequired).toBe(true);
  });
  it('creates the company with a temporary admin password that must be changed', async () => {
    const res = await post(owner, '/api/owner/company', { companyName: 'Co Pvt Ltd', adminName: 'Co Admin', adminEmail: 'admin@co.test' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const first = await login('admin@co.test', res.body.tempPassword);
    expect((await first.a.get('/api/auth/me')).body.user.mustChangePassword).toBe(true);
    expect((await post(first, '/api/auth/change-password', { currentPassword: res.body.tempPassword, newPassword: 'Secret12345' })).status).toBe(200);
    A = await login('admin@co.test', 'Secret12345');
    const me = (await A.a.get('/api/auth/me')).body;
    expect(me.companyName).toBe('Co Pvt Ltd');
    expect(me.plan).toBeUndefined();
    expect((await A.a.get('/api/leave/types')).body.length).toBe(5);
  });
  it('refuses a second company', async () => {
    const res = await post(owner, '/api/owner/company', { companyName: 'Second Ltd', adminName: 'Second Admin', adminEmail: 'admin@second.test' });
    expect(res.status).toBe(409);
    const [[n]] = await pool.query('SELECT COUNT(*) n FROM companies');
    expect(n.n).toBe(1);
  });
});

describe('all modules are available (no plans or limits)', () => {
  it('allows features that used to depend on a paid plan, with no employee or user limits', async () => {
    for (let i = 1; i <= 7; i++) {
      const e = await post(A, '/api/employees', { first_name: `Emp${i}`, email: `e${i}@co.test`, date_of_joining: '2026-01-05' });
      expect(e.status, JSON.stringify(e.body)).toBe(201);
    }
    for (const url of ['/api/contractors', '/api/letters/templates', '/api/audit', '/api/compliance/register?month=2026-11']) {
      const r = await A.a.get(url);
      expect(r.status, `${url} ${JSON.stringify(r.body)}`).toBe(200);
    }
    const bulk = await post(A, '/api/attendance/bulk', { att_date: '2026-11-03', entries: [] });
    expect(bulk.status).not.toBe(402);
    const st = await post(A, '/api/salary/structures', { name: 'Custom', components: [] });
    expect(st.status).not.toBe(402);
  });
  it('no longer exposes subscriptions, billing, sponsorships or public registration', async () => {
    expect((await A.a.get('/api/settings/subscription')).status).toBe(404);
    expect([401, 404]).toContain((await post(await agent(), '/api/auth/register', {})).status);
    for (const url of ['/api/owner/plans', '/api/owner/subscriptions', '/api/owner/sponsorships', '/api/owner/invoices', '/api/owner/payments', '/api/owner/revenue', '/api/owner/companies']) {
      expect([401, 404], url).toContain((await owner.a.get(url)).status);
    }
  });
});

describe('Owner Control Center', () => {
  it('rejects customers and anonymous visitors', async () => {
    expect((await request(app).get('/api/owner/overview')).status).toBe(401);
    expect((await A.a.get('/api/owner/overview')).status).toBe(401);
    expect((await post(A, '/api/owner/company', { companyName: 'X Ltd', adminName: 'X Y', adminEmail: 'x@x.test' })).status).toBe(401);
    const s = await agent();
    expect((await post(s, '/api/owner/auth/login', { email: 'admin@co.test', password: 'Secret12345' })).status).toBe(401);
  });
  it('keeps owner sessions out of company APIs', async () => {
    expect((await owner.a.get('/api/owner/auth/me')).body.owner.email).toBe('owner@payore.test');
    expect((await owner.a.get('/api/employees')).status).toBe(401);
  });
  it('shows real single-company analytics without salary data', async () => {
    const o = (await owner.a.get('/api/owner/overview?range=all')).body;
    expect(o.setupRequired).toBe(false);
    expect(o.company.name).toBe('Co Pvt Ltd');
    expect(o.employees.active).toBe(7);
    expect(o.users.admins).toBe(1);
    expect(o.payroll.total).toBe(0);
    expect(o.revenue).toBeUndefined();
    const c = (await owner.a.get('/api/owner/company')).body;
    expect(c.totals.employees_active).toBe(7);
    expect(c.admins[0].email).toBe('admin@co.test');
    expect(JSON.stringify(c)).not.toMatch(/annual_ctc|net_pay|account_number/);
    const n = (await owner.a.get('/api/owner/notifications')).body;
    expect(n.items.some((x: any) => x.type === 'company_registered')).toBe(true);
  });
  it('keeps the owner audit log append-only', async () => {
    const [rows] = await pool.query('SELECT COUNT(*) n FROM owner_audit_logs');
    expect(rows[0].n).toBeGreaterThan(1);
    if (TRIGGERS) await expect(pool.query('DELETE FROM owner_audit_logs')).rejects.toThrow(/append-only/);
  });
  it('keeps all 20 database triggers', async () => {
    const [[t]] = await pool.query('SELECT COUNT(*) n FROM information_schema.triggers WHERE trigger_schema = DATABASE()');
    expect(t.n).toBe(TRIGGERS ? 20 : 0);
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
    expect((await post(o, '/api/owner/company', { companyName: 'Nope Ltd', adminName: 'No One', adminEmail: 'no@x.test' })).status).toBe(403);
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
    const c = await login('admin@co.test', 'Secret12345');
    expect((await c.a.get('/api/owner/auth/me')).status).toBe(401);
    expect((await post(c, '/api/owner/auth/change-password', { currentPassword: 'x', newPassword: 'Y' })).status).toBe(401);
  });
});
