/** Creates a new customer company with its own defaults, roles, admin account and starting subscription. */
import type { PoolConnection } from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { execute, queryOne } from '../db/pool.js';
import { conflict } from '../utils/http.js';
import { addDays, todayIST } from '../utils/dates.js';
import { LEAVE_TYPES, LETTER_TEMPLATES, ROLE_DEFAULTS, SALARY_COMPONENTS } from './companyDefaults.js';
import { notifyOwner } from './ownerNotify.js';

async function platformSetting<T>(conn: PoolConnection, key: string, fallback: T): Promise<T> {
  const r = await queryOne<{ setting_value: string }>('SELECT setting_value FROM platform_settings WHERE setting_key = ?', [key], conn);
  try { return r ? { ...fallback, ...JSON.parse(r.setting_value) } : fallback; } catch { return fallback; }
}

export async function seedCompanyDefaults(conn: PoolConnection, companyId: number) {
  for (const [role, perms] of Object.entries(ROLE_DEFAULTS)) {
    if (perms === '*') {
      await execute('INSERT INTO role_permissions (company_id, role_id, permission_id) SELECT ?, r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.code = ?', [companyId, role], conn);
    } else if (perms.length) {
      await execute('INSERT INTO role_permissions (company_id, role_id, permission_id) SELECT ?, r.id, p.id FROM roles r JOIN permissions p ON p.code IN (?) WHERE r.code = ?', [companyId, perms, role], conn);
    }
  }
  await execute("INSERT INTO work_schedules (company_id, name, start_time, end_time, grace_minutes, half_day_minutes, full_day_minutes, weekly_offs, is_default) VALUES (?, 'General Shift', '09:30:00', '18:30:00', 15, 240, 480, '0,6', 1)", [companyId], conn);
  const ids: Record<string, number> = {};
  for (const c of SALARY_COMPONENTS) {
    ids[c.code] = (await execute('INSERT INTO salary_components (company_id, code, name, type, calc_type, default_value, is_taxable, is_prorated, is_pf_wage, is_system, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [companyId, c.code, c.name, c.type, c.calc_type, c.default_value, c.is_taxable, c.is_prorated, c.is_pf_wage, c.is_system, c.sort_order], conn)).insertId;
  }
  const st = await execute("INSERT INTO salary_structures (company_id, name, description) VALUES (?, 'Standard Structure', 'Basic 50% of CTC, HRA 40% of Basic, Conveyance, Special allowance balances to CTC')", [companyId], conn);
  for (const c of SALARY_COMPONENTS.filter((x) => x.inStructure)) {
    await execute('INSERT INTO salary_structure_components (structure_id, component_id, calc_type, value, sort_order) VALUES (?,?,?,?,?)', [st.insertId, ids[c.code], c.calc_type, c.default_value, c.sort_order], conn);
  }
  for (const l of LEAVE_TYPES) {
    await execute('INSERT INTO leave_types (company_id, code, name, is_paid, annual_quota, accrual_type, carry_forward, max_carry_forward, requires_hr_approval, allow_negative) VALUES (?,?,?,?,?,?,?,?,?,?)', [companyId, ...l], conn);
  }
  for (const t of LETTER_TEMPLATES) {
    await execute('INSERT INTO letter_templates (company_id, code, name, subject, body) VALUES (?,?,?,?,?)', [companyId, t.code, t.name, t.subject, t.body], conn);
  }
}

export interface NewCompany { companyName: string; adminName: string; adminEmail: string; password: string; phone?: string | null; source: 'self' | 'owner'; mustChangePassword?: boolean }

export async function provisionCompany(conn: PoolConnection, c: NewCompany) {
  const exists = await queryOne('SELECT id FROM users WHERE email = ?', [c.adminEmail], conn);
  if (exists) throw conflict('An account with this email already exists. Sign in instead, or use another email.');
  const res = await execute("INSERT INTO companies (company_code, name, email, phone, contact_name, registration_source) VALUES (UUID_SHORT(), ?, ?, ?, ?, ?)",
    [c.companyName, c.adminEmail, c.phone ?? null, c.adminName, c.source], conn);
  const companyId = res.insertId;
  const code = `PO${String(companyId).padStart(5, '0')}`;
  await execute('UPDATE companies SET company_code = ? WHERE id = ?', [code, companyId], conn);
  await seedCompanyDefaults(conn, companyId);
  const u = await execute('INSERT INTO users (company_id, email, password_hash, full_name, must_change_password) VALUES (?,?,?,?,?)',
    [companyId, c.adminEmail, await bcrypt.hash(c.password, 12), c.adminName, c.mustChangePassword ? 1 : 0], conn);
  await execute("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = 'super_admin'", [u.insertId], conn);

  const reg = await platformSetting(conn, 'registration', { allowSelfRegistration: true, defaultPlanCode: 'free', startTrial: false });
  const plan = (await queryOne<any>('SELECT * FROM subscription_plans WHERE code = ? AND is_active = 1', [reg.defaultPlanCode], conn))
    ?? (await queryOne<any>("SELECT * FROM subscription_plans WHERE code = 'free'", [], conn));
  const today = todayIST();
  const trial = reg.startTrial && plan.trial_days > 0;
  const status = trial ? 'trial' : Number(plan.monthly_price ?? 0) === 0 && !plan.is_custom_pricing ? 'free' : 'trial';
  const expiry = status === 'trial' ? addDays(today, Math.max(1, plan.trial_days || 14)) : null;
  await execute('INSERT INTO company_subscriptions (company_id, plan_id, billing_cycle, status, start_date, expiry_date) VALUES (?, ?, ?, ?, ?, ?)',
    [companyId, plan.id, 'none', status, today, expiry], conn);
  await execute('INSERT INTO subscription_history (company_id, action, to_plan_id, to_status, start_date, expiry_date, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [companyId, 'registered', plan.id, status, today, expiry, JSON.stringify({ source: c.source })], conn);
  await notifyOwner({ type: 'company_registered', title: `New company registered: ${c.companyName}`, message: `${c.adminName} <${c.adminEmail}> · ${plan.name} plan${status === 'trial' ? ' (trial)' : ''}`, companyId, dedupeKey: `reg-${companyId}` }, conn);
  return { companyId, companyCode: code, userId: u.insertId, planName: plan.name, status };
}

export async function registrationAllowed(conn: PoolConnection) {
  return (await platformSetting(conn, 'registration', { allowSelfRegistration: true })).allowSelfRegistration;
}


