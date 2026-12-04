import { Router } from 'express';
import fs from 'node:fs';
import { z } from 'zod';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import { can, requireEmployeeLink, requirePerm, isManagerOf } from '../middleware/auth.js';
import { saveUpload, storagePath, upload } from '../middleware/upload.js';
import { audit } from '../services/audit.js';
import { cancelApproval, createApproval, registerApprovalHandler } from '../services/approvals.js';
import { getSetting } from '../services/settings.js';
import { badRequest, forbidden, notFound } from '../utils/http.js';
import { idParam, zDate, zMoney } from '../utils/validate.js';
import { D } from '../utils/money.js';
import { todayIST } from '../utils/dates.js';
import { cid } from '../tenancy.js';
import { trackUsage } from '../services/usage.js';

const r = Router();
export const EXPENSE_CATEGORIES = ['Travel', 'Food & Meals', 'Accommodation', 'Fuel', 'Internet & Phone', 'Office Supplies', 'Medical', 'Training', 'Client Entertainment', 'Other'];

r.get('/categories', (_req, res) => res.json(EXPENSE_CATEGORIES));

r.get('/', async (req, res) => {
  const scope = String(req.query.scope ?? 'mine');
  const params: unknown[] = [cid()]; let w = 'WHERE x.company_id = ?';
  if (scope === 'mine') { w += ' AND x.employee_id = ?'; params.push(requireEmployeeLink(req)); }
  else if (scope === 'all') { if (!can(req, 'reimbursements.view_all')) throw forbidden(); }
  else if (scope === 'team') { if (!can(req, 'team.manage')) throw forbidden(); w += ' AND e.manager_id = ?'; params.push(req.user!.employeeId ?? 0); }
  if (req.query.status) { w += ' AND x.status = ?'; params.push(String(req.query.status)); }
  if (req.query.employee_id) { w += ' AND x.employee_id = ?'; params.push(Number(req.query.employee_id)); }
  if (req.query.from) { w += ' AND x.expense_date >= ?'; params.push(String(req.query.from)); }
  if (req.query.to) { w += ' AND x.expense_date <= ?'; params.push(String(req.query.to)); }
  res.json(await query(`SELECT x.*, e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, d.name AS department_name,
      pr.period_month AS payroll_month,
      (SELECT COUNT(*) FROM reimbursement_receipts rr WHERE rr.reimbursement_id = x.id) AS receipts,
      (SELECT ar.id FROM approval_requests ar WHERE ar.request_type = 'reimbursement' AND ar.reference_id = x.id AND ar.status = 'pending' LIMIT 1) AS approval_id
    FROM reimbursements x JOIN employees e ON e.id = x.employee_id LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN payroll_runs pr ON pr.id = x.payroll_run_id ${w} ORDER BY x.created_at DESC LIMIT 500`, params));
});

r.get('/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const x = await queryOne<any>(`SELECT x.*, e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name FROM reimbursements x JOIN employees e ON e.id = x.employee_id WHERE x.id = ? AND x.company_id = ?`, [id, cid()]);
  if (!x) throw notFound('Claim');
  if (x.employee_id !== req.user!.employeeId && !can(req, 'reimbursements.view_all') && !(can(req, 'team.manage') && (await isManagerOf(req, x.employee_id)))) throw forbidden();
  const receipts = await query('SELECT id, file_name, mime_type, size_bytes, created_at FROM reimbursement_receipts WHERE reimbursement_id = ?', [id]);
  const ar = await queryOne<any>("SELECT id FROM approval_requests WHERE request_type = 'reimbursement' AND reference_id = ? AND company_id = ? ORDER BY id DESC LIMIT 1", [id, cid()]);
  const history = ar ? await query('SELECT h.*, u.full_name FROM approval_history h LEFT JOIN users u ON u.id = h.acted_by WHERE h.approval_request_id = ? ORDER BY h.id', [ar.id]) : [];
  res.json({ ...x, receipts, history });
});

r.post('/', upload.array('receipts', 5), async (req, res) => {
  const empId = requireEmployeeLink(req);
  const b = z.object({ category: z.enum(EXPENSE_CATEGORIES as [string, ...string[]]), amount: zMoney, expense_date: zDate, description: z.string().trim().min(5, 'Describe the expense').max(500) }).parse(req.body);
  if (D(b.amount).lte(0)) throw badRequest('Amount must be greater than zero');
  if (b.expense_date > todayIST()) throw badRequest('Expense date cannot be in the future');
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length) throw badRequest('Please attach at least one receipt');
  const saved = files.map((f) => saveUpload(f, 'receipts'));
  const { reimbursementMode } = await getSetting('payroll');
  const id = await withTransaction(async (conn) => {
    const ins = await execute('INSERT INTO reimbursements (employee_id, category, amount, expense_date, description, payout_mode) VALUES (?,?,?,?,?,?)',
      [empId, b.category, b.amount, b.expense_date, b.description, reimbursementMode], conn);
    for (const f of saved) await execute('INSERT INTO reimbursement_receipts (reimbursement_id, file_name, stored_name, mime_type, size_bytes) VALUES (?,?,?,?,?)', [ins.insertId, f.originalName, f.storedName, f.mime, f.size], conn);
    const a = await createApproval(conn, { type: 'reimbursement', referenceId: ins.insertId, employeeId: empId, requestedBy: req.user!.id,
      title: `Reimbursement: ${req.user!.fullName}, ${b.category}, ₹${b.amount}`, steps: ['manager', 'finance'], data: b });
    if (a.step === 'finance') await execute("UPDATE reimbursements SET status = 'pending_finance' WHERE id = ?", [ins.insertId], conn);
    await audit(req, { action: 'submit', module: 'reimbursements', recordId: ins.insertId, newValue: b }, conn);
    return ins.insertId;
  });
  res.status(201).json({ id });
});

r.post('/:id/cancel', async (req, res) => {
  const id = idParam(req.params.id);
  const x = await queryOne<any>('SELECT * FROM reimbursements WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!x) throw notFound('Claim');
  if (x.employee_id !== req.user!.employeeId) throw forbidden();
  if (!['pending_manager', 'pending_finance'].includes(x.status)) throw badRequest('Only pending claims can be withdrawn');
  await withTransaction(async (conn) => {
    await execute("UPDATE reimbursements SET status = 'cancelled' WHERE id = ?", [id], conn);
    await cancelApproval(conn, 'reimbursement', id, req.user!.id);
    await audit(req, { action: 'cancel', module: 'reimbursements', recordId: id }, conn);
  });
  res.json({ ok: true });
});

/** Records payout for claims paid outside payroll. */
r.post('/:id/mark-paid', requirePerm('reimbursements.approve_finance'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ reference: z.string().trim().min(2, 'Enter the payment reference').max(100), date: zDate }).parse(req.body);
  const x = await queryOne<any>('SELECT * FROM reimbursements WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!x) throw notFound('Claim');
  if (x.status !== 'approved') throw badRequest('Only approved claims can be marked as paid');
  if (x.payroll_run_id) throw badRequest('This claim is included in payroll; it is marked paid when the salary payment is recorded');
  await execute("UPDATE reimbursements SET status = 'paid', payout_mode = 'separate', paid_reference = ?, paid_at = ? WHERE id = ?", [b.reference, b.date, id]);
  await audit(req, { action: 'mark_paid', module: 'reimbursements', recordId: id, newValue: b });
  res.json({ ok: true });
});

r.post('/:id/payout-mode', requirePerm('reimbursements.approve_finance'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ payout_mode: z.enum(['payroll', 'separate']) }).parse(req.body);
  const x = await queryOne<any>('SELECT * FROM reimbursements WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!x) throw notFound('Claim');
  if (x.payroll_run_id || ['paid', 'rejected', 'cancelled'].includes(x.status)) throw badRequest('Payout mode can no longer be changed');
  await execute('UPDATE reimbursements SET payout_mode = ? WHERE id = ?', [b.payout_mode, id]);
  await audit(req, { action: 'payout_mode', module: 'reimbursements', recordId: id, oldValue: { payout_mode: x.payout_mode }, newValue: b });
  res.json({ ok: true });
});

r.get('/receipts/:rid/download', async (req, res) => {
  const rid = idParam(req.params.rid);
  const f = await queryOne<any>('SELECT rr.*, x.employee_id FROM reimbursement_receipts rr JOIN reimbursements x ON x.id = rr.reimbursement_id WHERE rr.id = ? AND x.company_id = ?', [rid, cid()]);
  if (!f) throw notFound('Receipt');
  if (f.employee_id !== req.user!.employeeId && !can(req, 'reimbursements.view_all') && !(can(req, 'team.manage') && (await isManagerOf(req, f.employee_id)))) throw forbidden();
  const p = storagePath('receipts', f.stored_name);
  if (!fs.existsSync(p)) throw notFound('File');
  res.setHeader('Content-Type', f.mime_type);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(f.file_name)}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(p).pipe(res);
});

registerApprovalHandler('reimbursement', {
  link: () => '/reimbursements',
  onStep: async (conn, id, next, actor) => {
    if (next === 'finance') await execute("UPDATE reimbursements SET status = 'pending_finance', manager_action_by = ?, manager_action_at = NOW() WHERE id = ?", [actor.id, id], conn);
  },
  onApproved: async (conn, id, actor) => {
    await execute("UPDATE reimbursements SET status = 'approved', finance_action_by = ?, finance_action_at = NOW() WHERE id = ?", [actor.id, id], conn);
    await trackUsage(cid(), 'reimbursements_processed');
  },
  onRejected: async (conn, id, actor, comment) => {
    const x = await queryOne<any>('SELECT status FROM reimbursements WHERE id = ?', [id], conn);
    const col = x.status === 'pending_finance' ? 'finance_action' : 'manager_action';
    await execute(`UPDATE reimbursements SET status = 'rejected', rejection_reason = ?, ${col}_by = ?, ${col}_at = NOW() WHERE id = ?`, [comment, actor.id, id], conn);
  },
});

export default r;
