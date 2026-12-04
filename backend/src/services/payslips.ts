import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { execute, query, queryOne } from '../db/pool.js';
import { renderPayslip } from './pdf.js';
import { HttpError } from '../utils/http.js';
import { cid } from '../tenancy.js';
import { trackUsage } from './usage.js';

/** Generates a new payslip PDF version for a payroll record. Older versions are kept but marked not current. */
export async function generatePayslip(recordId: number, userId: number | null) {
  const record = await queryOne<any>(`SELECT pr.*, r.status AS run_status FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id WHERE pr.id = ? AND pr.company_id = ?`, [recordId, cid()]);
  if (!record) throw new HttpError(404, 'Payroll record not found');
  if (record.is_void || record.run_status !== 'finalized') throw new HttpError(400, 'Payslips are generated only for finalized payroll');
  const earnings = await query('SELECT * FROM payroll_earnings WHERE payroll_record_id = ? ORDER BY id', [recordId]);
  const deductions = await query('SELECT * FROM payroll_deductions WHERE payroll_record_id = ? ORDER BY id', [recordId]);
  const employee = await queryOne<any>('SELECT date_of_joining, uan FROM employees WHERE id = ?', [record.employee_id]);
  const last = await queryOne<{ v: number }>('SELECT COALESCE(MAX(version), 0) AS v FROM payslips WHERE payroll_record_id = ?', [recordId]);
  const version = Number(last?.v ?? 0) + 1;
  const rel = path.posix.join('payslips', record.period_month.slice(0, 7), `${record.employee_code}-v${version}-${crypto.randomBytes(4).toString('hex')}.pdf`);
  await renderPayslip({ record, earnings, deductions, employee, version }, path.join(env.storageDir, 'generated', rel));
  await execute('UPDATE payslips SET is_current = 0 WHERE payroll_record_id = ?', [recordId]);
  const ins = await execute('INSERT INTO payslips (payroll_record_id, employee_id, period_month, version, file_path, generated_by) VALUES (?,?,?,?,?,?)',
    [recordId, record.employee_id, record.period_month, version, rel, userId]);
  await trackUsage(cid(), 'payslips_generated');
  return { id: ins.insertId, version };
}
