/**
 * Owner analytics for the single company PayOre serves. Every figure comes from database records.
 * Only counts and activity are shown: never salaries or employee personal data.
 */
import { query, queryOne } from '../db/pool.js';
import { addDays, maxDate, todayIST } from '../utils/dates.js';
import { badRequest } from '../utils/http.js';

export interface Range { from: string; to: string; label: string }

export function parseRange(q: Record<string, unknown>): Range {
  const today = todayIST();
  const key = String(q.range ?? '30d');
  switch (key) {
    case 'today': return { from: today, to: today, label: 'Today' };
    case '7d': return { from: addDays(today, -6), to: today, label: 'Last 7 days' };
    case '30d': return { from: addDays(today, -29), to: today, label: 'Last 30 days' };
    case '90d': return { from: addDays(today, -89), to: today, label: 'Last 90 days' };
    case 'year': return { from: `${today.slice(0, 4)}-01-01`, to: today, label: 'This year' };
    case 'all': return { from: '2000-01-01', to: today, label: 'All time' };
    case 'custom': {
      const from = String(q.from ?? ''); const to = String(q.to ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw badRequest('Choose a valid custom date range');
      return { from, to, label: `${from} to ${to}` };
    }
    default: throw badRequest('Unknown date range');
  }
}

export async function userAnalytics() {
  const roleCount = async (code: string) => Number((await queryOne<any>('SELECT COUNT(DISTINCT ur.user_id) n FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.code = ? AND u.company_id IS NOT NULL', [code]))?.n ?? 0);
  const u = await queryOne<any>(`SELECT COUNT(*) total, SUM(u.is_active = 1 AND c.status = 'active') active, SUM(u.is_active = 0) inactive,
      SUM(u.must_change_password = 1 AND u.last_login_at IS NULL) pending_invites
    FROM users u JOIN companies c ON c.id = u.company_id`);
  return {
    total: Number(u?.total ?? 0), active: Number(u?.active ?? 0), inactive: Number(u?.inactive ?? 0),     pendingInvitations: Number(u?.pending_invites ?? 0),
    admins: await roleCount('super_admin'), hr: await roleCount('hr_admin'), finance: await roleCount('finance_admin'), managers: await roleCount('manager'), employees: await roleCount('employee'),
  };
}

export async function employeeAnalytics(range: Range) {
  const e = await queryOne<any>(`SELECT COUNT(*) total, SUM(status IN ('active','onboarding','on_notice')) active, SUM(status IN ('exited','inactive')) inactive,
      SUM(DATE(created_at) BETWEEN ? AND ?) new_in_range FROM employees`, [range.from, range.to]);
  return { total: Number(e?.total ?? 0), active: Number(e?.active ?? 0), inactive: Number(e?.inactive ?? 0), newInRange: Number(e?.new_in_range ?? 0) };
}

export async function usageAnalytics(range: Range) {
  const today = todayIST();
  const totals = await queryOne<any>(`SELECT COALESCE(SUM(logins),0) logins, COALESCE(SUM(employees_added),0) employees_added, COALESCE(SUM(payroll_runs_completed),0) payroll_runs,
      COALESCE(SUM(payslips_generated),0) payslips, COALESCE(SUM(attendance_records),0) attendance, COALESCE(SUM(leave_requests),0) leave_requests,
      COALESCE(SUM(reimbursements_processed),0) reimbursements, COALESCE(SUM(api_requests),0) requests
    FROM company_usage_analytics WHERE activity_date BETWEEN ? AND ?`, [range.from, range.to]);
  const dauRows = await query<any>('SELECT activity_date d, COUNT(DISTINCT user_id) users FROM user_daily_activity WHERE activity_date BETWEEN ? AND ? GROUP BY activity_date ORDER BY activity_date', [maxDate(range.from, addDays(range.to, -89)), range.to]);
  const mau = await queryOne<any>('SELECT COUNT(DISTINCT user_id) n FROM user_daily_activity WHERE activity_date >= ?', [addDays(today, -29)]);
  const dau = await queryOne<any>('SELECT COUNT(DISTINCT user_id) n FROM user_daily_activity WHERE activity_date = ?', [today]);
  const modules = await query('SELECT module, SUM(hits) hits FROM company_module_usage WHERE activity_date BETWEEN ? AND ? GROUP BY module ORDER BY hits DESC', [range.from, range.to]);
  return {
    totals: Object.fromEntries(Object.entries(totals ?? {}).map(([k, v]) => [k, Number(v)])),
    dau: Number(dau?.n ?? 0), mau: Number(mau?.n ?? 0),
    daily: dauRows.map((r) => ({ date: r.d, users: Number(r.users) })),
    modules: modules.map((m: any) => ({ module: m.module, hits: Number(m.hits) })),
  };
}

/** Payroll activity: run counts and the latest runs (status and headcount only, no amounts per employee). */
export async function payrollAnalytics() {
  const runs = await queryOne<any>(`SELECT COUNT(*) total, SUM(status = 'finalized') finalized, SUM(status NOT IN ('finalized','reversed')) open_runs FROM payroll_runs`);
  const recent = await query(`SELECT r.id, r.period_month, r.status, (SELECT COUNT(*) FROM payroll_records pr WHERE pr.payroll_run_id = r.id) employees
    FROM payroll_runs r ORDER BY r.period_month DESC, r.id DESC LIMIT 6`);
  return { total: Number(runs?.total ?? 0), finalized: Number(runs?.finalized ?? 0), open: Number(runs?.open_runs ?? 0), recent };
}
