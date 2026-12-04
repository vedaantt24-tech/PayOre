import { query, execute } from '../db/pool.js';
import { DEFAULT_PAYROLL, DEFAULT_STATUTORY, DEFAULT_TAX, type PayrollConfig, type StatutoryConfig, type TaxConfig } from './payroll/config.js';
import { env } from '../config/env.js';
import { cid } from '../tenancy.js';

export interface SecurityConfig { sessionTimeoutMinutes: number; maxLoginAttempts: number; lockMinutes: number; minPasswordLength: number }
export interface FinancialConfig { fyStartMonth: number }

export interface SettingsMap {
  payroll: PayrollConfig;
  statutory: StatutoryConfig;
  tax: TaxConfig;
  security: SecurityConfig;
  financial: FinancialConfig;
}

export const DEFAULTS: SettingsMap = {
  payroll: DEFAULT_PAYROLL,
  statutory: DEFAULT_STATUTORY,
  tax: DEFAULT_TAX,
  security: { sessionTimeoutMinutes: env.sessionTimeoutMinutes, maxLoginAttempts: 5, lockMinutes: 15, minPasswordLength: 8 },
  financial: { fyStartMonth: 4 },
};

const cache = new Map<number, Partial<SettingsMap>>();

function deepMerge<T>(base: T, over: any): T {
  if (over === null || over === undefined || typeof base !== 'object' || Array.isArray(base)) return (over ?? base) as T;
  const out: any = { ...base };
  for (const k of Object.keys(over)) out[k] = k in (base as any) ? deepMerge((base as any)[k], over[k]) : over[k];
  return out;
}

/** Settings of the current company (or an explicit company, e.g. during sign-in). */
export async function loadSettings(companyId: number = cid()): Promise<SettingsMap> {
  let c = cache.get(companyId);
  if (!c) {
    const rows = await query<{ setting_key: string; setting_value: string }>('SELECT setting_key, setting_value FROM company_settings WHERE company_id = ?', [companyId]);
    c = {};
    for (const r of rows) {
      try { (c as any)[r.setting_key] = JSON.parse(r.setting_value); } catch { /* ignore malformed */ }
    }
    cache.set(companyId, c);
  }
  const out: any = {};
  for (const k of Object.keys(DEFAULTS) as (keyof SettingsMap)[]) out[k] = deepMerge(DEFAULTS[k], (c as any)[k]);
  return out as SettingsMap;
}

export async function getSetting<K extends keyof SettingsMap>(key: K, companyId: number = cid()): Promise<SettingsMap[K]> {
  return (await loadSettings(companyId))[key];
}

export async function saveSetting<K extends keyof SettingsMap>(key: K, value: SettingsMap[K], userId: number | null) {
  await execute(
    `INSERT INTO company_settings (company_id, setting_key, setting_value, updated_by) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
    [cid(), key, JSON.stringify(value), userId],
  );
  cache.delete(cid());
}

export function clearSettingsCache() { cache.clear(); }
