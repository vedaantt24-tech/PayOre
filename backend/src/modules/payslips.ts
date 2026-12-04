import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import { query, queryOne } from '../db/pool.js';
import { can, requireEmployeeLink, requirePerm } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { generatePayslip } from '../services/payslips.js';
import { forbidden, notFound } from '../utils/http.js';
import { idParam } from '../utils/validate.js';
import { cid } from '../tenancy.js';

const r = Router();

r.get('/', async (req, res) => {
  const all = req.query.scope === 'all';
  const params: unknown[] = [cid()]; let w = 'WHERE ps.company_id = ? AND ps.is_current = 1 AND ps.is_void = 0';
  if (all) { if (!can(req, 'payslips.view_all')) throw forbidden(); }
  else if (req.query.employeeId && Number(req.query.employeeId) !== req.user!.employeeId) {
    if (!can(req, 'payslips.view_all')) throw forbidden();
    w += ' AND ps.employee_id = ?'; params.push(Number(req.query.employeeId));
  } else { w += ' AND ps.employee_id = ?'; params.push(requireEmployeeLink(req)); }
  if (req.query.month) { w += ' AND ps.period_month = ?'; params.push(`${String(req.query.month).slice(0, 7)}-01`); }
  if (req.query.employee_id) { w += ' AND ps.employee_id = ?'; params.push(Number(req.query.employee_id)); }
  if (req.query.department) { w += ' AND pr.department_name = ?'; params.push(String(req.query.department)); }
  res.json(await query(`SELECT ps.id, ps.employee_id, ps.period_month, ps.version, ps.generated_at, pr.employee_code, pr.employee_name, pr.department_name,
      pr.gross_earnings, pr.total_deductions, pr.net_pay, pr.paid_days, pr.payment_status, pr.id AS record_id
    FROM payslips ps JOIN payroll_records pr ON pr.id = ps.payroll_record_id ${w} ORDER BY ps.period_month DESC, pr.employee_name LIMIT 1000`, params));
});

r.get('/:id/versions', requirePerm('payslips.view_all'), async (req, res) => {
  const id = idParam(req.params.id);
  const ps = await queryOne<any>('SELECT payroll_record_id FROM payslips WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!ps) throw notFound('Payslip');
  res.json(await query('SELECT ps.id, ps.version, ps.is_current, ps.is_void, ps.generated_at, u.full_name AS generated_by_name FROM payslips ps LEFT JOIN users u ON u.id = ps.generated_by WHERE ps.payroll_record_id = ? ORDER BY ps.version DESC', [ps.payroll_record_id]));
});

r.get('/:id/download', async (req, res) => {
  const id = idParam(req.params.id);
  const ps = await queryOne<any>('SELECT ps.*, pr.employee_code FROM payslips ps JOIN payroll_records pr ON pr.id = ps.payroll_record_id WHERE ps.id = ? AND ps.company_id = ?', [id, cid()]);
  if (!ps) throw notFound('Payslip');
  if (ps.employee_id !== req.user!.employeeId && !can(req, 'payslips.view_all')) throw forbidden();
  if (ps.employee_id === req.user!.employeeId && ps.is_void) throw notFound('Payslip');
  const file = path.join(env.storageDir, 'generated', ps.file_path);
  if (!file.startsWith(path.join(env.storageDir, 'generated')) || !fs.existsSync(file)) throw notFound('Payslip file. Ask payroll to regenerate it.');
  await audit(req, { action: 'download', module: 'payslips', recordId: id });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.inline ? 'inline' : 'attachment'}; filename="Payslip-${ps.employee_code}-${ps.period_month.slice(0, 7)}.pdf"`);
  fs.createReadStream(file).pipe(res);
});

r.post('/:id/regenerate', requirePerm('payslips.regenerate'), async (req, res) => {
  const id = idParam(req.params.id);
  const ps = await queryOne<any>('SELECT payroll_record_id FROM payslips WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!ps) throw notFound('Payslip');
  const out = await generatePayslip(ps.payroll_record_id, req.user!.id);
  await audit(req, { action: 'regenerate', module: 'payslips', recordId: out.id, newValue: { version: out.version } });
  res.json(out);
});

export default r;
