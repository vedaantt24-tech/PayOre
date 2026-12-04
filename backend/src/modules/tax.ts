import { Router } from 'express';
import { z } from 'zod';
import { execute, query, queryOne } from '../db/pool.js';
import { assertEmployeeAccess, requireEmployeeLink, requirePerm } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { loadSettings } from '../services/settings.js';
import { buildEmployeeInput } from '../services/payroll/payrollService.js';
import { calculateEmployeePayroll } from '../services/payroll/engine.js';
import { badRequest, notFound } from '../utils/http.js';
import { idParam, zMoney } from '../utils/validate.js';
import { fyStartYear, todayIST } from '../utils/dates.js';
import { notifyEmployee } from '../services/notify.js';
import { cid } from '../tenancy.js';

const r = Router();

async function currentFy() {
  const s = await loadSettings();
  return fyStartYear(todayIST(), s.financial.fyStartMonth);
}

r.get('/declaration', async (req, res) => {
  const employeeId = req.query.employeeId ? idParam(req.query.employeeId) : requireEmployeeLink(req);
  await assertEmployeeAccess(req, employeeId, 'tax.manage');
  const fy = req.query.fy ? Number(req.query.fy) : await currentFy();
  const d = await queryOne('SELECT * FROM tax_declarations WHERE employee_id = ? AND fy_start_year = ?', [employeeId, fy]);
  const emp = await queryOne<any>('SELECT tax_regime FROM employees WHERE id = ?', [employeeId]);
  res.json({ fy, declaration: d, defaultRegime: emp?.tax_regime ?? 'new' });
});

const declSchema = z.object({
  fy_start_year: z.number().int().min(2000).max(2100), regime: z.enum(['new', 'old']),
  section_80c: zMoney, section_80d: zMoney, section_80ccd_1b: zMoney, home_loan_interest: zMoney, rent_paid_annual: zMoney, metro_city: z.boolean(),
  other_deductions: zMoney, other_income: zMoney, previous_employer_income: zMoney, previous_employer_tds: zMoney, submit: z.boolean().default(false),
});
r.put('/declaration', async (req, res) => {
  const employeeId = requireEmployeeLink(req);
  const b = declSchema.parse(req.body);
  const existing = await queryOne<any>('SELECT id, status FROM tax_declarations WHERE employee_id = ? AND fy_start_year = ?', [employeeId, b.fy_start_year]);
  if (existing?.status === 'verified') throw badRequest('This declaration has been verified by HR/Finance and is locked');
  const vals = [b.regime, b.section_80c, b.section_80d, b.section_80ccd_1b, b.home_loan_interest, b.rent_paid_annual, +b.metro_city, b.other_deductions, b.other_income, b.previous_employer_income, b.previous_employer_tds, b.submit ? 'submitted' : 'draft'];
  if (existing) await execute('UPDATE tax_declarations SET regime=?, section_80c=?, section_80d=?, section_80ccd_1b=?, home_loan_interest=?, rent_paid_annual=?, metro_city=?, other_deductions=?, other_income=?, previous_employer_income=?, previous_employer_tds=?, status=?, comments=NULL WHERE id = ?', [...vals, existing.id]);
  else await execute('INSERT INTO tax_declarations (regime, section_80c, section_80d, section_80ccd_1b, home_loan_interest, rent_paid_annual, metro_city, other_deductions, other_income, previous_employer_income, previous_employer_tds, status, employee_id, fy_start_year) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [...vals, employeeId, b.fy_start_year]);
  await audit(req, { action: b.submit ? 'submit_declaration' : 'save_declaration', module: 'tax', recordId: employeeId, newValue: b });
  res.json({ ok: true });
});

r.get('/declarations', requirePerm('tax.manage'), async (req, res) => {
  const fy = req.query.fy ? Number(req.query.fy) : await currentFy();
  const params: unknown[] = [fy, cid()]; let w = '';
  if (req.query.status) { w = ' AND d.status = ?'; params.push(String(req.query.status)); }
  res.json(await query(`SELECT d.*, e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, u.full_name AS verified_by_name
    FROM tax_declarations d JOIN employees e ON e.id = d.employee_id LEFT JOIN users u ON u.id = d.verified_by WHERE d.fy_start_year = ? AND d.company_id = ? ${w} ORDER BY d.updated_at DESC`, params));
});

r.post('/declarations/:id/review', requirePerm('tax.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ action: z.enum(['verify', 'reject']), comments: z.string().max(500).optional().nullable() }).parse(req.body);
  const d = await queryOne<any>('SELECT * FROM tax_declarations WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!d) throw notFound('Declaration');
  if (d.status !== 'submitted') throw badRequest('Only submitted declarations can be reviewed');
  if (b.action === 'reject' && !b.comments) throw badRequest('Please give a reason');
  await execute('UPDATE tax_declarations SET status = ?, verified_by = ?, verified_at = NOW(), comments = ? WHERE id = ?', [b.action === 'verify' ? 'verified' : 'rejected', req.user!.id, b.comments ?? null, id]);
  await notifyEmployee(d.employee_id, `Tax declaration ${b.action === 'verify' ? 'verified' : 'returned'}`, b.comments ?? null, '/tax');
  await audit(req, { action: b.action, module: 'tax', recordId: id, newValue: b });
  res.json({ ok: true });
});

/** Projected annual tax and monthly TDS for an employee for the current month (estimate, not a statutory computation). */
r.get('/estimate/:employeeId', async (req, res) => {
  const employeeId = idParam(req.params.employeeId);
  await assertEmployeeAccess(req, employeeId, 'tax.manage');
  const s = await loadSettings();
  const emp = await queryOne<any>('SELECT * FROM employees WHERE id = ? AND company_id = ?', [employeeId, cid()]);
  if (!emp) throw notFound('Employee');
  const month = `${todayIST().slice(0, 7)}-01`;
  const input = await buildEmployeeInput((await import('../db/pool.js')).pool, emp, month, s);
  if (!input.assignments.length) return res.json({ available: false, reason: 'No salary assigned' });
  input.lopDays = {}; input.adjustments = []; input.reimbursements = []; input.advances = [];
  const out = calculateEmployeePayroll(input, s.payroll, s.statutory, s.tax);
  // compare regimes side by side
  const other = { ...input, tax: { ...input.tax!, regime: input.tax!.regime === 'new' ? 'old' as const : 'new' as const } };
  const alt = calculateEmployeePayroll(other, s.payroll, s.statutory, s.tax);
  const history = await query('SELECT tc.*, pr.period_month FROM tax_calculations tc LEFT JOIN payroll_records pr ON pr.id = tc.payroll_record_id WHERE tc.employee_id = ? AND tc.fy_start_year = ? ORDER BY tc.id', [employeeId, fyStartYear(month, s.financial.fyStartMonth)]);
  res.json({ available: true, month, current: out.tax, alternative: alt.tax, rulesLabel: s.tax.label, history,
    disclaimer: 'Estimate only, based on configured tax rules and declared investments. Verify against current Income-tax rules before relying on it.' });
});

r.get('/estimates', requirePerm('tax.manage'), async (req, res) => {
  const s = await loadSettings();
  const fy = req.query.fy ? Number(req.query.fy) : fyStartYear(todayIST(), s.financial.fyStartMonth);
  res.json(await query(`SELECT e.id AS employee_id, e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name,
      COALESCE(d.regime, e.tax_regime) AS regime, d.status AS declaration_status,
      (SELECT tc.annual_tax FROM tax_calculations tc WHERE tc.employee_id = e.id AND tc.fy_start_year = ? ORDER BY tc.id DESC LIMIT 1) AS projected_annual_tax,
      (SELECT tc.taxable_income FROM tax_calculations tc WHERE tc.employee_id = e.id AND tc.fy_start_year = ? ORDER BY tc.id DESC LIMIT 1) AS taxable_income,
      (SELECT COALESCE(SUM(pr.tds),0) FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id WHERE pr.employee_id = e.id AND pr.is_void = 0 AND r.status = 'finalized'
         AND pr.period_month BETWEEN CONCAT(?, '-', LPAD(?, 2, '0'), '-01') AND DATE_ADD(CONCAT(?, '-', LPAD(?, 2, '0'), '-01'), INTERVAL 11 MONTH)) AS tds_deducted
    FROM employees e LEFT JOIN tax_declarations d ON d.employee_id = e.id AND d.fy_start_year = ?
    WHERE e.company_id = ? AND e.status IN ('active','on_notice','onboarding') ORDER BY e.first_name`, [fy, fy, fy, s.financial.fyStartMonth, fy, s.financial.fyStartMonth, fy, cid()]));
});

export default r;
