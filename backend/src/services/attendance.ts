import type { PoolConnection } from 'mysql2/promise';
import { pool, query, queryOne } from '../db/pool.js';
import { dayOfWeek, eachDay, maxDate, minDate, todayIST } from '../utils/dates.js';
import { cid } from '../tenancy.js';

type Exec = PoolConnection | typeof pool;

export interface Schedule { id: number; name: string; start_time: string; end_time: string; grace_minutes: number; half_day_minutes: number; full_day_minutes: number; weekly_offs: number[] }

export async function scheduleFor(employeeId: number, conn: Exec = pool): Promise<Schedule> {
  const s = await queryOne<any>(`SELECT ws.* FROM work_schedules ws LEFT JOIN employees e ON e.id = ? AND e.company_id = ws.company_id
     WHERE ws.company_id = ? AND (ws.id = e.work_schedule_id OR ws.is_default = 1)
     ORDER BY COALESCE(ws.id = e.work_schedule_id, 0) DESC LIMIT 1`, [employeeId, cid()], conn);
  const fallback = { id: 0, name: 'Default', start_time: '09:30:00', end_time: '18:30:00', grace_minutes: 15, half_day_minutes: 240, full_day_minutes: 480, weekly_offs: '0,6' };
  const row = s ?? fallback;
  return { ...row, weekly_offs: String(row.weekly_offs ?? '').split(',').filter((x: string) => x !== '').map(Number) };
}

export async function holidaysBetween(from: string, to: string, conn: Exec = pool): Promise<string[]> {
  const rows = await query<{ holiday_date: string }>("SELECT holiday_date FROM holidays WHERE company_id = ? AND holiday_date BETWEEN ? AND ? AND type <> 'optional'", [cid(), from, to], conn);
  return rows.map((r) => r.holiday_date);
}

export function nonWorkingSet(from: string, to: string, weeklyOffs: number[], holidays: string[]): Set<string> {
  const hs = new Set(holidays);
  return new Set(eachDay(from, to).filter((d) => weeklyOffs.includes(dayOfWeek(d)) || hs.has(d)));
}

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

/** Derives status, work minutes, late arrival and early exit from check-in/out times and the schedule. */
export function evaluateDay(checkIn: string | null, checkOut: string | null, s: Schedule) {
  if (!checkIn) return { status: 'absent' as const, work_minutes: 0, is_late: 0, is_early_exit: 0 };
  const inMin = toMin(checkIn.slice(11, 16));
  const late = inMin > toMin(s.start_time) + s.grace_minutes ? 1 : 0;
  if (!checkOut) return { status: 'present' as const, work_minutes: 0, is_late: late, is_early_exit: 0 };
  const outMin = toMin(checkOut.slice(11, 16));
  const worked = Math.max(0, outMin - inMin);
  const early = outMin < toMin(s.end_time) ? 1 : 0;
  const status = worked >= s.full_day_minutes ? 'present' : worked >= s.half_day_minutes ? 'half_day' : 'absent';
  return { status: status as 'present' | 'half_day' | 'absent', work_minutes: worked, is_late: late, is_early_exit: early };
}

/**
 * Loss-of-pay days for an employee in a date range: date -> fraction.
 * Sources: attendance marked absent / half-day and approved unpaid leave.
 * In 'strict' mode, past working days with no attendance and no approved leave also count as absent.
 */
export async function lopDaysFor(employeeId: number, from: string, to: string, mode: 'lop_only' | 'strict', conn: Exec = pool): Promise<Record<string, number>> {
  const s = await scheduleFor(employeeId, conn);
  const off = nonWorkingSet(from, to, s.weekly_offs, await holidaysBetween(from, to, conn));
  const out: Record<string, number> = {};
  const add = (d: string, f: number) => { if (!off.has(d)) out[d] = Math.min(1, (out[d] ?? 0) + f); };

  const att = await query<{ att_date: string; status: string }>(
    "SELECT att_date, status FROM attendance_records WHERE employee_id = ? AND company_id = ? AND att_date BETWEEN ? AND ?", [employeeId, cid(), from, to], conn);
  const attMap = new Map(att.map((a) => [a.att_date, a.status]));
  for (const a of att) {
    if (a.status === 'absent') add(a.att_date, 1);
    if (a.status === 'half_day') add(a.att_date, 0.5);
  }

  const leaves = await query<any>(`SELECT lr.from_date, lr.to_date, lr.half_day, lt.is_paid FROM leave_requests lr
     JOIN leave_types lt ON lt.id = lr.leave_type_id
     WHERE lr.employee_id = ? AND lr.company_id = ? AND lr.status = 'approved' AND lr.from_date <= ? AND lr.to_date >= ?`, [employeeId, cid(), to, from], conn);
  const onLeave = new Set<string>();
  for (const l of leaves) {
    for (const d of eachDay(maxDate(l.from_date, from), minDate(l.to_date, to))) {
      onLeave.add(d);
      if (!l.is_paid) {
        // an unpaid leave replaces an "absent" mark for the same day rather than doubling it
        if (attMap.get(d) === 'absent') continue;
        add(d, l.half_day !== 'none' ? 0.5 : 1);
      } else if (attMap.get(d) === 'absent') {
        delete out[d]; // approved paid leave overrides an absent mark
      }
    }
  }

  if (mode === 'strict') {
    const emp = await queryOne<{ date_of_joining: string }>('SELECT date_of_joining FROM employees WHERE id = ? AND company_id = ?', [employeeId, cid()], conn);
    const last = minDate(to, todayIST());
    for (const d of eachDay(maxDate(from, emp?.date_of_joining ?? from), last)) {
      if (!off.has(d) && !attMap.has(d) && !onLeave.has(d)) add(d, 1);
    }
  }
  return out;
}
