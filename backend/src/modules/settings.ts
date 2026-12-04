import { Router } from 'express';
import fs from 'node:fs';
import { BACKEND_ROOT } from '../config/env.js';
import path from 'node:path';
import { z } from 'zod';
import { execute, queryOne } from '../db/pool.js';
import { requirePerm } from '../middleware/auth.js';
import { saveUpload, upload } from '../middleware/upload.js';
import { deleteFile, readFile } from '../services/storage.js';
import { audit } from '../services/audit.js';
import { loadSettings, saveSetting, DEFAULTS, type SettingsMap } from '../services/settings.js';
import { badRequest, notFound } from '../utils/http.js';
import { zOptStr } from '../utils/validate.js';
import { cid } from '../tenancy.js';
import { getEntitlements, usage, FEATURES } from '../services/entitlements.js';

const r = Router();

r.get('/company', async (_req, res) => {
  const c = await queryOne<any>('SELECT * FROM companies WHERE id = ?', [cid()]);
  res.json({ ...c, has_logo: !!c?.logo_path });
});

/** Company logo (signed-in users of this company only). */
r.get('/company/logo', async (_req, res) => {
  const c = await queryOne<any>('SELECT logo_path FROM companies WHERE id = ?', [cid()]);
  res.setHeader('Cache-Control', 'private, no-cache');
  const data = c?.logo_path ? await readFile('branding', c.logo_path) : null;
  if (data) { res.setHeader('Content-Type', c.logo_path.endsWith('.png') ? 'image/png' : c.logo_path.endsWith('.webp') ? 'image/webp' : 'image/jpeg'); return res.end(data); }
  res.sendFile(path.join(BACKEND_ROOT, 'assets', 'payore-logo.jpg'));
});

/** The company's current PayOre plan, limits and usage (read-only for customers). */
r.get('/subscription', async (_req, res) => {
  const ent = await getEntitlements(cid());
  const u = await usage(cid());
  const sub = await queryOne<any>('SELECT billing_cycle, agreed_price, start_date, expiry_date, renewal_date FROM company_subscriptions WHERE company_id = ?', [cid()]);
  res.json({ ...ent, usage: u, subscription: sub, catalog: FEATURES });
});

r.put('/company', requirePerm('settings.manage'), async (req, res) => {
  const b = z.object({
    name: z.string().trim().min(2).max(200), legal_name: zOptStr(200), address_line1: zOptStr(255), address_line2: zOptStr(255), city: zOptStr(100), state: zOptStr(100),
    pincode: zOptStr(10).refine((v) => !v || /^\d{6}$/.test(v), 'PIN code must be 6 digits'), email: z.union([z.string().email(), z.literal(''), z.null()]).optional().transform((v) => v || null),
    phone: zOptStr(30), website: zOptStr(190), pan: zOptStr(10).refine((v) => !v || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v.toUpperCase()), 'Invalid PAN'),
    tan: zOptStr(10).refine((v) => !v || /^[A-Z]{4}[0-9]{5}[A-Z]$/.test(v.toUpperCase()), 'Invalid TAN'), gstin: zOptStr(15),
    pf_registration: zOptStr(50), esi_registration: zOptStr(50), pt_registration: zOptStr(50),
  }).parse(req.body);
  const old = await queryOne('SELECT * FROM companies WHERE id = ?', [cid()]);
  await execute(`UPDATE companies SET ${Object.keys(b).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.entries(b).map(([k, v]) => (typeof v === 'string' && ['pan', 'tan', 'gstin'].includes(k) ? v.toUpperCase() : v)), cid()]);
  await audit(req, { action: 'update', module: 'company', recordId: 1, oldValue: old, newValue: b });
  res.json({ ok: true });
});

r.post('/company/logo', requirePerm('settings.manage'), upload.single('file'), async (req, res) => {
  const f = await saveUpload(req.file, 'branding', true);
  const old = await queryOne<any>('SELECT logo_path FROM companies WHERE id = ?', [cid()]);
  await execute('UPDATE companies SET logo_path = ? WHERE id = ?', [f.storedName, cid()]);
  if (old?.logo_path) await deleteFile('branding', old.logo_path);
  await audit(req, { action: 'update_logo', module: 'company', recordId: 1 });
  res.json({ ok: true });
});

r.delete('/company/logo', requirePerm('settings.manage'), async (req, res) => {
  const old = await queryOne<any>('SELECT logo_path FROM companies WHERE id = ?', [cid()]);
  await execute('UPDATE companies SET logo_path = NULL WHERE id = ?', [cid()]);
  if (old?.logo_path) await deleteFile('branding', old.logo_path);
  await audit(req, { action: 'remove_logo', module: 'company', recordId: 1 });
  res.json({ ok: true });
});

r.get('/', async (_req, res) => {
  res.json({ ...(await loadSettings()), defaults: DEFAULTS });
});

const num = z.coerce.number().min(0);
const slab = z.object({ upto: num.nullable(), rate: num.max(100) });
const SCHEMAS: { [K in keyof SettingsMap]: z.ZodType<SettingsMap[K]> } = {
  payroll: z.object({ prorationBasis: z.enum(['calendar', 'working', 'fixed30']), roundToRupee: z.boolean(), attendanceMode: z.enum(['lop_only', 'strict']), reimbursementMode: z.enum(['payroll', 'separate']), payrollDay: z.coerce.number().int().min(1).max(31) }),
  statutory: z.object({
    pf: z.object({ enabled: z.boolean(), employeeRate: num.max(100), employerRate: num.max(100), epsRate: num.max(100), wageCeiling: num, restrictToCeiling: z.boolean(), employerInCtc: z.boolean(), dueDay: z.coerce.number().int().min(1).max(31) }),
    esi: z.object({ enabled: z.boolean(), employeeRate: num.max(100), employerRate: num.max(100), wageLimit: num, dueDay: z.coerce.number().int().min(1).max(31) }),
    pt: z.object({ enabled: z.boolean(), state: z.string().max(60), slabs: z.array(z.object({ min: num, max: num.nullable(), amount: num, februaryAmount: num.nullable().optional() })).min(1), dueDay: z.coerce.number().int().min(1).max(31) }),
    tds: z.object({ enabled: z.boolean(), dueDay: z.coerce.number().int().min(1).max(31) }),
  }),
  tax: z.object({
    label: z.string().max(120), cessRate: num.max(100), standardDeductionNew: num, standardDeductionOld: num, newSlabs: z.array(slab).min(1), oldSlabs: z.array(slab).min(1),
    rebateNew: z.object({ incomeLimit: num, maxRebate: num }), rebateOld: z.object({ incomeLimit: num, maxRebate: num }),
    limit80C: num, limit80CCD1B: num, limit80D: num, limitHomeLoan: num, surcharge: z.array(z.object({ above: num, rate: num.max(100) })), newRegimeSurchargeCap: num.max(100),
  }),
  security: z.object({ sessionTimeoutMinutes: z.coerce.number().int().min(5).max(1440), maxLoginAttempts: z.coerce.number().int().min(3).max(20), lockMinutes: z.coerce.number().int().min(1).max(1440), minPasswordLength: z.coerce.number().int().min(8).max(64) }),
  financial: z.object({ fyStartMonth: z.coerce.number().int().min(1).max(12) }),
} as any;

r.put('/:key', requirePerm('settings.manage'), async (req, res) => {
  const key = req.params.key as keyof SettingsMap;
  const schema = SCHEMAS[key];
  if (!schema) throw notFound('Setting');
  const value = schema.parse(req.body);
  if (key === 'tax') {
    for (const s of [(value as any).newSlabs, (value as any).oldSlabs]) if (s[s.length - 1].upto !== null) throw badRequest('The last tax slab must have no upper limit');
  }
  const old = (await loadSettings())[key];
  await saveSetting(key, value as any, req.user!.id);
  await audit(req, { action: 'update', module: 'settings', recordId: key, oldValue: old, newValue: value });
  res.json({ ok: true });
});

// Database backups contain every company's data, so they are available only in the Owner Control Center.

export default r;
