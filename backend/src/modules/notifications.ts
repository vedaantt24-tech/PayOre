import { Router } from 'express';
import { execute, query, queryOne } from '../db/pool.js';
import { idParam } from '../utils/validate.js';

const r = Router();
r.get('/', async (req, res) => {
  const rows = await query('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50', [req.user!.id]);
  const unread = await queryOne<{ n: number }>('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', [req.user!.id]);
  res.json({ items: rows, unread: Number(unread?.n ?? 0) });
});
r.post('/read-all', async (req, res) => {
  await execute('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [req.user!.id]);
  res.json({ ok: true });
});
r.post('/:id/read', async (req, res) => {
  await execute('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [idParam(req.params.id), req.user!.id]);
  res.json({ ok: true });
});
export default r;
