import type { Request } from 'express';
import type { PoolConnection } from 'mysql2/promise';
import { execute, pool } from '../db/pool.js';
import { maybeCid } from '../tenancy.js';

const SECRET_KEYS = /password|_enc$|secret|token/i;

function scrub(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const clean = JSON.parse(JSON.stringify(v), (k, val) => (k && SECRET_KEYS.test(k) ? '[redacted]' : val));
  return JSON.stringify(clean);
}

export interface AuditEntry { action: string; module: string; recordId?: string | number | null; oldValue?: unknown; newValue?: unknown }

/** Append-only audit trail. Sensitive keys are redacted before storage. */
export async function audit(req: Request | null, e: AuditEntry, conn?: PoolConnection) {
  const u = req?.user;
  await execute(
    `INSERT INTO audit_logs (company_id, user_id, user_email, action, module, record_id, old_value, new_value, ip_address, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [u?.companyId ?? maybeCid(), u?.id ?? null, u?.email ?? null, e.action, e.module, e.recordId == null ? null : String(e.recordId), scrub(e.oldValue), scrub(e.newValue),
      req?.ip ?? null, (req?.get?.('user-agent') ?? '').slice(0, 255) || null],
    conn ?? pool,
  );
}
