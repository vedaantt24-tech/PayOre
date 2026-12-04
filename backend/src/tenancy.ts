/**
 * Per-request company context. Set once in requireAuth from the signed-in user's company
 * and read by services with cid(). A missing context throws, so a query can never silently run unscoped.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const store = new AsyncLocalStorage<{ companyId: number }>();

export function runWithCompany<T>(companyId: number, fn: () => T): T {
  return store.run({ companyId }, fn);
}

export function cid(): number {
  const s = store.getStore();
  if (!s?.companyId) throw new Error('No company context for this operation');
  return s.companyId;
}

export function maybeCid(): number | null {
  return store.getStore()?.companyId ?? null;
}
