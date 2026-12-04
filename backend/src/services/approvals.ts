/**
 * Central approval workflow engine.
 * Each module registers a handler for its request type; this service tracks steps,
 * who may act, approval history and notifications.
 */
import type { PoolConnection } from 'mysql2/promise';
import type { Request } from 'express';
import { execute, pool, query, queryOne, withTransaction } from '../db/pool.js';
import type { AuthUser } from '../middleware/auth.js';
import { HttpError, forbidden, notFound } from '../utils/http.js';
import { notifyUsers, usersWithPermission, userForEmployee } from './notify.js';
import { audit } from './audit.js';
import { cid } from '../tenancy.js';

export type ApprovalType = 'leave' | 'attendance_correction' | 'reimbursement' | 'payroll' | 'salary_revision' | 'employee_exit' | 'other';
export type Step = 'manager' | 'hr' | 'finance' | 'payroll' | 'salary' | 'exit';

/** Permission that allows acting on each step. The 'manager' step is also open to the fallback permission. */
const STEP_PERMISSION: Record<Exclude<Step, 'manager'>, string> = {
  hr: 'leave.approve_hr',
  finance: 'reimbursements.approve_finance',
  payroll: 'payroll.approve',
  salary: 'salary.approve',
  exit: 'employees.exit',
};
const MANAGER_FALLBACK: Partial<Record<ApprovalType, string>> = {
  leave: 'leave.approve_hr',
  attendance_correction: 'attendance.manage',
  reimbursement: 'reimbursements.approve_finance',
};
export const STEP_LABEL: Record<Step, string> = {
  manager: 'Reporting Manager', hr: 'HR', finance: 'Finance', payroll: 'Payroll Approver', salary: 'Salary Approver', exit: 'HR / Exit Approver',
};

export interface ApprovalHandler {
  /** Called when a step is approved but more steps remain. */
  onStep?: (conn: PoolConnection, refId: number, nextStep: Step, actor: AuthUser) => Promise<void>;
  onApproved: (conn: PoolConnection, refId: number, actor: AuthUser, comment: string | null) => Promise<void>;
  onRejected: (conn: PoolConnection, refId: number, actor: AuthUser, comment: string | null) => Promise<void>;
  link: (refId: number) => string;
}

const handlers = new Map<ApprovalType, ApprovalHandler>();
export function registerApprovalHandler(type: ApprovalType, h: ApprovalHandler) { handlers.set(type, h); }

async function managerUserId(employeeId: number | null, conn: PoolConnection | typeof pool): Promise<number | null> {
  if (!employeeId) return null;
  const e = await queryOne<{ manager_id: number | null }>('SELECT manager_id FROM employees WHERE id = ? AND company_id = ?', [employeeId, cid()], conn);
  return userForEmployee(e?.manager_id, conn);
}

async function approversFor(type: ApprovalType, step: Step, employeeId: number | null, conn: PoolConnection | typeof pool): Promise<number[]> {
  if (step === 'manager') {
    const m = await managerUserId(employeeId, conn);
    return m ? [m] : await usersWithPermission(MANAGER_FALLBACK[type] ?? 'approvals.view_all', conn);
  }
  return usersWithPermission(STEP_PERMISSION[step], conn);
}

export interface CreateApproval {
  type: ApprovalType;
  referenceId: number;
  employeeId: number | null;
  requestedBy: number | null;
  title: string;
  steps: Step[];
  data?: Record<string, unknown>;
}

export async function createApproval(conn: PoolConnection, a: CreateApproval): Promise<{ id: number; step: Step }> {
  let steps = [...a.steps];
  // Skip the manager step when the employee has no manager with a user account
  if (steps[0] === 'manager' && !(await managerUserId(a.employeeId, conn)) && steps.length > 1) steps = steps.slice(1);
  const step = steps[0];
  const res = await execute(
    `INSERT INTO approval_requests (company_id, request_type, reference_id, employee_id, requested_by, title, details, current_step)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [cid(), a.type, a.referenceId, a.employeeId, a.requestedBy, a.title, JSON.stringify({ steps, data: a.data ?? {} }), step], conn);
  await execute('INSERT INTO approval_history (approval_request_id, action, step, acted_by) VALUES (?, ?, ?, ?)', [res.insertId, 'submitted', step, a.requestedBy], conn);
  const approvers = (await approversFor(a.type, step, a.employeeId, conn)).filter((id) => id !== a.requestedBy);
  await notifyUsers(approvers, 'Approval needed', a.title, '/approvals', conn);
  return { id: res.insertId, step };
}

export async function canAct(user: AuthUser, r: { request_type: ApprovalType; current_step: Step; employee_id: number | null; status: string }, conn: PoolConnection | typeof pool = pool): Promise<boolean> {
  if (r.status !== 'pending') return false;
  if (r.employee_id && user.employeeId === r.employee_id) return false; // nobody approves their own request
  if (r.current_step === 'manager') {
    const m = await managerUserId(r.employee_id, conn);
    if (m === user.id) return true;
    const fb = MANAGER_FALLBACK[r.request_type];
    return !!fb && user.permissions.has(fb);
  }
  return user.permissions.has(STEP_PERMISSION[r.current_step]);
}

export async function decide(req: Request, approvalId: number, action: 'approve' | 'reject', comment: string | null) {
  const user = req.user!;
  if (action === 'reject' && !comment) throw new HttpError(400, 'Please give a reason for rejection');
  return withTransaction(async (conn) => {
    const r = await queryOne<any>('SELECT * FROM approval_requests WHERE id = ? AND company_id = ? FOR UPDATE', [approvalId, cid()], conn);
    if (!r) throw notFound('Approval request');
    if (!(await canAct(user, r, conn))) throw forbidden('You are not an approver for this request at its current step');
    const handler = handlers.get(r.request_type);
    if (!handler) throw new HttpError(500, `No handler registered for ${r.request_type}`);
    const details = JSON.parse(r.details || '{}');
    const steps: Step[] = details.steps ?? [r.current_step];
    const idx = steps.indexOf(r.current_step);

    await execute('INSERT INTO approval_history (approval_request_id, action, step, acted_by, comment) VALUES (?, ?, ?, ?, ?)',
      [approvalId, action === 'approve' ? 'approved' : 'rejected', r.current_step, user.id, comment], conn);

    const requesterIds = [r.requested_by, await userForEmployee(r.employee_id, conn)].filter(Boolean) as number[];
    if (action === 'reject') {
      await execute("UPDATE approval_requests SET status = 'rejected' WHERE id = ?", [approvalId], conn);
      await handler.onRejected(conn, r.reference_id, user, comment);
      await notifyUsers(requesterIds.filter((i) => i !== user.id), 'Request rejected', `${r.title}: ${comment}`, handler.link(r.reference_id), conn);
    } else if (idx >= 0 && idx < steps.length - 1) {
      const next = steps[idx + 1];
      await execute('UPDATE approval_requests SET current_step = ? WHERE id = ?', [next, approvalId], conn);
      await handler.onStep?.(conn, r.reference_id, next, user);
      const approvers = (await approversFor(r.request_type, next, r.employee_id, conn)).filter((i) => i !== user.id);
      await notifyUsers(approvers, 'Approval needed', r.title, '/approvals', conn);
    } else {
      await execute("UPDATE approval_requests SET status = 'approved' WHERE id = ?", [approvalId], conn);
      await handler.onApproved(conn, r.reference_id, user, comment);
      await notifyUsers(requesterIds.filter((i) => i !== user.id), 'Request approved', r.title, handler.link(r.reference_id), conn);
    }
    await audit(req, { action: action === 'approve' ? 'approve' : 'reject', module: 'approvals', recordId: approvalId, newValue: { type: r.request_type, referenceId: r.reference_id, step: r.current_step, comment } }, conn);
    return { ok: true };
  });
}

/** Cancels the pending approval for an entity (e.g. employee withdraws a leave request). */
export async function cancelApproval(conn: PoolConnection, type: ApprovalType, referenceId: number, userId: number) {
  const rows = await query<{ id: number }>("SELECT id FROM approval_requests WHERE request_type = ? AND reference_id = ? AND company_id = ? AND status = 'pending'", [type, referenceId, cid()], conn);
  for (const r of rows) {
    await execute("UPDATE approval_requests SET status = 'cancelled' WHERE id = ?", [r.id], conn);
    await execute('INSERT INTO approval_history (approval_request_id, action, acted_by) VALUES (?, ?, ?)', [r.id, 'cancelled', userId], conn);
  }
}

/** Approval id for an entity, so module pages can approve through the same workflow. */
export async function pendingApprovalId(type: ApprovalType, referenceId: number): Promise<number | null> {
  const r = await queryOne<{ id: number }>("SELECT id FROM approval_requests WHERE request_type = ? AND reference_id = ? AND company_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1", [type, referenceId, cid()]);
  return r?.id ?? null;
}
