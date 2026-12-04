import type { NextFunction, Request, Response } from 'express';
import { query, queryOne } from '../db/pool.js';
import { HttpError, forbidden } from '../utils/http.js';
import { runWithCompany } from '../tenancy.js';
import { recordActivity } from '../services/usage.js';

export interface AuthUser {
  id: number;
  companyId: number;
  email: string;
  fullName: string;
  employeeId: number | null;
  roles: string[];
  permissions: Set<string>;
  mustChangePassword: boolean;
  hasReports: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { user?: AuthUser } }
}
declare module 'express-session' {
  interface SessionData { userId?: number; csrfToken?: string }
}

export async function loadUser(userId: number): Promise<AuthUser | null> {
  const u = await queryOne<any>(`SELECT u.id, u.company_id, u.email, u.full_name, u.employee_id, u.is_active, u.must_change_password, c.status AS company_status
    FROM users u JOIN companies c ON c.id = u.company_id WHERE u.id = ?`, [userId]);
  if (!u || !u.is_active) return null;
  if (u.company_status !== 'active') throw new HttpError(403, 'Your company account is suspended or inactive. Please contact PayOre support.');
  const roles = await query<{ code: string }>('SELECT r.code FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = ?', [userId]);
  const perms = await query<{ code: string }>(
    `SELECT DISTINCT p.code FROM permissions p JOIN role_permissions rp ON rp.permission_id = p.id AND rp.company_id = ?
     JOIN user_roles ur ON ur.role_id = rp.role_id WHERE ur.user_id = ?`, [u.company_id, userId]);
  const reports = u.employee_id
    ? await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM employees WHERE manager_id = ? AND company_id = ? AND status <> 'exited'", [u.employee_id, u.company_id])
    : null;
  return {
    id: u.id, companyId: u.company_id, email: u.email, fullName: u.full_name, employeeId: u.employee_id,
    roles: roles.map((r) => r.code), permissions: new Set(perms.map((p) => p.code)),
    mustChangePassword: !!u.must_change_password, hasReports: Number(reports?.n ?? 0) > 0,
  };
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const id = req.session?.userId;
  if (!id) return next(new HttpError(401, 'Please sign in'));
  let user: AuthUser | null;
  try { user = await loadUser(id); } catch (e) { req.session.destroy(() => undefined); return next(e); }
  if (!user) {
    req.session.destroy(() => undefined);
    return next(new HttpError(401, 'Your session has ended. Please sign in again'));
  }
  req.user = user;
  recordActivity(user.companyId, user.id, req.baseUrl + req.path);
  // everything after this point is scoped to the user's company
  runWithCompany(user.companyId, () => next());
}

export const can = (req: Request, ...codes: string[]) => !!req.user && codes.some((c) => req.user!.permissions.has(c));

/** Backend permission enforcement: user needs at least one of the listed permissions. */
export const requirePerm = (...codes: string[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!can(req, ...codes)) return next(forbidden());
  next();
};

/** True if the employee is a direct report of the signed-in user. */
export async function isManagerOf(req: Request, employeeId: number): Promise<boolean> {
  if (!req.user?.employeeId) return false;
  const r = await queryOne<{ n: number }>('SELECT COUNT(*) AS n FROM employees WHERE id = ? AND manager_id = ? AND company_id = ?', [employeeId, req.user.employeeId, req.user.companyId]);
  return Number(r?.n ?? 0) > 0;
}

/** Self, direct manager (with team.manage) or holder of one of the given permissions may access an employee's data. */
export async function assertEmployeeAccess(req: Request, employeeId: number, ...perms: string[]) {
  // the employee must belong to the caller's company, whatever their permissions
  const own = await queryOne<{ id: number }>('SELECT id FROM employees WHERE id = ? AND company_id = ?', [employeeId, req.user?.companyId ?? 0]);
  if (!own) throw new HttpError(404, 'Employee not found');
  if (req.user?.employeeId === employeeId) return;
  if (can(req, ...perms)) return;
  if (can(req, 'team.manage') && (await isManagerOf(req, employeeId))) return;
  throw forbidden();
}

export function requireEmployeeLink(req: Request): number {
  if (!req.user?.employeeId) throw new HttpError(400, 'Your user account is not linked to an employee profile. Ask an administrator to link it in Settings → Users.');
  return req.user.employeeId;
}
