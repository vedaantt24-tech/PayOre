import type { PoolConnection } from 'mysql2/promise';
import { execute, pool } from '../db/pool.js';

export interface OwnerNote { type: string; title: string; message?: string | null; companyId?: number | null; link?: string | null; dedupeKey?: string | null }

/** Private notification for the PayOre owner. dedupeKey prevents repeating the same alert. */
export async function notifyOwner(n: OwnerNote, conn: PoolConnection | typeof pool = pool) {
  await execute(`INSERT IGNORE INTO owner_notifications (type, title, message, company_id, link, dedupe_key) VALUES (?, ?, ?, ?, ?, ?)`,
    [n.type, n.title.slice(0, 200), n.message?.slice(0, 500) ?? null, n.companyId ?? null, n.link ?? (n.companyId ? `/owner/companies/${n.companyId}` : null), n.dedupeKey ?? null], conn);
}
