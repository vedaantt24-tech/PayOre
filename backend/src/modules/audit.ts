import { Router } from 'express';
import { query, queryOne } from '../db/pool.js';
import { requirePerm } from '../middleware/auth.js';
import { paging } from '../utils/validate.js';
import { cid } from '../tenancy.js';

const r = Router();
// Read-only by design: there are no endpoints to edit or delete audit entries, and the table rejects UPDATE/DELETE.
r.get('/', requirePerm('audit.view'), async (req, res) => {
  const { page, pageSize, offset } = paging(req.query, 50);
  const params: unknown[] = [cid()]; let w = 'WHERE company_id = ?';
  if (req.query.module) { w += ' AND module = ?'; params.push(String(req.query.module)); }
  if (req.query.action) { w += ' AND action = ?'; params.push(String(req.query.action)); }
  if (req.query.user) { w += ' AND user_email LIKE ?'; params.push(`%${req.query.user}%`); }
  if (req.query.record_id) { w += ' AND record_id = ?'; params.push(String(req.query.record_id)); }
  if (req.query.from) { w += ' AND created_at >= ?'; params.push(`${req.query.from} 00:00:00`); }
  if (req.query.to) { w += ' AND created_at <= ?'; params.push(`${req.query.to} 23:59:59`); }
  const total = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM audit_logs ${w}`, params);
  const rows = await query(`SELECT * FROM audit_logs ${w} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]);
  const modules = await query('SELECT DISTINCT module FROM audit_logs WHERE company_id = ? ORDER BY module', [cid()]);
  res.json({ data: rows, total: Number(total?.n ?? 0), page, pageSize, modules: modules.map((m: any) => m.module) });
});
export default r;
