import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, Calculator, Pencil, Play, Plus, Trash2, Wallet, X } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { post, put, qs } from '../../lib/api';
import { addMonths, currentMonth, fdate, inr, monthLabel, titleCase } from '../../lib/format';
import { EmployeeSelect, useAction, useForm } from '../../components/common';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, EmptyState, Input, Modal, PageHeader, SearchInput, Select, Spinner, Tabs } from '../../components/ui';

const CALC = [{ value: 'fixed', label: 'Fixed amount (₹/month)' }, { value: 'percent_of_ctc', label: '% of CTC' }, { value: 'percent_of_basic', label: '% of Basic' }, { value: 'balancing', label: 'Balancing (rest of CTC)' }];

export default function PayrollHome() {
  const { can } = useAuth();
  const { tab: t } = useParams();
  const nav = useNavigate();
  const tabs = [
    ...(can('payroll.view') ? [{ key: 'runs', label: 'Payroll runs' }] : []),
    ...(can('salary.view') ? [{ key: 'salaries', label: 'Employee salaries' }] : []),
    ...(can('salary.view', 'salary.manage') ? [{ key: 'structures', label: 'Salary structures' }, { key: 'components', label: 'Components' }] : []),
    ...(can('payroll.view', 'payroll.process') ? [{ key: 'adjustments', label: 'Bonuses & one-time' }] : []),
    ...(can('salary.view', 'salary.manage') ? [{ key: 'advances', label: 'Salary advances' }] : []),
  ];
  const tab = t ?? tabs[0]?.key;
  return (
    <div>
      <PageHeader title="Payroll" subtitle="Monthly payroll processing, salary structures and one-time payments" />
      <Tabs tabs={tabs} value={tab} onChange={(k) => nav(`/payroll/${k}`, { replace: true })} />
      {tab === 'runs' && <Runs />}
      {tab === 'salaries' && <Salaries />}
      {tab === 'structures' && <Structures />}
      {tab === 'components' && <Components />}
      {tab === 'adjustments' && <Adjustments />}
      {tab === 'advances' && <Advances />}
    </div>
  );
}

function Runs() {
  const { can } = useAuth();
  const nav = useNavigate();
  const { data, loading } = useApi<any[]>('/payroll/runs');
  const [open, setOpen] = useState(false);
  const f = useForm({ period_month: addMonths(currentMonth(), -1), notes: '' });
  return (
    <Card padded={false} title="Payroll runs" subtitle="One payroll per month. Finalized payroll is locked; corrections go through reversal." actions={can('payroll.process') && <Button icon={Play} onClick={() => setOpen(true)}>Run payroll</Button>}>
      <DataTable loading={loading} rows={data ?? []} onRowClick={(r) => nav(`/payroll/runs/${r.id}`)} empty={<EmptyState icon={Wallet} title="No payroll runs yet" text="Make sure employees have salaries assigned, then run payroll for a month." action={can('payroll.process') && <Button icon={Play} onClick={() => setOpen(true)}>Run payroll</Button>} />} columns={[
        { key: 'period_month', header: 'Month', sortable: true, render: (r) => <b>{monthLabel(r.period_month)}</b> }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> },
        { key: 'employee_count', header: 'Employees', align: 'right' }, { key: 'total_gross', header: 'Gross', align: 'right', render: (r) => inr(r.total_gross) },
        { key: 'total_deductions', header: 'Deductions', align: 'right', render: (r) => inr(r.total_deductions) }, { key: 'total_net', header: 'Net pay', align: 'right', render: (r) => <b>{inr(r.total_net)}</b> },
        { key: 'paid', header: 'Paid', render: (r) => r.status === 'finalized' ? `${r.paid_count}/${r.employee_count}` : '—' }, { key: 'created_by_name', header: 'Created by' },
      ]} />
      <Modal open={open} onClose={() => setOpen(false)} title="Run payroll" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button icon={Calculator} loading={f.busy} onClick={async () => { const r = await f.submit(() => post('/payroll/runs', f.values), 'Payroll calculated'); if (r) nav(`/payroll/runs/${r.id}`); }}>Calculate payroll</Button></>}>
        <div className="space-y-3">
          <Input label="Payroll month" type="month" max={currentMonth()} required value={f.values.period_month} onChange={f.set('period_month')} error={f.errors.period_month} />
          <Input label="Notes (optional)" value={f.values.notes} onChange={f.set('notes')} />
          <Alert tone="info">PayOre fetches active employees and their salary structures, applies attendance and unpaid leave (loss of pay), one-time items, reimbursements, advance recoveries and statutory deductions, then shows a preview for review.</Alert>
          {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        </div>
      </Modal>
    </Card>
  );
}

function Breakup({ data }: { data: any }) {
  if (!data) return null;
  return (
    <div className="rounded-xl bg-cream p-4 text-sm">
      <div className="grid gap-4 sm:grid-cols-2">
        <div><p className="mb-1 text-xs font-semibold uppercase text-muted">Earnings / month</p>
          {data.earnings.map((e: any) => <div key={e.code} className="flex justify-between py-0.5"><span>{e.name}</span><span className="tabular-nums">{inr(e.monthly)}</span></div>)}
          <div className="mt-1 flex justify-between border-t border-cream-300 pt-1 font-semibold"><span>Gross</span><span>{inr(data.gross)}</span></div></div>
        <div><p className="mb-1 text-xs font-semibold uppercase text-muted">Deductions / month</p>
          {data.deductions.length ? data.deductions.map((e: any) => <div key={e.code} className="flex justify-between py-0.5"><span>{e.name}</span><span className="tabular-nums">{inr(e.monthly)}</span></div>) : <p className="text-muted">None</p>}
          <div className="mt-1 flex justify-between border-t border-cream-300 pt-1 font-semibold"><span>Estimated net</span><span className="text-tomato-600">{inr(data.estimatedNet)}</span></div>
          <p className="mt-1 text-xs text-muted">Employer PF {inr(data.employerPf)}{Number(data.employerEsi) ? ` · Employer ESI ${inr(data.employerEsi)}` : ''}</p></div>
      </div>
      {data.warnings?.map((w: string) => <p key={w} className="mt-2 text-xs text-tomato-600">{w}</p>)}
      <p className="mt-2 text-[11px] text-muted">{data.note}</p>
    </div>
  );
}

function Salaries() {
  const { can } = useAuth();
  const [status, setStatus] = useState('current');
  const { data, loading, reload } = useApi<any[]>(`/salary/assignments?status=${status}`);
  const structures = useApi<any[]>('/salary/structures');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<any>(null);
  const f = useForm({ employee_id: '', structure_id: '', annual_ctc: '', effective_from: '', revision_reason: '' });
  const [preview, setPreview] = useState<any>(null);
  useEffect(() => {
    if (!open) return;
    f.setValues({ employee_id: open.employee_id ? String(open.employee_id) : '', structure_id: String(open.structure_id ?? structures.data?.[0]?.id ?? ''), annual_ctc: '', effective_from: '', revision_reason: '' });
    setPreview(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    const v = f.values;
    if (!open || !v.structure_id || !(Number(v.annual_ctc) > 0)) { setPreview(null); return; }
    const t = setTimeout(() => post('/salary/preview', { annual_ctc: v.annual_ctc, structure_id: Number(v.structure_id) }).then(setPreview).catch(() => setPreview(null)), 350);
    return () => clearTimeout(t);
  }, [f.values.annual_ctc, f.values.structure_id, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = (data ?? []).filter((r) => !q || `${r.name} ${r.employee_code}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Card padded={false} title="Employee salaries" subtitle="Initial assignment applies immediately. Revisions need approval; back-dated revisions create arrears automatically."
      actions={<><SearchInput value={q} onChange={setQ} placeholder="Search employee" /><Select value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: 'current', label: 'Current salaries' }, { value: 'pending', label: 'Pending revisions' }]} />
        {can('salary.manage') && <Button icon={Plus} onClick={() => setOpen({})}>Assign / revise</Button>}</>}>
      <DataTable loading={loading} rows={rows} pageSize={20} empty={<EmptyState title={status === 'pending' ? 'No pending revisions' : 'No salaries assigned yet'} />} columns={[
        { key: 'name', header: 'Employee', sortable: true, render: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted">{r.employee_code} · {r.department_name ?? '—'}</p></div> },
        { key: 'structure_name', header: 'Structure' }, { key: 'annual_ctc', header: 'Annual CTC', align: 'right', sortable: true, render: (r) => inr(r.annual_ctc, { decimals: false }) },
        { key: 'monthly', header: 'Monthly CTC', align: 'right', render: (r) => inr(Number(r.annual_ctc) / 12) }, { key: 'effective_from', header: 'Effective', render: (r) => fdate(r.effective_from) },
        { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> },
        ...(can('salary.manage') && status === 'current' ? [{ key: 'a', header: '', render: (r: any) => <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setOpen(r)}>Revise</Button> }] : []),
      ]} />
      <Modal open={!!open} onClose={() => setOpen(null)} size="lg" title={open?.employee_id ? `Revise salary · ${open.name}` : 'Assign or revise salary'} footer={<><Button variant="secondary" onClick={() => setOpen(null)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { const r = await f.submit(() => post('/salary/assignments', { ...f.values, employee_id: Number(f.values.employee_id), structure_id: Number(f.values.structure_id) })); if (r) { setOpen(null); reload(); } }}>Save</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          {!open?.employee_id && <EmployeeSelect className="sm:col-span-2" required value={f.values.employee_id} onChange={(x) => f.setValues({ ...f.values, employee_id: x })} error={f.errors.employee_id} />}
          {open?.employee_id && <Alert tone="info">Current CTC {inr(open.annual_ctc, { decimals: false })} since {fdate(open.effective_from)}. The revision will be sent for approval.</Alert>}
          <Select label="Salary structure" required value={f.values.structure_id} onChange={f.set('structure_id')} options={(structures.data ?? []).filter((s) => s.is_active).map((s) => ({ value: s.id, label: s.name }))} />
          <Input label="Annual CTC (₹)" type="number" min="0" required value={f.values.annual_ctc} onChange={f.set('annual_ctc')} error={f.errors.annual_ctc} />
          <Input label="Effective from" type="date" required value={f.values.effective_from} onChange={f.set('effective_from')} error={f.errors.effective_from} hint="Back-dated revisions generate arrears for finalized months" />
          <Input label="Reason" value={f.values.revision_reason} onChange={f.set('revision_reason')} placeholder="Annual increment, promotion…" />
          <div className="sm:col-span-2"><Breakup data={preview} /></div>
          {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
        </div>
      </Modal>
    </Card>
  );
}

function Structures() {
  const { can } = useAuth();
  const { data, loading, reload } = useApi<any[]>('/salary/structures');
  const comps = useApi<any[]>('/salary/components');
  const [edit, setEdit] = useState<any>(null);
  return (
    <div className="space-y-4">
      <div className="flex justify-end">{can('salary.manage') && <Button icon={Plus} onClick={() => setEdit({ name: '', description: '', is_active: true, components: [] })}>New structure</Button>}</div>
      {loading ? <Spinner /> : !data?.length ? <Card><EmptyState title="No salary structures" /></Card> : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.map((s) => (
            <Card key={s.id} title={<span className="flex items-center gap-2">{s.name}{!s.is_active && <Badge tone="gray">Inactive</Badge>}</span>} subtitle={`${s.employees} employee(s) · ${s.description ?? ''}`}
              actions={can('salary.manage') && <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEdit({ ...s, is_active: !!s.is_active })}>Edit</Button>}>
              <ul className="divide-y divide-line text-sm">
                {s.components.map((c: any) => (
                  <li key={c.id} className="flex justify-between py-1.5"><span>{c.name} <span className="text-xs text-muted">({c.code})</span></span>
                    <span className="text-muted">{c.calc_type === 'fixed' ? inr(c.value) : c.calc_type === 'balancing' ? 'Balancing' : `${Number(c.value)}% of ${c.calc_type === 'percent_of_ctc' ? 'CTC' : 'Basic'}`}</span></li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
      {edit && <StructureBuilder initial={edit} components={comps.data ?? []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

function StructureBuilder({ initial, components, onClose, onSaved }: { initial: any; components: any[]; onClose: () => void; onSaved: () => void }) {
  const f = useForm({ name: initial.name, description: initial.description ?? '', is_active: initial.is_active });
  const [lines, setLines] = useState<any[]>(initial.components.map((c: any) => ({ component_id: c.component_id, calc_type: c.calc_type, value: String(Number(c.value)) })));
  const [ctc, setCtc] = useState('600000');
  const [preview, setPreview] = useState<any>(null);
  const [previewErr, setPreviewErr] = useState('');
  const byId = new Map(components.map((c) => [c.id, c]));
  const available = components.filter((c) => c.is_active && !lines.some((l) => l.component_id === c.id));
  useEffect(() => {
    if (!lines.length || !(Number(ctc) > 0)) { setPreview(null); return; }
    const t = setTimeout(() => post('/salary/preview', { annual_ctc: ctc, components: lines.map((l, i) => ({ ...l, value: Number(l.value || 0), sort_order: (i + 1) * 10 })) })
      .then((p) => { setPreview(p); setPreviewErr(''); }).catch((e) => setPreviewErr(e.message)), 400);
    return () => clearTimeout(t);
  }, [lines, ctc]);
  const move = (i: number, d: number) => { const n = [...lines]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); setLines(n); };
  const save = () => f.submit(() => {
    const body = { ...f.values, components: lines.map((l, i) => ({ component_id: l.component_id, calc_type: l.calc_type, value: Number(l.value || 0), sort_order: (i + 1) * 10 })) };
    return initial.id ? put(`/salary/structures/${initial.id}`, body) : post('/salary/structures', body);
  }, 'Structure saved').then((ok) => ok && onSaved());
  return (
    <Modal open onClose={onClose} size="xl" title={initial.id ? `Edit structure · ${initial.name}` : 'New salary structure'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={f.busy} onClick={save}>Save structure</Button></>}>
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-3 lg:col-span-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Structure name" required value={f.values.name} onChange={f.set('name')} error={f.errors.name} />
            <Input label="Description" value={f.values.description} onChange={f.set('description')} />
          </div>
          <Checkbox label="Active (available for new assignments)" checked={f.values.is_active} onChange={(v) => f.setValues({ ...f.values, is_active: v })} />
          <div className="rounded-xl border border-line">
            <div className="border-b border-line bg-cream/70 px-3 py-2 text-xs font-semibold uppercase text-muted">Components (calculated top to bottom)</div>
            {!lines.length && <p className="p-4 text-sm text-muted">Add components below. Tip: Basic as % of CTC, HRA as % of Basic, and a balancing Special Allowance.</p>}
            {lines.map((l, i) => {
              const c = byId.get(l.component_id);
              return (
                <div key={l.component_id} className="flex flex-wrap items-end gap-2 border-b border-line px-3 py-2 last:border-0">
                  <div className="min-w-32 flex-1"><p className="text-sm font-medium">{c?.name}</p><p className="text-xs text-muted">{c?.code} · {titleCase(c?.type)}</p></div>
                  <Select className="w-48" value={l.calc_type} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, calc_type: e.target.value } : x)))} options={CALC.filter((o) => c?.type === 'earning' || o.value !== 'balancing')} aria-label="Calculation" />
                  {l.calc_type !== 'balancing' && <Input className="w-28" type="number" min="0" value={l.value} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} aria-label="Value" />}
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" icon={ArrowUp} disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up" />
                    <Button size="sm" variant="ghost" icon={ArrowDown} disabled={i === lines.length - 1} onClick={() => move(i, 1)} aria-label="Move down" />
                    <Button size="sm" variant="ghost" icon={X} onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove" />
                  </div>
                </div>
              );
            })}
          </div>
          {available.length > 0 && <Select value="" onChange={(e) => { const c = byId.get(Number(e.target.value)); if (c) setLines([...lines, { component_id: c.id, calc_type: c.calc_type, value: String(Number(c.default_value)) }]); }}
            placeholder="+ Add component…" options={available.map((c) => ({ value: c.id, label: `${c.name} (${c.type})` }))} aria-label="Add component" />}
          <p className="text-xs text-muted">PF, ESI, Professional Tax and TDS are calculated automatically from statutory settings and are not part of the structure.</p>
          {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        </div>
        <div className="space-y-3 lg:col-span-2">
          <Input label="Preview with annual CTC (₹)" type="number" value={ctc} onChange={(e) => setCtc(e.target.value)} />
          {previewErr ? <Alert tone="warning">{previewErr}</Alert> : <Breakup data={preview} />}
        </div>
      </div>
    </Modal>
  );
}

function Components() {
  const { can } = useAuth();
  const { data, loading, reload } = useApi<any[]>('/salary/components');
  const [edit, setEdit] = useState<any>(null);
  const f = useForm<any>({});
  useEffect(() => { if (edit) f.setValues({ code: edit.code ?? '', name: edit.name ?? '', type: edit.type ?? 'earning', calc_type: edit.calc_type ?? 'fixed', default_value: String(Number(edit.default_value ?? 0)), is_taxable: edit.is_taxable ?? true, is_prorated: edit.is_prorated ?? true, is_pf_wage: !!edit.is_pf_wage, is_active: edit.is_active ?? true, sort_order: edit.sort_order ?? 100 }); /* eslint-disable-next-line */ }, [edit]);
  const v = f.values;
  return (
    <Card padded={false} title="Salary components" subtitle="Building blocks for salary structures" actions={can('salary.manage') && <Button icon={Plus} onClick={() => setEdit({})}>New component</Button>}>
      <DataTable loading={loading} rows={data ?? []} columns={[
        { key: 'name', header: 'Component', render: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted">{r.code}</p></div> }, { key: 'type', header: 'Type', render: (r) => <Badge tone={r.type === 'earning' ? 'green' : 'red'}>{titleCase(r.type)}</Badge> },
        { key: 'calc_type', header: 'Default calculation', render: (r) => (r.calc_type === 'fixed' ? `${inr(r.default_value)} fixed` : r.calc_type === 'balancing' ? 'Balancing' : `${Number(r.default_value)}% of ${r.calc_type === 'percent_of_ctc' ? 'CTC' : 'Basic'}`) },
        { key: 'flags', header: 'Flags', render: (r) => <div className="flex gap-1">{r.is_taxable ? <Badge tone="gray">Taxable</Badge> : <Badge tone="gray">Non-taxable</Badge>}{r.is_prorated ? <Badge tone="gray">LOP prorated</Badge> : null}{r.is_pf_wage ? <Badge tone="gray">PF wage</Badge> : null}</div> },
        { key: 'used_in', header: 'Used in', align: 'right', render: (r) => `${r.used_in} structure(s)` }, { key: 'is_active', header: 'Status', render: (r) => <Badge status={r.is_active ? 'active' : 'inactive'} /> },
        ...(can('salary.manage') ? [{ key: 'a', header: '', render: (r: any) => <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEdit({ ...r, is_taxable: !!r.is_taxable, is_prorated: !!r.is_prorated, is_active: !!r.is_active })}>Edit</Button> }] : []),
      ]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit component' : 'New component'} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { if (await f.submit(() => (edit.id ? put(`/salary/components/${edit.id}`, v) : post('/salary/components', v)), 'Component saved')) { setEdit(null); reload(); } }}>Save</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Code" required value={v.code ?? ''} onChange={f.set('code')} error={f.errors.code} disabled={edit?.is_system} />
          <Input label="Name" required value={v.name ?? ''} onChange={f.set('name')} error={f.errors.name} />
          <Select label="Type" value={v.type ?? 'earning'} onChange={f.set('type')} options={[{ value: 'earning', label: 'Earning' }, { value: 'deduction', label: 'Deduction' }]} />
          <Select label="Default calculation" value={v.calc_type ?? 'fixed'} onChange={f.set('calc_type')} options={CALC} />
          <Input label="Default value" type="number" value={v.default_value ?? ''} onChange={f.set('default_value')} />
          <Input label="Display order" type="number" value={v.sort_order ?? 100} onChange={f.set('sort_order')} />
          <div className="space-y-2 sm:col-span-2">
            <Checkbox label="Taxable" checked={!!v.is_taxable} onChange={(x) => f.setValues({ ...v, is_taxable: x })} />
            <Checkbox label="Reduce for loss of pay / partial month" checked={!!v.is_prorated} onChange={(x) => f.setValues({ ...v, is_prorated: x })} />
            <Checkbox label="Counts as PF wage (Basic/DA)" checked={!!v.is_pf_wage} onChange={(x) => f.setValues({ ...v, is_pf_wage: x })} />
            <Checkbox label="Active" checked={!!v.is_active} onChange={(x) => f.setValues({ ...v, is_active: x })} />
          </div>
          {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
        </div>
      </Modal>
    </Card>
  );
}

function Adjustments() {
  const { can } = useAuth();
  const [month, setMonth] = useState(currentMonth());
  const { data, loading, reload } = useApi<any[]>(`/salary/adjustments${qs({ month })}`);
  const [open, setOpen] = useState(false);
  const [cancel, setCancel] = useState<any>(null);
  const f = useForm({ employee_id: '', payroll_month: currentMonth(), category: 'bonus', description: '', amount: '', is_taxable: true });
  return (
    <Card padded={false} title="Bonuses, incentives & one-time items" subtitle="Included in the payroll of the selected month" actions={<>
      <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" />
      {can('payroll.process') && <Button icon={Plus} onClick={() => { f.setValues({ ...f.values, payroll_month: month }); setOpen(true); }}>Add item</Button>}</>}>
      <DataTable loading={loading} rows={data ?? []} empty={<EmptyState title={`No items for ${monthLabel(month)}`} />} columns={[
        { key: 'name', header: 'Employee', render: (r) => `${r.name} (${r.employee_code})` }, { key: 'category', header: 'Category', render: (r) => <Badge tone={r.kind === 'earning' ? 'green' : 'red'}>{titleCase(r.category)}</Badge> },
        { key: 'description', header: 'Description', className: 'max-w-xs truncate' }, { key: 'amount', header: 'Amount', align: 'right', render: (r) => `${r.kind === 'deduction' ? '−' : ''}${inr(r.amount)}` },
        { key: 'is_taxable', header: 'Taxable', render: (r) => (r.is_taxable ? 'Yes' : 'No') }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> },
        ...(can('payroll.process') ? [{ key: 'a', header: '', render: (r: any) => r.status === 'pending' && <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setCancel(r)} aria-label="Cancel" /> }] : []),
      ]} />
      <Modal open={open} onClose={() => setOpen(false)} title="Add one-time item" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { if (await f.submit(() => post('/salary/adjustments', { ...f.values, employee_id: Number(f.values.employee_id) }), 'Item added')) { setOpen(false); reload(); } }}>Add</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <EmployeeSelect className="sm:col-span-2" required value={f.values.employee_id} onChange={(x) => f.setValues({ ...f.values, employee_id: x })} error={f.errors.employee_id} />
          <Select label="Category" value={f.values.category} onChange={f.set('category')} options={['bonus', 'incentive', 'overtime', 'arrears', 'one_time', 'other_deduction'].map((c) => ({ value: c, label: c === 'one_time' ? 'One-time payment' : c === 'other_deduction' ? 'Deduction' : titleCase(c) }))} />
          <Input label="Payroll month" type="month" required value={f.values.payroll_month} onChange={f.set('payroll_month')} error={f.errors.payroll_month} />
          <Input label="Description" className="sm:col-span-2" required value={f.values.description} onChange={f.set('description')} error={f.errors.description} />
          <Input label="Amount (₹)" type="number" min="0" required value={f.values.amount} onChange={f.set('amount')} error={f.errors.amount} />
          {f.values.category !== 'other_deduction' && <div className="pt-6"><Checkbox label="Taxable" checked={f.values.is_taxable} onChange={(x) => f.setValues({ ...f.values, is_taxable: x })} /></div>}
          {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
        </div>
      </Modal>
      <ConfirmDialog open={!!cancel} onClose={() => setCancel(null)} title="Cancel item" danger confirmLabel="Cancel item" message={`Cancel "${cancel?.description}"?`} onConfirm={async () => { await post(`/salary/adjustments/${cancel.id}/cancel`); reload(); }} />
    </Card>
  );
}

function Advances() {
  const { can } = useAuth();
  const { data, loading, reload } = useApi<any[]>('/salary/advances');
  const [open, setOpen] = useState(false);
  const { run } = useAction();
  const f = useForm({ employee_id: '', amount: '', issued_on: '', monthly_recovery: '', notes: '' });
  return (
    <Card padded={false} title="Salary advances" subtitle="Recovered automatically from monthly payroll" actions={can('salary.manage') && <Button icon={Plus} onClick={() => setOpen(true)}>Record advance</Button>}>
      <DataTable loading={loading} rows={data ?? []} empty={<EmptyState title="No salary advances" />} columns={[
        { key: 'name', header: 'Employee', render: (r) => `${r.name} (${r.employee_code})` }, { key: 'issued_on', header: 'Issued', render: (r) => fdate(r.issued_on) },
        { key: 'amount', header: 'Amount', align: 'right', render: (r) => inr(r.amount) }, { key: 'monthly_recovery', header: 'Per month', align: 'right', render: (r) => inr(r.monthly_recovery) },
        { key: 'recovered_amount', header: 'Recovered', align: 'right', render: (r) => inr(r.recovered_amount) }, { key: 'balance', header: 'Balance', align: 'right', render: (r) => <b>{inr(r.balance)}</b> },
        { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> },
        ...(can('salary.manage') ? [{ key: 'a', header: '', render: (r: any) => r.status === 'active' && <Button size="sm" variant="ghost" onClick={() => run('c', () => post(`/salary/advances/${r.id}/cancel`), 'Advance closed').then(reload)}>Close</Button> }] : []),
      ]} />
      <Modal open={open} onClose={() => setOpen(false)} title="Record salary advance" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { if (await f.submit(() => post('/salary/advances', { ...f.values, employee_id: Number(f.values.employee_id) }), 'Advance recorded')) { setOpen(false); reload(); } }}>Save</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <EmployeeSelect className="sm:col-span-2" required value={f.values.employee_id} onChange={(x) => f.setValues({ ...f.values, employee_id: x })} />
          <Input label="Advance amount (₹)" type="number" required value={f.values.amount} onChange={f.set('amount')} error={f.errors.amount} />
          <Input label="Issued on" type="date" required value={f.values.issued_on} onChange={f.set('issued_on')} error={f.errors.issued_on} />
          <Input label="Monthly recovery (₹)" type="number" required value={f.values.monthly_recovery} onChange={f.set('monthly_recovery')} error={f.errors.monthly_recovery} />
          <Input label="Notes" value={f.values.notes} onChange={f.set('notes')} />
          <p className="text-xs text-muted sm:col-span-2">Record the advance after paying it through your bank. PayOre does not transfer money.</p>
          {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
        </div>
      </Modal>
    </Card>
  );
}
