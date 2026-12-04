/**
 * What a customer company may use: plan features and limits, owner-sponsored access and expiry.
 * Rule: subscriptions never block payroll data. An expired/cancelled plan falls back to the Free plan's
 * features and limits; only an owner suspension (company status) blocks access entirely.
 */
import type { NextFunction, Request, Response } from 'express';
import type { PoolConnection } from 'mysql2/promise';
import { execute, pool, query, queryOne } from '../db/pool.js';
import { HttpError } from '../utils/http.js';
import { todayIST } from '../utils/dates.js';
import { notifyOwner } from './ownerNotify.js';

type Exec = PoolConnection | typeof pool;

export const FEATURES: { key: string; label: string; group: string }[] = [
  { key: 'employees', label: 'Employee management', group: 'Core' },
  { key: 'attendance', label: 'Attendance', group: 'Core' },
  { key: 'leave', label: 'Leave management', group: 'Core' },
  { key: 'payroll', label: 'Monthly payroll processing', group: 'Core' },
  { key: 'payslips', label: 'Payslip generation', group: 'Core' },
  { key: 'salary_structures', label: 'Custom salary structures', group: 'Payroll' },
  { key: 'reimbursements', label: 'Reimbursements', group: 'Payroll' },
  { key: 'tax_declarations', label: 'Tax declarations & TDS estimates', group: 'Payroll' },
  { key: 'advanced_attendance', label: 'Bulk attendance & CSV import', group: 'HR' },
  { key: 'letters', label: 'Letters & documents', group: 'HR' },
  { key: 'exports', label: 'Excel / PDF / CSV exports', group: 'Reports' },
  { key: 'detailed_reports', label: 'Detailed financial reports', group: 'Reports' },
  { key: 'advanced_analytics', label: 'Advanced analytics', group: 'Reports' },
  { key: 'contractors', label: 'Contractor management', group: 'Business' },
  { key: 'compliance', label: 'Compliance tracking', group: 'Business' },
  { key: 'audit_logs', label: 'Audit logs', group: 'Business' },
  { key: 'advanced_permissions', label: 'Editable role permissions', group: 'Business' },
  { key: 'priority_support', label: 'Priority support', group: 'Support' },
  { key: 'custom_onboarding', label: 'Custom onboarding', group: 'Support' },
];
export const FEATURE_KEYS = FEATURES.map((f) => f.key);
const CORE = ['employees', 'attendance', 'leave', 'payroll', 'payslips'];
export const ADMIN_ROLES = ['super_admin', 'hr_admin', 'finance_admin', 'manager'];

export interface Entitlements {
  companyId: number;
  planId: number;
  planCode: string;
  planName: string;
  status: string;                 // subscription status, or 'owner_sponsored'
  sponsored: boolean;
  features: string[];
  employeeLimit: number | null;
  userLimit: number | null;
  expiryDate: string | null;
  fallback: boolean;              // true when an expired/cancelled plan fell back to Free
}

const cache = new Map<number, { at: number; value: Entitlements }>();
export const invalidateEntitlements = (companyId?: number) => (companyId ? cache.delete(companyId) : cache.clear());

async function planFeatures(planId: number, conn: Exec) {
  return (await query<{ feature_key: string }>('SELECT feature_key FROM plan_features WHERE plan_id = ?', [planId], conn)).map((r) => r.feature_key);
}

/** Marks lapsed subscriptions/sponsorships as expired and records it. Safe to call often. */
export async function expireLapsed(conn: Exec = pool) {
  const today = todayIST();
  const subs = await query<any>("SELECT cs.*, c.name FROM company_subscriptions cs JOIN companies c ON c.id = cs.company_id WHERE cs.status IN ('active','trial','past_due') AND cs.expiry_date IS NOT NULL AND cs.expiry_date < ?", [today], conn);
  for (const s of subs) {
    await execute("UPDATE company_subscriptions SET status = 'expired' WHERE id = ?", [s.id], conn);
    await execute("INSERT INTO subscription_history (company_id, action, from_plan_id, to_plan_id, from_status, to_status, expiry_date, details) VALUES (?, 'expired', ?, ?, ?, 'expired', ?, ?)",
      [s.company_id, s.plan_id, s.plan_id, s.status, s.expiry_date, JSON.stringify({ note: 'Expired automatically' })], conn);
    await notifyOwner({ type: 'subscription_expired', title: `${s.name}: subscription expired`, message: `Expired on ${s.expiry_date}`, companyId: s.company_id, dedupeKey: `sub-exp-${s.id}-${s.expiry_date}` }, conn);
    invalidateEntitlements(s.company_id);
  }
  const sps = await query<any>("SELECT sp.*, c.name FROM sponsored_companies sp JOIN companies c ON c.id = sp.company_id WHERE sp.status = 'active' AND sp.expiry_date IS NOT NULL AND sp.expiry_date < ?", [today], conn);
  for (const s of sps) {
    await execute("UPDATE sponsored_companies SET status = 'expired' WHERE id = ?", [s.id], conn);
    await execute("INSERT INTO sponsored_access_history (sponsorship_id, company_id, action, details) VALUES (?, ?, 'expired', ?)", [s.id, s.company_id, JSON.stringify({ expiry_date: s.expiry_date })], conn);
    await notifyOwner({ type: 'sponsorship_expired', title: `${s.name}: sponsored access ended`, message: `Free access expired on ${s.expiry_date}`, companyId: s.company_id, dedupeKey: `sp-exp-${s.id}` }, conn);
    invalidateEntitlements(s.company_id);
  }
}

export async function getEntitlements(companyId: number, conn: Exec = pool): Promise<Entitlements> {
  const hit = cache.get(companyId);
  if (hit && Date.now() - hit.at < 30000) return hit.value;
  const today = todayIST();
  const sub = await queryOne<any>(`SELECT cs.*, p.code, p.name AS plan_name, p.employee_limit AS plan_emp, p.user_limit AS plan_users
    FROM company_subscriptions cs JOIN subscription_plans p ON p.id = cs.plan_id WHERE cs.company_id = ?`, [companyId], conn);
  const sp = await queryOne<any>(`SELECT sp.*, p.code, p.name AS plan_name FROM sponsored_companies sp JOIN subscription_plans p ON p.id = sp.plan_id
    WHERE sp.company_id = ? AND sp.status = 'active' AND (sp.expiry_date IS NULL OR sp.expiry_date >= ?)`, [companyId, today], conn);
  let value: Entitlements;
  if (sp) {
    value = {
      companyId, planId: sp.plan_id, planCode: sp.code, planName: sp.plan_name, status: 'owner_sponsored', sponsored: true,
      features: [...new Set([...CORE, ...JSON.parse(sp.features || '[]')])], employeeLimit: sp.employee_limit, userLimit: sp.user_limit,
      expiryDate: sp.expiry_date, fallback: false,
    };
  } else if (sub && !(['expired', 'cancelled'].includes(sub.status) || (sub.expiry_date && sub.expiry_date < today && sub.status !== 'free'))) {
    value = {
      companyId, planId: sub.plan_id, planCode: sub.code, planName: sub.plan_name, status: sub.status, sponsored: false,
      features: [...new Set([...CORE, ...(await planFeatures(sub.plan_id, conn))])],
      employeeLimit: sub.employee_limit ?? sub.plan_emp, userLimit: sub.user_limit ?? sub.plan_users, expiryDate: sub.expiry_date, fallback: false,
    };
  } else {
    const free = await queryOne<any>("SELECT * FROM subscription_plans WHERE code = 'free'", [], conn);
    value = {
      companyId, planId: free?.id ?? 0, planCode: 'free', planName: free?.name ?? 'Free', status: sub?.status ?? 'expired', sponsored: false,
      features: [...new Set([...CORE, ...(free ? await planFeatures(free.id, conn) : [])])],
      employeeLimit: free?.employee_limit ?? 5, userLimit: free?.user_limit ?? 1, expiryDate: sub?.expiry_date ?? null, fallback: true,
    };
  }
  cache.set(companyId, { at: Date.now(), value });
  return value;
}

/** Backend gate for a plan feature. */
export const requireFeature = (key: string) => async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const ent = await getEntitlements(req.user!.companyId);
    if (!ent.features.includes(key)) {
      const label = FEATURES.find((f) => f.key === key)?.label ?? key;
      return next(new HttpError(402, `${label} is not included in your ${ent.planName} plan. Please contact PayOre to upgrade.`, { feature: key }));
    }
    next();
  } catch (e) { next(e); }
};

export async function hasFeature(companyId: number, key: string) {
  return (await getEntitlements(companyId)).features.includes(key);
}

export async function usage(companyId: number, conn: Exec = pool) {
  const e = await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM employees WHERE company_id = ? AND status IN ('onboarding','active','on_notice')", [companyId], conn);
  const u = await queryOne<{ n: number }>(`SELECT COUNT(DISTINCT u.id) AS n FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
    WHERE u.company_id = ? AND u.is_active = 1 AND r.code IN (?)`, [companyId, ADMIN_ROLES], conn);
  return { employees: Number(e?.n ?? 0), adminUsers: Number(u?.n ?? 0) };
}

export async function assertEmployeeCapacity(companyId: number, companyName = '') {
  const ent = await getEntitlements(companyId);
  if (ent.employeeLimit === null) return;
  const { employees } = await usage(companyId);
  if (employees >= ent.employeeLimit) {
    await notifyOwner({ type: 'limit_reached', title: `${companyName || 'A company'} reached its employee limit`, message: `${employees}/${ent.employeeLimit} employees on ${ent.planName}`, companyId, dedupeKey: `emp-limit-${companyId}-${todayIST()}` });
    throw new HttpError(402, `Your ${ent.planName} plan allows up to ${ent.employeeLimit} active employees. Please contact PayOre to upgrade.`);
  }
}

export async function assertUserCapacity(companyId: number, addingAdmin: boolean) {
  if (!addingAdmin) return;
  const ent = await getEntitlements(companyId);
  if (ent.userLimit === null) return;
  const { adminUsers } = await usage(companyId);
  if (adminUsers >= ent.userLimit) throw new HttpError(402, `Your ${ent.planName} plan allows ${ent.userLimit} admin/HR/finance/manager account(s). Please contact PayOre to upgrade.`);
}
