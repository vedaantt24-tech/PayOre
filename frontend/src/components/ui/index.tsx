/* PayOre reusable component library */
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Info, Loader2, Search, X, XCircle, type LucideIcon } from 'lucide-react';
import { titleCase } from '../../lib/format';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

// ---------- Button ----------
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'sage';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-tomato-500 text-white hover:bg-tomato-600 shadow-sm',
  sage: 'bg-sage-400 text-sage-900 hover:bg-sage-500 hover:text-white shadow-sm',
  secondary: 'bg-white text-ink border border-line hover:bg-cream hover:border-cream-300',
  ghost: 'text-muted hover:bg-cream-200 hover:text-ink',
  danger: 'bg-white text-tomato-600 border border-tomato-200 hover:bg-tomato-50',
};
export function Button({ variant = 'primary', size = 'md', loading, icon: Icon, children, className, disabled, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; loading?: boolean; icon?: LucideIcon }) {
  return (
    <button {...rest} disabled={disabled || loading}
      className={cx('inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-55',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm', VARIANTS[variant], className)}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className="size-4" /> : null}
      {children}
    </button>
  );
}

// ---------- Form fields ----------
export function Field({ label, error, hint, required, children, className }: { label?: string; error?: string; hint?: string; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      {label && <label className="label">{label}{required && <span className="text-tomato-500"> *</span>}</label>}
      {children}
      {error ? <p className="mt-1 text-xs text-tomato-600">{error}</p> : hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}
export function Input({ label, error, hint, className, required, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string; hint?: string }) {
  const id = useId();
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className}>
      <input id={id} aria-label={label} aria-invalid={!!error} required={required} {...rest} className={cx('input', error && 'border-tomato-400 focus:ring-tomato-100')} />
    </Field>
  );
}
export function Textarea({ label, error, hint, className, required, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string; error?: string; hint?: string }) {
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className}>
      <textarea aria-label={label} aria-invalid={!!error} required={required} rows={3} {...rest} className={cx('input', error && 'border-tomato-400')} />
    </Field>
  );
}
export function Select({ label, error, hint, className, required, options, placeholder, ...rest }:
  SelectHTMLAttributes<HTMLSelectElement> & { label?: string; error?: string; hint?: string; options: { value: string | number; label: string }[]; placeholder?: string }) {
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className}>
      <select aria-label={label ?? placeholder} aria-invalid={!!error} required={required} {...rest} className={cx('input pr-8', error && 'border-tomato-400')}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  );
}
export function Checkbox({ label, checked, onChange, hint, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean }) {
  return (
    <label className={cx('flex items-start gap-2.5 text-sm', disabled ? 'opacity-60' : 'cursor-pointer')}>
      <input type="checkbox" className="mt-0.5 size-4 rounded accent-tomato-500" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span><span className="text-ink">{label}</span>{hint && <span className="block text-xs text-muted">{hint}</span>}</span>
    </label>
  );
}
export function SearchInput({ value, onChange, placeholder = 'Search…', className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <div className={cx('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
      <input aria-label={placeholder} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="input pl-9" />
    </div>
  );
}

// ---------- Layout bits ----------
export function Card({ title, actions, children, className, padded = true, subtitle }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={cx('card', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div><h3 className="text-sm font-semibold text-ink">{title}</h3>{subtitle && <p className="text-xs text-muted">{subtitle}</p>}</div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={padded ? 'p-4' : ''}>{children}</div>
    </section>
  );
}
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-xl font-semibold tracking-tight text-ink md:text-2xl">{title}</h1>{subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}</div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
export function StatCard({ label, value, icon: Icon, hint, tone = 'sage', onClick }: { label: string; value: ReactNode; icon: LucideIcon; hint?: ReactNode; tone?: 'sage' | 'tomato' | 'ink'; onClick?: () => void }) {
  const tones = { sage: 'bg-sage-100 text-sage-700', tomato: 'bg-tomato-50 text-tomato-600', ink: 'bg-cream-200 text-ink' };
  return (
    <button type="button" onClick={onClick} disabled={!onClick} className={cx('card flex w-full items-start gap-3 p-4 text-left transition', onClick && 'hover:border-sage-300 hover:shadow-[var(--shadow-pop)]')}>
      <span className={cx('grid size-10 shrink-0 place-items-center rounded-lg', tones[tone])}><Icon className="size-5" /></span>
      <span className="min-w-0">
        <span className="block text-xs font-medium text-muted">{label}</span>
        <span className="block break-words text-lg font-semibold leading-snug tabular-nums text-ink xl:text-xl">{value}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </button>
  );
}

const BADGE_TONES: Record<string, string> = {
  green: 'bg-sage-100 text-sage-800 ring-sage-200', red: 'bg-tomato-50 text-tomato-700 ring-tomato-100', gray: 'bg-cream-200 text-muted ring-cream-300', dark: 'bg-sage-800 text-white ring-sage-800', amber: 'bg-tomato-50 text-tomato-600 ring-tomato-100',
};
const STATUS_TONE: Record<string, keyof typeof BADGE_TONES> = {
  active: 'green', approved: 'green', paid: 'green', present: 'green', finalized: 'green', verified: 'green', ok: 'green', filed: 'green', applied: 'green', closed: 'gray',
  pending: 'amber', pending_manager: 'amber', pending_hr: 'amber', pending_finance: 'amber', pending_approval: 'amber', submitted: 'amber', calculated: 'amber', warning: 'amber', half_day: 'amber', onboarding: 'amber', on_notice: 'amber', on_hold: 'amber', draft: 'gray',
  rejected: 'red', failed: 'red', absent: 'red', error: 'red', overdue: 'red', reversed: 'red', exited: 'gray', inactive: 'gray', cancelled: 'gray', on_leave: 'dark', holiday: 'gray', weekly_off: 'gray',
};
export function Badge({ children, tone, status }: { children?: ReactNode; tone?: keyof typeof BADGE_TONES; status?: string }) {
  const t = tone ?? (status ? STATUS_TONE[status] ?? 'gray' : 'gray');
  return <span className={cx('inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', BADGE_TONES[t])}>{children ?? titleCase(status)}</span>;
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted" role="status"><Loader2 className="size-5 animate-spin text-sage-600" />{label}</div>;
}
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <XCircle className="size-8 text-tomato-500" /><p className="max-w-md text-sm text-ink">{message}</p>
      {onRetry && <Button variant="secondary" size="sm" onClick={onRetry}>Try again</Button>}
    </div>
  );
}
export function EmptyState({ icon: Icon = Info, title, text, action }: { icon?: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-sage-100 text-sage-700"><Icon className="size-6" /></span>
      <p className="font-medium text-ink">{title}</p>
      {text && <p className="max-w-sm text-sm text-muted">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
export function Alert({ tone = 'info', children, title }: { tone?: 'info' | 'warning' | 'danger' | 'success'; children: ReactNode; title?: string }) {
  const map = { info: ['bg-cream-200 border-cream-300 text-ink', Info], warning: ['bg-tomato-50 border-tomato-100 text-tomato-700', AlertTriangle], danger: ['bg-tomato-50 border-tomato-200 text-tomato-700', XCircle], success: ['bg-sage-50 border-sage-200 text-sage-800', CheckCircle2] } as const;
  const [cls, Icon] = map[tone];
  return <div className={cx('flex gap-2.5 rounded-lg border px-3 py-2.5 text-sm', cls)} role={tone === 'danger' ? 'alert' : undefined}><Icon className="mt-0.5 size-4 shrink-0" /><div>{title && <p className="font-semibold">{title}</p>}{children}</div></div>;
}

// ---------- Tabs ----------
export function Tabs({ tabs, value, onChange }: { tabs: { key: string; label: string; count?: number }[]; value: string; onChange: (k: string) => void }) {
  return (
    <div className="scrollbar-thin -mx-1 mb-4 flex gap-1 overflow-x-auto border-b border-line px-1" role="tablist">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)}
          className={cx('relative whitespace-nowrap px-3 py-2.5 text-sm font-medium transition', value === t.key ? 'text-ink' : 'text-muted hover:text-ink')}>
          {t.label}{t.count ? <span className="ml-1.5 rounded-full bg-tomato-500 px-1.5 py-0.5 text-[10px] text-white">{t.count}</span> : null}
          {value === t.key && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-tomato-500" />}
        </button>
      ))}
    </div>
  );
}

// ---------- Modal ----------
export function Modal({ open, onClose, title, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', h);
    const prev = document.activeElement as HTMLElement | null;
    setTimeout(() => ref.current?.querySelector<HTMLElement>('input,select,textarea,button')?.focus(), 30);
    return () => { document.removeEventListener('keydown', h); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  const w = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-sage-900/40 p-0 backdrop-blur-[1px] sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={cx('flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-[var(--shadow-pop)] sm:rounded-2xl', w)}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="font-semibold text-ink">{title}</h2>
          <button onClick={onClose} className="rounded-md p-1 text-muted hover:bg-cream-200" aria-label="Close"><X className="size-5" /></button>
        </div>
        <div className="scrollbar-thin overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-cream/60 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/** Confirmation dialog, optionally asking for a reason. */
export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', danger, requireReason, reasonLabel = 'Reason', onConfirm, onClose }:
  { open: boolean; title: string; message: ReactNode; confirmLabel?: string; danger?: boolean; requireReason?: boolean; reasonLabel?: string; onConfirm: (reason: string) => Promise<void> | void; onClose: () => void }) {
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { if (open) { setReason(''); setErr(''); } }, [open]);
  const go = async () => {
    if (requireReason && !reason.trim()) { setErr('Please enter a reason'); return; }
    setBusy(true); setErr('');
    try { await onConfirm(reason.trim()); onClose(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={danger ? 'primary' : 'sage'} loading={busy} onClick={go}>{confirmLabel}</Button></>}>
      <div className="space-y-3 text-sm text-ink">
        <div>{message}</div>
        {requireReason && <Textarea label={reasonLabel} value={reason} onChange={(e) => setReason(e.target.value)} required />}
        {err && <Alert tone="danger">{err}</Alert>}
      </div>
    </Modal>
  );
}

// ---------- Toasts ----------
type Toast = { id: number; tone: 'success' | 'error' | 'info'; text: string };
const ToastCtx = createContext<{ toast: (text: string, tone?: Toast['tone']) => void }>({ toast: () => undefined });
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const toast = useCallback((text: string, tone: Toast['tone'] = 'success') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, tone, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === 'error' ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[60] flex w-[min(92vw,380px)] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx('flex items-start gap-2 rounded-lg border bg-white px-3.5 py-3 text-sm shadow-[var(--shadow-pop)]', t.tone === 'error' ? 'border-tomato-200' : 'border-sage-200')}>
            {t.tone === 'error' ? <XCircle className="mt-0.5 size-4 shrink-0 text-tomato-500" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-sage-600" />}
            <span className="flex-1 text-ink">{t.text}</span>
            <button onClick={() => setItems((x) => x.filter((i) => i.id !== t.id))} aria-label="Dismiss" className="text-muted"><X className="size-4" /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ---------- Data table with sorting & pagination ----------
export interface Column<T> { key: string; header: string; render?: (row: T) => ReactNode; sortable?: boolean; align?: 'right' | 'left' | 'center'; className?: string; sortValue?: (row: T) => string | number }
export function DataTable<T extends Record<string, any>>({ columns, rows, rowKey = 'id', empty, onRowClick, pageSize = 15, loading, footer, selectable, selected, onSelect }:
  { columns: Column<T>[]; rows: T[]; rowKey?: string; empty?: ReactNode; onRowClick?: (r: T) => void; pageSize?: number; loading?: boolean; footer?: ReactNode;
    selectable?: (r: T) => boolean; selected?: Set<any>; onSelect?: (s: Set<any>) => void }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [rows.length]);
  const sorted = (() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    const val = (r: T) => (col?.sortValue ? col.sortValue(r) : r[sort.key]);
    return [...rows].sort((a, b) => {
      const x = val(a), y = val(b);
      const nx = Number(x), ny = Number(y);
      if (!isNaN(nx) && !isNaN(ny) && x !== '' && y !== '' && x !== null && y !== null) return (nx - ny) * sort.dir;
      return String(x ?? '').localeCompare(String(y ?? '')) * sort.dir;
    });
  })();
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const visible = sorted.slice((page - 1) * pageSize, page * pageSize);
  const selectableRows = selectable ? rows.filter(selectable) : [];
  if (loading) return <Spinner />;
  if (!rows.length) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;
  return (
    <div>
      <div className="scrollbar-thin overflow-x-auto">
        <table className="min-w-full">
          <thead className="border-b border-line bg-cream/70">
            <tr>
              {selectable && <th className="th w-8"><input type="checkbox" aria-label="Select all" className="accent-tomato-500" checked={selectableRows.length > 0 && selectableRows.every((r) => selected?.has(r[rowKey]))}
                onChange={(e) => onSelect?.(new Set(e.target.checked ? selectableRows.map((r) => r[rowKey]) : []))} /></th>}
              {columns.map((c) => (
                <th key={c.key} className={cx('th', c.align === 'right' && 'text-right', c.className)}>
                  {c.sortable ? (
                    <button className="inline-flex items-center gap-1 uppercase hover:text-ink" onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 1 ? -1 : 1 } : { key: c.key, dir: 1 }))}>
                      {c.header}{sort?.key === c.key ? (sort.dir === 1 ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />) : null}
                    </button>
                  ) : c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visible.map((r, i) => (
              <tr key={r[rowKey] ?? i} onClick={onRowClick ? () => onRowClick(r) : undefined} className={cx('transition', onRowClick && 'cursor-pointer hover:bg-sage-50')}>
                {selectable && <td className="td" onClick={(e) => e.stopPropagation()}>{selectable(r) && <input type="checkbox" aria-label="Select row" className="accent-tomato-500" checked={!!selected?.has(r[rowKey])}
                  onChange={(e) => { const s = new Set(selected); e.target.checked ? s.add(r[rowKey]) : s.delete(r[rowKey]); onSelect?.(s); }} />}</td>}
                {columns.map((c) => <td key={c.key} className={cx('td', c.align === 'right' && 'num', c.className)}>{c.render ? c.render(r) : r[c.key] ?? '—'}</td>)}
              </tr>
            ))}
          </tbody>
          {footer}
        </table>
      </div>
      {pages > 1 && <Pagination page={page} pages={pages} total={rows.length} onChange={setPage} />}
    </div>
  );
}
export function Pagination({ page, pages, total, onChange }: { page: number; pages: number; total: number; onChange: (p: number) => void }) {
  return (
    <div className="flex items-center justify-between border-t border-line px-3 py-2.5 text-xs text-muted">
      <span>{total} records · page {page} of {pages}</span>
      <div className="flex gap-1">
        <Button size="sm" variant="secondary" icon={ChevronLeft} disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page" />
        <Button size="sm" variant="secondary" icon={ChevronRight} disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label="Next page" />
      </div>
    </div>
  );
}

export function KeyValue({ items, cols = 2 }: { items: [string, ReactNode][]; cols?: 2 | 3 }) {
  return (
    <dl className={cx('grid gap-x-6 gap-y-3', cols === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
      {items.map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="mt-0.5 text-sm text-ink break-words">{v ?? '—'}</dd></div>)}
    </dl>
  );
}
