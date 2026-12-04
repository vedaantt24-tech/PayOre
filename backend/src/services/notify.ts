import type { PoolConnection } from 'mysql2/promise';
import { execute, pool, query } from '../db/pool.js';
import { cid } from '../tenancy.js';

type Exec = PoolConnection | typeof pool;

export async function notifyUsers(userIds: number[], title: string, message: string | null, link: string | null, conn: Exec = pool) {
  const ids = [...new Set(userIds.filter(Boolean))];
  for (const id of ids) {
    await execute('INSERT INTO notifications (user_id, title, message, link) VALUES (?, ?, ?, ?)', [id, title, message, link], conn);
  }
}

export async function usersWithPermission(code: string, conn: Exec = pool): Promise<number[]> {
  const rows = await query<{ id: number }>(
    `SELECT DISTINCT u.id FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN role_permissions rp ON rp.role_id = ur.role_id AND rp.company_id = u.company_id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE u.is_active = 1 AND u.company_id = ? AND p.code = ?`, [cid(), code], conn);
  return rows.map((r) => r.id);
}

export async function userForEmployee(employeeId: number | null | undefined, conn: Exec = pool): Promise<number | null> {
  if (!employeeId) return null;
  const rows = await query<{ id: number }>('SELECT id FROM users WHERE employee_id = ? AND company_id = ? AND is_active = 1', [employeeId, cid()], conn);
  return rows[0]?.id ?? null;
}

export async function notifyEmployee(employeeId: number, title: string, message: string | null, link: string | null, conn: Exec = pool) {
  const uid = await userForEmployee(employeeId, conn);
  if (uid) await notifyUsers([uid], title, message, link, conn);
}

export async function notifyPermission(code: string, title: string, message: string | null, link: string | null, conn: Exec = pool, exceptUserId?: number) {
  const ids = (await usersWithPermission(code, conn)).filter((id) => id !== exceptUserId);
  await notifyUsers(ids, title, message, link, conn);
}
