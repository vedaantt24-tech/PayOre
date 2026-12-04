import { Router } from 'express';
import { query, queryOne } from '../db/pool.js';
import { can } from '../middleware/auth.js';
import { canAct } from '../services/approvals.js';
import { balancesFor } from '../services/leave.js';
import { getSetting } from '../services/settings.js';
import { addDays, addMonths, monthLabel, todayIST } from '../utils/dates.js';
import { syncExitedEmployees } from './employees.js';
import { cid } from '../tenancy.js';

const CO = () => { const id = cid(); if (!Number.isInteger(id)) throw new Error('bad company'); return String(id); };

const r = Router();

async function myApprovalCount(user: any) {
  const pending = await query<any>("SELECT * FROM approval_requests WHERE status = 'pending' AND company_id = ?", [cid()]);
  let n = 0;
  for (const p of pending) if (await canAct(user, p)) n++;
  return n;
}

r.get('/', async (req, res) => {
  const today = todayIST();
  const month = `${today.slice(0, 7)}-01`;
  const user = req.user!;
  const out: any = { today, approvalsForMe: await myApprovalCount(user) };

  if (user.employeeId) {
    const empId = user.employeeId;
    out.me = {
      attendance: await queryOne('SELECT * FROM attendance_records WHERE employee_id = ? AND att_date = ?', [empId, today]),
      leaveBalances: (await balancesFor(empId)).map((b: any) => ({ code: b.code, name: b.name, available: b.available, is_paid: b.is_paid })),
      latestPayslip: await queryOne(`SELECT ps.id, ps.period_month, pr.net_pay, pr.gross_earnings FROM payslips ps JOIN payroll_records pr ON pr.id = ps.payroll_record_id
        WHERE ps.employee_id = ? AND ps.is_current = 1 AND ps.is_void = 0 ORDER BY ps.period_month DESC LIMIT 1`, [empId]),
      pendingLeaves: Number((await queryOne<any>("SELECT COUNT(*) AS n FROM leave_requests WHERE employee_id = ? AND status IN ('pending_manager','pending_hr')", [empId]))?.n ?? 0),
      pendingClaims: Number((await queryOne<any>("SELECT COUNT(*) AS n FROM reimbursements WHERE employee_id = ? AND status IN ('pending_manager','pending_finance')", [empId]))?.n ?? 0),
      upcomingHolidays: await query('SELECT holiday_date, name FROM holidays WHERE company_id = ? AND holiday_date >= ? ORDER BY holiday_date LIMIT 4', [cid(), today]),
    };
  }

  if (!can(req, 'dashboard.company')) return res.json(out);
  await syncExitedEmployees();
  const showPay = can(req, 'payroll.view');

  const counts = await queryOne<any>(`SELECT COUNT(*) AS total, SUM(status = 'active') AS active, SUM(status = 'onboarding') AS onboarding, SUM(status = 'on_notice') AS on_notice,
      SUM(date_of_joining >= ? AND status <> 'inactive') AS new_joiners FROM employees WHERE company_id = ${CO()} AND status <> 'exited' AND status <> 'inactive'`, [month]);
  const onLeave = await queryOne<any>("SELECT COUNT(DISTINCT employee_id) AS n FROM leave_requests WHERE company_id = ? AND status = 'approved' AND ? BETWEEN from_date AND to_date", [cid(), today]);
  const att = await queryOne<any>(`SELECT SUM(status = 'present') AS present, SUM(status = 'half_day') AS half_day, SUM(status = 'absent') AS absent, SUM(is_late) AS late, COUNT(*) AS marked
    FROM attendance_records WHERE company_id = ${CO()} AND att_date = ?`, [today]);
  const activeForAtt = Number(counts?.active ?? 0) + Number(counts?.on_notice ?? 0) + Number(counts?.onboarding ?? 0);
  const pendingLeave = await queryOne<any>("SELECT COUNT(*) AS n FROM leave_requests WHERE company_id = ? AND status IN ('pending_manager','pending_hr')", [cid()]);
  const pendingReimb = await queryOne<any>("SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS amount FROM reimbursements WHERE company_id = ? AND status IN ('pending_manager','pending_finance')", [cid()]);
  const departments = await query(`SELECT COALESCE(d.name, 'Unassigned') AS name, COUNT(*) AS value FROM employees e LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.company_id = ${CO()} AND e.status IN ('active','onboarding','on_notice') GROUP BY d.name ORDER BY value DESC`);

  // birthdays & work anniversaries in the next 30 days (handles year wrap)
  const days = Array.from({ length: 31 }, (_, i) => addDays(today, i).slice(5));
  const celebrations = (await query<any>(`SELECT id, employee_code, CONCAT(first_name,' ',COALESCE(last_name,'')) AS name, date_of_birth, date_of_joining FROM employees
    WHERE company_id = ${CO()} AND status IN ('active','onboarding','on_notice') AND (DATE_FORMAT(date_of_birth, '%m-%d') IN (?) OR DATE_FORMAT(date_of_joining, '%m-%d') IN (?))`, [days, days]))
    .flatMap((e) => {
      const items: any[] = [];
      if (e.date_of_birth && days.includes(e.date_of_birth.slice(5))) items.push({ type: 'birthday', name: e.name, id: e.id, day: e.date_of_birth.slice(5), offset: days.indexOf(e.date_of_birth.slice(5)) });
      const annYear = Number(today.slice(0, 4)) + (e.date_of_joining.slice(5) < today.slice(5) ? 1 : 0);
      const years = annYear - Number(e.date_of_joining.slice(0, 4));
      if (days.includes(e.date_of_joining.slice(5)) && years > 0) items.push({ type: 'anniversary', name: e.name, id: e.id, day: e.date_of_joining.slice(5), years, offset: days.indexOf(e.date_of_joining.slice(5)) });
      return items;
    }).sort((a, b) => a.offset - b.offset).slice(0, 8);

  const activity = await query("SELECT id, user_email, action, module, record_id, created_at FROM audit_logs WHERE company_id = ? AND action NOT IN ('login','logout','check_in','check_out','download') ORDER BY id DESC LIMIT 8", [cid()]);

  const reminders: { level: 'info' | 'warning' | 'danger'; text: string; link: string }[] = [];
  const { payrollDay } = await getSetting('payroll');
  const curRun = await queryOne<any>('SELECT * FROM payroll_runs WHERE company_id = ? AND active_period = ?', [cid(), month]);
  const prevRun = await queryOne<any>('SELECT * FROM payroll_runs WHERE company_id = ? AND active_period = ?', [cid(), addMonths(month, -1)]);
  if (showPay) {
    if (!prevRun) reminders.push({ level: 'warning', text: `Payroll for ${monthLabel(addMonths(month, -1))} has not been run`, link: '/payroll' });
    else if (prevRun.status !== 'finalized') reminders.push({ level: 'warning', text: `Payroll for ${monthLabel(prevRun.period_month)} is ${prevRun.status.replace('_', ' ')}`, link: `/payroll/runs/${prevRun.id}` });
    if (!curRun && Number(today.slice(8, 10)) >= payrollDay) reminders.push({ level: 'info', text: `It's past payroll day (${payrollDay}). Start payroll for ${monthLabel(month)}.`, link: '/payroll' });
  }
  if (can(req, 'compliance.manage')) {
    const due = await query<any>("SELECT compliance_type, due_date, amount_estimated FROM compliance_records WHERE company_id = ? AND status = 'pending' AND due_date <= ? ORDER BY due_date LIMIT 5", [cid(), addDays(today, 15)]);
    for (const d of due) reminders.push({ level: d.due_date < today ? 'danger' : 'warning', text: `${d.compliance_type.replace('_', ' ')} payment of ₹${Number(d.amount_estimated).toLocaleString('en-IN', { maximumFractionDigits: 0 })} ${d.due_date < today ? 'was due' : 'is due'} on ${d.due_date.split('-').reverse().join('-')}`, link: '/tax?tab=compliance' });
  }
  if (Number(counts?.onboarding ?? 0) > 0) reminders.push({ level: 'info', text: `${counts.onboarding} employee(s) are still in onboarding`, link: '/employees?status=onboarding' });
  if (showPay) {
    const noSalary = await queryOne<any>(`SELECT COUNT(*) AS n FROM employees e WHERE e.company_id = ${CO()} AND e.status IN ('active','onboarding','on_notice')
      AND NOT EXISTS (SELECT 1 FROM employee_salary_assignments a WHERE a.employee_id = e.id AND a.status = 'active')`);
    if (Number(noSalary?.n) > 0) reminders.push({ level: 'warning', text: `${noSalary.n} employee(s) have no salary assigned`, link: '/payroll/salaries' });
  }
  if (out.approvalsForMe > 0) reminders.push({ level: 'info', text: `${out.approvalsForMe} request(s) are waiting for your approval`, link: '/approvals' });

  out.company = {
    employees: { total: Number(counts?.total ?? 0), active: Number(counts?.active ?? 0), onboarding: Number(counts?.onboarding ?? 0), onNotice: Number(counts?.on_notice ?? 0), newJoiners: Number(counts?.new_joiners ?? 0), onLeaveToday: Number(onLeave?.n ?? 0) },
    attendanceToday: { present: Number(att?.present ?? 0), halfDay: Number(att?.half_day ?? 0), absent: Number(att?.absent ?? 0), late: Number(att?.late ?? 0), notMarked: Math.max(0, activeForAtt - Number(att?.marked ?? 0) - Number(onLeave?.n ?? 0)) },
    pendingLeave: Number(pendingLeave?.n ?? 0),
    pendingReimbursements: { count: Number(pendingReimb?.n ?? 0), amount: pendingReimb?.amount ?? '0' },
    departments, celebrations, activity, reminders,
  };
  if (showPay) {
    const trend = await query<any>(`SELECT period_month, total_gross, total_net, total_deductions, employee_count, status FROM payroll_runs
      WHERE company_id = ${CO()} AND status <> 'reversed' AND period_month >= ? ORDER BY period_month`, [addMonths(month, -11)]);
    const latest = curRun ?? prevRun;
    out.company.payroll = {
      current: latest ? { id: latest.id, month: latest.period_month, status: latest.status, net: latest.total_net, gross: latest.total_gross, employees: latest.employee_count } : null,
      pendingRuns: Number((await queryOne<any>("SELECT COUNT(*) AS n FROM payroll_runs WHERE company_id = ? AND status IN ('draft','calculated','pending_approval','approved')", [cid()]))?.n ?? 0),
      unpaid: Number((await queryOne<any>("SELECT COUNT(*) AS n FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id WHERE pr.company_id = ? AND r.status = 'finalized' AND pr.is_void = 0 AND pr.payment_status <> 'paid'", [cid()]))?.n ?? 0),
      trend: trend.map((t) => ({ month: t.period_month, label: monthLabel(t.period_month).replace(/ (\d{2})(\d{2})$/, " '$2"), gross: Number(t.total_gross), net: Number(t.total_net), deductions: Number(t.total_deductions), status: t.status })),
    };
  }
  res.json(out);
});

export default r;
