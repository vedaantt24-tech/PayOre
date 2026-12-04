export function inr(v: string | number | null | undefined, opts: { decimals?: boolean; symbol?: boolean } = {}) {
  const n = Number(v ?? 0);
  const s = n.toLocaleString('en-IN', { minimumFractionDigits: opts.decimals === false ? 0 : 2, maximumFractionDigits: opts.decimals === false ? 0 : 2 });
  return opts.symbol === false ? s : `₹${s}`;
}
export function compactInr(v: number) {
  if (Math.abs(v) >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`;
  if (Math.abs(v) >= 1e5) return `₹${(v / 1e5).toFixed(2)} L`;
  if (Math.abs(v) >= 1e3) return `₹${(v / 1e3).toFixed(1)}K`;
  return `₹${v.toFixed(0)}`;
}
/** DD-MM-YYYY */
export function fdate(s: string | null | undefined) {
  if (!s) return '—';
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}
export function fdatetime(s: string | null | undefined) {
  if (!s) return '—';
  return `${fdate(s)} ${s.slice(11, 16)}`;
}
export function ftime(s: string | null | undefined) { return s ? s.slice(11, 16) : '—'; }
export function monthLabel(s: string | null | undefined, short = false) {
  if (!s) return '—';
  const [y, m] = s.slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-IN', { month: short ? 'short' : 'long', year: 'numeric', timeZone: 'UTC' });
}
export function todayIST() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()); }
export function currentMonth() { return todayIST().slice(0, 7); }
export function addMonths(ym: string, n: number) {
  const [y, m] = ym.split('-').map(Number); const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
export const titleCase = (s: string | null | undefined) => (s ?? '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const hours = (min: number | null | undefined) => (min ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m` : '—');
export const fileSize = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
