import { Router } from 'express';
import { z } from 'zod';
import { execute, query, queryOne } from '../db/pool.js';
import { requirePerm } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { badRequest, notFound } from '../utils/http.js';
import { idParam, zDate, zMoney, zMonth } from '../utils/validate.js';
import { todayIST } from '../utils/dates.js';
import { cid } from '../tenancy.js';

const r = Router();
const TYPES = ['PF', 'ESI', 'PT', 'TDS', 'TDS_CONTRACTOR', 'LWF', 'OTHER'] as const;

r.get('/', requirePerm('compliance.manage'), async (req, res) => {
  const params: unknown[] = [todayIST(), cid()]; let w = 'WHERE c.company_id = ?';
  if (req.query.type) { w += ' AND c.compliance_type = ?'; params.push(String(req.query.type)); }
  if (req.query.status === 'overdue') { w += " AND c.status = 'pending' AND c.due_date < ?"; params.push(todayIST()); }
  else if (req.query.status) { w += ' AND c.status = ?'; params.push(String(req.query.status)); }
  if (req.query.from) { w += ' AND c.period_month >= ?'; params.push(String(req.query.from)); }
  if (req.query.to) { w += ' AND c.period_month <= ?'; params.push(String(req.query.to)); }
  res.json(await query(`SELECT c.*, (c.status = 'pending' AND c.due_date < ?) AS is_overdue FROM compliance_records c ${w} ORDER BY c.due_date DESC, c.compliance_type LIMIT 500`, params));
});

r.get('/upcoming', requirePerm('compliance.manage', 'payroll.view'), async (_req, res) => {
  res.json(await query("SELECT * FROM compliance_records WHERE company_id = ? AND status = 'pending' ORDER BY due_date LIMIT 10", [cid()]));
});

r.post('/', requirePerm('compliance.manage'), async (req, res) => {
  const b = z.object({ compliance_type: z.enum(TYPES), period_month: zMonth, due_date: zDate, amount_estimated: zMoney, remarks: z.string().max(500).optional().nullable() }).parse(req.body);
  const ins = await execute('INSERT INTO compliance_records (company_id, compliance_type, period_month, due_date, amount_estimated, remarks) VALUES (?,?,?,?,?,?)', [cid(), b.compliance_type, b.period_month, b.due_date, b.amount_estimated, b.remarks ?? null]);
  await audit(req, { action: 'create', module: 'compliance', recordId: ins.insertId, newValue: b });
  res.status(201).json({ id: ins.insertId });
});

/** Record that a challan was paid / return filed (done manually on the government portal). */
r.post('/:id/record-payment', requirePerm('compliance.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ status: z.enum(['paid', 'filed', 'pending', 'cancelled']), challan_number: z.string().trim().max(60).optional().nullable(), amount_paid: zMoney.optional().nullable(), paid_on: zDate.optional().nullable(), remarks: z.string().max(500).optional().nullable() }).parse(req.body);
  const c = await queryOne<any>('SELECT * FROM compliance_records WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!c) throw notFound('Compliance record');
  if (['paid', 'filed'].includes(b.status) && (!b.challan_number || !b.paid_on)) throw badRequest('Challan / acknowledgement number and date are required');
  await execute('UPDATE compliance_records SET status = ?, challan_number = ?, amount_paid = ?, paid_on = ?, remarks = COALESCE(?, remarks) WHERE id = ?',
    [b.status, b.challan_number ?? null, b.amount_paid ?? null, b.paid_on ?? null, b.remarks ?? null, id]);
  await audit(req, { action: 'record_payment', module: 'compliance', recordId: id, oldValue: c, newValue: b });
  res.json({ ok: true });
});

/** Per-employee statutory contribution register for a month (PF / ESI / PT). */
r.get('/register', requirePerm('compliance.manage', 'reports.financial'), async (req, res) => {
  const month = `${String(req.query.month ?? todayIST()).slice(0, 7)}-01`;
  res.json(await query(`SELECT pr.employee_code, pr.employee_name, e.uan, e.esi_number, pr.gross_earnings,
      (SELECT COALESCE(SUM(amount),0) FROM payroll_earnings pe WHERE pe.payroll_record_id = pr.id AND pe.component_code = 'BASIC') AS basic,
      (SELECT COALESCE(SUM(amount),0) FROM payroll_deductions d WHERE d.payroll_record_id = pr.id AND d.component_code = 'PF') AS employee_pf, pr.employer_pf,
      (SELECT COALESCE(SUM(amount),0) FROM payroll_deductions d WHERE d.payroll_record_id = pr.id AND d.component_code = 'ESI') AS employee_esi, pr.employer_esi,
      (SELECT COALESCE(SUM(amount),0) FROM payroll_deductions d WHERE d.payroll_record_id = pr.id AND d.component_code = 'PT') AS professional_tax, pr.tds
    FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id JOIN employees e ON e.id = pr.employee_id
    WHERE pr.period_month = ? AND pr.company_id = ? AND pr.is_void = 0 AND r.status = 'finalized' ORDER BY pr.employee_code`, [month, cid()]));
});

export default r;
