import { Router } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import { assertEmployeeAccess, can, requirePerm } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { createApproval, registerApprovalHandler } from '../services/approvals.js';
import { computeFullMonth, pfContribution, professionalTax, type StructureLine } from '../services/payroll/engine.js';
import { createArrearsForRevision, structureLines } from '../services/payroll/payrollService.js';
import { loadSettings } from '../services/settings.js';
import { badRequest, conflict, notFound } from '../utils/http.js';
import { idParam, zDate, zMoney, zMonth } from '../utils/validate.js';
import { D, sum } from '../utils/money.js';
import { addDays, monthLabel } from '../utils/dates.js';
import { cid } from '../tenancy.js';
import { ownEmployee } from './employees.js';
import { requireFeature } from '../services/entitlements.js';

const r = Router();
const CALC = ['fixed', 'percent_of_ctc', 'percent_of_basic', 'balancing'] as const;

// ---------- components ----------
r.get('/components', requirePerm('salary.view', 'salary.manage'), async (_req, res) => {
  res.json(await query('SELECT c.*, (SELECT COUNT(*) FROM salary_structure_components s WHERE s.component_id = c.id) AS used_in FROM salary_components c WHERE c.company_id = ? ORDER BY c.type, c.sort_order, c.name', [cid()]));
});
const compSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9_]{1,29}$/, 'Code: capital letters, numbers, underscore'),
  name: z.string().trim().min(2).max(120), type: z.enum(['earning', 'deduction']), calc_type: z.enum(CALC),
  default_value: z.coerce.number().min(0).max(100000000), is_taxable: z.boolean(), is_prorated: z.boolean(), is_pf_wage: z.boolean(),
  is_active: z.boolean().default(true), sort_order: z.coerce.number().int().min(0).max(1000).default(100),
});
const RESERVED = ['PF', 'ESI', 'PT', 'TDS', 'REIMB', 'ADVANCE', 'OTHER_DED', 'BONUS', 'INCENTIVE', 'OVERTIME', 'ARREARS', 'ONE_TIME'];
r.post('/components', requirePerm('salary.manage'), async (req, res) => {
  const b = compSchema.parse(req.body);
  if (RESERVED.includes(b.code)) throw badRequest(`${b.code} is reserved for statutory / system items`);
  if (b.type === 'deduction' && b.calc_type === 'balancing') throw badRequest('Only earnings can be balancing components');
  const ins = await execute('INSERT INTO salary_components (company_id, code, name, type, calc_type, default_value, is_taxable, is_prorated, is_pf_wage, is_active, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    [cid(), b.code, b.name, b.type, b.calc_type, b.default_value, +b.is_taxable, +b.is_prorated, +b.is_pf_wage, +b.is_active, b.sort_order]);
  await audit(req, { action: 'create', module: 'salary_components', recordId: ins.insertId, newValue: b });
  res.status(201).json({ id: ins.insertId });
});
r.put('/components/:id', requirePerm('salary.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = compSchema.parse(req.body);
  const old = await queryOne<any>('SELECT * FROM salary_components WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!old) throw notFound('Component');
  if (old.is_system && b.code !== old.code) throw badRequest('The code of a system component cannot be changed');
  await execute('UPDATE salary_components SET code=?, name=?, type=?, calc_type=?, default_value=?, is_taxable=?, is_prorated=?, is_pf_wage=?, is_active=?, sort_order=? WHERE id = ? AND company_id = ?',
    [b.code, b.name, b.type, b.calc_type, b.default_value, +b.is_taxable, +b.is_prorated, +b.is_pf_wage, +b.is_active, b.sort_order, id, cid()]);
  await audit(req, { action: 'update', module: 'salary_components', recordId: id, oldValue: old, newValue: b });
  res.json({ ok: true });
});

// ---------- structures ----------
r.get('/structures', requirePerm('salary.view', 'salary.manage'), async (_req, res) => {
  const rows = await query<any>(`SELECT s.*, (SELECT COUNT(DISTINCT employee_id) FROM employee_salary_assignments a WHERE a.structure_id = s.id AND a.status = 'active' AND a.effective_to IS NULL) AS employees
    FROM salary_structures s WHERE s.company_id = ? ORDER BY s.name`, [cid()]);
  for (const s of rows) {
    s.components = await query(`SELECT ssc.id, ssc.component_id, ssc.calc_type, ssc.value, ssc.sort_order, c.code, c.name, c.type
      FROM salary_structure_components ssc JOIN salary_components c ON c.id = ssc.component_id WHERE ssc.structure_id = ? ORDER BY ssc.sort_order`, [s.id]);
  }
  res.json(rows);
});
const structSchema = z.object({
  name: z.string().trim().min(2).max(120), description: z.string().trim().max(255).optional().nullable(), is_active: z.boolean().default(true),
  components: z.array(z.object({ component_id: z.number().int().positive(), calc_type: z.enum(CALC), value: z.coerce.number().min(0).max(100000000), sort_order: z.coerce.number().int().default(100) })).min(1, 'Add at least one component'),
});
async function validateStructure(b: z.infer<typeof structSchema>) {
  const ids = b.components.map((c) => c.component_id);
  if (new Set(ids).size !== ids.length) throw badRequest('Each component can be added only once');
  const comps = await query<any>('SELECT id, code, type FROM salary_components WHERE id IN (?) AND company_id = ?', [ids, cid()]);
  if (comps.length !== ids.length) throw badRequest('Unknown component in structure');
  const byId = new Map(comps.map((c) => [c.id, c]));
  if (b.components.filter((c) => c.calc_type === 'balancing').length > 1) throw badRequest('Only one balancing component is allowed');
  for (const c of b.components) {
    const comp = byId.get(c.component_id);
    if (c.calc_type === 'balancing' && comp.type !== 'earning') throw badRequest('The balancing component must be an earning');
    if (c.calc_type.startsWith('percent') && c.value > 100) throw badRequest(`${comp.code}: percentage cannot exceed 100`);
  }
  if (b.components.some((c) => c.calc_type === 'percent_of_basic') && !comps.some((c) => c.code === 'BASIC')) throw badRequest('Add the BASIC component to use "% of Basic"');
}
async function saveStructureLines(conn: any, id: number, b: z.infer<typeof structSchema>) {
  await execute('DELETE FROM salary_structure_components WHERE structure_id = ?', [id], conn);
  for (const c of b.components) {
    await execute('INSERT INTO salary_structure_components (structure_id, component_id, calc_type, value, sort_order) VALUES (?,?,?,?,?)', [id, c.component_id, c.calc_type, c.value, c.sort_order], conn);
  }
}
r.post('/structures', requirePerm('salary.manage'), requireFeature('salary_structures'), async (req, res) => {
  const b = structSchema.parse(req.body);
  await validateStructure(b);
  const id = await withTransaction(async (conn) => {
    const ins = await execute('INSERT INTO salary_structures (company_id, name, description, is_active) VALUES (?,?,?,?)', [cid(), b.name, b.description ?? null, +b.is_active], conn);
    await saveStructureLines(conn, ins.insertId, b);
    await audit(req, { action: 'create', module: 'salary_structures', recordId: ins.insertId, newValue: b }, conn);
    return ins.insertId;
  });
  res.status(201).json({ id });
});
r.put('/structures/:id', requirePerm('salary.manage'), requireFeature('salary_structures'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = structSchema.parse(req.body);
  await validateStructure(b);
  const old = await queryOne('SELECT * FROM salary_structures WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!old) throw notFound('Structure');
  const oldLines = await structureLines(id);
  await withTransaction(async (conn) => {
    await execute('UPDATE salary_structures SET name=?, description=?, is_active=? WHERE id = ? AND company_id = ?', [b.name, b.description ?? null, +b.is_active, id, cid()], conn);
    await saveStructureLines(conn, id, b);
    await audit(req, { action: 'update', module: 'salary_structures', recordId: id, oldValue: { ...old, components: oldLines }, newValue: b }, conn);
  });
  res.json({ ok: true });
});

/** Live preview of the monthly breakup for a CTC (structure builder and assignment form). */
r.post('/preview', requirePerm('salary.view', 'salary.manage'), async (req, res) => {
  const b = z.object({ annual_ctc: zMoney, structure_id: z.number().int().positive().optional(),
    components: structSchema.shape.components.optional(), pf_applicable: z.boolean().default(true), esi_applicable: z.boolean().default(true), pt_applicable: z.boolean().default(true) }).parse(req.body);
  let lines: StructureLine[];
  if (b.components) {
    const comps = await query<any>('SELECT * FROM salary_components WHERE id IN (?) AND company_id = ?', [b.components.map((c) => c.component_id), cid()]);
    if (comps.length !== new Set(b.components.map((c) => c.component_id)).size) throw badRequest('Unknown component');
    const byId = new Map(comps.map((c) => [c.id, c]));
    lines = b.components.map((c) => { const k = byId.get(c.component_id); return { code: k.code, name: k.name, type: k.type, calcType: c.calc_type, value: c.value, isTaxable: !!k.is_taxable, isProrated: !!k.is_prorated, isPfWage: !!k.is_pf_wage, sortOrder: c.sort_order }; });
  } else if (b.structure_id) lines = await structureLines(b.structure_id);
  else throw badRequest('Choose a structure');
  const s = await loadSettings();
  const fm = computeFullMonth(b.annual_ctc, lines, s.statutory, b.pf_applicable);
  const gross = sum(fm.earnings.map((e) => e.amount));
  const pfWage = sum(fm.earnings.filter((e) => e.line.isPfWage).map((e) => e.amount));
  const employeePf = s.statutory.pf.enabled && b.pf_applicable ? pfContribution(pfWage, s.statutory, s.statutory.pf.employeeRate) : D(0);
  const esiOk = s.statutory.esi.enabled && b.esi_applicable && gross.lte(s.statutory.esi.wageLimit);
  const employeeEsi = esiOk ? gross.times(s.statutory.esi.employeeRate).dividedBy(100).toDecimalPlaces(0, 2) : D(0);
  const employerEsi = esiOk ? gross.times(s.statutory.esi.employerRate).dividedBy(100).toDecimalPlaces(0, 2) : D(0);
  const pt = s.statutory.pt.enabled && b.pt_applicable ? professionalTax(gross, s.statutory, 4) : D(0);
  const deductions = sum(fm.deductions.map((d) => d.amount)).plus(employeePf).plus(employeeEsi).plus(pt);
  res.json({
    monthlyCtc: fm.monthlyCtc.toFixed(2),
    earnings: fm.earnings.map((e) => ({ code: e.line.code, name: e.line.name, monthly: e.amount.toFixed(2), annual: e.amount.times(12).toFixed(2) })),
    deductions: [
      ...fm.deductions.map((d) => ({ code: d.line.code, name: d.line.name, monthly: d.amount.toFixed(2) })),
      ...(employeePf.gt(0) ? [{ code: 'PF', name: 'Provident Fund (Employee)', monthly: employeePf.toFixed(2) }] : []),
      ...(employeeEsi.gt(0) ? [{ code: 'ESI', name: 'ESI (Employee)', monthly: employeeEsi.toFixed(2) }] : []),
      ...(pt.gt(0) ? [{ code: 'PT', name: 'Professional Tax', monthly: pt.toFixed(2) }] : []),
    ],
    employerPf: fm.employerPf.toFixed(2), employerEsi: employerEsi.toFixed(2),
    gross: gross.toFixed(2), estimatedNet: gross.minus(deductions).toFixed(2), warnings: fm.warnings,
    note: 'Estimate before TDS, attendance and one-time items.',
  });
});

// ---------- employee salary assignments & revisions ----------
r.get('/employees/:id', async (req, res) => {
  const id = idParam(req.params.id);
  await assertEmployeeAccess(req, id, 'salary.view');
  const rows = await query(`SELECT a.*, s.name AS structure_name, u.full_name AS created_by_name, ap.full_name AS approved_by_name
    FROM employee_salary_assignments a JOIN salary_structures s ON s.id = a.structure_id
    LEFT JOIN users u ON u.id = a.created_by LEFT JOIN users ap ON ap.id = a.approved_by
    WHERE a.employee_id = ? AND a.company_id = ? ORDER BY a.effective_from DESC, a.id DESC`, [id, cid()]);
  const advances = await query('SELECT * FROM salary_advances WHERE employee_id = ? AND company_id = ? ORDER BY issued_on DESC', [id, cid()]);
  res.json({ assignments: rows, advances });
});

r.get('/assignments', requirePerm('salary.view'), async (req, res) => {
  const status = String(req.query.status ?? 'current');
  const where = status === 'pending' ? "a.status = 'pending_approval'" : "a.status = 'active' AND a.effective_to IS NULL";
  res.json(await query(`SELECT a.*, s.name AS structure_name, e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, d.name AS department_name, e.status AS employee_status
    FROM employee_salary_assignments a JOIN salary_structures s ON s.id = a.structure_id JOIN employees e ON e.id = a.employee_id
    LEFT JOIN departments d ON d.id = e.department_id WHERE a.company_id = ? AND ${where} ORDER BY e.first_name`, [cid()]));
});

r.post('/assignments', requirePerm('salary.manage'), async (req, res) => {
  const b = z.object({ employee_id: z.number().int().positive(), structure_id: z.number().int().positive(), annual_ctc: zMoney, effective_from: zDate,
    revision_reason: z.string().trim().max(255).optional().nullable() }).parse(req.body);
  if (D(b.annual_ctc).lte(0)) throw badRequest('CTC must be greater than zero');
  const emp = await queryOne<any>('SELECT id, first_name, last_name, date_of_joining FROM employees WHERE id = ? AND company_id = ?', [b.employee_id, cid()]);
  if (!emp) throw notFound('Employee');
  const st = await queryOne<any>('SELECT id, is_active FROM salary_structures WHERE id = ? AND company_id = ?', [b.structure_id, cid()]);
  if (!st?.is_active) throw badRequest('Choose an active salary structure');
  const current = await queryOne<any>("SELECT * FROM employee_salary_assignments WHERE employee_id = ? AND status = 'active' ORDER BY effective_from DESC LIMIT 1", [b.employee_id]);
  const pending = await queryOne("SELECT id FROM employee_salary_assignments WHERE employee_id = ? AND status = 'pending_approval'", [b.employee_id]);
  if (pending) throw conflict('A salary revision for this employee is already awaiting approval');
  if (current && b.effective_from <= current.effective_from) throw badRequest(`Revision must be effective after ${current.effective_from}`);
  const effective = current ? b.effective_from : (b.effective_from < emp.date_of_joining ? emp.date_of_joining : b.effective_from);

  const result = await withTransaction(async (conn) => {
    const ins = await execute(`INSERT INTO employee_salary_assignments (employee_id, structure_id, annual_ctc, effective_from, revision_reason, status, created_by, approved_by, approved_at)
      VALUES (?,?,?,?,?,?,?,?,?)`, [b.employee_id, b.structure_id, b.annual_ctc, effective, b.revision_reason ?? (current ? 'Revision' : 'Initial salary'),
      current ? 'pending_approval' : 'active', req.user!.id, current ? null : req.user!.id, current ? null : new Date()], conn);
    if (current) {
      await createApproval(conn, { type: 'salary_revision', referenceId: ins.insertId, employeeId: b.employee_id, requestedBy: req.user!.id,
        title: `Salary revision: ${emp.first_name} ${emp.last_name ?? ''} from ₹${current.annual_ctc} to ₹${b.annual_ctc} p.a. (effective ${effective})`, steps: ['salary'],
        data: { from: current.annual_ctc, to: b.annual_ctc, effective } });
    }
    await audit(req, { action: current ? 'revision_requested' : 'assign', module: 'salary', recordId: b.employee_id, oldValue: current ? { annual_ctc: current.annual_ctc, structure_id: current.structure_id } : null, newValue: { ...b, effective_from: effective } }, conn);
    return { id: ins.insertId, requiresApproval: !!current };
  });
  res.status(201).json(result);
});

registerApprovalHandler('salary_revision', {
  link: (id) => `/payroll/salaries?assignment=${id}`,
  onApproved: async (conn, id, actor) => {
    const a = await queryOne<any>('SELECT * FROM employee_salary_assignments WHERE id = ? AND company_id = ?', [id, cid()], conn);
    await execute(`UPDATE employee_salary_assignments SET effective_to = ? WHERE employee_id = ? AND status = 'active' AND effective_to IS NULL AND id <> ?`,
      [addDays(a.effective_from, -1), a.employee_id, id], conn);
    await execute("UPDATE employee_salary_assignments SET status = 'active', approved_by = ?, approved_at = NOW() WHERE id = ?", [actor.id, id], conn);
    await createArrearsForRevision(conn, id, actor.id);
  },
  onRejected: async (conn, id) => {
    await execute("UPDATE employee_salary_assignments SET status = 'rejected' WHERE id = ?", [id], conn);
  },
});

// ---------- one-time adjustments (bonus, incentive, overtime, deductions) ----------
r.get('/adjustments', requirePerm('payroll.view', 'payroll.process'), async (req, res) => {
  const params: unknown[] = [cid()]; let w = 'WHERE a.company_id = ?';
  if (req.query.month) { w += ' AND a.payroll_month = ?'; params.push(`${String(req.query.month).slice(0, 7)}-01`); }
  if (req.query.status) { w += ' AND a.status = ?'; params.push(String(req.query.status)); }
  if (req.query.employee_id) { w += ' AND a.employee_id = ?'; params.push(Number(req.query.employee_id)); }
  res.json(await query(`SELECT a.*, e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, u.full_name AS created_by_name
    FROM payroll_adjustments a JOIN employees e ON e.id = a.employee_id LEFT JOIN users u ON u.id = a.created_by ${w} ORDER BY a.payroll_month DESC, a.id DESC LIMIT 500`, params));
});
r.post('/adjustments', requirePerm('payroll.process'), async (req, res) => {
  const b = z.object({ employee_id: z.number().int().positive(), payroll_month: zMonth,
    category: z.enum(['bonus', 'incentive', 'overtime', 'arrears', 'one_time', 'other_deduction']),
    description: z.string().trim().min(3).max(255), amount: zMoney, is_taxable: z.boolean().default(true) }).parse(req.body);
  if (D(b.amount).lte(0)) throw badRequest('Amount must be greater than zero');
  await ownEmployee(b.employee_id);
  const locked = await queryOne("SELECT id FROM payroll_runs WHERE company_id = ? AND active_period = ? AND status IN ('pending_approval','approved','finalized')", [cid(), b.payroll_month]);
  if (locked) throw conflict(`Payroll for ${monthLabel(b.payroll_month)} is already submitted. Add it to a later month.`);
  const kind = b.category === 'other_deduction' ? 'deduction' : 'earning';
  const ins = await execute('INSERT INTO payroll_adjustments (employee_id, payroll_month, kind, category, description, amount, is_taxable, created_by) VALUES (?,?,?,?,?,?,?,?)',
    [b.employee_id, b.payroll_month, kind, b.category, b.description, b.amount, kind === 'deduction' ? 0 : +b.is_taxable, req.user!.id]);
  await audit(req, { action: 'create', module: 'payroll_adjustments', recordId: ins.insertId, newValue: b });
  res.status(201).json({ id: ins.insertId });
});
r.post('/adjustments/:id/cancel', requirePerm('payroll.process'), async (req, res) => {
  const id = idParam(req.params.id);
  const a = await queryOne<any>('SELECT * FROM payroll_adjustments WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!a) throw notFound('Adjustment');
  if (a.status !== 'pending') throw badRequest('Only pending items can be cancelled');
  const locked = await queryOne("SELECT id FROM payroll_runs WHERE company_id = ? AND active_period = ? AND status IN ('pending_approval','approved','finalized')", [cid(), a.payroll_month]);
  if (locked) throw conflict('Payroll for this month is already submitted');
  await execute("UPDATE payroll_adjustments SET status = 'cancelled' WHERE id = ?", [id]);
  await audit(req, { action: 'cancel', module: 'payroll_adjustments', recordId: id, oldValue: a });
  res.json({ ok: true });
});

// ---------- salary advances ----------
r.get('/advances', requirePerm('salary.view', 'salary.manage'), async (_req, res) => {
  res.json(await query(`SELECT a.*, e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, (a.amount - a.recovered_amount) AS balance
    FROM salary_advances a JOIN employees e ON e.id = a.employee_id WHERE a.company_id = ? ORDER BY a.status, a.issued_on DESC`, [cid()]));
});
r.post('/advances', requirePerm('salary.manage'), async (req, res) => {
  const b = z.object({ employee_id: z.number().int().positive(), amount: zMoney, issued_on: zDate, monthly_recovery: zMoney, notes: z.string().max(255).optional().nullable() }).parse(req.body);
  if (D(b.amount).lte(0) || D(b.monthly_recovery).lte(0)) throw badRequest('Amounts must be greater than zero');
  if (D(b.monthly_recovery).gt(b.amount)) throw badRequest('Monthly recovery cannot exceed the advance amount');
  await ownEmployee(b.employee_id);
  const ins = await execute('INSERT INTO salary_advances (employee_id, amount, issued_on, monthly_recovery, notes, created_by) VALUES (?,?,?,?,?,?)',
    [b.employee_id, b.amount, b.issued_on, b.monthly_recovery, b.notes ?? null, req.user!.id]);
  await audit(req, { action: 'create', module: 'salary_advances', recordId: ins.insertId, newValue: b });
  res.status(201).json({ id: ins.insertId });
});
r.post('/advances/:id/cancel', requirePerm('salary.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  const a = await queryOne<any>('SELECT * FROM salary_advances WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!a) throw notFound('Advance');
  if (a.status !== 'active') throw badRequest('Only active advances can be closed');
  await execute(`UPDATE salary_advances SET status = IF(recovered_amount > 0, 'closed', 'cancelled') WHERE id = ?`, [id]);
  await audit(req, { action: 'close', module: 'salary_advances', recordId: id, oldValue: a });
  res.json({ ok: true });
});

export default r;
