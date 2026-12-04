import type { PoolConnection } from 'mysql2/promise';
import { execute, pool, query, queryOne } from '../db/pool.js';
import { D } from '../utils/money.js';
import { addMonths, eachDay, fyRange, fyStartYear, maxDate, todayIST } from '../utils/dates.js';
import { holidaysBetween, nonWorkingSet, scheduleFor } from './attendance.js';
import { getSetting } from './settings.js';
import { cid } from '../tenancy.js';

type Exec = PoolConnection | typeof pool;

/** Working days covered by a leave request (weekly offs and holidays are not counted). */
export async function countLeaveDays(employeeId: number, from: string, to: string, halfDay: string, conn: Exec = pool): Promise<number> {
  const s = await scheduleFor(employeeId, conn);
  const off = nonWorkingSet(from, to, s.weekly_offs, await holidaysBetween(from, to, conn));
  const days = eachDay(from, to).filter((d) => !off.has(d)).length;
  if (halfDay !== 'none') return days > 0 ? 0.5 : 0;
  return days;
}

function monthsBetweenInclusive(fromMonth: string, toMonth: string) {
  const [y1, m1] = fromMonth.split('-').map(Number); const [y2, m2] = toMonth.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) + 1;
}

/** Creates/refreshes leave balances for an employee for a financial year, applying accrual and carry-forward rules. */
export async function ensureBalances(employeeId: number, fy?: number, conn: Exec = pool) {
  const { fyStartMonth } = await getSetting('financial');
  const today = todayIST();
  const year = fy ?? fyStartYear(today, fyStartMonth);
  const { from, to } = fyRange(year, fyStartMonth);
  const emp = await queryOne<{ date_of_joining: string }>('SELECT date_of_joining FROM employees WHERE id = ? AND company_id = ?', [employeeId, cid()], conn);
  if (!emp) return;
  const start = maxDate(from, emp.date_of_joining.slice(0, 7) + '-01');
  const types = await query<any>('SELECT * FROM leave_types WHERE is_active = 1 AND company_id = ?', [cid()], conn);
  for (const t of types) {
    let accrued = D(0);
    if (emp.date_of_joining <= to) {
      const totalMonths = monthsBetweenInclusive(start, to);
      if (t.accrual_type === 'annual') accrued = D(t.annual_quota).times(totalMonths).dividedBy(12);
      if (t.accrual_type === 'monthly') {
        const upto = today < from ? null : today > to ? to : today;
        const months = upto ? Math.max(0, monthsBetweenInclusive(start, upto)) : 0;
        accrued = D(t.annual_quota).dividedBy(12).times(months);
      }
    }
    accrued = accrued.times(2).toDecimalPlaces(0).dividedBy(2); // round to nearest half day
    const existing = await queryOne<any>('SELECT id FROM leave_balances WHERE employee_id = ? AND leave_type_id = ? AND fy_start_year = ?', [employeeId, t.id, year], conn);
    if (existing) {
      await execute('UPDATE leave_balances SET accrued = ? WHERE id = ?', [accrued.toFixed(2), existing.id], conn);
    } else {
      let opening = D(0);
      if (t.carry_forward) {
        const prev = await queryOne<any>('SELECT opening, accrued, used, adjusted FROM leave_balances WHERE employee_id = ? AND leave_type_id = ? AND fy_start_year = ?', [employeeId, t.id, year - 1], conn);
        if (prev) {
          const left = D(prev.opening).plus(prev.accrued).plus(prev.adjusted).minus(prev.used);
          opening = left.gt(0) ? (D(t.max_carry_forward).gt(0) ? left.lt(t.max_carry_forward) ? left : D(t.max_carry_forward) : left) : D(0);
        }
      }
      await execute('INSERT INTO leave_balances (employee_id, leave_type_id, fy_start_year, opening, accrued) VALUES (?, ?, ?, ?, ?)',
        [employeeId, t.id, year, opening.toFixed(2), accrued.toFixed(2)], conn);
    }
  }
  return year;
}

export async function balancesFor(employeeId: number, fy?: number) {
  const year = await ensureBalances(employeeId, fy);
  const rows = await query<any>(`SELECT lb.*, lt.code, lt.name, lt.is_paid, lt.allow_negative, lt.accrual_type, lt.annual_quota,
      (SELECT COALESCE(SUM(days), 0) FROM leave_requests lr WHERE lr.employee_id = lb.employee_id AND lr.leave_type_id = lb.leave_type_id
         AND lr.status IN ('pending_manager','pending_hr')) AS pending
    FROM leave_balances lb JOIN leave_types lt ON lt.id = lb.leave_type_id
    WHERE lb.employee_id = ? AND lb.fy_start_year = ? AND lt.is_active = 1 ORDER BY lt.is_paid DESC, lt.name`, [employeeId, year]);
  return rows.map((b) => ({
    ...b,
    available: D(b.opening).plus(b.accrued).plus(b.adjusted).minus(b.used).toFixed(2),
  }));
}

export async function changeUsed(conn: Exec, employeeId: number, leaveTypeId: number, fromDate: string, days: string | number, sign: 1 | -1) {
  const { fyStartMonth } = await getSetting('financial');
  const fy = fyStartYear(fromDate, fyStartMonth);
  await ensureBalances(employeeId, fy, conn);
  await execute(`UPDATE leave_balances SET used = used + ? WHERE employee_id = ? AND leave_type_id = ? AND fy_start_year = ?`,
    [D(days).times(sign).toFixed(2), employeeId, leaveTypeId, fy], conn);
}

