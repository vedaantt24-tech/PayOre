import { Router } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import { assertEmployeeAccess, can, requireEmployeeLink, requirePerm } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { cancelApproval, createApproval, registerApprovalHandler } from '../services/approvals.js';
import { balancesFor, changeUsed, countLeaveDays, ensureBalances } from '../services/leave.js';
import { getSetting } from '../services/settings.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/http.js';
import { idParam, zDate } from '../utils/validate.js';
import { D } from '../utils/money.js';
import { fyStartYear, monthEnd, todayIST } from '../utils/dates.js';
import { cid } from '../tenancy.js';
import { ownEmployee } from './employees.js';
import { trackUsage } from '../services/usage.js';

const r = Router();

// ---------- leave types / policies ----------
r.get('/types', async (req, res) => {
  const all = req.query.all === 'true' && can(req, 'leave.manage');
  res.json(await query(`SELECT * FROM leave_types WHERE company_id = ? ${all ? '' : 'AND is_active = 1'} ORDER BY is_paid DESC, name`, [cid()]));
});
const typeSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{1,20}$/, 'Use letters/numbers only'),
  name: z.string().trim().min(2).max(100),
  is_paid: z.boolean(), annual_quota: z.coerce.number().min(0).max(365),
  accrual_type: z.enum(['annual', 'monthly', 'none']), carry_forward: z.boolean(), max_carry_forward: z.coerce.number().min(0).max(365),
  requires_hr_approval: z.boolean(), allow_negative: z.boolean(), is_active: z.boolean().default(true),
});
const typeCols = (b: z.infer<typeof typeSchema>) => [b.code, b.name, +b.is_paid, b.annual_quota, b.accrual_type, +b.carry_forward, b.max_carry_forward, +b.requires_hr_approval, +b.allow_negative, +b.is_active];
r.post('/types', requirePerm('leave.manage'), async (req, res) => {
  const b = typeSchema.parse(req.body);
  const ins = await execute('INSERT INTO leave_types (company_id, code, name, is_paid, annual_quota, accrual_type, carry_forward, max_carry_forward, requires_hr_approval, allow_negative, is_active) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [cid(), ...typeCols(b)]);
  await audit(req, { action: 'create', module: 'leave_types', recordId: ins.insertId, newValue: b });
  res.status(201).json({ id: ins.insertId });
});
r.put('/types/:id', requirePerm('leave.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = typeSchema.parse(req.body);
  const old = await queryOne('SELECT * FROM leave_types WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!old) throw notFound('Leave type');
  await execute('UPDATE leave_types SET code=?, name=?, is_paid=?, annual_quota=?, accrual_type=?, carry_forward=?, max_carry_forward=?, requires_hr_approval=?, allow_negative=?, is_active=? WHERE id = ? AND company_id = ?', [...typeCols(b), id, cid()]);
  await audit(req, { action: 'update', module: 'leave_types', recordId: id, oldValue: old, newValue: b });
  res.json({ ok: true });
});

// ---------- balances ----------
r.get('/balances', async (req, res) => {
  const employeeId = req.query.employeeId ? idParam(req.query.employeeId) : requireEmployeeLink(req);
  await assertEmployeeAccess(req, employeeId, 'leave.view_all');
  res.json(await balancesFor(employeeId, req.query.fy ? Number(req.query.fy) : undefined));
});

r.post('/balances/adjust', requirePerm('leave.manage'), async (req, res) => {
  const b = z.object({ employee_id: z.number().int().positive(), leave_type_id: z.number().int().positive(), days: z.coerce.number().min(-365).max(365).refine((v) => v !== 0, 'Enter a non-zero number of days'), reason: z.string().trim().min(3).max(255) }).parse(req.body);
  await ownEmployee(b.employee_id);
  if (!(await queryOne('SELECT id FROM leave_types WHERE id = ? AND company_id = ?', [b.leave_type_id, cid()]))) throw badRequest('Invalid leave type');
  const { fyStartMonth } = await getSetting('financial');
  const fy = fyStartYear(todayIST(), fyStartMonth);
  await ensureBalances(b.employee_id, fy);
  await execute('UPDATE leave_balances SET adjusted = adjusted + ? WHERE employee_id = ? AND leave_type_id = ? AND fy_start_year = ?', [b.days, b.employee_id, b.leave_type_id, fy]);
  await audit(req, { action: 'adjust_balance', module: 'leave', recordId: b.employee_id, newValue: b });
  res.json({ ok: true });
});

r.post('/balances/recalculate', requirePerm('leave.manage'), async (req, res) => {
  const emps = await query<{ id: number }>("SELECT id FROM employees WHERE company_id = ? AND status IN ('active','onboarding','on_notice')", [cid()]);
  for (const e of emps) await ensureBalances(e.id);
  await audit(req, { action: 'recalculate_balances', module: 'leave', newValue: { employees: emps.length } });
  res.json({ ok: true, employees: emps.length });
});

// ---------- requests ----------
r.get('/requests', async (req, res) => {
  const scope = String(req.query.scope ?? 'mine');
  const params: unknown[] = [cid()]; let w = 'WHERE lr.company_id = ?';
  if (scope === 'mine') { w += ' AND lr.employee_id = ?'; params.push(requireEmployeeLink(req)); }
  else if (scope === 'all') { if (!can(req, 'leave.view_all')) throw forbidden(); }
  else if (scope === 'team') { if (!can(req, 'team.manage')) throw forbidden(); w += ' AND e.manager_id = ?'; params.push(req.user!.employeeId ?? 0); }
  else throw badRequest('Unknown scope');
  if (req.query.status) { w += ' AND lr.status = ?'; params.push(String(req.query.status)); }
  if (req.query.employee_id) { w += ' AND lr.employee_id = ?'; params.push(Number(req.query.employee_id)); }
  if (req.query.department_id) { w += ' AND e.department_id = ?'; params.push(Number(req.query.department_id)); }
  if (req.query.from) { w += ' AND lr.to_date >= ?'; params.push(String(req.query.from)); }
  if (req.query.to) { w += ' AND lr.from_date <= ?'; params.push(String(req.query.to)); }
  res.json(await query(`SELECT lr.*, lt.name AS leave_type, lt.code AS leave_code, lt.is_paid, e.employee_code,
      CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, d.name AS department_name,
      (SELECT ar.id FROM approval_requests ar WHERE ar.request_type = 'leave' AND ar.reference_id = lr.id AND ar.status = 'pending' LIMIT 1) AS approval_id
    FROM leave_requests lr JOIN leave_types lt ON lt.id = lr.leave_type_id JOIN employees e ON e.id = lr.employee_id
    LEFT JOIN departments d ON d.id = e.department_id ${w} ORDER BY lr.created_at DESC LIMIT 500`, params));
});

const applySchema = z.object({
  employee_id: z.number().int().positive().optional(),
  leave_type_id: z.number().int().positive(),
  from_date: zDate, to_date: zDate,
  half_day: z.enum(['none', 'first_half', 'second_half']).default('none'),
  reason: z.string().trim().min(3, 'Please give a reason').max(500),
});

r.post('/requests', async (req, res) => {
  const b = applySchema.parse(req.body);
  let employeeId: number;
  if (b.employee_id && b.employee_id !== req.user!.employeeId) {
    if (!can(req, 'leave.manage')) throw forbidden('Only HR can apply leave on behalf of another employee');
    employeeId = b.employee_id;
  } else employeeId = requireEmployeeLink(req);
  if (b.to_date < b.from_date) throw badRequest('End date cannot be before start date');
  if (b.half_day !== 'none' && b.from_date !== b.to_date) throw badRequest('Half-day leave must be for a single day');
  const emp = await queryOne<any>('SELECT id, first_name, last_name, date_of_joining, exit_date, status FROM employees WHERE id = ? AND company_id = ?', [employeeId, cid()]);
  if (!emp) throw notFound('Employee');
  if (b.from_date < emp.date_of_joining) throw badRequest('Leave cannot start before the joining date');
  if (emp.exit_date && b.to_date > emp.exit_date) throw badRequest('Leave cannot extend beyond the exit date');
  const type = await queryOne<any>('SELECT * FROM leave_types WHERE id = ? AND company_id = ? AND is_active = 1', [b.leave_type_id, cid()]);
  if (!type) throw badRequest('Invalid leave type');
  const days = await countLeaveDays(employeeId, b.from_date, b.to_date, b.half_day);
  if (days <= 0) throw badRequest('The selected dates fall on weekly offs or holidays only');
  const overlap = await queryOne(`SELECT id FROM leave_requests WHERE employee_id = ? AND status IN ('pending_manager','pending_hr','approved')
    AND from_date <= ? AND to_date >= ?`, [employeeId, b.to_date, b.from_date]);
  if (overlap) throw conflict('You already have leave applied for some of these dates');
  if (type.is_paid && !type.allow_negative) {
    const { fyStartMonth } = await getSetting('financial');
    const bal = (await balancesFor(employeeId, fyStartYear(b.from_date, fyStartMonth))).find((x: any) => x.leave_type_id === type.id);
    const usable = D(bal?.available ?? 0).minus(bal?.pending ?? 0);
    if (usable.lt(days)) throw badRequest(`Insufficient ${type.name} balance: ${usable.toFixed(1)} day(s) available, ${days} requested`);
  }
  const id = await withTransaction(async (conn) => {
    const ins = await execute('INSERT INTO leave_requests (employee_id, leave_type_id, from_date, to_date, half_day, days, reason) VALUES (?,?,?,?,?,?,?)',
      [employeeId, type.id, b.from_date, b.to_date, b.half_day, days, b.reason], conn);
    const steps: ('manager' | 'hr')[] = type.requires_hr_approval ? ['manager', 'hr'] : ['manager'];
    const a = await createApproval(conn, { type: 'leave', referenceId: ins.insertId, employeeId, requestedBy: req.user!.id,
      title: `${type.name}: ${emp.first_name} ${emp.last_name ?? ''}, ${b.from_date} to ${b.to_date} (${days} day${days === 1 ? '' : 's'})`, steps, data: { ...b, days } });
    if (a.step === 'hr') await execute("UPDATE leave_requests SET status = 'pending_hr' WHERE id = ?", [ins.insertId], conn);
    await trackUsage(cid(), 'leave_requests');
    await audit(req, { action: 'apply', module: 'leave', recordId: ins.insertId, newValue: { ...b, employeeId, days } }, conn);
    return ins.insertId;
  });
  res.status(201).json({ id, days });
});

r.post('/requests/:id/cancel', async (req, res) => {
  const id = idParam(req.params.id);
  const lr = await queryOne<any>('SELECT * FROM leave_requests WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!lr) throw notFound('Leave request');
  const own = lr.employee_id === req.user!.employeeId;
  if (!own && !can(req, 'leave.manage')) throw forbidden();
  if (!['pending_manager', 'pending_hr', 'approved'].includes(lr.status)) throw badRequest('This request cannot be cancelled');
  if (lr.status === 'approved') {
    if (own && !can(req, 'leave.manage') && lr.from_date <= todayIST()) throw badRequest('Approved leave that has started can only be cancelled by HR');
    const locked = await queryOne(`SELECT pr.id FROM payroll_records pr JOIN payroll_runs r2 ON r2.id = pr.payroll_run_id
      WHERE pr.employee_id = ? AND pr.is_void = 0 AND r2.status = 'finalized' AND pr.period_month BETWEEN ? AND ?`, [lr.employee_id, `${lr.from_date.slice(0, 7)}-01`, `${lr.to_date.slice(0, 7)}-01`]);
    if (locked) throw conflict('Payroll covering this leave is finalized; it cannot be cancelled');
  }
  await withTransaction(async (conn) => {
    await execute("UPDATE leave_requests SET status = 'cancelled' WHERE id = ?", [id], conn);
    if (lr.status === 'approved') await changeUsed(conn, lr.employee_id, lr.leave_type_id, lr.from_date, lr.days, -1);
    else await cancelApproval(conn, 'leave', id, req.user!.id);
    await audit(req, { action: 'cancel', module: 'leave', recordId: id, oldValue: { status: lr.status } }, conn);
  });
  res.json({ ok: true });
});

registerApprovalHandler('leave', {
  link: () => '/leave',
  onStep: async (conn, id, next, actor) => {
    if (next === 'hr') await execute("UPDATE leave_requests SET status = 'pending_hr', manager_action_by = ?, manager_action_at = NOW() WHERE id = ?", [actor.id, id], conn);
  },
  onApproved: async (conn, id, actor) => {
    const lr = await queryOne<any>('SELECT * FROM leave_requests WHERE id = ?', [id], conn);
    const col = lr.status === 'pending_hr' ? 'hr_action' : 'manager_action';
    await execute(`UPDATE leave_requests SET status = 'approved', ${col}_by = ?, ${col}_at = NOW() WHERE id = ?`, [actor.id, id], conn);
    await changeUsed(conn, lr.employee_id, lr.leave_type_id, lr.from_date, lr.days, 1);
  },
  onRejected: async (conn, id, actor, comment) => {
    const lr = await queryOne<any>('SELECT status FROM leave_requests WHERE id = ?', [id], conn);
    const col = lr.status === 'pending_hr' ? 'hr_action' : 'manager_action';
    await execute(`UPDATE leave_requests SET status = 'rejected', rejection_reason = ?, ${col}_by = ?, ${col}_at = NOW() WHERE id = ?`, [comment, actor.id, id], conn);
  },
});

// ---------- calendar ----------
r.get('/calendar', async (req, res) => {
  const from = `${String(req.query.month ?? todayIST()).slice(0, 7)}-01`; const to = monthEnd(from);
  const params: unknown[] = [to, from, cid()]; let w = ' AND lr.company_id = ?';
  if (!can(req, 'leave.view_all')) {
    // team members (for managers) plus own leave
    w += ' AND (e.manager_id = ? OR e.id = ?)'; params.push(req.user!.employeeId ?? 0, req.user!.employeeId ?? 0);
  }
  if (req.query.department_id) { w += ' AND e.department_id = ?'; params.push(Number(req.query.department_id)); }
  const leaves = await query(`SELECT lr.id, lr.employee_id, lr.from_date, lr.to_date, lr.half_day, lr.days, lr.status, lt.name AS leave_type, lt.code AS leave_code,
      CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name FROM leave_requests lr
      JOIN leave_types lt ON lt.id = lr.leave_type_id JOIN employees e ON e.id = lr.employee_id
      WHERE lr.status IN ('approved','pending_manager','pending_hr') AND lr.from_date <= ? AND lr.to_date >= ? ${w} ORDER BY lr.from_date`, params);
  const holidays = await query('SELECT holiday_date, name, type FROM holidays WHERE company_id = ? AND holiday_date BETWEEN ? AND ?', [cid(), from, to]);
  res.json({ month: from, leaves, holidays });
});

export default r;
