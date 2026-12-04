/**
 * Company setup for the single-company edition of PayOre.
 * PayOre serves exactly one company: the owner creates it once (with its first administrator)
 * from the Owner Control Center. Creating a second company is refused.
 */
import type { PoolConnection } from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { execute, queryOne } from '../db/pool.js';
import { conflict } from '../utils/http.js';
import { LEAVE_TYPES, LETTER_TEMPLATES, ROLE_DEFAULTS, SALARY_COMPONENTS } from './companyDefaults.js';
import { notifyOwner } from './ownerNotify.js';

/** The one company this installation serves (the oldest company record), or null before setup. */
export async function getCompany(conn?: PoolConnection) {
  return queryOne<{ id: number; name: string; company_code: string; status: string }>('SELECT id, name, company_code, status FROM companies ORDER BY id LIMIT 1', [], conn);
}
export const companyExists = async () => !!(await getCompany());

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

export interface NewCompany { companyName: string; adminName: string; adminEmail: string; password: string; phone?: string | null; source?: 'owner'; mustChangePassword?: boolean }

/** Creates THE company with its defaults and first Super Admin. Fails if a company already exists. */
export async function provisionCompany(conn: PoolConnection, c: NewCompany) {
  // lock the companies table read so two setup requests cannot both succeed
  const existing = await queryOne('SELECT id FROM companies ORDER BY id LIMIT 1 FOR UPDATE', [], conn);
  if (existing) throw conflict('PayOre is already set up for a company. This edition serves one company only.');
  if (await queryOne('SELECT id FROM users WHERE email = ?', [c.adminEmail], conn)) throw conflict('An account with this email already exists.');
  // temporary unique code (replaced right below once the id is known); generated here because TiDB has no UUID_SHORT()
  const res = await execute("INSERT INTO companies (company_code, name, email, phone, contact_name, registration_source) VALUES (?, ?, ?, ?, ?, 'owner')",
    [`T${randomBytes(9).toString('hex')}`, c.companyName, c.adminEmail, c.phone ?? null, c.adminName], conn);
  const companyId = res.insertId;
  const code = `PO${String(companyId).padStart(5, '0')}`;
  await execute('UPDATE companies SET company_code = ? WHERE id = ?', [code, companyId], conn);
  await seedCompanyDefaults(conn, companyId);
  const u = await execute('INSERT INTO users (company_id, email, password_hash, full_name, must_change_password) VALUES (?,?,?,?,?)',
    [companyId, c.adminEmail, await bcrypt.hash(c.password, 12), c.adminName, c.mustChangePassword ? 1 : 0], conn);
  await execute("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = 'super_admin'", [u.insertId], conn);
  await notifyOwner({ type: 'company_registered', title: `Company set up: ${c.companyName}`, message: `First administrator: ${c.adminName} <${c.adminEmail}>`, companyId, dedupeKey: `setup-${companyId}` }, conn);
  return { companyId, companyCode: code, userId: u.insertId };
}
