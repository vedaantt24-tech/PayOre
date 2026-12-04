import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env.js';
import { execute, query, queryOne } from '../db/pool.js';
import { assertEmployeeAccess, can, requirePerm } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { companyInfo, renderLetter, inr } from '../services/pdf.js';
import { badRequest, forbidden, notFound } from '../utils/http.js';
import { idParam, zOptDate } from '../utils/validate.js';
import { formatDDMMYYYY, todayIST } from '../utils/dates.js';
import { amountInWords } from '../utils/numberToWords.js';
import { cid } from '../tenancy.js';

const r = Router();

export const PLACEHOLDERS = ['employee_name', 'first_name', 'employee_code', 'designation', 'department', 'date_of_joining', 'exit_date', 'annual_ctc', 'annual_ctc_words', 'company_name', 'company_address', 'today', 'manager_name', 'effective_date'];

r.get('/templates', requirePerm('letters.manage'), async (_req, res) => {
  res.json({ templates: await query('SELECT * FROM letter_templates WHERE company_id = ? ORDER BY name', [cid()]), placeholders: PLACEHOLDERS });
});

r.put('/templates/:id', requirePerm('letters.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ name: z.string().trim().min(2).max(120), subject: z.string().trim().min(2).max(200), body: z.string().trim().min(10).max(20000), is_active: z.boolean().default(true) }).parse(req.body);
  const unknown = [...b.body.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]).filter((p) => !PLACEHOLDERS.includes(p));
  if (unknown.length) throw badRequest(`Unknown placeholder(s): ${[...new Set(unknown)].join(', ')}`);
  const old = await queryOne('SELECT * FROM letter_templates WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!old) throw notFound('Template');
  await execute('UPDATE letter_templates SET name=?, subject=?, body=?, is_active=?, updated_by=? WHERE id = ? AND company_id = ?', [b.name, b.subject, b.body, +b.is_active, req.user!.id, id, cid()]);
  await audit(req, { action: 'update', module: 'letters', recordId: id, oldValue: old, newValue: b });
  res.json({ ok: true });
});

async function fillTemplate(tpl: any, employeeId: number, effectiveDate: string | null) {
  const e = await queryOne<any>(`SELECT e.*, d.name AS department, g.name AS designation, CONCAT(m.first_name,' ',COALESCE(m.last_name,'')) AS manager_name
    FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN designations g ON g.id = e.designation_id LEFT JOIN employees m ON m.id = e.manager_id WHERE e.id = ? AND e.company_id = ?`, [employeeId, cid()]);
  if (!e) throw notFound('Employee');
  const sal = await queryOne<any>("SELECT annual_ctc, effective_from FROM employee_salary_assignments WHERE employee_id = ? AND status IN ('active','pending_approval') ORDER BY effective_from DESC LIMIT 1", [employeeId]);
  const c = await companyInfo();
  const ctc = sal?.annual_ctc ?? '0';
  const values: Record<string, string> = {
    employee_name: `${e.first_name} ${e.last_name ?? ''}`.trim(), first_name: e.first_name, employee_code: e.employee_code,
    designation: e.designation ?? '-', department: e.department ?? '-', date_of_joining: formatDDMMYYYY(e.date_of_joining),
    exit_date: e.exit_date ? formatDDMMYYYY(e.exit_date) : '-', annual_ctc: inr(ctc).replace('Rs. ', ''), annual_ctc_words: amountInWords(ctc),
    company_name: c.name ?? '', company_address: c.address ?? '', today: formatDDMMYYYY(todayIST()), manager_name: e.manager_name?.trim() || '-',
    effective_date: formatDDMMYYYY(effectiveDate ?? sal?.effective_from ?? todayIST()),
  };
  const fill = (s: string) => s.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_m, k) => values[k] ?? '').replace(/\\n/g, '\n');
  return { subject: fill(tpl.subject), body: fill(tpl.body), employee: e, values };
}

r.post('/preview', requirePerm('letters.manage'), async (req, res) => {
  const b = z.object({ template_id: z.number().int().positive(), employee_id: z.number().int().positive(), effective_date: zOptDate }).parse(req.body);
  const tpl = await queryOne('SELECT * FROM letter_templates WHERE id = ? AND company_id = ?', [b.template_id, cid()]);
  if (!tpl) throw notFound('Template');
  const out = await fillTemplate(tpl, b.employee_id, b.effective_date);
  res.json({ subject: out.subject, body: out.body });
});

r.post('/generate', requirePerm('letters.manage'), async (req, res) => {
  const b = z.object({ template_id: z.number().int().positive(), employee_id: z.number().int().positive(), effective_date: zOptDate, body: z.string().max(20000).optional() }).parse(req.body);
  const tpl = await queryOne<any>('SELECT * FROM letter_templates WHERE id = ? AND company_id = ? AND is_active = 1', [b.template_id, cid()]);
  if (!tpl) throw notFound('Template');
  const out = await fillTemplate(tpl, b.employee_id, b.effective_date);
  const rel = path.posix.join('letters', `${out.employee.employee_code}-${tpl.code}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.pdf`);
  const reference = `${tpl.code.toUpperCase()}/${out.employee.employee_code}/${todayIST().replace(/-/g, '')}`;
  await renderLetter({ subject: out.subject, body: b.body?.trim() || out.body, employeeName: out.values.employee_name, file: path.join(env.storageDir, 'generated', rel), reference });
  const ins = await execute('INSERT INTO generated_letters (template_id, employee_id, title, file_path, generated_by) VALUES (?,?,?,?,?)', [tpl.id, b.employee_id, `${tpl.name} - ${out.values.employee_name}`, rel, req.user!.id]);
  await audit(req, { action: 'generate', module: 'letters', recordId: ins.insertId, newValue: { template: tpl.code, employee_id: b.employee_id } });
  res.status(201).json({ id: ins.insertId });
});

r.get('/generated', async (req, res) => {
  const params: unknown[] = [cid()]; let w = 'WHERE gl.company_id = ?';
  if (req.query.employeeId) {
    const id = idParam(req.query.employeeId);
    await assertEmployeeAccess(req, id, 'letters.manage', 'employees.view');
    w += ' AND gl.employee_id = ?'; params.push(id);
  } else if (!can(req, 'letters.manage')) throw forbidden();
  res.json(await query(`SELECT gl.id, gl.title, gl.generated_at, gl.employee_id, t.name AS template_name, e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, u.full_name AS generated_by_name
    FROM generated_letters gl JOIN letter_templates t ON t.id = gl.template_id JOIN employees e ON e.id = gl.employee_id LEFT JOIN users u ON u.id = gl.generated_by ${w} ORDER BY gl.id DESC LIMIT 300`, params));
});

r.get('/generated/:id/download', async (req, res) => {
  const id = idParam(req.params.id);
  const gl = await queryOne<any>('SELECT * FROM generated_letters WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!gl) throw notFound('Letter');
  await assertEmployeeAccess(req, gl.employee_id, 'letters.manage', 'employees.view');
  const file = path.join(env.storageDir, 'generated', gl.file_path);
  if (!fs.existsSync(file)) throw notFound('File');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(gl.title)}.pdf"`);
  fs.createReadStream(file).pipe(res);
});

export default r;
