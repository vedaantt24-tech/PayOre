import { Router } from 'express';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import { requirePerm } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { audit } from '../services/audit.js';
import { createApproval, registerApprovalHandler } from '../services/approvals.js';
import { calculateRun, finalizeRun, reverseRun } from '../services/payroll/payrollService.js';
import { generatePayslip } from '../services/payslips.js';
import { notifyEmployee } from '../services/notify.js';
import { decrypt } from '../utils/crypto.js';
import { badRequest, conflict, notFound } from '../utils/http.js';
import { idParam, zDate, zMonth } from '../utils/validate.js';
import { monthLabel, todayIST } from '../utils/dates.js';
import { normalizeDate } from './attendance.js';
import { cid } from '../tenancy.js';
import { trackUsage } from '../services/usage.js';

const r = Router();

// Every /runs/:id and /records/:id route is only reachable for rows of the caller's company.
r.param('id', async (req, _res, next, raw) => {
  try {
    const table = req.path.startsWith('/records') ? 'payroll_records' : 'payroll_runs';
    const row = await queryOne(`SELECT id FROM ${table} WHERE id = ? AND company_id = ?`, [Number(raw), cid()]);
    if (!row) return next(notFound(table === 'payroll_runs' ? 'Payroll run' : 'Payroll record'));
    next();
  } catch (e) { next(e); }
});

r.get('/runs', requirePerm('payroll.view'), async (_req, res) => {
  res.json(await query(`SELECT r.*, c.full_name AS created_by_name, a.full_name AS approved_by_name, f.full_name AS finalized_by_name,
      (SELECT COUNT(*) FROM payroll_records pr WHERE pr.payroll_run_id = r.id AND pr.payment_status = 'paid') AS paid_count
    FROM payroll_runs r LEFT JOIN users c ON c.id = r.created_by LEFT JOIN users a ON a.id = r.approved_by LEFT JOIN users f ON f.id = r.finalized_by
    WHERE r.company_id = ? ORDER BY r.period_month DESC, r.id DESC`, [cid()]));
});

r.post('/runs', requirePerm('payroll.process'), async (req, res) => {
  const b = z.object({ period_month: zMonth, notes: z.string().max(500).optional().nullable() }).parse(req.body);
  if (b.period_month > `${todayIST().slice(0, 7)}-01`) throw badRequest('Payroll cannot be created for a future month');
  const existing = await queryOne<any>('SELECT id, status FROM payroll_runs WHERE company_id = ? AND active_period = ?', [cid(), b.period_month]);
  if (existing) throw conflict(`A payroll for ${monthLabel(b.period_month)} already exists (status: ${existing.status}). Open it instead.`);
  const result = await withTransaction(async (conn) => {
    const ins = await execute('INSERT INTO payroll_runs (company_id, period_month, notes, created_by) VALUES (?, ?, ?, ?)', [cid(), b.period_month, b.notes ?? null, req.user!.id], conn);
    const calc = await calculateRun(conn, ins.insertId);
    await audit(req, { action: 'create', module: 'payroll', recordId: ins.insertId, newValue: { period: b.period_month, employees: calc.count } }, conn);
    return { id: ins.insertId, ...calc };
  });
  res.status(201).json(result);
});

r.get('/runs/:id', requirePerm('payroll.view'), async (req, res) => {
  const id = idParam(req.params.id);
  const run = await queryOne<any>(`SELECT r.*, c.full_name AS created_by_name, a.full_name AS approved_by_name, f.full_name AS finalized_by_name, v.full_name AS reversed_by_name
    FROM payroll_runs r LEFT JOIN users c ON c.id = r.created_by LEFT JOIN users a ON a.id = r.approved_by LEFT JOIN users f ON f.id = r.finalized_by LEFT JOIN users v ON v.id = r.reversed_by WHERE r.id = ?`, [id]);
  if (!run) throw notFound('Payroll run');
  const records = await query<any>(`SELECT pr.id, pr.employee_id, pr.employee_code, pr.employee_name, pr.department_name, pr.designation_name, pr.annual_ctc,
      pr.working_days, pr.eligible_days, pr.lop_days, pr.paid_days, pr.gross_earnings, pr.total_deductions, pr.net_pay, pr.employer_pf, pr.employer_esi, pr.tds, pr.lop_amount,
      pr.validation_status, pr.validation_messages, pr.payment_status, pr.payment_reference, pr.payment_date, pr.payment_mode, pr.bank_last4, pr.is_void,
      (SELECT ps.id FROM payslips ps WHERE ps.payroll_record_id = pr.id AND ps.is_current = 1 AND ps.is_void = 0 LIMIT 1) AS payslip_id
    FROM payroll_records pr WHERE pr.payroll_run_id = ? ORDER BY pr.employee_name`, [id]);
  const approval = await queryOne("SELECT id, status, current_step FROM approval_requests WHERE request_type = 'payroll' AND reference_id = ? AND company_id = ? ORDER BY id DESC LIMIT 1", [id, cid()]);
  const history = approval ? await query(`SELECT h.*, u.full_name FROM approval_history h LEFT JOIN users u ON u.id = h.acted_by WHERE h.approval_request_id = ? ORDER BY h.id`, [(approval as any).id]) : [];
  res.json({ ...run, skipped: JSON.parse(run.skipped_json ?? '[]'), records, approval, history });
});

r.get('/records/:id', requirePerm('payroll.view'), async (req, res) => {
  const id = idParam(req.params.id);
  const rec = await queryOne<any>('SELECT * FROM payroll_records WHERE id = ?', [id]);
  if (!rec) throw notFound('Payroll record');
  const earnings = await query('SELECT * FROM payroll_earnings WHERE payroll_record_id = ? ORDER BY id', [id]);
  const deductions = await query('SELECT * FROM payroll_deductions WHERE payroll_record_id = ? ORDER BY id', [id]);
  res.json({ ...rec, calculation: JSON.parse(rec.calculation_json ?? '{}'), calculation_json: undefined, earnings, deductions });
});

r.post('/runs/:id/calculate', requirePerm('payroll.process'), async (req, res) => {
  const id = idParam(req.params.id);
  const result = await withTransaction(async (conn) => {
    const c = await calculateRun(conn, id);
    await audit(req, { action: 'recalculate', module: 'payroll', recordId: id, newValue: { employees: c.count } }, conn);
    return c;
  });
  res.json(result);
});

r.post('/runs/:id/submit', requirePerm('payroll.process'), async (req, res) => {
  const id = idParam(req.params.id);
  await withTransaction(async (conn) => {
    const run = await queryOne<any>('SELECT * FROM payroll_runs WHERE id = ? FOR UPDATE', [id], conn);
    if (!run) throw notFound('Payroll run');
    if (run.status !== 'calculated') throw badRequest('Only a calculated payroll can be submitted for approval');
    if (!run.employee_count) throw badRequest('This payroll has no employees');
    const errs = await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM payroll_records WHERE payroll_run_id = ? AND validation_status = 'error'", [id], conn);
    if (Number(errs?.n) > 0) throw badRequest(`${errs!.n} record(s) have errors. Fix them and recalculate before submitting.`);
    await execute("UPDATE payroll_runs SET status = 'pending_approval' WHERE id = ?", [id], conn);
    await createApproval(conn, { type: 'payroll', referenceId: id, employeeId: null, requestedBy: req.user!.id,
      title: `Payroll for ${monthLabel(run.period_month)}: ${run.employee_count} employees, net ₹${run.total_net}`, steps: ['payroll'] });
    await audit(req, { action: 'submit', module: 'payroll', recordId: id }, conn);
  });
  res.json({ ok: true });
});

registerApprovalHandler('payroll', {
  link: (id) => `/payroll/runs/${id}`,
  onApproved: async (conn, id, actor) => {
    await execute("UPDATE payroll_runs SET status = 'approved', approved_by = ?, approved_at = NOW() WHERE id = ?", [actor.id, id], conn);
  },
  onRejected: async (conn, id) => {
    await execute("UPDATE payroll_runs SET status = 'calculated' WHERE id = ?", [id], conn);
  },
});

r.post('/runs/:id/finalize', requirePerm('payroll.finalize'), async (req, res) => {
  const id = idParam(req.params.id);
  const recordIds = await withTransaction(async (conn) => {
    const ids = await finalizeRun(conn, id, req.user!.id);
    await audit(req, { action: 'finalize', module: 'payroll', recordId: id, newValue: { records: ids.length } }, conn);
    return ids;
  });
  // PDF generation happens after commit; failures can be fixed with "Regenerate payslips"
  const failed: number[] = [];
  for (const rid of recordIds) {
    try { await generatePayslip(rid, req.user!.id); } catch { failed.push(rid); }
  }
  await trackUsage(cid(), 'payroll_runs_completed');
  const run = await queryOne<any>('SELECT period_month FROM payroll_runs WHERE id = ?', [id]);
  const emps = await query<any>('SELECT employee_id FROM payroll_records WHERE payroll_run_id = ?', [id]);
  for (const e of emps) await notifyEmployee(e.employee_id, 'Payslip available', `Your payslip for ${monthLabel(run.period_month)} is ready.`, '/payslips');
  res.json({ ok: true, payslips: recordIds.length - failed.length, failed: failed.length });
});

r.post('/runs/:id/reverse', requirePerm('payroll.finalize'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ reason: z.string().trim().min(10, 'Please explain the reason in at least 10 characters').max(500) }).parse(req.body);
  await withTransaction(async (conn) => {
    await reverseRun(conn, id, req.user!.id, b.reason);
    await audit(req, { action: 'reverse', module: 'payroll', recordId: id, newValue: b }, conn);
  });
  res.json({ ok: true });
});

r.delete('/runs/:id', requirePerm('payroll.process'), async (req, res) => {
  const id = idParam(req.params.id);
  const run = await queryOne<any>('SELECT * FROM payroll_runs WHERE id = ?', [id]);
  if (!run) throw notFound('Payroll run');
  if (!['draft', 'calculated'].includes(run.status)) throw badRequest('Only draft or calculated payroll can be deleted. Finalized payroll must be reversed.');
  await execute('DELETE FROM payroll_runs WHERE id = ?', [id]);
  await audit(req, { action: 'delete', module: 'payroll', recordId: id, oldValue: { period: run.period_month, status: run.status } });
  res.json({ ok: true });
});

r.post('/runs/:id/regenerate-payslips', requirePerm('payslips.regenerate'), async (req, res) => {
  const id = idParam(req.params.id);
  const recs = await query<any>('SELECT id FROM payroll_records WHERE payroll_run_id = ? AND is_void = 0', [id]);
  let n = 0;
  for (const rec of recs) { await generatePayslip(rec.id, req.user!.id); n++; }
  await audit(req, { action: 'regenerate_payslips', module: 'payroll', recordId: id, newValue: { count: n } });
  res.json({ ok: true, count: n });
});

// ---------- exports ----------
async function finalizedRun(id: number) {
  const run = await queryOne<any>('SELECT * FROM payroll_runs WHERE id = ?', [id]);
  if (!run) throw notFound('Payroll run');
  return run;
}

/** Bank transfer file (CSV) for uploading to the company's net-banking bulk payment facility. */
r.get('/runs/:id/bank-file', requirePerm('payroll.payments'), async (req, res) => {
  const id = idParam(req.params.id);
  const run = await finalizedRun(id);
  if (run.status !== 'finalized') throw badRequest('Bank file is available only after the payroll is finalized');
  const rows = await query<any>(`SELECT pr.id, pr.employee_code, pr.employee_name, pr.net_pay, b.account_holder, b.account_number_enc, b.ifsc, b.bank_name
    FROM payroll_records pr LEFT JOIN employee_bank_accounts b ON b.employee_id = pr.employee_id AND b.is_primary = 1
    WHERE pr.payroll_run_id = ? AND pr.is_void = 0 AND pr.payment_status <> 'paid' AND pr.net_pay > 0 ORDER BY pr.employee_code`, [id]);
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['Employee Code,Beneficiary Name,Account Number,IFSC,Bank,Amount,Narration'];
  for (const r2 of rows) {
    lines.push([r2.employee_code, r2.account_holder ?? r2.employee_name, decrypt(r2.account_number_enc) ?? 'MISSING', r2.ifsc ?? 'MISSING', r2.bank_name ?? '', r2.net_pay, `Salary ${run.period_month.slice(0, 7)}`].map(esc).join(','));
  }
  await audit(req, { action: 'export_bank_file', module: 'payroll', recordId: id, newValue: { rows: rows.length } });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="bank-transfer-${run.period_month.slice(0, 7)}.csv"`);
  res.send(lines.join('\r\n'));
});

/** Salary register in Excel. */
r.get('/runs/:id/register.xlsx', requirePerm('payroll.view'), async (req, res) => {
  const id = idParam(req.params.id);
  const run = await finalizedRun(id);
  const recs = await query<any>('SELECT * FROM payroll_records WHERE payroll_run_id = ? AND is_void = 0 ORDER BY employee_code', [id]);
  const ids = recs.map((x) => x.id);
  const earn = ids.length ? await query<any>('SELECT payroll_record_id, component_code, component_name, amount FROM payroll_earnings WHERE payroll_record_id IN (?)', [ids]) : [];
  const ded = ids.length ? await query<any>('SELECT payroll_record_id, component_code, component_name, amount FROM payroll_deductions WHERE payroll_record_id IN (?)', [ids]) : [];
  const eCols = [...new Map(earn.map((e) => [e.component_code, e.component_name])).entries()];
  const dCols = [...new Map(ded.map((e) => [e.component_code, e.component_name])).entries()];
  const wb = new ExcelJS.Workbook(); wb.creator = 'PayOre';
  const ws = wb.addWorksheet(`Register ${run.period_month.slice(0, 7)}`);
  ws.columns = [
    { header: 'Emp Code', key: 'code', width: 12 }, { header: 'Name', key: 'name', width: 26 }, { header: 'Department', key: 'dept', width: 18 },
    { header: 'Paid Days', key: 'paid', width: 10 }, { header: 'LOP Days', key: 'lop', width: 10 },
    ...eCols.map(([c, n]) => ({ header: n, key: `e_${c}`, width: 14 })), { header: 'Gross', key: 'gross', width: 14 },
    ...dCols.map(([c, n]) => ({ header: n, key: `d_${c}`, width: 14 })), { header: 'Total Deductions', key: 'ded', width: 16 },
    { header: 'Net Pay', key: 'net', width: 14 }, { header: 'Employer PF', key: 'epf', width: 13 }, { header: 'Employer ESI', key: 'eesi', width: 13 }, { header: 'Payment', key: 'pay', width: 12 },
  ];
  for (const rec of recs) {
    const row: Record<string, unknown> = { code: rec.employee_code, name: rec.employee_name, dept: rec.department_name, paid: Number(rec.paid_days), lop: Number(rec.lop_days),
      gross: Number(rec.gross_earnings), ded: Number(rec.total_deductions), net: Number(rec.net_pay), epf: Number(rec.employer_pf), eesi: Number(rec.employer_esi), pay: rec.payment_status };
    for (const e of earn.filter((x) => x.payroll_record_id === rec.id)) row[`e_${e.component_code}`] = Number(row[`e_${e.component_code}`] ?? 0) + Number(e.amount);
    for (const d of ded.filter((x) => x.payroll_record_id === rec.id)) row[`d_${d.component_code}`] = Number(row[`d_${d.component_code}`] ?? 0) + Number(d.amount);
    ws.addRow(row);
  }
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF9CAF88' } };
  ws.columns.forEach((c, i) => { if (i >= 3) c.numFmt = '#,##0.00'; });
  ws.views = [{ state: 'frozen', xSplit: 2, ySplit: 1 }];
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="salary-register-${run.period_month.slice(0, 7)}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
});

// ---------- payment tracking & reconciliation ----------
const payStatus = z.enum(['pending', 'paid', 'failed', 'on_hold']);
async function markReimbursementsPaid(conn: any, recordId: number, reference: string | null, date: string | null) {
  const rec = await queryOne<any>('SELECT payroll_run_id, employee_id, calculation_json FROM payroll_records WHERE id = ?', [recordId], conn);
  const ids = JSON.parse(rec.calculation_json ?? '{}').refs?.reimbursements ?? [];
  if (ids.length) await execute("UPDATE reimbursements SET status = 'paid', paid_reference = ?, paid_at = ? WHERE id IN (?) AND status = 'approved'", [reference, date, ids], conn);
}

async function setPayment(conn: any, recordId: number, status: string, reference: string | null, date: string | null, mode: string | null) {
  const rec = await queryOne<any>(`SELECT pr.*, r.status AS run_status FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id WHERE pr.id = ?`, [recordId], conn);
  if (!rec) throw notFound('Payroll record');
  if (rec.run_status !== 'finalized' || rec.is_void) throw badRequest('Payments can be recorded only for finalized payroll');
  if (status === 'paid' && !reference) throw badRequest('A payment reference (UTR / transaction number) is required to mark as paid');
  await execute('UPDATE payroll_records SET payment_status = ?, payment_reference = ?, payment_date = ?, payment_mode = ? WHERE id = ?',
    [status, reference, status === 'paid' ? (date ?? todayIST()) : date, mode, recordId], conn);
  if (status === 'paid') await markReimbursementsPaid(conn, recordId, reference, date ?? todayIST());
  return rec;
}

r.post('/records/:id/payment', requirePerm('payroll.payments'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ status: payStatus, reference: z.string().trim().max(100).optional().nullable(), date: zDate.optional().nullable(), mode: z.string().max(30).optional().nullable() }).parse(req.body);
  await withTransaction(async (conn) => {
    const old = await setPayment(conn, id, b.status, b.reference ?? null, b.date ?? null, b.mode ?? 'bank_transfer');
    await audit(req, { action: 'payment_update', module: 'payroll', recordId: id, oldValue: { status: old.payment_status, reference: old.payment_reference }, newValue: b }, conn);
  });
  res.json({ ok: true });
});

r.post('/runs/:id/payments/bulk', requirePerm('payroll.payments'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ record_ids: z.array(z.number().int().positive()).min(1), status: payStatus, reference: z.string().trim().max(100).optional().nullable(), date: zDate.optional().nullable(), mode: z.string().max(30).optional().nullable() }).parse(req.body);
  await withTransaction(async (conn) => {
    for (const rid of b.record_ids) {
      const rec = await queryOne<any>('SELECT payroll_run_id FROM payroll_records WHERE id = ? AND company_id = ?', [rid, cid()], conn);
      if (rec?.payroll_run_id !== id) throw badRequest('Record does not belong to this payroll');
      await setPayment(conn, rid, b.status, b.reference ?? null, b.date ?? null, b.mode ?? 'bank_transfer');
    }
    await audit(req, { action: 'payment_bulk_update', module: 'payroll', recordId: id, newValue: { ...b, count: b.record_ids.length } }, conn);
  });
  res.json({ ok: true, count: b.record_ids.length });
});

/** Reconciliation: upload the bank's response CSV with columns employee_code,reference,status[,date]. */
r.post('/runs/:id/reconcile', requirePerm('payroll.payments'), upload.single('file'), async (req, res) => {
  const id = idParam(req.params.id);
  if (!req.file) throw badRequest('Please choose a CSV file');
  const lines = req.file.buffer.toString('utf8').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const header = lines[0].split(',').map((h) => h.trim().toLowerCase().replace(/"/g, ''));
  const ci = (n: string) => header.indexOf(n);
  if (ci('employee_code') < 0 || ci('status') < 0) throw badRequest('CSV must have employee_code and status columns (reference and date optional)');
  const results: { row: number; employee_code: string; result: string }[] = [];
  let updated = 0;
  await withTransaction(async (conn) => {
    for (let i = 1; i < lines.length; i++) {
      const c = lines[i].split(',').map((x) => x.trim().replace(/^"|"$/g, ''));
      const code = c[ci('employee_code')]; const status = (c[ci('status')] ?? '').toLowerCase();
      const ref = ci('reference') >= 0 ? c[ci('reference')] || null : null;
      const date = ci('date') >= 0 && c[ci('date')] ? normalizeDate(c[ci('date')]) : null;
      const rec = await queryOne<any>('SELECT id FROM payroll_records WHERE payroll_run_id = ? AND employee_code = ? AND is_void = 0', [id, code], conn);
      if (!rec) { results.push({ row: i + 1, employee_code: code, result: 'Not found in this payroll' }); continue; }
      const st = ['paid', 'success', 'completed'].includes(status) ? 'paid' : ['failed', 'rejected', 'returned'].includes(status) ? 'failed' : null;
      if (!st) { results.push({ row: i + 1, employee_code: code, result: `Unknown status "${status}"` }); continue; }
      try { await setPayment(conn, rec.id, st, ref, date, 'bank_transfer'); updated++; results.push({ row: i + 1, employee_code: code, result: st }); }
      catch (e: any) { results.push({ row: i + 1, employee_code: code, result: e.message }); }
    }
    await audit(req, { action: 'reconcile', module: 'payroll', recordId: id, newValue: { updated, rows: lines.length - 1 } }, conn);
  });
  res.json({ updated, results });
});

export default r;
