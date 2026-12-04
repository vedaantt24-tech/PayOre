import { useState } from 'react';
import { useApi } from '../hooks/useApi';
import { ApiError } from '../lib/api';
import { Select, useToast } from './ui';

export function Logo({ collapsed = false, light = false }: { collapsed?: boolean; light?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 64 64" className="size-8 shrink-0" aria-hidden>
        <path d="M14 8h22a18 18 0 0 1 0 36H26v10a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4z" fill="#9CAF88" />
        <path d="M26 19h10a7 7 0 0 1 0 14H26z" fill="#fff" />
        <rect x="28.5" y="22.5" width="10" height="2.6" rx="1.3" fill="#E8412C" /><rect x="28.5" y="27.5" width="6.5" height="2.6" rx="1.3" fill="#E8412C" />
        <circle cx="48" cy="50" r="8" fill="#E8412C" />
      </svg>
      {!collapsed && <span className="text-lg font-bold tracking-tight"><span className="text-tomato-500">Pay</span><span className={light ? 'text-sage-200' : 'text-sage-600'}>Ore</span></span>}
    </div>
  );
}

export function EmployeeSelect({ value, onChange, label = 'Employee', required, includeExited, placeholder = 'Select employee', error, className }:
  { value: string | number | ''; onChange: (v: string) => void; label?: string; required?: boolean; includeExited?: boolean; placeholder?: string; error?: string; className?: string }) {
  const { data } = useApi<any[]>(`/employees/lookup${includeExited ? '?includeExited=true' : ''}`);
  return <Select label={label} required={required} error={error} className={className} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
    options={(data ?? []).map((e) => ({ value: e.id, label: `${e.name} (${e.employee_code})` }))} />;
}

export function DepartmentSelect({ value, onChange, label = 'Department', placeholder = 'All departments', className }: { value: string; onChange: (v: string) => void; label?: string; placeholder?: string; className?: string }) {
  const { data } = useApi<any[]>('/org/departments');
  return <Select label={label} className={className} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} options={(data ?? []).map((d) => ({ value: d.id, label: d.name }))} />;
}

/** Form helper: keeps values, field errors from the API and submit state. */
export function useForm<T extends Record<string, any>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const { toast } = useToast();
  const set = (k: keyof T) => (e: any) => setValues((v) => ({ ...v, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }));
  async function submit(fn: () => Promise<any>, success?: string) {
    setBusy(true); setErrors({}); setFormError('');
    try { const r = await fn(); if (success) toast(success); return r ?? true; }
    catch (e: any) {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      setFormError(e.message); return false;
    } finally { setBusy(false); }
  }
  return { values, setValues, set, errors, busy, formError, submit, setFormError };
}

/** Wraps an action with a toast on success or failure. */
export function useAction() {
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  async function run(key: string, fn: () => Promise<any>, success?: string) {
    setBusy(key);
    try { const r = await fn(); if (success) toast(success); return r ?? true; }
    catch (e: any) { toast(e.message, 'error'); return false; }
    finally { setBusy(null); }
  }
  return { busy, run };
}
