import { Router, type Request } from 'express';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { PoolConnection } from 'mysql2/promise';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import { assertEmployeeAccess, can, requirePerm } from '../middleware/auth.js';
import { saveUpload, storagePath, upload } from '../middleware/upload.js';
import { decrypt, encrypt, last4, mask, randomToken } from '../utils/crypto.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/http.js';
import { idParam, paging, zDate, zOptDate, zOptStr } from '../utils/validate.js';
import { audit } from '../services/audit.js';
import { createApproval, registerApprovalHandler } from '../services/approvals.js';
import { todayIST } from '../utils/dates.js';
import { cid } from '../tenancy.js';
import { assertEmployeeCapacity } from '../services/entitlements.js';
import { trackUsage } from '../services/usage.js';

/** 404 unless the employee belongs to the signed-in user's company. */
export async function ownEmployee(id: number) {
  const e = await queryOne<{ id: number }>('SELECT id FROM employees WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!e) throw notFound('Employee');
}

const r = Router();

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

const employeeSchema = z.object({
  employee_code: zOptStr(30),
  first_name: z.string().trim().min(1, 'First name is required').max(80),
  last_name: zOptStr(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  phone: zOptStr(20).refine((v) => !v || /^[0-9+\-\s]{7,20}$/.test(v), 'Enter a valid phone number'),
  date_of_birth: zOptDate,
  gender: z.enum(['male', 'female', 'other', 'undisclosed']).optional().nullable(),
  marital_status: z.enum(['single', 'married', 'other']).optional().nullable(),
  blood_group: zOptStr(5),
  department_id: z.coerce.number().int().positive().optional().nullable(),
  designation_id: z.coerce.number().int().positive().optional().nullable(),
  manager_id: z.coerce.number().int().positive().optional().nullable(),
  work_schedule_id: z.coerce.number().int().positive().optional().nullable(),
  employment_type: z.enum(['full_time', 'part_time', 'contract', 'intern', 'probation']).default('full_time'),
  date_of_joining: zDate,
  confirmation_date: zOptDate,
  work_location: zOptStr(120),
  pan: zOptStr(10).transform((v) => v?.toUpperCase() ?? null).refine((v) => !v || PAN.test(v), 'PAN must look like ABCDE1234F'),
  aadhaar: zOptStr(14).transform((v) => v?.replace(/\s/g, '') ?? null).refine((v) => !v || /^\d{12}$/.test(v), 'Aadhaar must be 12 digits'),
  uan: zOptStr(20),
  esi_number: zOptStr(20),
  pf_applicable: z.boolean().default(true),
  esi_applicable: z.boolean().default(true),
  pt_applicable: z.boolean().default(true),
  tax_regime: z.enum(['new', 'old']).default('new'),
  current_address: zOptStr(1000),
  permanent_address: zOptStr(1000),
  city: zOptStr(100),
  state: zOptStr(100),
  pincode: zOptStr(10).refine((v) => !v || /^\d{6}$/.test(v), 'PIN code must be 6 digits'),
  emergency_name: zOptStr(120),
  emergency_relation: zOptStr(60),
  emergency_phone: zOptStr(20),
});

const bankSchema = z.object({
  account_holder: z.string().trim().min(2).max(160),
  bank_name: z.string().trim().min(2).max(160),
  account_number: z.string().trim().regex(/^\d{6,18}$/, 'Account number must be 6-18 digits'),
  ifsc: z.string().trim().toUpperCase().regex(IFSC, 'IFSC must look like HDFC0001234'),
  branch: zOptStr(160),
});

const SELECT = `SELECT e.*, d.name AS department_name, g.name AS designation_name,
  CONCAT(m.first_name, ' ', COALESCE(m.last_name, '')) AS manager_name, m.employee_code AS manager_code,
  ws.name AS work_schedule_name
  FROM employees e
  LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN designations g ON g.id = e.designation_id
  LEFT JOIN employees m ON m.id = e.manager_id
  LEFT JOIN work_schedules ws ON ws.id = e.work_schedule_id`;

/** Removes encrypted columns and shows only masked identifiers. */
export function sanitizeEmployee(e: any) {
  if (!e) return e;
  const { pan_enc, aadhaar_enc, ...rest } = e;
  return { ...rest, full_name: `${e.first_name} ${e.last_name ?? ''}`.trim(), pan_masked: mask(e.pan_last4), aadhaar_masked: e.aadhaar_last4 ? `XXXX XXXX ${e.aadhaar_last4}` : null };
}

/** Moves employees whose approved exit date has passed to 'exited' and disables their login. */
export async function syncExitedEmployees() {
  const today = todayIST();
  await execute(`UPDATE users u JOIN employees e ON e.id = u.employee_id SET u.is_active = 0
     WHERE e.status = 'on_notice' AND e.exit_date IS NOT NULL AND e.exit_date < ?`, [today]);
  await execute("UPDATE employees SET status = 'exited' WHERE status = 'on_notice' AND exit_date IS NOT NULL AND exit_date < ?", [today]);
}

async function nextEmployeeCode(conn: PoolConnection) {
  const row = await queryOne<{ n: number }>("SELECT COALESCE(MAX(CAST(SUBSTRING(employee_code, 4) AS UNSIGNED)), 0) AS n FROM employees WHERE company_id = ? AND employee_code REGEXP '^EMP[0-9]+$'", [cid()], conn);
  return `EMP${String(Number(row?.n ?? 0) + 1).padStart(4, '0')}`;
}

function toColumns(b: z.infer<typeof employeeSchema>) {
  const { pan, aadhaar, employee_code, ...cols } = b;
  return {
    ...cols,
    pf_applicable: b.pf_applicable ? 1 : 0, esi_applicable: b.esi_applicable ? 1 : 0, pt_applicable: b.pt_applicable ? 1 : 0,
    pan_enc: encrypt(pan), pan_last4: last4(pan), aadhaar_enc: encrypt(aadhaar), aadhaar_last4: last4(aadhaar),
  };
}

async function validateRefs(b: z.infer<typeof employeeSchema>, selfId?: number) {
  if (b.manager_id && b.manager_id === selfId) throw badRequest('An employee cannot report to themselves');
  if (b.manager_id) {
    // prevent reporting cycles
    let cur: number | null = b.manager_id; let guard = 0;
    while (cur && guard++ < 50) {
      if (cur === selfId) throw badRequest('This reporting manager would create a reporting loop');
      const m: { manager_id: number | null } | null = await queryOne('SELECT manager_id FROM employees WHERE id = ? AND company_id = ?', [cur, cid()]);
      if (!m) throw badRequest('Selected reporting manager does not exist');
      cur = m.manager_id;
    }
  }
  for (const [col, table, label] of [['department_id', 'departments', 'department'], ['designation_id', 'designations', 'designation'], ['work_schedule_id', 'work_schedules', 'work schedule']] as const) {
    if (b[col] && !(await queryOne(`SELECT id FROM ${table} WHERE id = ? AND company_id = ?`, [b[col], cid()]))) throw badRequest(`Selected ${label} does not exist`);
  }
  if (b.date_of_birth && b.date_of_birth >= b.date_of_joining) throw badRequest('Date of birth must be before the joining date');
}

// ---------- list / lookup ----------
r.get('/', async (req, res) => {
  const teamOnly = !can(req, 'employees.view');
  if (teamOnly && !can(req, 'team.manage')) throw forbidden();
  await syncExitedEmployees();
  const { page, pageSize, offset } = paging(req.query);
  const where: string[] = ['e.company_id = ?']; const params: unknown[] = [cid()];
  if (teamOnly) { where.push('e.manager_id = ?'); params.push(req.user!.employeeId ?? 0); }
  const q = String(req.query.q ?? '').trim();
  if (q) { where.push("(e.first_name LIKE ? OR e.last_name LIKE ? OR e.employee_code LIKE ? OR e.email LIKE ? OR CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) LIKE ?)"); params.push(...Array(5).fill(`%${q}%`)); }
  for (const [key, col] of [['department_id', 'e.department_id'], ['designation_id', 'e.designation_id'], ['status', 'e.status'], ['employment_type', 'e.employment_type'], ['manager_id', 'e.manager_id']] as const) {
    if (req.query[key]) { where.push(`${col} = ?`); params.push(String(req.query[key])); }
  }
  if (req.query.joined_from) { where.push('e.date_of_joining >= ?'); params.push(String(req.query.joined_from)); }
  if (req.query.joined_to) { where.push('e.date_of_joining <= ?'); params.push(String(req.query.joined_to)); }
  const sorts: Record<string, string> = { name: 'e.first_name', code: 'e.employee_code', joining: 'e.date_of_joining', department: 'd.name', status: 'e.status' };
  const sort = sorts[String(req.query.sort)] ?? 'e.employee_code';
  const dir = req.query.dir === 'desc' ? 'DESC' : 'ASC';
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM employees e LEFT JOIN departments d ON d.id = e.department_id ${w}`, params);
  const rows = await query(`${SELECT} ${w} ORDER BY ${sort} ${dir}, e.id LIMIT ? OFFSET ?`, [...params, pageSize, offset]);
  res.json({ data: rows.map(sanitizeEmployee), total: Number(total?.n ?? 0), page, pageSize });
});

r.get('/lookup', async (req, res) => {
  const all = can(req, 'employees.view', 'attendance.view_all', 'leave.view_all', 'payroll.view', 'salary.view', 'letters.manage', 'reimbursements.view_all', 'payslips.view_all', 'tax.manage', 'reports.view');
  if (!all && !can(req, 'team.manage')) throw forbidden();
  const includeExited = req.query.includeExited === 'true';
  const params: unknown[] = [];
  params.push(cid());
  let w = includeExited ? 'WHERE e.company_id = ?' : "WHERE e.company_id = ? AND e.status IN ('onboarding','active','on_notice')";
  if (!all) { w += ' AND e.manager_id = ?'; params.push(req.user!.employeeId ?? 0); }
  const rows = await query(`SELECT e.id, e.employee_code, CONCAT(e.first_name, ' ', COALESCE(e.last_name, '')) AS name, e.status, e.department_id
    FROM employees e ${w} ORDER BY e.first_name`, params);
  res.json(rows);
});

// ---------- create ----------
r.post('/', requirePerm('employees.manage'), async (req, res) => {
  const b = employeeSchema.parse(req.body);
  const login = z.object({ create_login: z.boolean().default(false) }).parse(req.body);
  await validateRefs(b);
  await assertEmployeeCapacity(cid());
  const result = await withTransaction(async (conn) => {
    const code = b.employee_code ?? (await nextEmployeeCode(conn));
    const cols = { ...toColumns(b), employee_code: code, company_id: cid() };
    if (!cols.work_schedule_id) {
      const ws = await queryOne<{ id: number }>('SELECT id FROM work_schedules WHERE company_id = ? AND is_default = 1 LIMIT 1', [cid()], conn);
      cols.work_schedule_id = ws?.id ?? null;
    }
    const keys = Object.keys(cols);
    const ins = await execute(`INSERT INTO employees (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, Object.values(cols), conn);
    let tempPassword: string | null = null;
    if (login.create_login) {
      const exists = await queryOne('SELECT id FROM users WHERE email = ?', [b.email], conn);
      if (exists) throw conflict('A user account with this email already exists');
      tempPassword = `Po${randomToken(4)}9`;
      const u = await execute('INSERT INTO users (company_id, email, password_hash, full_name, employee_id, must_change_password) VALUES (?, ?, ?, ?, ?, 1)',
        [cid(), b.email, await bcrypt.hash(tempPassword, 12), `${b.first_name} ${b.last_name ?? ''}`.trim(), ins.insertId], conn);
      await execute("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = 'employee'", [u.insertId], conn);
    }
    await audit(req, { action: 'create', module: 'employees', recordId: ins.insertId, newValue: { ...b, pan: b.pan ? 'set' : null, aadhaar: b.aadhaar ? 'set' : null } }, conn);
    await trackUsage(cid(), 'employees_added');
    return { id: ins.insertId, employee_code: code, tempPassword };
  });
  res.status(201).json(result);
});

// ---------- detail ----------
r.get('/:id', async (req, res) => {
  const id = idParam(req.params.id);
  await assertEmployeeAccess(req, id, 'employees.view');
  const e = await queryOne(`${SELECT} WHERE e.id = ? AND e.company_id = ?`, [id, cid()]);
  if (!e) throw notFound('Employee');
  const bank = await queryOne<any>('SELECT id, account_holder, bank_name, account_last4, ifsc, branch FROM employee_bank_accounts WHERE employee_id = ? AND is_primary = 1', [id]);
  const user = await queryOne('SELECT id, email, is_active FROM users WHERE employee_id = ?', [id]);
  const reports = await query("SELECT id, employee_code, CONCAT(first_name,' ',COALESCE(last_name,'')) AS name FROM employees WHERE manager_id = ? AND status <> 'exited'", [id]);
  const salary = await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM employee_salary_assignments WHERE employee_id = ? AND status = 'active'", [id]);
  const docs = await queryOne<{ n: number }>('SELECT COUNT(*) AS n FROM employee_documents WHERE employee_id = ?', [id]);
  const pendingExit = await queryOne("SELECT id FROM approval_requests WHERE request_type = 'employee_exit' AND reference_id = ? AND company_id = ? AND status = 'pending'", [id, cid()]);
  const emp = sanitizeEmployee(e);
  res.json({
    ...emp,
    bank: bank ? { ...bank, account_masked: mask(bank.account_last4) } : null,
    user, reports, pendingExit: !!pendingExit,
    onboarding: {
      personal: !!(emp.date_of_birth && emp.phone && emp.current_address),
      identity: !!emp.pan_last4,
      bank: !!bank,
      salary: Number(salary?.n) > 0,
      documents: Number(docs?.n) > 0,
      login: !!user,
    },
  });
});

/** Reveals decrypted identifiers. Restricted and audited. */
r.get('/:id/sensitive', requirePerm('employees.sensitive'), async (req, res) => {
  const id = idParam(req.params.id);
  await ownEmployee(id);
  const e = await queryOne<any>('SELECT pan_enc, aadhaar_enc FROM employees WHERE id = ?', [id]);
  if (!e) throw notFound('Employee');
  const bank = await queryOne<any>('SELECT account_number_enc FROM employee_bank_accounts WHERE employee_id = ? AND is_primary = 1', [id]);
  await audit(req, { action: 'view_sensitive', module: 'employees', recordId: id });
  res.json({ pan: decrypt(e.pan_enc), aadhaar: decrypt(e.aadhaar_enc), account_number: decrypt(bank?.account_number_enc) });
});

// ---------- update ----------
r.put('/:id', requirePerm('employees.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  const old = await queryOne<any>('SELECT * FROM employees WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!old) throw notFound('Employee');
  const b = employeeSchema.parse(req.body);
  await validateRefs(b, id);
  const keepPan = z.object({ keep_pan: z.boolean().default(true), keep_aadhaar: z.boolean().default(true) }).parse(req.body);
  const cols: Record<string, unknown> = toColumns(b);
  // blank PAN/Aadhaar in an edit form means "unchanged" unless explicitly cleared
  if (!b.pan && keepPan.keep_pan) { delete cols.pan_enc; delete cols.pan_last4; }
  if (!b.aadhaar && keepPan.keep_aadhaar) { delete cols.aadhaar_enc; delete cols.aadhaar_last4; }
  if (b.employee_code) cols.employee_code = b.employee_code;
  await execute(`UPDATE employees SET ${Object.keys(cols).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(cols), id]);
  const changed: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(cols)) {
    if (k.endsWith('_enc')) { if (v !== undefined && v !== null) changed[k.replace('_enc', '')] = { from: 'hidden', to: 'updated' }; continue; }
    if (String(old[k] ?? '') !== String(v ?? '')) changed[k] = { from: old[k], to: v };
  }
  await execute('UPDATE users SET full_name = ? WHERE employee_id = ?', [`${b.first_name} ${b.last_name ?? ''}`.trim(), id]);
  await audit(req, { action: 'update', module: 'employees', recordId: id, oldValue: Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.from])), newValue: Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.to])) });
  res.json({ ok: true });
});

r.put('/:id/bank', requirePerm('employees.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  await ownEmployee(id);
  const b = bankSchema.parse(req.body);
  const old = await queryOne<any>('SELECT id, bank_name, account_last4, ifsc FROM employee_bank_accounts WHERE employee_id = ? AND is_primary = 1', [id]);
  if (old) {
    await execute('UPDATE employee_bank_accounts SET account_holder=?, bank_name=?, account_number_enc=?, account_last4=?, ifsc=?, branch=? WHERE id = ?',
      [b.account_holder, b.bank_name, encrypt(b.account_number), last4(b.account_number), b.ifsc, b.branch, old.id]);
  } else {
    await execute('INSERT INTO employee_bank_accounts (employee_id, account_holder, bank_name, account_number_enc, account_last4, ifsc, branch) VALUES (?,?,?,?,?,?,?)',
      [id, b.account_holder, b.bank_name, encrypt(b.account_number), last4(b.account_number), b.ifsc, b.branch]);
  }
  await audit(req, { action: 'update_bank', module: 'employees', recordId: id, oldValue: old ? { bank: old.bank_name, account: mask(old.account_last4), ifsc: old.ifsc } : null, newValue: { bank: b.bank_name, account: mask(last4(b.account_number)), ifsc: b.ifsc } });
  res.json({ ok: true });
});

r.post('/:id/activate', requirePerm('employees.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  const e = await queryOne<any>('SELECT status FROM employees WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!e) throw notFound('Employee');
  if (!['onboarding', 'inactive'].includes(e.status)) throw badRequest('Only onboarding or inactive employees can be activated');
  await execute("UPDATE employees SET status = 'active' WHERE id = ?", [id]);
  await execute('UPDATE users SET is_active = 1 WHERE employee_id = ?', [id]);
  await audit(req, { action: 'activate', module: 'employees', recordId: id, oldValue: { status: e.status }, newValue: { status: 'active' } });
  res.json({ ok: true });
});

r.post('/:id/deactivate', requirePerm('employees.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  const e = await queryOne<any>('SELECT status FROM employees WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!e) throw notFound('Employee');
  await execute("UPDATE employees SET status = 'inactive' WHERE id = ?", [id]);
  await execute('UPDATE users SET is_active = 0 WHERE employee_id = ?', [id]);
  await audit(req, { action: 'deactivate', module: 'employees', recordId: id, oldValue: { status: e.status }, newValue: { status: 'inactive' } });
  res.json({ ok: true });
});

// ---------- exit workflow ----------
r.post('/:id/exit', requirePerm('employees.manage', 'employees.exit'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ exit_date: zDate, exit_reason: z.string().trim().min(3, 'Please give a reason').max(255) }).parse(req.body);
  const e = await queryOne<any>("SELECT id, first_name, last_name, status, date_of_joining FROM employees WHERE id = ? AND company_id = ?", [id, cid()]);
  if (!e) throw notFound('Employee');
  if (['exited', 'inactive'].includes(e.status)) throw badRequest('Employee has already exited');
  if (b.exit_date < e.date_of_joining) throw badRequest('Exit date cannot be before the joining date');
  const pending = await queryOne("SELECT id FROM approval_requests WHERE request_type='employee_exit' AND reference_id = ? AND company_id = ? AND status='pending'", [id, cid()]);
  if (pending) throw conflict('An exit request is already awaiting approval');
  await withTransaction(async (conn) => {
    await createApproval(conn, { type: 'employee_exit', referenceId: id, employeeId: id, requestedBy: req.user!.id,
      title: `Exit of ${e.first_name} ${e.last_name ?? ''} on ${b.exit_date}`.trim(), steps: ['exit'], data: b });
    await audit(req, { action: 'exit_initiated', module: 'employees', recordId: id, newValue: b }, conn);
  });
  res.json({ ok: true });
});

registerApprovalHandler('employee_exit', {
  link: (id) => `/employees/${id}`,
  onApproved: async (conn, id) => {
    const ar = await queryOne<any>("SELECT details FROM approval_requests WHERE request_type='employee_exit' AND reference_id = ? AND company_id = ? ORDER BY id DESC LIMIT 1", [id, cid()], conn);
    const data = JSON.parse(ar?.details ?? '{}').data ?? {};
    const status = data.exit_date < todayIST() ? 'exited' : 'on_notice';
    await execute('UPDATE employees SET status = ?, exit_date = ?, exit_reason = ? WHERE id = ?', [status, data.exit_date, data.exit_reason, id], conn);
    if (status === 'exited') await execute('UPDATE users SET is_active = 0 WHERE employee_id = ?', [id], conn);
    await execute("UPDATE leave_requests SET status = 'cancelled' WHERE employee_id = ? AND from_date > ? AND status IN ('pending_manager','pending_hr')", [id, data.exit_date], conn);
  },
  onRejected: async () => undefined,
});

// ---------- documents ----------
r.get('/:id/documents', async (req, res) => {
  const id = idParam(req.params.id);
  await assertEmployeeAccess(req, id, 'employees.view', 'documents.manage');
  res.json(await query(`SELECT d.id, d.doc_type, d.title, d.file_name, d.mime_type, d.size_bytes, d.created_at, u.full_name AS uploaded_by_name
    FROM employee_documents d LEFT JOIN users u ON u.id = d.uploaded_by WHERE d.employee_id = ? ORDER BY d.created_at DESC`, [id]));
});

r.post('/:id/documents', upload.single('file'), async (req, res) => {
  const id = idParam(req.params.id);
  if (req.user!.employeeId !== id && !can(req, 'documents.manage')) throw forbidden();
  const b = z.object({ doc_type: z.string().trim().min(2).max(60), title: z.string().trim().min(2).max(160) }).parse(req.body);
  const emp = await queryOne('SELECT id FROM employees WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!emp) throw notFound('Employee');
  const f = saveUpload(req.file, 'documents');
  const ins = await execute('INSERT INTO employee_documents (employee_id, doc_type, title, file_name, stored_name, mime_type, size_bytes, uploaded_by) VALUES (?,?,?,?,?,?,?,?)',
    [id, b.doc_type, b.title, f.originalName, f.storedName, f.mime, f.size, req.user!.id]);
  await audit(req, { action: 'upload_document', module: 'employees', recordId: id, newValue: { document: ins.insertId, ...b } });
  res.status(201).json({ id: ins.insertId });
});

export async function sendDocument(req: Request, res: any, docId: number) {
  const d = await queryOne<any>('SELECT * FROM employee_documents WHERE id = ? AND company_id = ?', [docId, cid()]);
  if (!d) throw notFound('Document');
  await assertEmployeeAccess(req, d.employee_id, 'employees.view', 'documents.manage');
  const p = storagePath('documents', d.stored_name);
  if (!fs.existsSync(p)) throw notFound('File');
  res.setHeader('Content-Type', d.mime_type);
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(d.file_name)}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(p).pipe(res);
}

r.get('/documents/:docId/download', async (req, res) => sendDocument(req, res, idParam(req.params.docId)));

r.delete('/documents/:docId', requirePerm('documents.manage'), async (req, res) => {
  const docId = idParam(req.params.docId);
  const d = await queryOne<any>('SELECT * FROM employee_documents WHERE id = ? AND company_id = ?', [docId, cid()]);
  if (!d) throw notFound('Document');
  await execute('DELETE FROM employee_documents WHERE id = ? AND company_id = ?', [docId, cid()]);
  fs.rm(storagePath('documents', d.stored_name), { force: true }, () => undefined);
  await audit(req, { action: 'delete_document', module: 'employees', recordId: d.employee_id, oldValue: { document: docId, title: d.title } });
  res.json({ ok: true });
});

// ---------- activity history ----------
r.get('/:id/activity', async (req, res) => {
  const id = idParam(req.params.id);
  await assertEmployeeAccess(req, id, 'employees.view');
  const rows = await query(`SELECT a.id, a.action, a.module, a.user_email, a.old_value, a.new_value, a.created_at
    FROM audit_logs a WHERE a.company_id = ? AND a.module = 'employees' AND a.record_id = ? ORDER BY a.id DESC LIMIT 100`, [cid(), String(id)]);
  const approvals = await query(`SELECT ar.id, ar.request_type, ar.title, ar.status, ar.created_at FROM approval_requests ar WHERE ar.employee_id = ? AND ar.company_id = ? ORDER BY ar.id DESC LIMIT 50`, [id, cid()]);
  res.json({ audit: rows, approvals });
});

export default r;
