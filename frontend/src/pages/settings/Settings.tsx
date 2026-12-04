import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ImageUp, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { del, post, put, upload } from '../../lib/api';
import { titleCase } from '../../lib/format';
import { useAction, useForm } from '../../components/common';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, EmptyState, Input, Modal, PageHeader, Select, Spinner, cx } from '../../components/ui';
import { AuditLogs, PayrollStatutory, TaxRules, UsersRoles } from './SettingsAdvanced';

export default function Settings() {
  const { can, has } = useAuth();
  const { tab: t } = useParams();
  const nav = useNavigate();
  const sections = [
    { key: 'company', label: 'Company profile', show: can('settings.manage') },
    { key: 'subscription', label: 'PayOre plan', show: can('settings.manage', 'users.manage', 'payroll.view', 'employees.manage') },
    { key: 'organization', label: 'Departments & designations', show: can('employees.manage') },
    { key: 'schedules', label: 'Work schedules', show: can('attendance.manage') },
    { key: 'leave', label: 'Leave policies', show: can('leave.manage') },
    { key: 'payroll', label: 'Payroll & statutory', show: can('settings.manage') },
    { key: 'tax', label: 'Income tax rules', show: can('settings.manage') },
    { key: 'users', label: 'Users & roles', show: can('users.manage') },
    { key: 'security', label: 'Security', show: can('settings.manage') },
    { key: 'audit', label: 'Audit logs', show: can('audit.view') && has('audit_logs') },
  ].filter((s) => s.show);
  const tab = t && sections.some((s) => s.key === t) ? t : sections[0]?.key;
  return (
    <div>
      <PageHeader title="Settings" subtitle="Configure PayOre for your company" />
      <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
        <nav className="card h-fit p-2" aria-label="Settings sections">
          {sections.map((s) => <button key={s.key} onClick={() => nav(`/settings/${s.key}`)} className={cx('block w-full rounded-lg px-3 py-2 text-left text-sm', tab === s.key ? 'bg-sage-100 font-medium text-ink' : 'text-muted hover:bg-cream hover:text-ink')}>{s.label}</button>)}
        </nav>
        <div className="min-w-0">
          {tab === 'company' && <Company />}
          {tab === 'organization' && <Organization />}
          {tab === 'schedules' && <Schedules />}
          {tab === 'leave' && <LeavePolicies />}
          {tab === 'payroll' && <PayrollStatutory />}
          {tab === 'tax' && <TaxRules />}
          {tab === 'users' && <UsersRoles />}
          {tab === 'security' && <Security />}
          {tab === 'audit' && <AuditLogs />}
          {tab === 'subscription' && <Subscription />}
        </div>
      </div>
    </div>
  );
}

function Company() {
  const { data, loading, reload } = useApi<any>('/settings/company');
  const { refresh } = useAuth();
  const f = useForm<any>({});
  const { run, busy } = useAction();
  const [logoKey, setLogoKey] = useState(Date.now());
  const keys = ['name', 'legal_name', 'address_line1', 'address_line2', 'city', 'state', 'pincode', 'email', 'phone', 'website', 'pan', 'tan', 'gstin', 'pf_registration', 'esi_registration', 'pt_registration'];
  useEffect(() => { if (data) f.setValues(Object.fromEntries(keys.map((k) => [k, data[k] ?? '']))); /* eslint-disable-next-line */ }, [data]);
  if (loading || !f.values.name && f.values.name !== '') return <Spinner />;
  const L: Record<string, string> = { name: 'Company name', legal_name: 'Legal name', address_line1: 'Address line 1', address_line2: 'Address line 2', pincode: 'PIN code', pan: 'Company PAN', tan: 'TAN', gstin: 'GSTIN', pf_registration: 'PF registration no.', esi_registration: 'ESI registration no.', pt_registration: 'PT registration no.' };
  return (
    <div className="space-y-4">
      <Card title="Company logo" subtitle="Shown on payslips and letters (PNG/JPG, max 5 MB)">
        <div className="flex flex-wrap items-center gap-4">
          <img key={logoKey} src={`/api/settings/company/logo?v=${logoKey}`} alt="Company logo" className="size-20 rounded-xl border border-line bg-cream object-contain p-1" />
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-medium hover:bg-cream"><ImageUp className="size-4" />Upload logo
            <input type="file" accept=".png,.jpg,.jpeg,.webp" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) { const fd = new FormData(); fd.append('file', file); run('logo', () => upload('/settings/company/logo', fd), 'Logo updated').then(() => setLogoKey(Date.now())); } }} /></label>
          {data.has_logo && <Button variant="ghost" loading={busy === 'rm'} onClick={() => run('rm', () => del('/settings/company/logo'), 'Logo removed').then(() => { setLogoKey(Date.now()); reload(); })}>Use PayOre logo</Button>}
        </div>
      </Card>
      <Card title="Company details" actions={<Button icon={Save} loading={f.busy} onClick={() => f.submit(() => put('/settings/company', f.values), 'Company details saved').then((ok) => { if (ok) { reload(); refresh(); } })}>Save</Button>}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{keys.map((k) => <Input key={k} label={L[k] ?? titleCase(k)} required={k === 'name'} value={f.values[k] ?? ''} onChange={f.set(k)} error={f.errors[k]} />)}</div>
        {f.formError && <div className="mt-3"><Alert tone="danger">{f.formError}</Alert></div>}
      </Card>
    </div>
  );
}

function Organization() {
  return <div className="grid gap-4 xl:grid-cols-2"><OrgList kind="departments" /><OrgList kind="designations" /></div>;
}

function OrgList({ kind }: { kind: 'departments' | 'designations' }) {
  const { data, loading, reload } = useApi<any[]>(`/org/${kind}`);
  const [edit, setEdit] = useState<any>(null);
  const [rm, setRm] = useState<any>(null);
  const f = useForm<any>({});
  useEffect(() => { if (edit) f.setValues({ name: edit.name ?? '', code: edit.code ?? '', level: edit.level ?? '', is_active: edit.is_active ?? true }); /* eslint-disable-next-line */ }, [edit]);
  const body = () => (kind === 'departments' ? { name: f.values.name, code: f.values.code || null, is_active: !!f.values.is_active } : { name: f.values.name, level: f.values.level === '' ? null : Number(f.values.level), is_active: !!f.values.is_active });
  return (
    <Card padded={false} title={titleCase(kind)} actions={<Button size="sm" icon={Plus} onClick={() => setEdit({})}>Add</Button>}>
      <DataTable loading={loading} rows={data ?? []} empty={<EmptyState title={`No ${kind} yet`} />} columns={[
        { key: 'name', header: 'Name', sortable: true }, ...(kind === 'departments' ? [{ key: 'code', header: 'Code' }] : [{ key: 'level', header: 'Level' }]),
        { key: 'employee_count', header: 'Employees', align: 'right' as const }, { key: 'is_active', header: 'Status', render: (r: any) => <Badge status={r.is_active ? 'active' : 'inactive'} /> },
        { key: 'a', header: '', render: (r: any) => <div className="flex gap-1"><Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEdit({ ...r, is_active: !!r.is_active })} aria-label="Edit" /><Button size="sm" variant="danger" icon={Trash2} onClick={() => setRm(r)} aria-label="Delete" /></div> },
      ]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Edit ${kind.slice(0, -1)}` : `Add ${kind.slice(0, -1)}`} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { if (await f.submit(() => (edit.id ? put(`/org/${kind}/${edit.id}`, body()) : post(`/org/${kind}`, body())), 'Saved')) { setEdit(null); reload(); } }}>Save</Button></>}>
        <div className="space-y-3">
          <Input label="Name" required value={f.values.name ?? ''} onChange={f.set('name')} error={f.errors.name} />
          {kind === 'departments' ? <Input label="Code" value={f.values.code ?? ''} onChange={f.set('code')} /> : <Input label="Level (optional, for ordering)" type="number" value={f.values.level ?? ''} onChange={f.set('level')} />}
          <Checkbox label="Active" checked={!!f.values.is_active} onChange={(v) => f.setValues({ ...f.values, is_active: v })} />
          {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        </div>
      </Modal>
      <ConfirmDialog open={!!rm} onClose={() => setRm(null)} title="Delete" danger confirmLabel="Delete" message={`Delete "${rm?.name}"? Only possible when no employee is assigned.`} onConfirm={async () => { await del(`/org/${kind}/${rm.id}`); reload(); }} />
    </Card>
  );
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function Schedules() {
  const { data, loading, reload } = useApi<any[]>('/org/work-schedules');
  const [edit, setEdit] = useState<any>(null);
  const [rm, setRm] = useState<any>(null);
  const f = useForm<any>({});
  useEffect(() => { if (edit) f.setValues({ name: edit.name ?? '', start_time: edit.start_time?.slice(0, 5) ?? '09:30', end_time: edit.end_time?.slice(0, 5) ?? '18:30', grace_minutes: edit.grace_minutes ?? 15, half_day_minutes: edit.half_day_minutes ?? 240, full_day_minutes: edit.full_day_minutes ?? 480, weekly_offs: edit.weekly_offs ?? [0, 6], is_default: !!edit.is_default }); /* eslint-disable-next-line */ }, [edit]);
  return (
    <Card padded={false} title="Work schedules (shifts)" subtitle="Used for late marks, half days and working-day calculations" actions={<Button size="sm" icon={Plus} onClick={() => setEdit({})}>Add schedule</Button>}>
      <DataTable loading={loading} rows={data ?? []} columns={[
        { key: 'name', header: 'Schedule', render: (r) => <span className="flex items-center gap-2">{r.name}{r.is_default ? <Badge status="active">Default</Badge> : null}</span> },
        { key: 'time', header: 'Hours', render: (r) => `${r.start_time.slice(0, 5)} – ${r.end_time.slice(0, 5)}` }, { key: 'grace_minutes', header: 'Grace', render: (r) => `${r.grace_minutes} min` },
        { key: 'thresholds', header: 'Half / full day', render: (r) => `${r.half_day_minutes / 60}h / ${r.full_day_minutes / 60}h` }, { key: 'weekly_offs', header: 'Weekly offs', render: (r) => r.weekly_offs.map((d: number) => DAYS[d]).join(', ') || 'None' },
        { key: 'a', header: '', render: (r) => <div className="flex gap-1"><Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEdit(r)} aria-label="Edit" />{!r.is_default && <Button size="sm" variant="danger" icon={Trash2} onClick={() => setRm(r)} aria-label="Delete" />}</div> },
      ]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit schedule' : 'Add schedule'} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { if (await f.submit(() => (edit.id ? put(`/org/work-schedules/${edit.id}`, f.values) : post('/org/work-schedules', f.values)), 'Schedule saved')) { setEdit(null); reload(); } }}>Save</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Name" className="sm:col-span-2" required value={f.values.name ?? ''} onChange={f.set('name')} error={f.errors.name} />
          <Input label="Start time" type="time" value={f.values.start_time ?? ''} onChange={f.set('start_time')} />
          <Input label="End time" type="time" value={f.values.end_time ?? ''} onChange={f.set('end_time')} />
          <Input label="Grace period (minutes)" type="number" value={f.values.grace_minutes ?? ''} onChange={f.set('grace_minutes')} />
          <Input label="Minimum minutes for half day" type="number" value={f.values.half_day_minutes ?? ''} onChange={f.set('half_day_minutes')} />
          <Input label="Minimum minutes for full day" type="number" value={f.values.full_day_minutes ?? ''} onChange={f.set('full_day_minutes')} />
          <div className="sm:col-span-2"><p className="label">Weekly offs</p><div className="flex flex-wrap gap-1">{DAYS.map((d, i) => { const on = (f.values.weekly_offs ?? []).includes(i); return <button key={d} type="button" aria-pressed={on} onClick={() => f.setValues({ ...f.values, weekly_offs: on ? f.values.weekly_offs.filter((x: number) => x !== i) : [...f.values.weekly_offs, i] })} className={cx('rounded-md px-3 py-1.5 text-xs font-medium ring-1 ring-inset', on ? 'bg-sage-400 text-sage-900 ring-sage-400' : 'bg-white text-muted ring-line')}>{d}</button>; })}</div></div>
          <div className="sm:col-span-2"><Checkbox label="Default schedule for new employees" checked={!!f.values.is_default} onChange={(v) => f.setValues({ ...f.values, is_default: v })} /></div>
          {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
        </div>
      </Modal>
      <ConfirmDialog open={!!rm} onClose={() => setRm(null)} title="Delete schedule" danger confirmLabel="Delete" message="Employees on this schedule move to the default schedule." onConfirm={async () => { await del(`/org/work-schedules/${rm.id}`); reload(); }} />
    </Card>
  );
}

function LeavePolicies() {
  const { data, loading, reload } = useApi<any[]>('/leave/types?all=true');
  const [edit, setEdit] = useState<any>(null);
  const f = useForm<any>({});
  useEffect(() => { if (edit) f.setValues({ code: edit.code ?? '', name: edit.name ?? '', is_paid: edit.is_paid ?? true, annual_quota: edit.annual_quota ? Number(edit.annual_quota) : 0, accrual_type: edit.accrual_type ?? 'annual', carry_forward: !!edit.carry_forward, max_carry_forward: Number(edit.max_carry_forward ?? 0), requires_hr_approval: !!edit.requires_hr_approval, allow_negative: !!edit.allow_negative, is_active: edit.is_active ?? true }); /* eslint-disable-next-line */ }, [edit]);
  const v = f.values;
  return (
    <Card padded={false} title="Leave types & policies" actions={<Button size="sm" icon={Plus} onClick={() => setEdit({})}>Add leave type</Button>}>
      <DataTable loading={loading} rows={data ?? []} columns={[
        { key: 'name', header: 'Leave type', render: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted">{r.code}</p></div> },
        { key: 'is_paid', header: 'Paid', render: (r) => (r.is_paid ? <Badge status="active">Paid</Badge> : <Badge status="rejected">Unpaid (LOP)</Badge>) },
        { key: 'annual_quota', header: 'Quota / year', align: 'right', render: (r) => Number(r.annual_quota) }, { key: 'accrual_type', header: 'Accrual', render: (r) => titleCase(r.accrual_type) },
        { key: 'carry', header: 'Carry forward', render: (r) => (r.carry_forward ? `Up to ${Number(r.max_carry_forward) || 'unlimited'}` : 'No') },
        { key: 'approval', header: 'Approval', render: (r) => (r.requires_hr_approval ? 'Manager + HR' : 'Manager') }, { key: 'is_active', header: 'Status', render: (r) => <Badge status={r.is_active ? 'active' : 'inactive'} /> },
        { key: 'a', header: '', render: (r) => <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEdit({ ...r, is_paid: !!r.is_paid, is_active: !!r.is_active })}>Edit</Button> },
      ]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit leave type' : 'Add leave type'} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { if (await f.submit(() => (edit.id ? put(`/leave/types/${edit.id}`, v) : post('/leave/types', v)), 'Leave policy saved')) { setEdit(null); reload(); } }}>Save</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Code" required value={v.code ?? ''} onChange={f.set('code')} error={f.errors.code} />
          <Input label="Name" required value={v.name ?? ''} onChange={f.set('name')} error={f.errors.name} />
          <Input label="Annual quota (days)" type="number" value={v.annual_quota ?? 0} onChange={f.set('annual_quota')} />
          <Select label="Accrual" value={v.accrual_type ?? 'annual'} onChange={f.set('accrual_type')} options={[{ value: 'annual', label: 'Full quota at start of year' }, { value: 'monthly', label: 'Monthly (quota / 12)' }, { value: 'none', label: 'No accrual (manual)' }]} />
          <Input label="Max carry forward (0 = unlimited)" type="number" value={v.max_carry_forward ?? 0} onChange={f.set('max_carry_forward')} />
          <div className="space-y-2 sm:col-span-2">
            <Checkbox label="Paid leave" hint="Unpaid leave reduces salary (loss of pay)" checked={!!v.is_paid} onChange={(x) => f.setValues({ ...v, is_paid: x })} />
            <Checkbox label="Carry forward unused balance" checked={!!v.carry_forward} onChange={(x) => f.setValues({ ...v, carry_forward: x })} />
            <Checkbox label="Requires HR approval after manager" checked={!!v.requires_hr_approval} onChange={(x) => f.setValues({ ...v, requires_hr_approval: x })} />
            <Checkbox label="Allow negative balance" checked={!!v.allow_negative} onChange={(x) => f.setValues({ ...v, allow_negative: x })} />
            <Checkbox label="Active" checked={!!v.is_active} onChange={(x) => f.setValues({ ...v, is_active: x })} />
          </div>
          {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
        </div>
      </Modal>
    </Card>
  );
}

function Security() {
  const { data, loading, reload } = useApi<any>('/settings');
  const f = useForm<any>({});
  useEffect(() => { if (data) f.setValues({ ...data.security, fyStartMonth: data.financial.fyStartMonth }); /* eslint-disable-next-line */ }, [data]);
  if (loading || f.values.sessionTimeoutMinutes === undefined) return <Spinner />;
  const save = () => f.submit(async () => {
    const { fyStartMonth, ...sec } = f.values;
    await put('/settings/security', sec); await put('/settings/financial', { fyStartMonth });
  }, 'Settings saved').then((ok) => ok && reload());
  return (
    <Card title="Security & general" actions={<Button icon={Save} loading={f.busy} onClick={save}>Save</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Session timeout (minutes of inactivity)" type="number" value={f.values.sessionTimeoutMinutes} onChange={f.set('sessionTimeoutMinutes')} />
        <Input label="Failed sign-in attempts before lock" type="number" value={f.values.maxLoginAttempts} onChange={f.set('maxLoginAttempts')} />
        <Input label="Account lock duration (minutes)" type="number" value={f.values.lockMinutes} onChange={f.set('lockMinutes')} />
        <Input label="Minimum password length" type="number" value={f.values.minPasswordLength} onChange={f.set('minPasswordLength')} />
        <Select label="Financial year starts in" value={f.values.fyStartMonth} onChange={f.set('fyStartMonth')} options={['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, i) => ({ value: i + 1, label: m }))} hint="India: April" />
      </div>
      {f.formError && <div className="mt-3"><Alert tone="danger">{f.formError}</Alert></div>}
      <div className="mt-4"><Alert tone="info">Passwords are hashed with bcrypt, sessions use secure HTTP-only cookies, and PAN/Aadhaar/bank numbers are encrypted with AES-256. Enable HTTPS and set COOKIE_SECURE=true in production.</Alert></div>
    </Card>
  );
}

function Subscription() {
  const { data, loading } = useApi<any>('/settings/subscription');
  if (loading || !data) return <Spinner />;
  const pct = (used: number, lim: number | null) => (lim ? Math.min(100, Math.round((used / lim) * 100)) : 0);
  const groups = [...new Set<string>(data.catalog.map((f: any) => f.group))];
  return (
    <div className="space-y-4">
      <Card title="Your PayOre plan" actions={<Badge tone={data.sponsored ? 'red' : 'green'}>{data.sponsored ? 'Owner sponsored' : titleCase(data.status)}</Badge>}>
        <div className="grid gap-4 sm:grid-cols-3">
          <div><p className="text-xs text-muted">Plan</p><p className="text-2xl font-semibold">{data.planName}</p>{data.expiryDate && <p className="text-xs text-muted">{data.sponsored ? 'Free access until' : 'Valid until'} {data.expiryDate.split('-').reverse().join('-')}</p>}</div>
          {[['Active employees', data.usage.employees, data.employeeLimit], ['Admin / HR / manager accounts', data.usage.adminUsers, data.userLimit]].map(([l, u, lim]) => (
            <div key={l as string}><p className="text-xs text-muted">{l}</p><p className="text-lg font-semibold tabular-nums">{u as number}{lim ? ` / ${lim}` : ' (unlimited)'}</p>
              {lim ? <div className="mt-1 h-2 rounded-full bg-cream-200"><div className={cx('h-2 rounded-full', pct(u as number, lim as number) >= 90 ? 'bg-tomato-500' : 'bg-sage-400')} style={{ width: `${pct(u as number, lim as number)}%` }} /></div> : null}</div>
          ))}
        </div>
        {data.fallback && <div className="mt-4"><Alert tone="warning">Your subscription is {data.status}. You are on Free-plan limits until it is renewed. All your existing data is safe.</Alert></div>}
        <p className="mt-4 text-sm text-muted">To upgrade, renew or change your plan, contact PayOre. Plan changes are applied by PayOre and take effect immediately.</p>
      </Card>
      <Card title="Included features">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => (
            <div key={g}><p className="label">{g}</p><ul className="space-y-1 text-sm">{data.catalog.filter((f: any) => f.group === g).map((f: any) => (
              <li key={f.key} className={cx('flex items-center gap-2', !data.features.includes(f.key) && 'text-muted line-through')}><span className={cx('size-1.5 rounded-full', data.features.includes(f.key) ? 'bg-sage-500' : 'bg-cream-300')} />{f.label}</li>
            ))}</ul></div>
          ))}
        </div>
      </Card>
    </div>
  );
}
