import { Router } from 'express';
import { z } from 'zod';
import { execute, query, queryOne } from '../db/pool.js';
import { can, requirePerm } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { getSetting } from '../services/settings.js';
import { decrypt, encrypt, last4, mask } from '../utils/crypto.js';
import { badRequest, notFound } from '../utils/http.js';
import { idParam, zDate, zMoney, zOptDate, zOptStr } from '../utils/validate.js';
import { D, money } from '../utils/money.js';
import { addMonths } from '../utils/dates.js';
import { cid } from '../tenancy.js';

const r = Router();
r.use(requirePerm('contractors.manage'));

const schema = z.object({
  contractor_code: zOptStr(30),
  name: z.string().trim().min(2).max(160), business_name: zOptStr(160), email: z.union([z.string().trim().email(), z.literal(''), z.null()]).optional().transform((v) => v || null),
  phone: zOptStr(20), pan: zOptStr(10).transform((v) => v?.toUpperCase() ?? null).refine((v) => !v || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v), 'PAN must look like ABCDE1234F'),
  gstin: zOptStr(15).refine((v) => !v || /^[0-9A-Z]{15}$/i.test(v), 'GSTIN must be 15 characters'), address: zOptStr(1000),
  bank_name: zOptStr(160), account_number: zOptStr(18).refine((v) => !v || /^\d{6,18}$/.test(v), 'Account number must be 6-18 digits'),
  ifsc: zOptStr(11).transform((v) => v?.toUpperCase() ?? null).refine((v) => !v || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), 'Invalid IFSC'),
  contract_start: zOptDate, contract_end: zOptDate, rate_type: z.enum(['fixed', 'hourly', 'daily', 'milestone']), rate: zMoney,
  tds_section: z.enum(['194C', '194J', '194H', '194I', 'NONE']), tds_rate: z.coerce.number().min(0).max(40), status: z.enum(['active', 'inactive']).default('active'), notes: zOptStr(500),
});

const view = (c: any) => { const { pan_enc, account_number_enc, ...rest } = c; return { ...rest, pan_masked: mask(c.pan_last4), account_masked: mask(c.account_last4) }; };

r.get('/', async (req, res) => {
  const params: unknown[] = [cid()]; let w = 'WHERE c.company_id = ?';
  if (req.query.status) { w += ' AND c.status = ?'; params.push(String(req.query.status)); }
  if (req.query.q) { w += ' AND (c.name LIKE ? OR c.contractor_code LIKE ? OR c.business_name LIKE ?)'; params.push(...Array(3).fill(`%${req.query.q}%`)); }
  const rows = await query(`SELECT c.*, (SELECT COALESCE(SUM(net_amount),0) FROM contractor_payments p WHERE p.contractor_id = c.id AND p.status = 'paid') AS total_paid,
      (SELECT COUNT(*) FROM contractor_payments p WHERE p.contractor_id = c.id AND p.status IN ('pending','approved')) AS pending_payments
    FROM contractors c ${w} ORDER BY c.name`, params);
  res.json(rows.map(view));
});

r.get('/payments/all', async (req, res) => {
  const params: unknown[] = [cid()]; let w = 'WHERE p.company_id = ?';
  if (req.query.status) { w += ' AND p.status = ?'; params.push(String(req.query.status)); }
  res.json(await query(`SELECT p.*, c.name, c.contractor_code, c.tds_section FROM contractor_payments p JOIN contractors c ON c.id = p.contractor_id ${w} ORDER BY p.invoice_date DESC LIMIT 500`, params));
});

r.get('/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const c = await queryOne('SELECT * FROM contractors WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!c) throw notFound('Contractor');
  const payments = await query('SELECT p.*, u.full_name AS created_by_name FROM contractor_payments p LEFT JOIN users u ON u.id = p.created_by WHERE p.contractor_id = ? ORDER BY p.invoice_date DESC', [id]);
  res.json({ ...view(c), payments });
});

r.get('/:id/sensitive', requirePerm('employees.sensitive'), async (req, res) => {
  const id = idParam(req.params.id);
  const c = await queryOne<any>('SELECT pan_enc, account_number_enc FROM contractors WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!c) throw notFound('Contractor');
  await audit(req, { action: 'view_sensitive', module: 'contractors', recordId: id });
  res.json({ pan: decrypt(c.pan_enc), account_number: decrypt(c.account_number_enc) });
});

function cols(b: z.infer<typeof schema>) {
  const { pan, account_number, contractor_code, ...rest } = b;
  const out: Record<string, unknown> = { ...rest };
  if (pan) { out.pan_enc = encrypt(pan); out.pan_last4 = last4(pan); }
  if (account_number) { out.account_number_enc = encrypt(account_number); out.account_last4 = last4(account_number); }
  return out;
}

r.post('/', async (req, res) => {
  const b = schema.parse(req.body);
  if (b.contract_start && b.contract_end && b.contract_end < b.contract_start) throw badRequest('Contract end must be after start');
  const n = await queryOne<{ n: number }>('SELECT COUNT(*) AS n FROM contractors WHERE company_id = ?', [cid()]);
  const c = { ...cols(b), company_id: cid(), contractor_code: b.contractor_code ?? `CON${String(Number(n?.n ?? 0) + 1).padStart(4, '0')}` };
  const ins = await execute(`INSERT INTO contractors (${Object.keys(c).join(',')}) VALUES (${Object.keys(c).map(() => '?').join(',')})`, Object.values(c));
  await audit(req, { action: 'create', module: 'contractors', recordId: ins.insertId, newValue: { ...b, pan: b.pan ? 'set' : null, account_number: b.account_number ? 'set' : null } });
  res.status(201).json({ id: ins.insertId });
});

r.put('/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const b = schema.parse(req.body);
  const old = await queryOne<any>('SELECT * FROM contractors WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!old) throw notFound('Contractor');
  const c = cols(b);
  if (b.contractor_code) c.contractor_code = b.contractor_code;
  await execute(`UPDATE contractors SET ${Object.keys(c).map((k) => `${k} = ?`).join(',')} WHERE id = ? AND company_id = ?`, [...Object.values(c), id, cid()]);
  await audit(req, { action: 'update', module: 'contractors', recordId: id, oldValue: view(old), newValue: { ...b, pan: b.pan ? 'updated' : undefined, account_number: b.account_number ? 'updated' : undefined } });
  res.json({ ok: true });
});

r.post('/:id/payments', async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ invoice_number: zOptStr(60), invoice_date: zDate, description: z.string().trim().min(3).max(255), gross_amount: zMoney, tds_rate: z.coerce.number().min(0).max(40).optional() }).parse(req.body);
  const c = await queryOne<any>('SELECT * FROM contractors WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!c) throw notFound('Contractor');
  if (c.status !== 'active') throw badRequest('Contractor is inactive');
  const rate = b.tds_rate ?? Number(c.tds_rate);
  const tds = D(b.gross_amount).times(rate).dividedBy(100).toDecimalPlaces(0);
  const ins = await execute('INSERT INTO contractor_payments (contractor_id, invoice_number, invoice_date, description, gross_amount, tds_rate, tds_amount, net_amount, created_by) VALUES (?,?,?,?,?,?,?,?,?)',
    [id, b.invoice_number, b.invoice_date, b.description, b.gross_amount, rate, money(tds), money(D(b.gross_amount).minus(tds)), req.user!.id]);
  await audit(req, { action: 'create_payment', module: 'contractors', recordId: id, newValue: { ...b, tds: money(tds) } });
  res.status(201).json({ id: ins.insertId });
});

r.post('/payments/:pid/status', async (req, res) => {
  const pid = idParam(req.params.pid);
  const b = z.object({ status: z.enum(['approved', 'paid', 'cancelled']), payment_reference: zOptStr(100), payment_date: zOptDate }).parse(req.body);
  const p = await queryOne<any>('SELECT * FROM contractor_payments WHERE id = ? AND company_id = ?', [pid, cid()]);
  if (!p) throw notFound('Payment');
  const allowed: Record<string, string[]> = { pending: ['approved', 'cancelled'], approved: ['paid', 'cancelled'], paid: [], cancelled: [] };
  if (!allowed[p.status].includes(b.status)) throw badRequest(`A ${p.status} payment cannot be marked ${b.status}`);
  if (b.status === 'approved' && !can(req, 'payroll.approve', 'contractors.manage')) throw badRequest('Not allowed');
  if (b.status === 'paid' && (!b.payment_reference || !b.payment_date)) throw badRequest('Payment reference and date are required');
  await execute('UPDATE contractor_payments SET status = ?, payment_reference = COALESCE(?, payment_reference), payment_date = COALESCE(?, payment_date) WHERE id = ?', [b.status, b.payment_reference, b.payment_date, pid]);
  if (b.status === 'paid' && D(p.tds_amount).gt(0)) {
    // track TDS deposit obligation (due 7th of next month)
    const month = `${b.payment_date!.slice(0, 7)}-01`;
    const due = `${addMonths(month, 1).slice(0, 8)}${String((await getSetting('statutory')).tds.dueDay).padStart(2, '0')}`;
    const existing = await queryOne<any>("SELECT id FROM compliance_records WHERE company_id = ? AND compliance_type = 'TDS_CONTRACTOR' AND period_month = ? AND status = 'pending'", [cid(), month]);
    if (existing) await execute('UPDATE compliance_records SET amount_estimated = amount_estimated + ? WHERE id = ?', [p.tds_amount, existing.id]);
    else await execute("INSERT INTO compliance_records (company_id, compliance_type, period_month, due_date, amount_estimated, remarks) VALUES (?, 'TDS_CONTRACTOR', ?, ?, ?, 'TDS deducted on contractor payments')", [cid(), month, due, p.tds_amount]);
  }
  await audit(req, { action: `payment_${b.status}`, module: 'contractors', recordId: p.contractor_id, oldValue: { status: p.status }, newValue: { payment: pid, ...b } });
  res.json({ ok: true });
});

export default r;
