import { Router } from 'express';
import { z } from 'zod';
import { execute, query, queryOne } from '../db/pool.js';
import { requirePerm } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { badRequest, notFound } from '../utils/http.js';
import { idParam, zOptStr } from '../utils/validate.js';
import { cid } from '../tenancy.js';

const r = Router();

// Departments & designations are readable by every signed-in user (needed for forms and filters)
r.get('/departments', async (_req, res) => {
  res.json(await query(`SELECT d.*, (SELECT COUNT(*) FROM employees e WHERE e.department_id = d.id AND e.status IN ('active','onboarding','on_notice')) AS employee_count
    FROM departments d WHERE d.company_id = ? ORDER BY d.name`, [cid()]));
});
r.get('/designations', async (_req, res) => {
  res.json(await query(`SELECT g.*, (SELECT COUNT(*) FROM employees e WHERE e.designation_id = g.id AND e.status IN ('active','onboarding','on_notice')) AS employee_count
    FROM designations g WHERE g.company_id = ? ORDER BY g.level IS NULL, g.level, g.name`, [cid()]));
});

const deptSchema = z.object({ name: z.string().trim().min(2).max(120), code: zOptStr(20), is_active: z.boolean().default(true) });
const desigSchema = z.object({ name: z.string().trim().min(2).max(120), level: z.coerce.number().int().min(0).max(100).optional().nullable(), is_active: z.boolean().default(true) });

for (const [path, table, schema] of [['departments', 'departments', deptSchema], ['designations', 'designations', desigSchema]] as const) {
  r.post(`/${path}`, requirePerm('employees.manage'), async (req, res) => {
    const b = (schema as z.ZodTypeAny).parse(req.body) as Record<string, unknown>;
    b.is_active = b.is_active ? 1 : 0;
    b.company_id = cid();
    const ins = await execute(`INSERT INTO ${table} (${Object.keys(b).join(',')}) VALUES (${Object.keys(b).map(() => '?').join(',')})`, Object.values(b));
    await audit(req, { action: 'create', module: path, recordId: ins.insertId, newValue: b });
    res.status(201).json({ id: ins.insertId });
  });
  r.put(`/${path}/:id`, requirePerm('employees.manage'), async (req, res) => {
    const id = idParam(req.params.id);
    const b = (schema as z.ZodTypeAny).parse(req.body) as Record<string, unknown>;
    b.is_active = b.is_active ? 1 : 0;
    const old = await queryOne(`SELECT * FROM ${table} WHERE id = ? AND company_id = ?`, [id, cid()]);
    if (!old) throw notFound();
    await execute(`UPDATE ${table} SET ${Object.keys(b).map((k) => `${k} = ?`).join(',')} WHERE id = ? AND company_id = ?`, [...Object.values(b), id, cid()]);
    await audit(req, { action: 'update', module: path, recordId: id, oldValue: old, newValue: b });
    res.json({ ok: true });
  });
  r.delete(`/${path}/:id`, requirePerm('employees.manage'), async (req, res) => {
    const id = idParam(req.params.id);
    const col = table === 'departments' ? 'department_id' : 'designation_id';
    if (!(await queryOne(`SELECT id FROM ${table} WHERE id = ? AND company_id = ?`, [id, cid()]))) throw notFound();
    const used = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM employees WHERE ${col} = ?`, [id]);
    if (Number(used?.n) > 0) throw badRequest(`Cannot delete: ${used!.n} employee(s) are assigned. Deactivate it instead.`);
    await execute(`DELETE FROM ${table} WHERE id = ? AND company_id = ?`, [id, cid()]);
    await audit(req, { action: 'delete', module: path, recordId: id });
    res.json({ ok: true });
  });
}

// Work schedules (shifts)
const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Use HH:MM');
const schedSchema = z.object({
  name: z.string().trim().min(2).max(100), start_time: time, end_time: time,
  grace_minutes: z.coerce.number().int().min(0).max(180), half_day_minutes: z.coerce.number().int().min(30).max(720),
  full_day_minutes: z.coerce.number().int().min(60).max(1440),
  weekly_offs: z.array(z.coerce.number().int().min(0).max(6)).max(6),
  is_default: z.boolean().default(false),
});
r.get('/work-schedules', async (_req, res) => {
  res.json((await query('SELECT * FROM work_schedules WHERE company_id = ? ORDER BY is_default DESC, name', [cid()])).map((s: any) => ({ ...s, weekly_offs: s.weekly_offs === '' ? [] : s.weekly_offs.split(',').map(Number) })));
});
async function saveSchedule(b: z.infer<typeof schedSchema>, id?: number) {
  if (b.half_day_minutes >= b.full_day_minutes) throw badRequest('Half-day minutes must be less than full-day minutes');
  if (id && !(await queryOne('SELECT id FROM work_schedules WHERE id = ? AND company_id = ?', [id, cid()]))) throw notFound();
  if (b.is_default) await execute('UPDATE work_schedules SET is_default = 0 WHERE company_id = ?', [cid()]);
  const vals = [b.name, b.start_time, b.end_time, b.grace_minutes, b.half_day_minutes, b.full_day_minutes, b.weekly_offs.join(','), b.is_default ? 1 : 0];
  if (id) { await execute('UPDATE work_schedules SET name=?, start_time=?, end_time=?, grace_minutes=?, half_day_minutes=?, full_day_minutes=?, weekly_offs=?, is_default=? WHERE id = ? AND company_id = ?', [...vals, id, cid()]); return id; }
  return (await execute('INSERT INTO work_schedules (company_id, name, start_time, end_time, grace_minutes, half_day_minutes, full_day_minutes, weekly_offs, is_default) VALUES (?,?,?,?,?,?,?,?,?)', [cid(), ...vals])).insertId;
}
r.post('/work-schedules', requirePerm('attendance.manage'), async (req, res) => {
  const b = schedSchema.parse(req.body);
  const id = await saveSchedule(b);
  await audit(req, { action: 'create', module: 'work_schedules', recordId: id, newValue: b });
  res.status(201).json({ id });
});
r.put('/work-schedules/:id', requirePerm('attendance.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  const b = schedSchema.parse(req.body);
  await saveSchedule(b, id);
  await audit(req, { action: 'update', module: 'work_schedules', recordId: id, newValue: b });
  res.json({ ok: true });
});
r.delete('/work-schedules/:id', requirePerm('attendance.manage'), async (req, res) => {
  const id = idParam(req.params.id);
  const s = await queryOne<any>('SELECT is_default FROM work_schedules WHERE id = ? AND company_id = ?', [id, cid()]);
  if (!s) throw notFound();
  if (s.is_default) throw badRequest('The default schedule cannot be deleted');
  await execute('UPDATE employees SET work_schedule_id = NULL WHERE work_schedule_id = ?', [id]);
  await execute('DELETE FROM work_schedules WHERE id = ? AND company_id = ?', [id, cid()]);
  await audit(req, { action: 'delete', module: 'work_schedules', recordId: id });
  res.json({ ok: true });
});

export default r;
