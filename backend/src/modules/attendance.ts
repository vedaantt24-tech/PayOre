import { Router } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import { assertEmployeeAccess, can, requireEmployeeLink, requirePerm } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { audit } from '../services/audit.js';
import { evaluateDay, holidaysBetween, nonWorkingSet, scheduleFor } from '../services/attendance.js';
import { cancelApproval, createApproval, registerApprovalHandler } from '../services/approvals.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/http.js';
import { idParam, zDate } from '../utils/validate.js';
import { isDate, monthEnd, nowIST, todayIST } from '../utils/dates.js';
import { cid } from '../tenancy.js';
import { ownEmployee } from './employees.js';
import { requireFeature } from '../services/entitlements.js';
import { trackUsage } from '../services/usage.js';

const r = Router();
const STATUSES = ['present', 'absent', 'half_day', 'on_leave', 'holiday', 'weekly_off'] as const;

async function assertNotLocked(employeeId: number, date: string) {
  const locked = await queryOne(`SELECT pr.id FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id
    WHERE pr.employee_id = ? AND pr.period_month = ? AND pr.is_void = 0 AND r.status = 'finalized'`, [employeeId, `${date.slice(0, 7)}-01`]);
  if (locked) throw conflict('Payroll for this month is finalized. Attendance can no longer be changed for this employee.');
}

async function upsertRecord(employeeId: number, date: string, data: { check_in: string | null; check_out: string | null; status?: string; source: string; remarks?: string | null }, conn?: any) {
  const s = await scheduleFor(employeeId, conn);
  const ev = evaluateDay(data.check_in, data.check_out, s);
  const status = data.status ?? ev.status;
  await execute(`INSERT INTO attendance_records (employee_id, att_date, check_in, check_out, work_minutes, status, is_late, is_early_exit, source, remarks)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE check_in=VALUES(check_in), check_out=VALUES(check_out), work_minutes=VALUES(work_minutes), status=VALUES(status),
       is_late=VALUES(is_late), is_early_exit=VALUES(is_early_exit), source=VALUES(source), remarks=VALUES(remarks)`,
    [employeeId, date, data.check_in, data.check_out, ev.work_minutes, status, ev.is_late, ev.is_early_exit, data.source, data.remarks ?? null], conn);
}

// ---------- self check-in / check-out ----------
r.get('/today', async (req, res) => {
  const empId = req.user!.employeeId;
  if (!empId) return res.json({ linked: false });
  const today = todayIST();
  const rec = await queryOne('SELECT * FROM attendance_records WHERE employee_id = ? AND att_date = ?', [empId, today]);
  const s = await scheduleFor(empId);
  const off = nonWorkingSet(today, today, s.weekly_offs, await holidaysBetween(today, today));
  res.json({ linked: true, date: today, record: rec, schedule: s, isNonWorking: off.has(today) });
});

r.post('/check-in', async (req, res) => {
  const empId = requireEmployeeLink(req);
  const today = todayIST();
  const existing = await queryOne<any>('SELECT check_in FROM attendance_records WHERE employee_id = ? AND att_date = ?', [empId, today]);
  if (existing?.check_in) throw conflict('You have already checked in today');
  await upsertRecord(empId, today, { check_in: nowIST(), check_out: null, source: 'self' });
  await audit(req, { action: 'check_in', module: 'attendance', recordId: empId });
  res.json({ ok: true });
});

r.post('/check-out', async (req, res) => {
  const empId = requireEmployeeLink(req);
  const today = todayIST();
  const existing = await queryOne<any>('SELECT check_in, check_out FROM attendance_records WHERE employee_id = ? AND att_date = ?', [empId, today]);
  if (!existing?.check_in) throw badRequest('Please check in first');
  if (existing.check_out) throw conflict('You have already checked out today');
  await upsertRecord(empId, today, { check_in: existing.check_in, check_out: nowIST(), source: 'self' });
  await audit(req, { action: 'check_out', module: 'attendance', recordId: empId });
  res.json({ ok: true });
});

// ---------- employee calendar / history ----------
r.get('/records', async (req, res) => {
  const employeeId = req.query.employeeId ? idParam(req.query.employeeId) : requireEmployeeLink(req);
  await assertEmployeeAccess(req, employeeId, 'attendance.view_all');
  const month = String(req.query.month ?? todayIST().slice(0, 7));
  const from = `${month.slice(0, 7)}-01`; const to = monthEnd(from);
  const records = await query('SELECT * FROM attendance_records WHERE employee_id = ? AND att_date BETWEEN ? AND ? ORDER BY att_date', [employeeId, from, to]);
  const holidays = await query('SELECT holiday_date, name, type FROM holidays WHERE company_id = ? AND holiday_date BETWEEN ? AND ? ORDER BY holiday_date', [cid(), from, to]);
  const leaves = await query(`SELECT lr.from_date, lr.to_date, lr.half_day, lr.status, lt.name AS leave_type, lt.is_paid FROM leave_requests lr
    JOIN leave_types lt ON lt.id = lr.leave_type_id WHERE lr.employee_id = ? AND lr.status IN ('approved','pending_manager','pending_hr')
    AND lr.from_date <= ? AND lr.to_date >= ?`, [employeeId, to, from]);
  const s = await scheduleFor(employeeId);
  const summary = { present: 0, absent: 0, half_day: 0, late: 0, early: 0, minutes: 0 };
  for (const rec of records as any[]) {
    if (rec.status === 'present') summary.present++;
    if (rec.status === 'absent') summary.absent++;
    if (rec.status === 'half_day') summary.half_day++;
    summary.late += rec.is_late; summary.early += rec.is_early_exit; summary.minutes += rec.work_minutes;
  }
  res.json({ month: from, records, holidays, leaves, weeklyOffs: s.weekly_offs, schedule: s, summary });
});

// ---------- daily register ----------
r.get('/daily', async (req, res) => {
  const all = can(req, 'attendance.view_all');
  if (!all && !can(req, 'team.manage')) throw forbidden();
  const date = String(req.query.date ?? todayIST());
  if (!isDate(date)) throw badRequest('Invalid date');
  const params: unknown[] = [date, date, date, cid()];
  let w = "WHERE e.status IN ('active','on_notice','onboarding') AND e.date_of_joining <= ? AND e.company_id = ?";
  if (!all) { w += ' AND e.manager_id = ?'; params.push(req.user!.employeeId ?? 0); }
  if (req.query.department_id) { w += ' AND e.department_id = ?'; params.push(String(req.query.department_id)); }
  const rows = await query(`SELECT e.id AS employee_id, e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, d.name AS department_name,
      a.id, a.check_in, a.check_out, a.work_minutes, a.status, a.is_late, a.is_early_exit, a.source, a.remarks,
      (SELECT lt.name FROM leave_requests lr JOIN leave_types lt ON lt.id = lr.leave_type_id WHERE lr.employee_id = e.id AND lr.status = 'approved' AND ? BETWEEN lr.from_date AND lr.to_date LIMIT 1) AS leave_type
    FROM employees e LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN attendance_records a ON a.employee_id = e.id AND a.att_date = ?
    ${w} ORDER BY e.first_name`, params);
  const holiday = await queryOne('SELECT name FROM holidays WHERE company_id = ? AND holiday_date = ?', [cid(), date]);
  res.json({ date, rows, holiday });
});

// ---------- manual edit / bulk / import ----------
const timeOrNull = z.union([z.string().regex(/^\d{2}:\d{2}$/), z.literal(''), z.null()]).optional().transform((v) => v || null);
r.put('/records', requirePerm('attendance.manage'), async (req, res) => {
  const b = z.object({ employee_id: z.number().int().positive(), att_date: zDate, status: z.enum(STATUSES).optional(), check_in: timeOrNull, check_out: timeOrNull, remarks: z.string().max(255).optional().nullable() }).parse(req.body);
  if (b.att_date > todayIST()) throw badRequest('Attendance cannot be recorded for a future date');
  if (b.check_in && b.check_out && b.check_out <= b.check_in) throw badRequest('Check-out must be after check-in');
  await ownEmployee(b.employee_id);
  await assertNotLocked(b.employee_id, b.att_date);
  const old = await queryOne('SELECT * FROM attendance_records WHERE employee_id = ? AND att_date = ?', [b.employee_id, b.att_date]);
  await upsertRecord(b.employee_id, b.att_date, {
    check_in: b.check_in ? `${b.att_date} ${b.check_in}:00` : null, check_out: b.check_out ? `${b.att_date} ${b.check_out}:00` : null,
    status: b.status, source: 'manual', remarks: b.remarks ?? null,
  });
  await audit(req, { action: 'manual_edit', module: 'attendance', recordId: `${b.employee_id}:${b.att_date}`, oldValue: old, newValue: b });
  res.json({ ok: true });
});

r.post('/bulk', requirePerm('attendance.manage'), requireFeature('advanced_attendance'), async (req, res) => {
  const b = z.object({ att_date: zDate, entries: z.array(z.object({ employee_id: z.number().int().positive(), status: z.enum(STATUSES) })).min(1).max(1000) }).parse(req.body);
  if (b.att_date > todayIST()) throw badRequest('Attendance cannot be recorded for a future date');
  const ids = [...new Set(b.entries.map((e) => e.employee_id))];
  const owned = await query<{ n: number }>('SELECT COUNT(*) AS n FROM employees WHERE company_id = ? AND id IN (?)', [cid(), ids]);
  if (Number(owned[0]?.n) !== ids.length) throw badRequest('One or more employees do not exist');
  await withTransaction(async (conn) => {
    for (const e of b.entries) {
      await assertNotLocked(e.employee_id, b.att_date);
      await execute(`INSERT INTO attendance_records (employee_id, att_date, status, source) VALUES (?, ?, ?, 'bulk')
        ON DUPLICATE KEY UPDATE status = VALUES(status), source = 'bulk'`, [e.employee_id, b.att_date, e.status], conn);
    }
    await audit(req, { action: 'bulk_entry', module: 'attendance', recordId: b.att_date, newValue: { count: b.entries.length } }, conn);
    await trackUsage(cid(), 'attendance_records', b.entries.length);
  });
  res.json({ ok: true, count: b.entries.length });
});

function parseCsvLine(line: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

export function normalizeDate(s: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return isDate(s) ? s : null;
  const m = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (m) { const d = `${m[3]}-${m[2]}-${m[1]}`; return isDate(d) ? d : null; }
  return null;
}

/** CSV columns: employee_code,date,check_in,check_out,status  (date as DD-MM-YYYY or YYYY-MM-DD; times HH:MM; status optional) */
r.post('/import', requirePerm('attendance.manage'), requireFeature('advanced_attendance'), upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Please choose a CSV file');
  const text = req.file.buffer.toString('utf8').replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw badRequest('The CSV file has no data rows');
  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idx = (n: string) => header.indexOf(n);
  if (idx('employee_code') < 0 || idx('date') < 0) throw badRequest('CSV must have employee_code and date columns');
  const codes = new Map((await query<any>('SELECT id, employee_code FROM employees WHERE company_id = ?', [cid()])).map((e) => [e.employee_code.toUpperCase(), e.id]));
  const errors: { row: number; error: string }[] = []; const valid: any[] = [];
  const today = todayIST();
  lines.slice(1).forEach((line, i) => {
    const c = parseCsvLine(line); const row = i + 2;
    const empId = codes.get((c[idx('employee_code')] ?? '').toUpperCase());
    const date = normalizeDate(c[idx('date')] ?? '');
    const cin = idx('check_in') >= 0 ? c[idx('check_in')] : ''; const cout = idx('check_out') >= 0 ? c[idx('check_out')] : '';
    const status = idx('status') >= 0 ? (c[idx('status')] || '').toLowerCase().replace(' ', '_') : '';
    if (!empId) return errors.push({ row, error: 'Unknown employee code' });
    if (!date) return errors.push({ row, error: 'Invalid date' });
    if (date > today) return errors.push({ row, error: 'Future date' });
    if ((cin && !/^\d{2}:\d{2}$/.test(cin)) || (cout && !/^\d{2}:\d{2}$/.test(cout))) return errors.push({ row, error: 'Times must be HH:MM' });
    if (status && !(STATUSES as readonly string[]).includes(status)) return errors.push({ row, error: `Unknown status "${status}"` });
    valid.push({ empId, date, cin, cout, status: status || undefined });
  });
  let imported = 0;
  await withTransaction(async (conn) => {
    for (const v of valid) {
      try { await assertNotLocked(v.empId, v.date); } catch { errors.push({ row: 0, error: `${v.date}: payroll finalized, skipped` }); continue; }
      await upsertRecord(v.empId, v.date, { check_in: v.cin ? `${v.date} ${v.cin}:00` : null, check_out: v.cout ? `${v.date} ${v.cout}:00` : null, status: v.status, source: 'import' }, conn);
      imported++;
    }
    await trackUsage(cid(), 'attendance_records', imported);
    await audit(req, { action: 'csv_import', module: 'attendance', newValue: { imported, errors: errors.length, file: req.file!.originalname } }, conn);
  });
  res.json({ imported, errors });
});

// ---------- monthly summary ----------
r.get('/summary', async (req, res) => {
  const all = can(req, 'attendance.view_all');
  if (!all && !can(req, 'team.manage')) throw forbidden();
  const from = `${String(req.query.month ?? todayIST()).slice(0, 7)}-01`; const to = monthEnd(from);
  const params: unknown[] = [from, to, to, from, cid()];
  let w = "WHERE e.status IN ('active','on_notice','onboarding','exited') AND e.date_of_joining <= ? AND (e.exit_date IS NULL OR e.exit_date >= ?) AND e.company_id = ?";
  if (!all) { w += ' AND e.manager_id = ?'; params.push(req.user!.employeeId ?? 0); }
  if (req.query.department_id) { w += ' AND e.department_id = ?'; params.push(String(req.query.department_id)); }
  const rows = await query(`SELECT e.id, e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, d.name AS department_name,
      SUM(a.status = 'present') AS present, SUM(a.status = 'absent') AS absent, SUM(a.status = 'half_day') AS half_day,
      SUM(a.status = 'on_leave') AS on_leave, COALESCE(SUM(a.is_late),0) AS late, COALESCE(SUM(a.is_early_exit),0) AS early_exit,
      ROUND(COALESCE(SUM(a.work_minutes),0) / 60, 1) AS hours
    FROM employees e LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN attendance_records a ON a.employee_id = e.id AND a.att_date BETWEEN ? AND ?
    ${w} GROUP BY e.id ORDER BY e.first_name`, params);
  res.json({ month: from, rows });
});

// ---------- correction requests ----------
r.get('/corrections', async (req, res) => {
  const scope = String(req.query.scope ?? 'mine');
  const params: unknown[] = [cid()]; let w = 'WHERE c.company_id = ?';
  if (scope === 'mine') { w += ' AND c.employee_id = ?'; params.push(requireEmployeeLink(req)); }
  else if (can(req, 'attendance.view_all')) { /* all in company */ }
  else if (can(req, 'team.manage')) { w += ' AND e.manager_id = ?'; params.push(req.user!.employeeId ?? 0); }
  else throw forbidden();
  if (req.query.status) { w += ' AND c.status = ?'; params.push(String(req.query.status)); }
  res.json(await query(`SELECT c.*, e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, u.full_name AS reviewed_by_name,
      (SELECT ar.id FROM approval_requests ar WHERE ar.request_type = 'attendance_correction' AND ar.reference_id = c.id AND ar.status = 'pending' LIMIT 1) AS approval_id
    FROM attendance_adjustments c JOIN employees e ON e.id = c.employee_id LEFT JOIN users u ON u.id = c.reviewed_by
    ${w} ORDER BY c.created_at DESC LIMIT 200`, params));
});

r.post('/corrections', async (req, res) => {
  const empId = requireEmployeeLink(req);
  const b = z.object({ att_date: zDate, requested_check_in: timeOrNull, requested_check_out: timeOrNull, requested_status: z.enum(['present', 'half_day', 'absent']).default('present'), reason: z.string().trim().min(5, 'Please explain the correction').max(500) }).parse(req.body);
  if (b.att_date > todayIST()) throw badRequest('You cannot regularize a future date');
  if (b.requested_check_in && b.requested_check_out && b.requested_check_out <= b.requested_check_in) throw badRequest('Check-out must be after check-in');
  await assertNotLocked(empId, b.att_date);
  const dup = await queryOne("SELECT id FROM attendance_adjustments WHERE employee_id = ? AND att_date = ? AND status = 'pending'", [empId, b.att_date]);
  if (dup) throw conflict('A correction for this date is already pending');
  const id = await withTransaction(async (conn) => {
    const ins = await execute('INSERT INTO attendance_adjustments (employee_id, att_date, requested_check_in, requested_check_out, requested_status, reason) VALUES (?,?,?,?,?,?)',
      [empId, b.att_date, b.requested_check_in, b.requested_check_out, b.requested_status, b.reason], conn);
    await createApproval(conn, { type: 'attendance_correction', referenceId: ins.insertId, employeeId: empId, requestedBy: req.user!.id,
      title: `Attendance correction for ${req.user!.fullName} on ${b.att_date}`, steps: ['manager'], data: b });
    return ins.insertId;
  });
  res.status(201).json({ id });
});

r.post('/corrections/:id/cancel', async (req, res) => {
  const id = idParam(req.params.id);
  const c = await queryOne<any>('SELECT * FROM attendance_adjustments WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!c) throw notFound('Correction');
  if (c.employee_id !== req.user!.employeeId) throw forbidden();
  if (c.status !== 'pending') throw badRequest('Only pending requests can be cancelled');
  await withTransaction(async (conn) => {
    await execute("UPDATE attendance_adjustments SET status = 'cancelled' WHERE id = ?", [id], conn);
    await cancelApproval(conn, 'attendance_correction', id, req.user!.id);
  });
  res.json({ ok: true });
});

registerApprovalHandler('attendance_correction', {
  link: () => '/attendance?tab=corrections',
  onApproved: async (conn, id, actor, comment) => {
    const c = await queryOne<any>('SELECT * FROM attendance_adjustments WHERE id = ? AND company_id = ?', [id, cid()], conn);
    await execute("UPDATE attendance_adjustments SET status='approved', reviewed_by=?, reviewed_at=NOW(), review_comment=? WHERE id = ?", [actor.id, comment, id], conn);
    await upsertRecord(c.employee_id, c.att_date, {
      check_in: c.requested_check_in ? `${c.att_date} ${c.requested_check_in}` : null,
      check_out: c.requested_check_out ? `${c.att_date} ${c.requested_check_out}` : null,
      status: c.requested_check_in && c.requested_check_out ? undefined : c.requested_status,
      source: 'regularized', remarks: `Regularized: ${c.reason}`.slice(0, 255),
    }, conn);
  },
  onRejected: async (conn, id, actor, comment) => {
    await execute("UPDATE attendance_adjustments SET status='rejected', reviewed_by=?, reviewed_at=NOW(), review_comment=? WHERE id = ?", [actor.id, comment, id], conn);
  },
});

// ---------- holidays ----------
r.get('/holidays', async (req, res) => {
  const year = Number(req.query.year) || Number(todayIST().slice(0, 4));
  res.json(await query('SELECT * FROM holidays WHERE company_id = ? AND YEAR(holiday_date) = ? ORDER BY holiday_date', [cid(), year]));
});
const holidaySchema = z.object({ holiday_date: zDate, name: z.string().trim().min(2).max(120), type: z.enum(['public', 'company', 'optional']).default('public') });
r.post('/holidays', requirePerm('attendance.manage'), async (req, res) => {
  const b = holidaySchema.parse(req.body);
  const ins = await execute('INSERT INTO holidays (company_id, holiday_date, name, type) VALUES (?,?,?,?)', [cid(), b.holiday_date, b.name, b.type]);
  await audit(req, { action: 'create', module: 'holidays', recordId: ins.insertId, newValue: b });
  res.status(201).json({ id: ins.insertId });
});
r.put('/holidays/:id', requirePerm('attendance.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = holidaySchema.parse(req.body);
  await execute('UPDATE holidays SET holiday_date=?, name=?, type=? WHERE id = ? AND company_id = ?', [b.holiday_date, b.name, b.type, id, cid()]);
  await audit(req, { action: 'update', module: 'holidays', recordId: id, newValue: b });
  res.json({ ok: true });
});
r.delete('/holidays/:id', requirePerm('attendance.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  await execute('DELETE FROM holidays WHERE id = ? AND company_id = ?', [id, cid()]);
  await audit(req, { action: 'delete', module: 'holidays', recordId: id });
  res.json({ ok: true });
});

export default r;
