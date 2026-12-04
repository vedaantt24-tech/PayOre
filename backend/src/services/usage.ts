/**
 * Product-usage analytics for the Owner Control Center.
 * Stores only counters (no employee names, salaries or other confidential content).
 * Request counters are buffered in memory and flushed in batches to keep the request path fast.
 */
import { execute } from '../db/pool.js';
import { todayIST } from '../utils/dates.js';
import { env } from '../config/env.js';

type Metric = 'logins' | 'employees_added' | 'payroll_runs_completed' | 'payslips_generated' | 'attendance_records' | 'leave_requests' | 'reimbursements_processed';

const moduleHits = new Map<string, number>();          // company|date|module -> hits
const requestCounts = new Map<string, number>();       // company|date -> requests
const seenUsers = new Set<string>();                   // user|date already written today

const MODULES = new Set(['dashboard', 'employees', 'org', 'attendance', 'leave', 'salary', 'payroll', 'reimbursements', 'payslips', 'tax',
  'compliance', 'contractors', 'letters', 'reports', 'approvals', 'settings', 'users', 'audit']);

export function recordActivity(companyId: number, userId: number, path: string) {
  const date = todayIST();
  const mod = path.split('/').filter(Boolean)[1] ?? '';
  if (MODULES.has(mod)) moduleHits.set(`${companyId}|${date}|${mod}`, (moduleHits.get(`${companyId}|${date}|${mod}`) ?? 0) + 1);
  requestCounts.set(`${companyId}|${date}`, (requestCounts.get(`${companyId}|${date}`) ?? 0) + 1);
  // serverless instances can be frozen at any time, so write counters right away there
  if (env.serverless) flushUsage().catch(() => undefined);
  const key = `${userId}|${date}`;
  if (!seenUsers.has(key)) {
    seenUsers.add(key);
    execute('INSERT IGNORE INTO user_daily_activity (user_id, activity_date, company_id) VALUES (?, ?, ?)', [userId, date, companyId]).catch(() => seenUsers.delete(key));
    execute('UPDATE companies SET last_activity_at = NOW() WHERE id = ?', [companyId]).catch(() => undefined);
  }
}

export async function trackUsage(companyId: number, metric: Metric, n = 1) {
  if (!n) return;
  await execute(`INSERT INTO company_usage_analytics (company_id, activity_date, ${metric}) VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE ${metric} = ${metric} + VALUES(${metric})`, [companyId, todayIST(), n]).catch(() => undefined);
}

export async function flushUsage() {
  const hits = [...moduleHits.entries()]; moduleHits.clear();
  const reqs = [...requestCounts.entries()]; requestCounts.clear();
  for (const [k, n] of hits) {
    const [c, d, m] = k.split('|');
    await execute('INSERT INTO company_module_usage (company_id, activity_date, module, hits) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE hits = hits + VALUES(hits)', [Number(c), d, m, n]).catch(() => undefined);
  }
  for (const [k, n] of reqs) {
    const [c, d] = k.split('|');
    await execute('INSERT INTO company_usage_analytics (company_id, activity_date, api_requests) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE api_requests = api_requests + VALUES(api_requests)', [Number(c), d, n]).catch(() => undefined);
  }
  if (seenUsers.size > 50000) seenUsers.clear();
}

if (!env.isTest) setInterval(() => { flushUsage().catch(() => undefined); }, 15000).unref();
