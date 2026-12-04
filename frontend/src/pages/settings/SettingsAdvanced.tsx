import { useEffect, useState } from 'react';
import { KeyRound, Pencil, Plus, Save, ShieldCheck, Unlock, X } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { post, put, qs } from '../../lib/api';
import { fdatetime, titleCase } from '../../lib/format';
import { EmployeeSelect, useAction, useForm } from '../../components/common';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, EmptyState, Input, Modal, Pagination, Select, Spinner, Tabs } from '../../components/ui';

// ---------- Payroll & statutory ----------
export function PayrollStatutory() {
  const { data, loading, reload } = useApi<any>('/settings');
  const [p, setP] = useState<any>(null);
  const [s, setS] = useState<any>(null);
  const { run, busy } = useAction();
  useEffect(() => { if (data) { setP(structuredClone(data.payroll)); setS(structuredClone(data.statutory)); } }, [data]);
  if (loading || !p || !s) return <Spinner />;
  const num = (v: string) => (v === '' ? 0 : Number(v));
  const setSt = (grp: string, k: string, v: any) => setS({ ...s, [grp]: { ...s[grp], [k]: v } });
  return (
    <div className="space-y-4">
      <Alert tone="warning" title="Verify statutory values">Defaults are common Indian values provided as a starting point. Review every rate, ceiling and slab against current official notifications (EPFO, ESIC, your state's PT rules) before processing real payroll.</Alert>
      <Card title="Payroll calculation" actions={<Button icon={Save} loading={busy === 'p'} onClick={() => run('p', () => put('/settings/payroll', { ...p, payrollDay: num(p.payrollDay) }), 'Payroll settings saved').then(reload)}>Save</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Per-day salary basis (loss of pay & partial months)" value={p.prorationBasis} onChange={(e) => setP({ ...p, prorationBasis: e.target.value })} options={[{ value: 'calendar', label: 'Calendar days in month' }, { value: 'working', label: 'Working days in month' }, { value: 'fixed30', label: 'Fixed 30 days' }]} />
          <Select label="Attendance impact" value={p.attendanceMode} onChange={(e) => setP({ ...p, attendanceMode: e.target.value })} options={[{ value: 'lop_only', label: 'Only marked absences & unpaid leave cause LOP' }, { value: 'strict', label: 'Unmarked working days also count as absent' }]} />
          <Select label="Approved reimbursements" value={p.reimbursementMode} onChange={(e) => setP({ ...p, reimbursementMode: e.target.value })} options={[{ value: 'payroll', label: 'Pay with next payroll' }, { value: 'separate', label: 'Pay separately (record payout)' }]} />
          <Input label="Payroll processing day of month" type="number" min="1" max="31" value={p.payrollDay} onChange={(e) => setP({ ...p, payrollDay: e.target.value })} />
          <div className="sm:col-span-2"><Checkbox label="Round each salary component to the nearest rupee" checked={p.roundToRupee} onChange={(v) => setP({ ...p, roundToRupee: v })} /></div>
        </div>
      </Card>
      <Card title="Statutory deductions" actions={<Button icon={Save} loading={busy === 's'} onClick={() => run('s', () => put('/settings/statutory', s), 'Statutory settings saved').then(reload)}>Save</Button>}>
        <Tabs tabs={[{ key: 'pf', label: 'Provident Fund' }, { key: 'esi', label: 'ESI' }, { key: 'pt', label: 'Professional Tax' }, { key: 'tds', label: 'TDS' }]} value={s.__tab ?? 'pf'} onChange={(t) => setS({ ...s, __tab: t })} />
        {(s.__tab ?? 'pf') === 'pf' && <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-3"><Checkbox label="Deduct Provident Fund" checked={s.pf.enabled} onChange={(v) => setSt('pf', 'enabled', v)} /></div>
          <Input label="Employee rate (%)" type="number" value={s.pf.employeeRate} onChange={(e) => setSt('pf', 'employeeRate', num(e.target.value))} />
          <Input label="Employer rate (%)" type="number" value={s.pf.employerRate} onChange={(e) => setSt('pf', 'employerRate', num(e.target.value))} />
          <Input label="EPS share of employer (%)" type="number" value={s.pf.epsRate} onChange={(e) => setSt('pf', 'epsRate', num(e.target.value))} />
          <Input label="PF wage ceiling (₹)" type="number" value={s.pf.wageCeiling} onChange={(e) => setSt('pf', 'wageCeiling', num(e.target.value))} />
          <Input label="Payment due day (next month)" type="number" value={s.pf.dueDay} onChange={(e) => setSt('pf', 'dueDay', num(e.target.value))} />
          <div className="space-y-2 sm:col-span-3"><Checkbox label="Restrict PF wage to the ceiling" checked={s.pf.restrictToCeiling} onChange={(v) => setSt('pf', 'restrictToCeiling', v)} />
            <Checkbox label="Employer PF is part of CTC" checked={s.pf.employerInCtc} onChange={(v) => setSt('pf', 'employerInCtc', v)} /></div>
        </div>}
        {s.__tab === 'esi' && <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-3"><Checkbox label="Deduct ESI" checked={s.esi.enabled} onChange={(v) => setSt('esi', 'enabled', v)} /></div>
          <Input label="Employee rate (%)" type="number" step="0.01" value={s.esi.employeeRate} onChange={(e) => setSt('esi', 'employeeRate', num(e.target.value))} />
          <Input label="Employer rate (%)" type="number" step="0.01" value={s.esi.employerRate} onChange={(e) => setSt('esi', 'employerRate', num(e.target.value))} />
          <Input label="Gross wage limit (₹/month)" type="number" value={s.esi.wageLimit} onChange={(e) => setSt('esi', 'wageLimit', num(e.target.value))} />
          <Input label="Payment due day" type="number" value={s.esi.dueDay} onChange={(e) => setSt('esi', 'dueDay', num(e.target.value))} />
        </div>}
        {s.__tab === 'pt' && <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3"><div className="pt-6"><Checkbox label="Deduct Professional Tax" checked={s.pt.enabled} onChange={(v) => setSt('pt', 'enabled', v)} /></div>
            <Input label="State" value={s.pt.state} onChange={(e) => setSt('pt', 'state', e.target.value)} /><Input label="Payment due day" type="number" value={s.pt.dueDay} onChange={(e) => setSt('pt', 'dueDay', num(e.target.value))} /></div>
          <p className="label">Monthly slabs on gross salary</p>
          {s.pt.slabs.map((sl: any, i: number) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <Input label="From (₹)" type="number" className="w-32" value={sl.min} onChange={(e) => setSt('pt', 'slabs', s.pt.slabs.map((x: any, j: number) => (j === i ? { ...x, min: num(e.target.value) } : x)))} />
              <Input label="To (₹, blank = no limit)" type="number" className="w-40" value={sl.max ?? ''} onChange={(e) => setSt('pt', 'slabs', s.pt.slabs.map((x: any, j: number) => (j === i ? { ...x, max: e.target.value === '' ? null : num(e.target.value) } : x)))} />
              <Input label="Tax (₹)" type="number" className="w-28" value={sl.amount} onChange={(e) => setSt('pt', 'slabs', s.pt.slabs.map((x: any, j: number) => (j === i ? { ...x, amount: num(e.target.value) } : x)))} />
              <Input label="February (₹, optional)" type="number" className="w-40" value={sl.februaryAmount ?? ''} onChange={(e) => setSt('pt', 'slabs', s.pt.slabs.map((x: any, j: number) => (j === i ? { ...x, februaryAmount: e.target.value === '' ? null : num(e.target.value) } : x)))} />
              <Button size="sm" variant="ghost" icon={X} onClick={() => setSt('pt', 'slabs', s.pt.slabs.filter((_: any, j: number) => j !== i))} aria-label="Remove slab" disabled={s.pt.slabs.length <= 1} />
            </div>
          ))}
          <Button size="sm" variant="secondary" icon={Plus} onClick={() => setSt('pt', 'slabs', [...s.pt.slabs, { min: 0, max: null, amount: 0 }])}>Add slab</Button>
        </div>}
        {s.__tab === 'tds' && <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-3"><Checkbox label="Calculate and deduct TDS on salary (estimate)" checked={s.tds.enabled} onChange={(v) => setSt('tds', 'enabled', v)} /></div>
          <Input label="TDS deposit due day (next month)" type="number" value={s.tds.dueDay} onChange={(e) => setSt('tds', 'dueDay', num(e.target.value))} />
        </div>}
      </Card>
    </div>
  );
}

// ---------- Income tax rules ----------
function SlabEditor({ label, slabs, onChange }: { label: string; slabs: any[]; onChange: (s: any[]) => void }) {
  return (
    <div>
      <p className="label">{label}</p>
      <div className="space-y-2">
        {slabs.map((sl, i) => (
          <div key={i} className="flex items-end gap-2">
            <Input label={i === 0 ? 'Income up to (₹, blank = above)' : undefined} type="number" className="w-48" value={sl.upto ?? ''} onChange={(e) => onChange(slabs.map((x, j) => (j === i ? { ...x, upto: e.target.value === '' ? null : Number(e.target.value) } : x)))} aria-label="Up to" />
            <Input label={i === 0 ? 'Rate (%)' : undefined} type="number" className="w-24" value={sl.rate} onChange={(e) => onChange(slabs.map((x, j) => (j === i ? { ...x, rate: Number(e.target.value) } : x)))} aria-label="Rate" />
            <Button size="sm" variant="ghost" icon={X} onClick={() => onChange(slabs.filter((_, j) => j !== i))} disabled={slabs.length <= 1} aria-label="Remove" />
          </div>
        ))}
        <Button size="sm" variant="secondary" icon={Plus} onClick={() => onChange([...slabs.slice(0, -1), { upto: 0, rate: 0 }, slabs[slabs.length - 1]])}>Add slab</Button>
      </div>
    </div>
  );
}

export function TaxRules() {
  const { data, loading, reload } = useApi<any>('/settings');
  const [t, setT] = useState<any>(null);
  const { run, busy } = useAction();
  useEffect(() => { if (data) setT(structuredClone(data.tax)); }, [data]);
  if (loading || !t) return <Spinner />;
  const n = (k: string) => (e: any) => setT({ ...t, [k]: Number(e.target.value) });
  return (
    <Card title="Income tax rules (used for TDS estimates)" subtitle={t.label} actions={<>
      <Button variant="ghost" onClick={() => setT(structuredClone(data.defaults.tax))}>Reset to defaults</Button>
      <Button icon={Save} loading={busy === 't'} onClick={() => run('t', () => put('/settings/tax', t), 'Tax rules saved').then(reload)}>Save</Button></>}>
      <div className="space-y-5">
        <Alert tone="warning">Update these values whenever the Union Budget changes slabs, rebates or deductions. Surcharge is applied without marginal relief.</Alert>
        <Input label="Label / description of this rule set" value={t.label} onChange={(e) => setT({ ...t, label: e.target.value })} />
        <div className="grid gap-6 md:grid-cols-2">
          <SlabEditor label="New regime slabs" slabs={t.newSlabs} onChange={(s) => setT({ ...t, newSlabs: s })} />
          <SlabEditor label="Old regime slabs" slabs={t.oldSlabs} onChange={(s) => setT({ ...t, oldSlabs: s })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input label="Standard deduction — new (₹)" type="number" value={t.standardDeductionNew} onChange={n('standardDeductionNew')} />
          <Input label="Standard deduction — old (₹)" type="number" value={t.standardDeductionOld} onChange={n('standardDeductionOld')} />
          <Input label="Health & education cess (%)" type="number" value={t.cessRate} onChange={n('cessRate')} />
          <Input label="Surcharge cap — new regime (%)" type="number" value={t.newRegimeSurchargeCap} onChange={n('newRegimeSurchargeCap')} />
          <Input label="87A rebate income limit — new (₹)" type="number" value={t.rebateNew.incomeLimit} onChange={(e) => setT({ ...t, rebateNew: { ...t.rebateNew, incomeLimit: Number(e.target.value) } })} />
          <Input label="87A max rebate — new (₹)" type="number" value={t.rebateNew.maxRebate} onChange={(e) => setT({ ...t, rebateNew: { ...t.rebateNew, maxRebate: Number(e.target.value) } })} />
          <Input label="87A rebate income limit — old (₹)" type="number" value={t.rebateOld.incomeLimit} onChange={(e) => setT({ ...t, rebateOld: { ...t.rebateOld, incomeLimit: Number(e.target.value) } })} />
          <Input label="87A max rebate — old (₹)" type="number" value={t.rebateOld.maxRebate} onChange={(e) => setT({ ...t, rebateOld: { ...t.rebateOld, maxRebate: Number(e.target.value) } })} />
          <Input label="80C limit (₹)" type="number" value={t.limit80C} onChange={n('limit80C')} />
          <Input label="80D limit (₹)" type="number" value={t.limit80D} onChange={n('limit80D')} />
          <Input label="80CCD(1B) limit (₹)" type="number" value={t.limit80CCD1B} onChange={n('limit80CCD1B')} />
          <Input label="Home loan interest limit (₹)" type="number" value={t.limitHomeLoan} onChange={n('limitHomeLoan')} />
        </div>
        <div><p className="label">Surcharge (on tax) when taxable income exceeds</p>
          <div className="flex flex-wrap gap-3">{t.surcharge.map((s: any, i: number) => <div key={i} className="flex items-end gap-2">
            <Input type="number" className="w-36" value={s.above} onChange={(e) => setT({ ...t, surcharge: t.surcharge.map((x: any, j: number) => (j === i ? { ...x, above: Number(e.target.value) } : x)) })} aria-label="Above" />
            <Input type="number" className="w-20" value={s.rate} onChange={(e) => setT({ ...t, surcharge: t.surcharge.map((x: any, j: number) => (j === i ? { ...x, rate: Number(e.target.value) } : x)) })} aria-label="Rate %" /><span className="pb-2 text-sm text-muted">%</span></div>)}</div></div>
      </div>
    </Card>
  );
}

// ---------- Users & roles ----------
const ROLE_OPTIONS = [['super_admin', 'Super Admin'], ['hr_admin', 'HR Admin'], ['finance_admin', 'Finance Admin'], ['manager', 'Manager'], ['employee', 'Employee']];

export function UsersRoles() {
  const [tab, setTab] = useState('users');
  return (<div><Tabs tabs={[{ key: 'users', label: 'Users' }, { key: 'roles', label: 'Role permissions' }]} value={tab} onChange={setTab} />{tab === 'users' ? <Users /> : <Roles />}</div>);
}

function Users() {
  const { user: me } = useAuth();
  const { data, loading, reload } = useApi<any[]>('/users');
  const [edit, setEdit] = useState<any>(null);
  const [temp, setTemp] = useState<any>(null);
  const [reset, setReset] = useState<any>(null);
  const { run } = useAction();
  const f = useForm<any>({});
  useEffect(() => { if (edit) f.setValues({ email: edit.email ?? '', full_name: edit.full_name ?? '', employee_id: edit.employee_id ? String(edit.employee_id) : '', roles: edit.roles ?? ['employee'], is_active: edit.is_active ?? true }); /* eslint-disable-next-line */ }, [edit]);
  const save = async () => {
    const body = { full_name: f.values.full_name, employee_id: f.values.employee_id ? Number(f.values.employee_id) : null, roles: f.values.roles, is_active: !!f.values.is_active };
    const r = await f.submit(() => (edit.id ? put(`/users/${edit.id}`, body) : post('/users', { ...body, email: f.values.email })), 'User saved');
    if (r) { setEdit(null); reload(); if (r.tempPassword) setTemp({ email: f.values.email, password: r.tempPassword }); }
  };
  return (
    <Card padded={false} title="Users" subtitle="Each user can be linked to an employee profile for self-service" actions={<Button size="sm" icon={Plus} onClick={() => setEdit({})}>Add user</Button>}>
      <DataTable loading={loading} rows={data ?? []} columns={[
        { key: 'full_name', header: 'User', sortable: true, render: (r) => <div><p className="font-medium">{r.full_name}{r.id === me?.id && <span className="text-xs text-muted"> (you)</span>}</p><p className="text-xs text-muted">{r.email}</p></div> },
        { key: 'roles', header: 'Roles', render: (r) => <div className="flex flex-wrap gap-1">{r.roles.map((x: string) => <Badge key={x} tone={x === 'super_admin' ? 'dark' : 'green'}>{titleCase(x)}</Badge>)}</div> },
        { key: 'employee_code', header: 'Employee', render: (r) => r.employee_code ?? '—' }, { key: 'last_login_at', header: 'Last sign-in', render: (r) => fdatetime(r.last_login_at) },
        { key: 'is_active', header: 'Status', render: (r) => <div className="flex gap-1"><Badge status={r.is_active ? 'active' : 'inactive'} />{r.locked_until && <Badge status="warning">Locked</Badge>}{r.must_change_password ? <Badge tone="gray">Temp password</Badge> : null}</div> },
        { key: 'a', header: '', render: (r) => <div className="flex gap-1"><Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEdit({ ...r, is_active: !!r.is_active })} aria-label="Edit" />
          <Button size="sm" variant="ghost" icon={KeyRound} onClick={() => setReset(r)} aria-label="Reset password" />
          {r.locked_until && <Button size="sm" variant="ghost" icon={Unlock} onClick={() => run('u', () => post(`/users/${r.id}/unlock`), 'Account unlocked').then(reload)} aria-label="Unlock" />}</div> },
      ]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit user' : 'Add user'} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button loading={f.busy} onClick={save}>Save</Button></>}>
        <div className="space-y-3">
          <Input label="Email" type="email" required disabled={!!edit?.id} value={f.values.email ?? ''} onChange={f.set('email')} error={f.errors.email} />
          <Input label="Full name" required value={f.values.full_name ?? ''} onChange={f.set('full_name')} error={f.errors.full_name} />
          <EmployeeSelect label="Linked employee (for self-service)" placeholder="Not linked" includeExited value={f.values.employee_id ?? ''} onChange={(v) => f.setValues({ ...f.values, employee_id: v })} />
          <div><p className="label">Roles</p><div className="grid gap-2 sm:grid-cols-2">{ROLE_OPTIONS.map(([k, l]) => <Checkbox key={k} label={l} checked={(f.values.roles ?? []).includes(k)} onChange={(v) => f.setValues({ ...f.values, roles: v ? [...f.values.roles, k] : f.values.roles.filter((x: string) => x !== k) })} />)}</div></div>
          {edit?.id && <Checkbox label="Active (can sign in)" checked={!!f.values.is_active} onChange={(v) => f.setValues({ ...f.values, is_active: v })} />}
          {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        </div>
      </Modal>
      <ConfirmDialog open={!!reset} onClose={() => setReset(null)} title="Reset password" confirmLabel="Generate temporary password" message={`Generate a new temporary password for ${reset?.email}? Their current sessions will be signed out.`}
        onConfirm={async () => { const r = await post(`/users/${reset.id}/reset-password`); setTemp({ email: reset.email, password: r.tempPassword }); reload(); }} />
      <Modal open={!!temp} onClose={() => setTemp(null)} title="Temporary password" footer={<Button onClick={() => setTemp(null)}>Done</Button>}>
        <div className="space-y-3 text-sm"><p>Temporary password for <b>{temp?.email}</b> (shown only once):</p><code className="block rounded-lg bg-cream px-3 py-2 font-mono text-lg">{temp?.password}</code><p className="text-muted">Share it privately. The user must change it at first sign-in.</p></div>
      </Modal>
    </Card>
  );
}

function Roles() {
  const { data, loading, reload } = useApi<any>('/users/roles');
  const [sel, setSel] = useState<Record<number, Set<number>>>({});
  const { run, busy } = useAction();
  useEffect(() => { if (data) setSel(Object.fromEntries(data.roles.map((r: any) => [r.id, new Set(r.permissions)]))); }, [data]);
  if (loading || !data) return <Spinner />;
  const modules = [...new Set(data.permissions.map((p: any) => p.module))] as string[];
  return (
    <Card padded={false} title="Role permissions" subtitle="Permissions are enforced on the server. Super Admin always has every permission.">
      <div className="scrollbar-thin overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="sticky top-0 border-b border-line bg-cream/90"><tr><th className="th">Permission</th>{data.roles.map((r: any) => <th key={r.id} className="th text-center">{r.name}</th>)}</tr></thead>
          <tbody>
            {modules.map((m) => [
              <tr key={m} className="bg-cream/50"><td colSpan={data.roles.length + 1} className="px-3 py-1.5 text-xs font-semibold uppercase text-muted">{titleCase(m)}</td></tr>,
              ...data.permissions.filter((p: any) => p.module === m).map((p: any) => (
                <tr key={p.id} className="border-b border-line"><td className="px-3 py-2"><p>{p.description}</p><p className="font-mono text-[11px] text-muted">{p.code}</p></td>
                  {data.roles.map((r: any) => <td key={r.id} className="text-center"><input type="checkbox" aria-label={`${r.name}: ${p.code}`} className="size-4 accent-tomato-500" disabled={r.code === 'super_admin'}
                    checked={r.code === 'super_admin' || !!sel[r.id]?.has(p.id)} onChange={(e) => { const s = new Set(sel[r.id]); e.target.checked ? s.add(p.id) : s.delete(p.id); setSel({ ...sel, [r.id]: s }); }} /></td>)}
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-line p-3">
        {data.roles.filter((r: any) => r.code !== 'super_admin').map((r: any) => <Button key={r.id} size="sm" variant="secondary" icon={ShieldCheck} loading={busy === String(r.id)} onClick={() => run(String(r.id), () => put(`/users/roles/${r.id}/permissions`, { permission_ids: [...(sel[r.id] ?? [])] }), `${r.name} permissions saved`).then(reload)}>Save {r.name}</Button>)}
      </div>
    </Card>
  );
}

// ---------- Audit logs ----------
export function AuditLogs() {
  const [filters, setFilters] = useState({ module: '', user: '', from: '', to: '', page: 1 });
  const { data, loading } = useApi<any>(`/audit${qs(filters)}`);
  const [view, setView] = useState<any>(null);
  const set = (k: string) => (e: any) => setFilters({ ...filters, [k]: e.target.value, page: 1 });
  const pretty = (s: string | null) => { if (!s) return '—'; try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } };
  return (
    <Card padded={false} title="Audit logs" subtitle="Append-only record of important actions (cannot be edited or deleted)">
      <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-4">
        <Select value={filters.module} onChange={set('module')} placeholder="All modules" options={(data?.modules ?? []).map((m: string) => ({ value: m, label: titleCase(m) }))} />
        <Input placeholder="User email" value={filters.user} onChange={set('user')} aria-label="User" />
        <Input type="date" value={filters.from} onChange={set('from')} aria-label="From" />
        <Input type="date" value={filters.to} onChange={set('to')} aria-label="To" />
      </div>
      {loading && !data ? <Spinner /> : !data?.data.length ? <EmptyState title="No audit entries" /> : (
        <>
          <DataTable rows={data.data} pageSize={100} onRowClick={setView} columns={[
            { key: 'created_at', header: 'Time', render: (r) => fdatetime(r.created_at) }, { key: 'user_email', header: 'User', render: (r) => r.user_email ?? 'system' },
            { key: 'action', header: 'Action', render: (r) => titleCase(r.action) }, { key: 'module', header: 'Module', render: (r) => titleCase(r.module) },
            { key: 'record_id', header: 'Record' }, { key: 'ip_address', header: 'IP' },
          ]} />
          <Pagination page={data.page} pages={Math.max(1, Math.ceil(data.total / data.pageSize))} total={data.total} onChange={(p) => setFilters({ ...filters, page: p })} />
        </>
      )}
      <Modal open={!!view} onClose={() => setView(null)} size="lg" title={`${titleCase(view?.action)} · ${titleCase(view?.module)}`}>
        {view && <div className="space-y-3 text-sm"><p className="text-muted">{fdatetime(view.created_at)} · {view.user_email ?? 'system'} · IP {view.ip_address ?? '—'}</p>
          <p className="truncate text-xs text-muted">{view.user_agent}</p>
          <div className="grid gap-3 md:grid-cols-2"><div><p className="label">Previous value</p><pre className="max-h-80 overflow-auto rounded-lg bg-cream p-3 text-xs">{pretty(view.old_value)}</pre></div>
            <div><p className="label">New value</p><pre className="max-h-80 overflow-auto rounded-lg bg-cream p-3 text-xs">{pretty(view.new_value)}</pre></div></div></div>}
      </Modal>
    </Card>
  );
}
