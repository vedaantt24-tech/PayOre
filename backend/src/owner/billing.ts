/**
 * Subscription, invoice, payment and sponsorship operations for the Owner Control Center.
 * Every function runs inside the caller's transaction and writes history rows.
 */
import type { PoolConnection } from 'mysql2/promise';
import { execute, query, queryOne } from '../db/pool.js';
import { D, Decimal, max0, money } from '../utils/money.js';
import { addDays, addMonths, todayIST } from '../utils/dates.js';
import { HttpError, badRequest, conflict, notFound } from '../utils/http.js';
import { FEATURE_KEYS, expireLapsed, invalidateEntitlements } from '../services/entitlements.js';
import { notifyOwner } from '../services/ownerNotify.js';

type Conn = PoolConnection;

export async function billingSettings(conn: Conn) {
  const r = await queryOne<{ setting_value: string }>("SELECT setting_value FROM platform_settings WHERE setting_key = 'billing'", [], conn);
  const def = { invoicePrefix: 'POINV', paymentTermsDays: 7, gstNote: '' };
  try { return r ? { ...def, ...JSON.parse(r.setting_value) } : def; } catch { return def; }
}

async function company(conn: Conn, id: number) {
  const c = await queryOne<any>('SELECT * FROM companies WHERE id = ? FOR UPDATE', [id], conn);
  if (!c) throw notFound('Company');
  return c;
}

async function history(conn: Conn, companyId: number, action: string, h: { fromPlan?: number | null; toPlan?: number | null; fromStatus?: string | null; toStatus?: string | null; price?: string | null; cycle?: string | null; start?: string | null; expiry?: string | null; details?: unknown; ownerId?: number | null }) {
  await execute(`INSERT INTO subscription_history (company_id, action, from_plan_id, to_plan_id, from_status, to_status, agreed_price, billing_cycle, start_date, expiry_date, details, owner_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [companyId, action, h.fromPlan ?? null, h.toPlan ?? null, h.fromStatus ?? null, h.toStatus ?? null, h.price ?? null, h.cycle ?? null, h.start ?? null, h.expiry ?? null,
    h.details === undefined ? null : JSON.stringify(h.details), h.ownerId ?? null], conn);
}

/** Price for one billing cycle of a plan. */
export function listPrice(plan: any, cycle: string, override?: string | null): Decimal {
  if (override !== undefined && override !== null && override !== '') return D(override);
  if (cycle === 'none') return D(0);
  if (plan.is_custom_pricing) throw badRequest('This plan has custom pricing. Enter the agreed price.');
  if (cycle === 'annual') return plan.annual_price != null ? D(plan.annual_price) : D(plan.monthly_price ?? 0).times(12);
  return D(plan.monthly_price ?? 0);
}

export function termEnd(start: string, cycle: string, periods: number): string {
  return addDays(addMonths(start, cycle === 'annual' ? 12 * periods : periods).slice(0, 7) + start.slice(7), -1);
}

/** Validates a promo code and returns the discount for one cycle. */
export async function resolveDiscount(conn: Conn, code: string | null | undefined, planId: number, price: Decimal) {
  if (!code) return { id: null as number | null, amount: new Decimal(0) };
  const d = await queryOne<any>('SELECT * FROM promotional_discounts WHERE code = ? FOR UPDATE', [code.trim().toUpperCase()], conn);
  const today = todayIST();
  if (!d || !d.is_active) throw badRequest('Discount code not found or inactive');
  if ((d.valid_from && today < d.valid_from) || (d.valid_to && today > d.valid_to)) throw badRequest('Discount code is not valid today');
  if (d.plan_id && d.plan_id !== planId) throw badRequest('Discount code does not apply to this plan');
  if (d.max_redemptions != null && d.times_redeemed >= d.max_redemptions) throw badRequest('Discount code has been fully used');
  const amount = d.discount_type === 'percent' ? price.times(d.value).dividedBy(100) : D(d.value);
  await execute('UPDATE promotional_discounts SET times_redeemed = times_redeemed + 1 WHERE id = ?', [d.id], conn);
  return { id: d.id as number, amount: Decimal.min(amount, price).toDecimalPlaces(2) };
}

export async function createInvoice(conn: Conn, i: { companyId: number; planId: number | null; description: string; amount: Decimal.Value; discount: Decimal.Value; periodStart?: string | null; periodEnd?: string | null; dueDate?: string; notes?: string | null }) {
  const s = await billingSettings(conn);
  const today = todayIST();
  const net = max0(D(i.amount).minus(i.discount));
  const res = await execute(`INSERT INTO subscription_invoices (invoice_number, company_id, plan_id, description, period_start, period_end, amount, discount_amount, net_amount, status, issue_date, due_date, notes)
    VALUES (UUID_SHORT(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [i.companyId, i.planId, i.description.slice(0, 255), i.periodStart ?? null, i.periodEnd ?? null, money(i.amount), money(i.discount), money(net),
    net.gt(0) ? 'pending' : 'paid', today, i.dueDate ?? addDays(today, s.paymentTermsDays), i.notes ?? null], conn);
  const num = `${s.invoicePrefix}-${today.slice(0, 7).replace('-', '')}-${String(res.insertId).padStart(5, '0')}`;
  await execute('UPDATE subscription_invoices SET invoice_number = ? WHERE id = ?', [num, res.insertId], conn);
  return { id: res.insertId, invoiceNumber: num, net: net.toFixed(2) };
}

export interface AssignInput {
  plan_id: number; billing_cycle: 'none' | 'monthly' | 'annual' | 'custom'; status: 'free' | 'trial' | 'active';
  start_date: string; periods: number; expiry_date?: string | null; price?: string | null; discount_code?: string | null; discount_amount?: string | null;
  employee_limit?: number | null; user_limit?: number | null; create_invoice: boolean; notes?: string | null;
}

/** Assign / upgrade / downgrade a company's subscription. Agreed price is locked into the subscription row. */
export async function assignSubscription(conn: Conn, companyId: number, a: AssignInput, ownerId: number | null) {
  const c = await company(conn, companyId);
  const plan = await queryOne<any>('SELECT * FROM subscription_plans WHERE id = ?', [a.plan_id], conn);
  if (!plan) throw notFound('Plan');
  if (!plan.is_active) throw badRequest('This plan is disabled');
  const old = await queryOne<any>('SELECT cs.*, p.monthly_price AS old_price, p.name AS old_name FROM company_subscriptions cs JOIN subscription_plans p ON p.id = cs.plan_id WHERE cs.company_id = ? FOR UPDATE', [companyId], conn);
  const cycle = a.status === 'free' ? 'none' : a.billing_cycle;
  const list = a.status === 'free' ? new Decimal(0) : listPrice(plan, cycle, a.price);
  if (list.isNegative()) throw badRequest('Price cannot be negative');
  const disc = a.discount_code ? await resolveDiscount(conn, a.discount_code, plan.id, list) : { id: null, amount: Decimal.min(D(a.discount_amount || 0), list) };
  const agreed = max0(list.minus(disc.amount));
  if (a.status === 'active' && cycle === 'none' && agreed.gt(0)) throw badRequest('Choose a billing cycle for a paid subscription');
  let expiry: string | null = a.expiry_date ?? null;
  if (!expiry) {
    if (a.status === 'trial') expiry = addDays(a.start_date, Math.max(1, plan.trial_days || 14) - 1);
    else if (a.status === 'active' && cycle !== 'none') expiry = termEnd(a.start_date, cycle === 'annual' ? 'annual' : 'monthly', Math.max(1, a.periods));
  }
  if (expiry && expiry < a.start_date) throw badRequest('Expiry must be after the start date');
  const renewal = a.status === 'active' && expiry ? addDays(expiry, 1) : null;
  const vals = [plan.id, cycle, money(list), disc.id, money(disc.amount), money(agreed), a.status, a.start_date, expiry, renewal, a.employee_limit ?? null, a.user_limit ?? null, a.notes ?? null];
  if (old) {
    await execute(`UPDATE company_subscriptions SET plan_id=?, billing_cycle=?, list_price=?, discount_id=?, discount_amount=?, agreed_price=?, status=?, start_date=?, expiry_date=?, renewal_date=?, employee_limit=?, user_limit=?, notes=? WHERE company_id = ?`, [...vals, companyId], conn);
  } else {
    await execute(`INSERT INTO company_subscriptions (plan_id, billing_cycle, list_price, discount_id, discount_amount, agreed_price, status, start_date, expiry_date, renewal_date, employee_limit, user_limit, notes, company_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [...vals, companyId], conn);
  }
  const action = !old ? 'assigned' : old.plan_id === plan.id ? 'changed' : D(plan.monthly_price ?? 1e9).gte(D(old.old_price ?? 0)) ? 'upgraded' : 'downgraded';
  let invoice: any = null;
  if (a.create_invoice && a.status === 'active' && agreed.gt(0)) {
    const periods = Math.max(1, a.periods);
    invoice = await createInvoice(conn, { companyId, planId: plan.id, description: `${plan.name} plan · ${cycle} × ${periods}`, amount: list.times(periods), discount: D(disc.amount).times(periods), periodStart: a.start_date, periodEnd: expiry });
  }
  await history(conn, companyId, action, { fromPlan: old?.plan_id, toPlan: plan.id, fromStatus: old?.status, toStatus: a.status, price: money(agreed), cycle, start: a.start_date, expiry, ownerId,
    details: { list_price: money(list), discount: money(disc.amount), invoice: invoice?.invoiceNumber ?? null, notes: a.notes ?? null } });
  if (a.status === 'active' && agreed.gt(0)) await notifyOwner({ type: 'subscription_purchased', title: `${c.name}: ${plan.name} subscription ${action}`, message: `₹${money(agreed)} / ${cycle}`, companyId, dedupeKey: `sub-${companyId}-${Date.now()}` }, conn);
  invalidateEntitlements(companyId);
  return { action, agreedPrice: money(agreed), expiry, invoice };
}

export async function extendSubscription(conn: Conn, companyId: number, e: { periods?: number; until?: string | null; create_invoice: boolean }, ownerId: number | null) {
  const c = await company(conn, companyId);
  const s = await queryOne<any>('SELECT cs.*, p.name AS plan_name FROM company_subscriptions cs JOIN subscription_plans p ON p.id = cs.plan_id WHERE cs.company_id = ? FOR UPDATE', [companyId], conn);
  if (!s) throw notFound('Subscription');
  if (s.status === 'free') throw badRequest('Free plans do not expire. Assign a paid or trial plan instead.');
  const today = todayIST();
  const from = s.expiry_date && s.expiry_date >= today ? addDays(s.expiry_date, 1) : today;
  const periods = Math.max(1, e.periods ?? 1);
  const expiry = e.until ?? termEnd(from, s.billing_cycle === 'annual' ? 'annual' : 'monthly', periods);
  if (expiry <= (s.expiry_date ?? '')) throw badRequest('New expiry must be later than the current expiry');
  const status = s.status === 'trial' ? 'trial' : 'active';
  await execute('UPDATE company_subscriptions SET expiry_date = ?, renewal_date = ?, status = ? WHERE id = ?', [expiry, status === 'active' ? addDays(expiry, 1) : null, status, s.id], conn);
  let invoice: any = null;
  if (e.create_invoice && D(s.agreed_price).gt(0) && !e.until) {
    invoice = await createInvoice(conn, { companyId, planId: s.plan_id, description: `${s.plan_name} renewal · ${s.billing_cycle} × ${periods}`, amount: D(s.list_price).times(periods), discount: D(s.discount_amount).times(periods), periodStart: from, periodEnd: expiry });
  }
  await history(conn, companyId, 'renewed', { fromPlan: s.plan_id, toPlan: s.plan_id, fromStatus: s.status, toStatus: status, price: s.agreed_price, cycle: s.billing_cycle, start: from, expiry, ownerId, details: { previous_expiry: s.expiry_date, invoice: invoice?.invoiceNumber ?? null } });
  await notifyOwner({ type: 'subscription_renewed', title: `${c.name} renewed until ${expiry}`, companyId, dedupeKey: `renew-${companyId}-${expiry}` }, conn);
  invalidateEntitlements(companyId);
  return { expiry, invoice };
}

export async function cancelSubscription(conn: Conn, companyId: number, reason: string, ownerId: number | null) {
  const c = await company(conn, companyId);
  const s = await queryOne<any>('SELECT * FROM company_subscriptions WHERE company_id = ? FOR UPDATE', [companyId], conn);
  if (!s) throw notFound('Subscription');
  if (['cancelled', 'free'].includes(s.status)) throw badRequest(`Subscription is already ${s.status}`);
  await execute("UPDATE company_subscriptions SET status = 'cancelled', renewal_date = NULL WHERE id = ?", [s.id], conn);
  await execute("UPDATE subscription_invoices SET status = 'cancelled' WHERE company_id = ? AND status = 'pending' AND paid_amount = 0", [companyId], conn);
  await history(conn, companyId, 'cancelled', { fromPlan: s.plan_id, toPlan: s.plan_id, fromStatus: s.status, toStatus: 'cancelled', ownerId, details: { reason } });
  await notifyOwner({ type: 'subscription_cancelled', title: `${c.name} subscription cancelled`, message: reason, companyId, dedupeKey: `cancel-${companyId}-${Date.now()}` }, conn);
  invalidateEntitlements(companyId);
}

export async function setCompanySuspended(conn: Conn, companyId: number, suspend: boolean, reason: string | null, ownerId: number | null) {
  const c = await company(conn, companyId);
  const s = await queryOne<any>('SELECT * FROM company_subscriptions WHERE company_id = ? FOR UPDATE', [companyId], conn);
  if (suspend) {
    if (c.status === 'suspended') throw badRequest('Company is already suspended');
    await execute("UPDATE companies SET status = 'suspended', suspended_reason = ? WHERE id = ?", [reason, companyId], conn);
    if (s) await execute("UPDATE company_subscriptions SET status = 'suspended' WHERE id = ?", [s.id], conn);
    await history(conn, companyId, 'suspended', { fromPlan: s?.plan_id, toPlan: s?.plan_id, fromStatus: s?.status, toStatus: 'suspended', ownerId, details: { reason, previous_status: s?.status } });
    // sign out everyone in the company
    const ids = (await query<{ id: number }>('SELECT id FROM users WHERE company_id = ?', [companyId], conn)).map((u) => u.id);
    for (const id of ids) await execute('DELETE FROM sessions WHERE data REGEXP ?', [`"userId":${id}[,}]`], conn).catch(() => undefined);
  } else {
    if (c.status === 'active') throw badRequest('Company is already active');
    const last = await queryOne<any>("SELECT details FROM subscription_history WHERE company_id = ? AND action = 'suspended' ORDER BY id DESC LIMIT 1", [companyId], conn);
    let prev = 'free';
    try { prev = JSON.parse(last?.details ?? '{}').previous_status ?? (D(s?.agreed_price ?? 0).gt(0) ? 'active' : 'free'); } catch { /* keep default */ }
    if (prev === 'suspended') prev = 'active';
    await execute("UPDATE companies SET status = 'active', suspended_reason = NULL WHERE id = ?", [companyId], conn);
    if (s) await execute('UPDATE company_subscriptions SET status = ? WHERE id = ?', [prev, s.id], conn);
    await history(conn, companyId, 'reactivated', { fromPlan: s?.plan_id, toPlan: s?.plan_id, fromStatus: 'suspended', toStatus: prev, ownerId, details: { reason } });
  }
  invalidateEntitlements(companyId);
}

export async function recordPayment(conn: Conn, p: { company_id: number; invoice_id?: number | null; amount: string; payment_date: string; method: string; reference?: string | null; status: 'success' | 'pending' | 'failed'; notes?: string | null }, ownerId: number | null) {
  const c = await company(conn, p.company_id);
  if (D(p.amount).lte(0)) throw badRequest('Amount must be greater than zero');
  if (p.payment_date > todayIST()) throw badRequest('Payment date cannot be in the future');
  let inv: any = null;
  if (p.invoice_id) {
    inv = await queryOne<any>('SELECT * FROM subscription_invoices WHERE id = ? AND company_id = ? FOR UPDATE', [p.invoice_id, p.company_id], conn);
    if (!inv) throw badRequest('Invoice does not belong to this company');
    if (['cancelled', 'paid'].includes(inv.status)) throw badRequest(`Invoice is already ${inv.status}`);
    if (D(p.amount).gt(D(inv.net_amount).minus(inv.paid_amount))) throw badRequest(`Amount exceeds the balance due (₹${D(inv.net_amount).minus(inv.paid_amount).toFixed(2)})`);
  }
  const res = await execute(`INSERT INTO payment_transactions (transaction_code, company_id, invoice_id, amount, payment_date, method, reference, status, notes, recorded_by) VALUES (UUID_SHORT(),?,?,?,?,?,?,?,?,?)`,
    [p.company_id, p.invoice_id ?? null, money(p.amount), p.payment_date, p.method, p.reference ?? null, p.status, p.notes ?? null, ownerId], conn);
  const code = `TXN-${p.payment_date.replace(/-/g, '')}-${String(res.insertId).padStart(5, '0')}`;
  await execute('UPDATE payment_transactions SET transaction_code = ? WHERE id = ?', [code, res.insertId], conn);
  if (p.status === 'success') await applyToInvoice(conn, inv, D(p.amount));
  if (p.status === 'success') await notifyOwner({ type: 'payment_received', title: `Payment received from ${c.name}`, message: `₹${money(p.amount)} via ${p.method}${p.reference ? ` (${p.reference})` : ''}`, companyId: c.id, dedupeKey: `pay-${res.insertId}` }, conn);
  if (p.status === 'failed') await notifyOwner({ type: 'payment_failed', title: `Payment failed for ${c.name}`, message: `₹${money(p.amount)} via ${p.method}`, companyId: c.id, dedupeKey: `payfail-${res.insertId}` }, conn);
  return { id: res.insertId, transactionCode: code };
}

async function applyToInvoice(conn: Conn, inv: any, amount: Decimal) {
  if (!inv) return;
  const paid = D(inv.paid_amount).plus(amount);
  const status = paid.gte(inv.net_amount) ? 'paid' : 'partially_paid';
  await execute('UPDATE subscription_invoices SET paid_amount = ?, status = ? WHERE id = ?', [money(paid), status, inv.id], conn);
  if (status === 'paid') {
    // a fully paid company that was past due becomes active again
    await execute("UPDATE company_subscriptions SET status = 'active' WHERE company_id = ? AND status = 'past_due'", [inv.company_id], conn);
    invalidateEntitlements(inv.company_id);
  }
}

export async function changePaymentStatus(conn: Conn, id: number, status: 'success' | 'failed', ownerId: number | null) {
  const t = await queryOne<any>('SELECT * FROM payment_transactions WHERE id = ? FOR UPDATE', [id], conn);
  if (!t) throw notFound('Payment');
  if (t.status === status) throw badRequest(`Payment is already ${status}`);
  const refunded = await queryOne<any>('SELECT COALESCE(SUM(amount),0) s FROM payment_refunds WHERE payment_id = ?', [id], conn);
  if (D(refunded.s).gt(0)) throw badRequest('A refunded payment cannot change status');
  const inv = t.invoice_id ? await queryOne<any>('SELECT * FROM subscription_invoices WHERE id = ? FOR UPDATE', [t.invoice_id], conn) : null;
  if (status === 'success') {
    if (inv && D(t.amount).gt(D(inv.net_amount).minus(inv.paid_amount))) throw badRequest('Amount exceeds the invoice balance');
    await applyToInvoice(conn, inv, D(t.amount));
  } else if (t.status === 'success' && inv) {
    const paid = max0(D(inv.paid_amount).minus(t.amount));
    await execute('UPDATE subscription_invoices SET paid_amount = ?, status = ? WHERE id = ?', [money(paid), paid.gt(0) ? 'partially_paid' : 'pending', inv.id], conn);
  }
  await execute('UPDATE payment_transactions SET status = ? WHERE id = ?', [status, id], conn);
  void ownerId;
  return t;
}

export async function recordRefund(conn: Conn, paymentId: number, r: { amount: string; refund_date: string; reason: string; reference?: string | null }, ownerId: number | null) {
  const t = await queryOne<any>('SELECT * FROM payment_transactions WHERE id = ? FOR UPDATE', [paymentId], conn);
  if (!t) throw notFound('Payment');
  if (t.status !== 'success') throw badRequest('Only successful payments can be refunded');
  const done = await queryOne<any>('SELECT COALESCE(SUM(amount),0) s FROM payment_refunds WHERE payment_id = ?', [paymentId], conn);
  const left = D(t.amount).minus(done.s);
  if (D(r.amount).lte(0) || D(r.amount).gt(left)) throw badRequest(`Refund must be between ₹0.01 and ₹${left.toFixed(2)}`);
  if (r.refund_date < t.payment_date) throw badRequest('Refund date cannot be before the payment date');
  const res = await execute('INSERT INTO payment_refunds (payment_id, company_id, amount, refund_date, reason, reference, recorded_by) VALUES (?,?,?,?,?,?,?)',
    [paymentId, t.company_id, money(r.amount), r.refund_date, r.reason, r.reference ?? null, ownerId], conn);
  return { id: res.insertId, remaining: left.minus(r.amount).toFixed(2) };
}

// ---------------- Sponsored companies ----------------
export type Duration = '7d' | '30d' | '3m' | '6m' | '1y' | 'lifetime' | 'custom';
export function sponsorExpiry(start: string, d: Duration, custom?: string | null): string | null {
  switch (d) {
    case '7d': return addDays(start, 6);
    case '30d': return addDays(start, 29);
    case '3m': return addDays(addMonths(start, 3).slice(0, 7) + start.slice(7), -1);
    case '6m': return addDays(addMonths(start, 6).slice(0, 7) + start.slice(7), -1);
    case '1y': return addDays(addMonths(start, 12).slice(0, 7) + start.slice(7), -1);
    case 'lifetime': return null;
    case 'custom':
      if (!custom || custom < start) throw badRequest('Choose a custom expiry date after the start date');
      return custom;
  }
}

async function spHistory(conn: Conn, spId: number, companyId: number, action: string, details: unknown, ownerId: number | null) {
  await execute('INSERT INTO sponsored_access_history (sponsorship_id, company_id, action, details, owner_id) VALUES (?,?,?,?,?)', [spId, companyId, action, JSON.stringify(details), ownerId], conn);
}

function cleanFeatures(features: string[]) {
  const bad = features.filter((f) => !FEATURE_KEYS.includes(f));
  if (bad.length) throw badRequest(`Unknown feature(s): ${bad.join(', ')}`);
  return [...new Set(features)];
}

export async function grantSponsorship(conn: Conn, g: { company_id: number; plan_id: number; features?: string[] | null; employee_limit?: number | null; user_limit?: number | null; duration: Duration; custom_expiry?: string | null; monthly_value?: string | null; note?: string | null }, ownerId: number | null) {
  const c = await company(conn, g.company_id);
  await expireLapsed(conn);
  const open = await queryOne("SELECT id FROM sponsored_companies WHERE company_id = ? AND status IN ('active','suspended')", [g.company_id], conn);
  if (open) throw conflict('This company already has sponsored access. Extend or change it instead.');
  const plan = await queryOne<any>('SELECT * FROM subscription_plans WHERE id = ?', [g.plan_id], conn);
  if (!plan) throw notFound('Plan');
  const features = g.features?.length ? cleanFeatures(g.features) : (await query<any>('SELECT feature_key FROM plan_features WHERE plan_id = ?', [plan.id], conn)).map((f) => f.feature_key);
  const start = todayIST();
  const expiry = sponsorExpiry(start, g.duration, g.custom_expiry);
  const value = g.monthly_value != null && g.monthly_value !== '' ? D(g.monthly_value) : D(plan.monthly_price ?? 0);
  const res = await execute(`INSERT INTO sponsored_companies (company_id, plan_id, features, employee_limit, user_limit, start_date, expiry_date, monthly_value, note, granted_by) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [g.company_id, plan.id, JSON.stringify(features), g.employee_limit === undefined ? plan.employee_limit : g.employee_limit, g.user_limit === undefined ? plan.user_limit : g.user_limit,
      start, expiry, money(value), g.note ?? null, ownerId], conn);
  await spHistory(conn, res.insertId, g.company_id, 'granted', { plan: plan.name, features, expiry: expiry ?? 'lifetime', monthly_value: money(value), note: g.note ?? null }, ownerId);
  await history(conn, g.company_id, 'sponsored', { toPlan: plan.id, toStatus: 'owner_sponsored', start, expiry, ownerId, details: { sponsorship_id: res.insertId, note: g.note ?? null } });
  invalidateEntitlements(g.company_id);
  return { id: res.insertId, company: c.name, expiry };
}

export async function getSponsorship(conn: Conn, id: number) {
  const s = await queryOne<any>('SELECT * FROM sponsored_companies WHERE id = ? FOR UPDATE', [id], conn);
  if (!s) throw notFound('Sponsorship');
  return s;
}

export async function extendSponsorship(conn: Conn, id: number, d: Duration, custom: string | null | undefined, ownerId: number | null) {
  const s = await getSponsorship(conn, id);
  if (!['active', 'suspended', 'expired'].includes(s.status)) throw badRequest(`A ${s.status} sponsorship cannot be extended`);
  if (s.status === 'expired') {
    const open = await queryOne("SELECT id FROM sponsored_companies WHERE company_id = ? AND status IN ('active','suspended') AND id <> ?", [s.company_id, id], conn);
    if (open) throw conflict('This company has another active sponsorship');
  }
  if (s.expiry_date === null && s.status !== 'expired') throw badRequest('This sponsorship is already lifetime');
  const today = todayIST();
  const from = s.expiry_date && s.expiry_date >= today ? addDays(s.expiry_date, 1) : today;
  const expiry = d === 'custom' ? sponsorExpiry(today, 'custom', custom) : sponsorExpiry(from, d);
  await execute("UPDATE sponsored_companies SET expiry_date = ?, status = IF(status = 'expired', 'active', status) WHERE id = ?", [expiry, id], conn);
  await spHistory(conn, id, s.company_id, 'extended', { previous_expiry: s.expiry_date ?? 'lifetime', new_expiry: expiry ?? 'lifetime' }, ownerId);
  invalidateEntitlements(s.company_id);
  return { expiry };
}

export async function updateSponsorship(conn: Conn, id: number, u: { plan_id?: number; features?: string[]; employee_limit?: number | null; user_limit?: number | null; monthly_value?: string; note?: string | null }, ownerId: number | null) {
  const s = await getSponsorship(conn, id);
  if (!['active', 'suspended'].includes(s.status)) throw badRequest('Only active or suspended sponsorships can be changed');
  if (u.plan_id && !(await queryOne('SELECT id FROM subscription_plans WHERE id = ?', [u.plan_id], conn))) throw notFound('Plan');
  const next = {
    plan_id: u.plan_id ?? s.plan_id, features: u.features ? JSON.stringify(cleanFeatures(u.features)) : s.features,
    employee_limit: u.employee_limit !== undefined ? u.employee_limit : s.employee_limit, user_limit: u.user_limit !== undefined ? u.user_limit : s.user_limit,
    monthly_value: u.monthly_value !== undefined ? money(u.monthly_value) : s.monthly_value, note: u.note !== undefined ? u.note : s.note,
  };
  await execute('UPDATE sponsored_companies SET plan_id=?, features=?, employee_limit=?, user_limit=?, monthly_value=?, note=? WHERE id = ?', [...Object.values(next), id], conn);
  await spHistory(conn, id, s.company_id, u.plan_id && u.plan_id !== s.plan_id ? 'upgraded' : 'changed', { before: { plan_id: s.plan_id, features: JSON.parse(s.features), employee_limit: s.employee_limit, user_limit: s.user_limit, monthly_value: s.monthly_value }, after: { ...next, features: JSON.parse(next.features) } }, ownerId);
  invalidateEntitlements(s.company_id);
}

export async function setSponsorshipStatus(conn: Conn, id: number, action: 'suspend' | 'resume' | 'revoke', reason: string | null, ownerId: number | null) {
  const s = await getSponsorship(conn, id);
  const allowed: Record<string, string[]> = { suspend: ['active'], resume: ['suspended'], revoke: ['active', 'suspended'] };
  if (!allowed[action].includes(s.status)) throw badRequest(`Cannot ${action} a ${s.status} sponsorship`);
  const status = action === 'suspend' ? 'suspended' : action === 'resume' ? 'active' : 'revoked';
  if (action === 'resume' && s.expiry_date && s.expiry_date < todayIST()) throw badRequest('This sponsorship has passed its expiry date. Extend it instead.');
  await execute('UPDATE sponsored_companies SET status = ? WHERE id = ?', [status, id], conn);
  await spHistory(conn, id, s.company_id, action === 'suspend' ? 'suspended' : action === 'resume' ? 'resumed' : 'revoked', { reason }, ownerId);
  invalidateEntitlements(s.company_id);
}

export async function convertSponsorship(conn: Conn, id: number, a: AssignInput, ownerId: number | null) {
  const s = await getSponsorship(conn, id);
  if (!['active', 'suspended', 'expired'].includes(s.status)) throw badRequest(`A ${s.status} sponsorship cannot be converted`);
  await execute("UPDATE sponsored_companies SET status = 'converted' WHERE id = ?", [id], conn);
  await spHistory(conn, id, s.company_id, 'converted', { to_plan_id: a.plan_id, billing_cycle: a.billing_cycle }, ownerId);
  return assignSubscription(conn, s.company_id, a, ownerId);
}

/** Scheduled checks: expiries, overdue invoices, upcoming renewals. Creates de-duplicated owner notifications. */
export async function runBillingChecks(conn: Conn) {
  await expireLapsed(conn);
  const today = todayIST(); const soon = addDays(today, 7);
  const overdue = await query<any>(`SELECT i.*, c.name FROM subscription_invoices i JOIN companies c ON c.id = i.company_id WHERE i.status IN ('pending','partially_paid') AND i.due_date < ?`, [today], conn);
  for (const i of overdue) {
    await notifyOwner({ type: 'payment_overdue', title: `${i.name}: invoice ${i.invoice_number} is overdue`, message: `₹${D(i.net_amount).minus(i.paid_amount).toFixed(2)} was due on ${i.due_date}`, companyId: i.company_id, dedupeKey: `overdue-${i.id}` }, conn);
    const changed = await execute("UPDATE company_subscriptions SET status = 'past_due' WHERE company_id = ? AND status = 'active'", [i.company_id], conn);
    if (changed.affectedRows) {
      await history(conn, i.company_id, 'past_due', { toStatus: 'past_due', details: { invoice: i.invoice_number } });
      invalidateEntitlements(i.company_id);
    }
  }
  const expiring = await query<any>(`SELECT cs.*, c.name FROM company_subscriptions cs JOIN companies c ON c.id = cs.company_id WHERE cs.status IN ('active','trial') AND cs.expiry_date BETWEEN ? AND ?`, [today, soon], conn);
  for (const s of expiring) await notifyOwner({ type: 'subscription_expiring', title: `${s.name}: subscription expires ${s.expiry_date}`, companyId: s.company_id, dedupeKey: `expiring-${s.id}-${s.expiry_date}` }, conn);
  const spSoon = await query<any>(`SELECT sp.*, c.name FROM sponsored_companies sp JOIN companies c ON c.id = sp.company_id WHERE sp.status = 'active' AND sp.expiry_date BETWEEN ? AND ?`, [today, soon], conn);
  for (const s of spSoon) await notifyOwner({ type: 'sponsorship_expiring', title: `${s.name}: sponsored access ends ${s.expiry_date}`, companyId: s.company_id, dedupeKey: `sp-expiring-${s.id}-${s.expiry_date}` }, conn);
}

export { HttpError };
