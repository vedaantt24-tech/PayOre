/**
 * Owner business analytics. Every figure comes from MariaDB records.
 * Money rules:
 *  - Collected = successful payments only. Unpaid invoices are "pending", never revenue.
 *  - Net collected = collected − refunds.
 *  - Owner-sponsored (free) access is never revenue; its commercial value is tracked separately.
 */
import { query, queryOne } from '../db/pool.js';
import { D, Decimal, sum } from '../utils/money.js';
import { addDays, addMonths, eachDay, maxDate, minDate, monthLabel, todayIST } from '../utils/dates.js';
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

/** Monthly equivalent of an agreed price for MRR. */
export function monthlyEquivalent(price: Decimal.Value, cycle: string): Decimal {
  if (cycle === 'annual') return D(price).dividedBy(12);
  if (cycle === 'monthly' || cycle === 'custom') return D(price);
  return D(0);
}

/**
 * Commercial value of free access given inside a date range:
 * monthly value × (days of sponsorship overlapping the range) × 12 / 365.
 */
export function complimentaryValue(items: { monthly_value: Decimal.Value; start: string; end: string }[], range: { from: string; to: string }): Decimal {
  return items.reduce((acc, s) => {
    const from = maxDate(s.start, range.from); const to = minDate(s.end, range.to);
    if (from > to) return acc;
    const days = eachDay(from, to).length;
    return acc.plus(D(s.monthly_value).times(days).times(12).dividedBy(365));
  }, new Decimal(0)).toDecimalPlaces(2);
}

/** Period during which each sponsorship actually gave free access (ended ones end on their last change). */
async function sponsorshipSpans() {
  const today = todayIST();
  const rows = await query<any>("SELECT id, company_id, monthly_value, start_date, expiry_date, status, DATE(updated_at) AS changed FROM sponsored_companies");
  return rows.map((s) => {
    let end = s.expiry_date ?? today;
    if (['revoked', 'converted', 'suspended'].includes(s.status)) end = minDate(end, s.changed);
    if (s.status === 'active') end = minDate(end, today);
    return { ...s, start: s.start_date, end };
  });
}

export async function revenueSummary(range: Range) {
  const today = todayIST();
  const n = (r: any, k = 's') => D(r?.[k] ?? 0);
  const collected = n(await queryOne("SELECT COALESCE(SUM(amount),0) s FROM payment_transactions WHERE status = 'success' AND payment_date BETWEEN ? AND ?", [range.from, range.to]));
  const refunds = n(await queryOne('SELECT COALESCE(SUM(amount),0) s FROM payment_refunds WHERE refund_date BETWEEN ? AND ?', [range.from, range.to]));
  const allCollected = n(await queryOne("SELECT COALESCE(SUM(amount),0) s FROM payment_transactions WHERE status = 'success'"));
  const allRefunds = n(await queryOne('SELECT COALESCE(SUM(amount),0) s FROM payment_refunds'));
  const pending = n(await queryOne("SELECT COALESCE(SUM(net_amount - paid_amount),0) s FROM subscription_invoices WHERE status IN ('pending','partially_paid')"));
  const overdue = n(await queryOne("SELECT COALESCE(SUM(net_amount - paid_amount),0) s FROM subscription_invoices WHERE status IN ('pending','partially_paid') AND due_date < ?", [today]));
  const overdueCount = Number((await queryOne<any>("SELECT COUNT(*) n FROM subscription_invoices WHERE status IN ('pending','partially_paid') AND due_date < ?", [today]))?.n ?? 0);
  const discounts = n(await queryOne("SELECT COALESCE(SUM(discount_amount),0) s FROM subscription_invoices WHERE status <> 'cancelled' AND issue_date BETWEEN ? AND ?", [range.from, range.to]));
  const month = n(await queryOne("SELECT COALESCE(SUM(amount),0) s FROM payment_transactions WHERE status = 'success' AND payment_date BETWEEN ? AND ?", [`${today.slice(0, 7)}-01`, today]))
    .minus(n(await queryOne('SELECT COALESCE(SUM(amount),0) s FROM payment_refunds WHERE refund_date BETWEEN ? AND ?', [`${today.slice(0, 7)}-01`, today])));
  const year = n(await queryOne("SELECT COALESCE(SUM(amount),0) s FROM payment_transactions WHERE status = 'success' AND payment_date BETWEEN ? AND ?", [`${today.slice(0, 4)}-01-01`, today]))
    .minus(n(await queryOne('SELECT COALESCE(SUM(amount),0) s FROM payment_refunds WHERE refund_date BETWEEN ? AND ?', [`${today.slice(0, 4)}-01-01`, today])));
  const subs = await query<any>("SELECT agreed_price, billing_cycle FROM company_subscriptions WHERE status IN ('active','past_due') AND agreed_price > 0");
  const mrr = sum(subs.map((s) => monthlyEquivalent(s.agreed_price, s.billing_cycle))).toDecimalPlaces(2);
  const spans = await sponsorshipSpans();
  const comp = complimentaryValue(spans, range);
  const compMonthly = sum(spans.filter((s) => s.status === 'active' && s.end >= today).map((s) => s.monthly_value));
  return {
    range,
    collected: collected.toFixed(2), refunds: refunds.toFixed(2), netCollected: collected.minus(refunds).toFixed(2),
    totalCollectedAllTime: allCollected.toFixed(2), netCollectedAllTime: allCollected.minus(allRefunds).toFixed(2),
    pending: pending.toFixed(2), overdue: overdue.toFixed(2), overdueCount, discounts: discounts.toFixed(2),
    revenueThisMonth: month.toFixed(2), revenueThisYear: year.toFixed(2),
    mrr: mrr.toFixed(2), arr: mrr.times(12).toFixed(2),
    complimentaryValue: comp.toFixed(2), complimentaryMonthlyValue: compMonthly.toFixed(2),
  };
}

export async function revenueBreakdowns(range: Range) {
  const byPlan = await query(`SELECT COALESCE(p.name, cp.name, 'Unassigned') AS plan, COALESCE(SUM(t.amount),0) AS collected, COUNT(t.id) AS payments
    FROM payment_transactions t LEFT JOIN subscription_invoices i ON i.id = t.invoice_id LEFT JOIN subscription_plans p ON p.id = i.plan_id
    LEFT JOIN company_subscriptions cs ON cs.company_id = t.company_id LEFT JOIN subscription_plans cp ON cp.id = cs.plan_id
    WHERE t.status = 'success' AND t.payment_date BETWEEN ? AND ? GROUP BY plan ORDER BY collected DESC`, [range.from, range.to]);
  const byCompany = await query(`SELECT c.id, c.name, c.company_code, COALESCE(SUM(t.amount),0) AS collected,
      (SELECT COALESCE(SUM(r.amount),0) FROM payment_refunds r WHERE r.company_id = c.id AND r.refund_date BETWEEN ? AND ?) AS refunds
    FROM payment_transactions t JOIN companies c ON c.id = t.company_id WHERE t.status = 'success' AND t.payment_date BETWEEN ? AND ?
    GROUP BY c.id, c.name, c.company_code ORDER BY collected DESC LIMIT 50`, [range.from, range.to, range.from, range.to]);
  // monthly series for the last 12 months (independent of range)
  const today = todayIST(); const start = addMonths(`${today.slice(0, 7)}-01`, -11);
  const pay = await query<any>("SELECT DATE_FORMAT(payment_date, '%Y-%m-01') m, SUM(amount) s FROM payment_transactions WHERE status = 'success' AND payment_date >= ? GROUP BY m", [start]);
  const ref = await query<any>("SELECT DATE_FORMAT(refund_date, '%Y-%m-01') m, SUM(amount) s FROM payment_refunds WHERE refund_date >= ? GROUP BY m", [start]);
  const inv = await query<any>("SELECT DATE_FORMAT(issue_date, '%Y-%m-01') m, SUM(net_amount) s FROM subscription_invoices WHERE status <> 'cancelled' AND issue_date >= ? GROUP BY m", [start]);
  const monthly = Array.from({ length: 12 }, (_, i) => {
    const m = addMonths(start, i);
    const c = D(pay.find((x) => x.m === m)?.s ?? 0); const r = D(ref.find((x) => x.m === m)?.s ?? 0);
    return { month: m, label: monthLabel(m).replace(/ (\d{2})(\d{2})$/, " '$2"), collected: Number(c), refunds: Number(r), net: Number(c.minus(r)), invoiced: Number(inv.find((x) => x.m === m)?.s ?? 0) };
  });
  return { byPlan, byCompany, monthly };
}

export async function companyAnalytics(range: Range) {
  const today = todayIST();
  const c = await queryOne<any>(`SELECT COUNT(*) total, SUM(c.status = 'active') active, SUM(c.status = 'inactive') inactive, SUM(c.status = 'suspended') suspended,
      SUM(DATE(c.created_at) BETWEEN ? AND ?) new_in_range FROM companies c`, [range.from, range.to]);
  const subs = await queryOne<any>(`SELECT
      SUM(cs.status IN ('active','past_due') AND cs.agreed_price > 0 AND sp.id IS NULL) paying,
      SUM(cs.status = 'free' AND sp.id IS NULL) free_plan,
      SUM(cs.status = 'trial' AND sp.id IS NULL) trial,
      SUM(cs.status IN ('expired','cancelled') AND sp.id IS NULL) lapsed
    FROM company_subscriptions cs LEFT JOIN sponsored_companies sp ON sp.company_id = cs.company_id AND sp.status = 'active' AND (sp.expiry_date IS NULL OR sp.expiry_date >= ?)`, [today]);
  const sponsored = await queryOne<any>("SELECT COUNT(*) n FROM sponsored_companies WHERE status = 'active' AND (expiry_date IS NULL OR expiry_date >= ?)", [today]);
  const active30 = await queryOne<any>('SELECT COUNT(DISTINCT company_id) n FROM user_daily_activity WHERE activity_date >= ?', [addDays(today, -29)]);
  return {
    total: Number(c?.total ?? 0), active: Number(c?.active ?? 0), inactive: Number(c?.inactive ?? 0), suspended: Number(c?.suspended ?? 0), newInRange: Number(c?.new_in_range ?? 0),
    paying: Number(subs?.paying ?? 0), freePlan: Number(subs?.free_plan ?? 0), trial: Number(subs?.trial ?? 0), lapsed: Number(subs?.lapsed ?? 0),
    sponsored: Number(sponsored?.n ?? 0), activeLast30Days: Number(active30?.n ?? 0),
  };
}

export async function userAnalytics() {
  const roleCount = async (code: string) => Number((await queryOne<any>('SELECT COUNT(DISTINCT ur.user_id) n FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.code = ? AND u.company_id IS NOT NULL', [code]))?.n ?? 0);
  const u = await queryOne<any>(`SELECT COUNT(*) total, SUM(u.is_active = 1 AND c.status = 'active') active, SUM(u.is_active = 0) inactive,
      SUM(c.status = 'suspended') suspended, SUM(u.must_change_password = 1 AND u.last_login_at IS NULL) pending_invites
    FROM users u JOIN companies c ON c.id = u.company_id`);
  return {
    total: Number(u?.total ?? 0), active: Number(u?.active ?? 0), inactive: Number(u?.inactive ?? 0), suspended: Number(u?.suspended ?? 0),
    pendingInvitations: Number(u?.pending_invites ?? 0),
    admins: await roleCount('super_admin'), hr: await roleCount('hr_admin'), finance: await roleCount('finance_admin'), managers: await roleCount('manager'), employees: await roleCount('employee'),
  };
}

export async function employeeAnalytics(range: Range) {
  const e = await queryOne<any>(`SELECT COUNT(*) total, SUM(status IN ('active','onboarding','on_notice')) active, SUM(status IN ('exited','inactive')) inactive,
      SUM(DATE(created_at) BETWEEN ? AND ?) new_in_range FROM employees`, [range.from, range.to]);
  const byCompany = await query(`SELECT c.id, c.name, c.company_code, COUNT(e.id) employees FROM companies c LEFT JOIN employees e ON e.company_id = c.id AND e.status IN ('active','onboarding','on_notice')
    GROUP BY c.id, c.name, c.company_code ORDER BY employees DESC LIMIT 15`);
  const byPlan = await query(`SELECT COALESCE(sp_plan.name, p.name) plan, COUNT(e.id) employees FROM companies c
    JOIN company_subscriptions cs ON cs.company_id = c.id JOIN subscription_plans p ON p.id = cs.plan_id
    LEFT JOIN sponsored_companies sp ON sp.company_id = c.id AND sp.status = 'active' LEFT JOIN subscription_plans sp_plan ON sp_plan.id = sp.plan_id
    LEFT JOIN employees e ON e.company_id = c.id AND e.status IN ('active','onboarding','on_notice') GROUP BY plan ORDER BY employees DESC`);
  return { total: Number(e?.total ?? 0), active: Number(e?.active ?? 0), inactive: Number(e?.inactive ?? 0), newInRange: Number(e?.new_in_range ?? 0), byCompany, byPlan };
}

export async function usageAnalytics(range: Range) {
  const today = todayIST();
  const totals = await queryOne<any>(`SELECT COALESCE(SUM(logins),0) logins, COALESCE(SUM(employees_added),0) employees_added, COALESCE(SUM(payroll_runs_completed),0) payroll_runs,
      COALESCE(SUM(payslips_generated),0) payslips, COALESCE(SUM(attendance_records),0) attendance, COALESCE(SUM(leave_requests),0) leave_requests,
      COALESCE(SUM(reimbursements_processed),0) reimbursements, COALESCE(SUM(api_requests),0) requests
    FROM company_usage_analytics WHERE activity_date BETWEEN ? AND ?`, [range.from, range.to]);
  const dauRows = await query<any>('SELECT activity_date d, COUNT(DISTINCT user_id) users, COUNT(DISTINCT company_id) companies FROM user_daily_activity WHERE activity_date BETWEEN ? AND ? GROUP BY activity_date ORDER BY activity_date', [maxDate(range.from, addDays(range.to, -89)), range.to]);
  const mau = await queryOne<any>('SELECT COUNT(DISTINCT user_id) n FROM user_daily_activity WHERE activity_date >= ?', [addDays(today, -29)]);
  const dau = await queryOne<any>('SELECT COUNT(DISTINCT user_id) n FROM user_daily_activity WHERE activity_date = ?', [today]);
  const modules = await query('SELECT module, SUM(hits) hits FROM company_module_usage WHERE activity_date BETWEEN ? AND ? GROUP BY module ORDER BY hits DESC', [range.from, range.to]);
  const lowActivity = await query(`SELECT c.id, c.name, c.company_code, c.last_activity_at, c.status,
      (SELECT COUNT(*) FROM user_daily_activity a WHERE a.company_id = c.id AND a.activity_date >= ?) active_user_days
    FROM companies c WHERE c.status = 'active' HAVING active_user_days < 3 ORDER BY active_user_days, c.last_activity_at LIMIT 20`, [addDays(today, -29)]);
  return {
    totals: Object.fromEntries(Object.entries(totals ?? {}).map(([k, v]) => [k, Number(v)])),
    dau: Number(dau?.n ?? 0), mau: Number(mau?.n ?? 0),
    daily: dauRows.map((r) => ({ date: r.d, users: Number(r.users), companies: Number(r.companies) })),
    modules: modules.map((m: any) => ({ module: m.module, hits: Number(m.hits) })), lowActivity,
  };
}
