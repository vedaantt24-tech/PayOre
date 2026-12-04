// All dates are handled as 'YYYY-MM-DD' strings in Asia/Kolkata to avoid timezone drift.
export function todayIST(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}
export function nowIST(): string {
  const d = new Date();
  const date = todayIST();
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d);
  return `${date} ${time}`;
}
export function parseDate(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
export function addDays(s: string, n: number): string {
  const d = parseDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fmtDate(d);
}
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
export function monthStart(s: string): string {
  return `${s.slice(0, 7)}-01`;
}
export function monthEnd(s: string): string {
  const [y, m] = s.slice(0, 7).split('-').map(Number);
  return `${s.slice(0, 7)}-${String(daysInMonth(y, m)).padStart(2, '0')}`;
}
export function addMonths(s: string, n: number): string {
  const [y, m] = s.slice(0, 7).split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`;
}
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
export const dayOfWeek = (s: string) => parseDate(s).getUTCDay();
export const minDate = (a: string, b: string) => (a < b ? a : b);
export const maxDate = (a: string, b: string) => (a > b ? a : b);
/** Indian financial year (April-March) start year for a date. */
export function fyStartYear(s: string, startMonth = 4): number {
  const [y, m] = s.slice(0, 7).split('-').map(Number);
  return m >= startMonth ? y : y - 1;
}
export function fyRange(fyStart: number, startMonth = 4): { from: string; to: string } {
  const from = `${fyStart}-${String(startMonth).padStart(2, '0')}-01`;
  return { from, to: addDays(addMonths(from, 12), -1) };
}
export function formatDDMMYYYY(s: string | null | undefined): string {
  if (!s) return '';
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}
export function monthLabel(s: string): string {
  const [y, m] = s.slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(parseDate(s).getTime());
