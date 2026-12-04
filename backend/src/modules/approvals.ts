import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { can } from '../middleware/auth.js';
import { canAct, decide, STEP_LABEL, type Step } from '../services/approvals.js';
import { idParam } from '../utils/validate.js';
import { cid } from '../tenancy.js';

const r = Router();

/** Pending requests the signed-in user can act on (or all pending, for users with approvals.view_all). */
r.get('/', async (req, res) => {
  const scope = String(req.query.scope ?? 'mine');
  const params: unknown[] = [cid()]; let w = 'WHERE ar.company_id = ?';
  if (req.query.type) { w += ' AND ar.request_type = ?'; params.push(String(req.query.type)); }
  if (scope === 'history') {
    if (!can(req, 'approvals.view_all')) {
      w += ' AND (ar.requested_by = ? OR ar.employee_id = ? OR EXISTS (SELECT 1 FROM approval_history h WHERE h.approval_request_id = ar.id AND h.acted_by = ?))';
      params.push(req.user!.id, req.user!.employeeId ?? 0, req.user!.id);
    }
    const rows = await query(`SELECT ar.*, u.full_name AS requested_by_name FROM approval_requests ar LEFT JOIN users u ON u.id = ar.requested_by ${w} AND ar.status <> 'pending' ORDER BY ar.updated_at DESC LIMIT 300`, params);
    return res.json(rows.map((x: any) => ({ ...x, details: undefined, step_label: STEP_LABEL[x.current_step as Step] })));
  }
  if (scope === 'submitted') {
    w += ' AND (ar.requested_by = ? OR ar.employee_id = ?)'; params.push(req.user!.id, req.user!.employeeId ?? 0);
    const rows = await query(`SELECT ar.*, u.full_name AS requested_by_name FROM approval_requests ar LEFT JOIN users u ON u.id = ar.requested_by ${w} ORDER BY ar.created_at DESC LIMIT 300`, params);
    return res.json(rows.map((x: any) => ({ ...x, details: undefined, step_label: STEP_LABEL[x.current_step as Step] })));
  }
  const rows = await query<any>(`SELECT ar.*, u.full_name AS requested_by_name FROM approval_requests ar LEFT JOIN users u ON u.id = ar.requested_by ${w} AND ar.status = 'pending' ORDER BY ar.created_at`, params);
  const out = [];
  for (const x of rows) {
    const actionable = await canAct(req.user!, x);
    if (actionable || (scope === 'all' && can(req, 'approvals.view_all'))) out.push({ ...x, details: JSON.parse(x.details || '{}').data, actionable, step_label: STEP_LABEL[x.current_step as Step] });
  }
  res.json(out);
});

r.get('/:id/history', async (req, res) => {
  const id = idParam(req.params.id);
  res.json(await query('SELECT h.*, u.full_name FROM approval_history h JOIN approval_requests ar ON ar.id = h.approval_request_id LEFT JOIN users u ON u.id = h.acted_by WHERE h.approval_request_id = ? AND ar.company_id = ? ORDER BY h.id', [id, cid()]));
});

r.post('/:id/decide', async (req, res) => {
  const id = idParam(req.params.id);
  const b = z.object({ action: z.enum(['approve', 'reject']), comment: z.string().trim().max(500).optional().nullable() }).parse(req.body);
  res.json(await decide(req, id, b.action, b.comment || null));
});

export default r;
