import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Calculator, CheckCircle2, Plus, Save, Send } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { post, put, qs } from '../lib/api';
import { fdate, inr, monthLabel, titleCase, todayIST } from '../lib/format';
import { useForm } from '../components/common';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, EmptyState, Input, KeyValue, Modal, PageHeader, Select, Spinner, Tabs } from '../components/ui';

export default function Tax() {
  const { can, user, has } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tabs = [
    ...(user?.employeeId && has('tax_declarations') ? [{ key: 'declaration', label: 'My tax declaration' }] : []),
    ...(can('tax.manage') && has('tax_declarations') ? [{ key: 'declarations', label: 'Declarations' }, { key: 'estimates', label: 'TDS estimates' }] : []),
    ...(can('compliance.manage') && has('compliance') ? [{ key: 'compliance', label: 'Compliance tracker' }, { key: 'register', label: 'Statutory register' }] : []),
  ];
  const tab = sp.get('tab') ?? tabs[0]?.key;
  return (
    <div>
      <PageHeader title="Tax & Compliance" subtitle="Income tax declarations, TDS estimates and statutory payment tracking" />
      <div className="mb-4"><Alert tone="info">All tax and statutory figures are <b>estimates</b> based on rules configured in Settings → Payroll &amp; statutory. PayOre does not file returns or pay taxes; record challans you pay on government portals here.</Alert></div>
      <Tabs tabs={tabs} value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} />
      {tab === 'declaration' && <MyDeclaration />}
      {tab === 'declarations' && <Declarations />}
      {tab === 'estimates' && <Estimates />}
      {tab === 'compliance' && <Compliance />}
      {tab === 'register' && <Register />}
    </div>
  );
}

const FIELDS: [string, string, string?][] = [
  ['section_80c', 'Section 80C (PPF, ELSS, LIC, tuition fees…)', 'Employee PF is added automatically; total capped by rules'],
  ['section_80d', 'Section 80D (health insurance premium)'], ['section_80ccd_1b', 'Section 80CCD(1B) (NPS, additional)'],
  ['home_loan_interest', 'Home loan interest (Sec 24b)'], ['rent_paid_annual', 'Annual rent paid (for HRA exemption)'],
  ['other_deductions', 'Other deductions (80E, 80G…)'], ['other_income', 'Other income (interest, etc.)'],
  ['previous_employer_income', 'Salary this FY from previous employer / before PayOre', 'If left 0, earlier months are estimated at your current salary'], ['previous_employer_tds', 'TDS already deducted this FY (previous employer / before PayOre)'],
];

function MyDeclaration() {
  const { user } = useAuth();
  const { data, loading, reload } = useApi<any>('/tax/declaration');
  const est = useApi<any>(user?.employeeId ? `/tax/estimate/${user.employeeId}` : null);
  const f = useForm<any>({});
  useEffect(() => {
    if (!data) return;
    const d = data.declaration ?? {};
    f.setValues({ regime: d.regime ?? data.defaultRegime, metro_city: !!d.metro_city, ...Object.fromEntries(FIELDS.map(([k]) => [k, d[k] ? String(Number(d[k])) : '0'])) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  if (loading || !f.values.regime) return <Spinner />;
  const locked = data.declaration?.status === 'verified';
  const save = (submit: boolean) => f.submit(() => put('/tax/declaration', { ...f.values, fy_start_year: data.fy, submit }), submit ? 'Declaration submitted' : 'Draft saved').then((ok) => { if (ok) { reload(); est.reload(); } });
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2" title={`Declaration · FY ${data.fy}-${String(data.fy + 1).slice(2)}`} actions={data.declaration && <Badge status={data.declaration.status} />}>
        {data.declaration?.comments && <div className="mb-3"><Alert tone={data.declaration.status === 'rejected' ? 'warning' : 'info'}>Reviewer: {data.declaration.comments}</Alert></div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Tax regime" value={f.values.regime} onChange={f.set('regime')} disabled={locked} options={[{ value: 'new', label: 'New regime (default)' }, { value: 'old', label: 'Old regime (with deductions)' }]} />
          <div className="pt-6"><Checkbox label="I live in a metro city (Delhi, Mumbai, Kolkata, Chennai)" checked={f.values.metro_city} disabled={locked} onChange={(v) => f.setValues({ ...f.values, metro_city: v })} /></div>
          {FIELDS.map(([k, label, hint]) => <Input key={k} label={`${label} (₹)`} hint={hint} type="number" min="0" disabled={locked} value={f.values[k]} onChange={f.set(k)} error={f.errors[k]} />)}
        </div>
        {f.values.regime === 'new' && <p className="mt-3 text-xs text-muted">In the new regime most deductions (80C, 80D, HRA, home loan) are not allowed; they are recorded but ignored in the calculation.</p>}
        {f.formError && <div className="mt-3"><Alert tone="danger">{f.formError}</Alert></div>}
        {!locked && <div className="mt-4 flex gap-2"><Button variant="secondary" icon={Save} loading={f.busy} onClick={() => save(false)}>Save draft</Button><Button icon={Send} loading={f.busy} onClick={() => save(true)}>Submit for verification</Button></div>}
      </Card>
      <Card title="Your estimated tax" subtitle="Submitted declarations are used in payroll TDS">
        {est.loading ? <Spinner /> : !est.data?.available ? <EmptyState icon={Calculator} title="No estimate yet" text={est.data?.reason} /> : (
          <div className="space-y-3">
            <KeyValue items={[['Regime used', titleCase(est.data.current.regime)], ['Projected income', inr(est.data.current.grossIncome)], ['Taxable income', inr(est.data.current.taxableIncome)], ['Annual tax', inr(est.data.current.annualTax)], ['Monthly TDS', inr(est.data.current.monthlyTds)]]} />
            <p className="text-xs text-muted">{titleCase(est.data.alternative.regime)} regime: annual tax {inr(est.data.alternative.annualTax)}</p>
            <p className="text-[11px] text-muted">{est.data.disclaimer}</p>
          </div>
        )}
      </Card>
    </div>
  );
}

function Declarations() {
  const [status, setStatus] = useState('submitted');
  const { data, loading, reload } = useApi<any[]>(`/tax/declarations${qs({ status })}`);
  const [review, setReview] = useState<any>(null);
  const [rej, setRej] = useState<any>(null);
  return (
    <Card padded={false} title="Employee declarations" actions={<Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={['draft', 'submitted', 'verified', 'rejected'].map((s) => ({ value: s, label: titleCase(s) }))} />}>
      <DataTable loading={loading} rows={data ?? []} empty={<EmptyState title="No declarations" />} columns={[
        { key: 'name', header: 'Employee', render: (r) => `${r.name} (${r.employee_code})` }, { key: 'regime', header: 'Regime', render: (r) => titleCase(r.regime) },
        { key: 'section_80c', header: '80C', align: 'right', render: (r) => inr(r.section_80c, { decimals: false }) }, { key: 'section_80d', header: '80D', align: 'right', render: (r) => inr(r.section_80d, { decimals: false }) },
        { key: 'rent_paid_annual', header: 'Rent', align: 'right', render: (r) => inr(r.rent_paid_annual, { decimals: false }) }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> },
        { key: 'a', header: '', render: (r) => <div className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => setReview(r)}>View</Button>
          {r.status === 'submitted' && <><Button size="sm" variant="sage" icon={CheckCircle2} onClick={() => post(`/tax/declarations/${r.id}/review`, { action: 'verify' }).then(reload)}>Verify</Button><Button size="sm" variant="danger" onClick={() => setRej(r)}>Return</Button></>}</div> },
      ]} />
      <Modal open={!!review} onClose={() => setReview(null)} title={`Declaration · ${review?.name ?? ''}`}>
        {review && <KeyValue items={[['Regime', titleCase(review.regime)], ['Metro city', review.metro_city ? 'Yes' : 'No'], ...FIELDS.map(([k, l]) => [l, inr(review[k])] as [string, string]), ['Status', titleCase(review.status)], ['Verified by', review.verified_by_name ?? '—']]} />}
      </Modal>
      <ConfirmDialog open={!!rej} onClose={() => setRej(null)} title="Return declaration" requireReason danger confirmLabel="Return to employee" message="The employee can correct and resubmit."
        onConfirm={async (reason) => { await post(`/tax/declarations/${rej.id}/review`, { action: 'reject', comments: reason }); reload(); }} />
    </Card>
  );
}

function Estimates() {
  const { data, loading } = useApi<any[]>('/tax/estimates');
  return (
    <Card padded={false} title="TDS estimates (current financial year)" subtitle="From the latest finalized payroll of each employee">
      <DataTable loading={loading} rows={data ?? []} rowKey="employee_id" empty={<EmptyState title="No employees" />} columns={[
        { key: 'name', header: 'Employee', sortable: true, render: (r) => `${r.name} (${r.employee_code})` }, { key: 'regime', header: 'Regime', render: (r) => titleCase(r.regime) },
        { key: 'declaration_status', header: 'Declaration', render: (r) => (r.declaration_status ? <Badge status={r.declaration_status} /> : <Badge tone="gray">Not submitted</Badge>) },
        { key: 'taxable_income', header: 'Projected taxable', align: 'right', render: (r) => (r.taxable_income ? inr(r.taxable_income) : '—') },
        { key: 'projected_annual_tax', header: 'Annual tax (est.)', align: 'right', sortable: true, render: (r) => (r.projected_annual_tax ? inr(r.projected_annual_tax) : '—') },
        { key: 'tds_deducted', header: 'TDS deducted YTD', align: 'right', render: (r) => inr(r.tds_deducted) },
      ]} />
    </Card>
  );
}

function Compliance() {
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const { data, loading, reload } = useApi<any[]>(`/compliance${qs({ status, type })}`);
  const [rec, setRec] = useState<any>(null);
  const [add, setAdd] = useState(false);
  const f = useForm({ status: 'paid', challan_number: '', amount_paid: '', paid_on: todayIST(), remarks: '' });
  const a = useForm({ compliance_type: 'LWF', period_month: todayIST().slice(0, 7), due_date: '', amount_estimated: '', remarks: '' });
  useEffect(() => { if (rec) f.setValues({ status: 'paid', challan_number: rec.challan_number ?? '', amount_paid: rec.amount_paid ?? rec.amount_estimated, paid_on: rec.paid_on ?? todayIST(), remarks: '' }); /* eslint-disable-next-line */ }, [rec]);
  return (
    <Card padded={false} title="Statutory compliance tracker" subtitle="PF, ESI, PT and TDS estimates are created automatically when payroll is finalized" actions={<>
      <Select value={type} onChange={(e) => setType(e.target.value)} placeholder="All types" options={['PF', 'ESI', 'PT', 'TDS', 'TDS_CONTRACTOR', 'LWF', 'OTHER'].map((t) => ({ value: t, label: t.replace('_', ' ') }))} />
      <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={[{ value: 'pending', label: 'Pending' }, { value: 'overdue', label: 'Overdue' }, { value: 'paid', label: 'Paid' }, { value: 'filed', label: 'Filed' }, { value: 'cancelled', label: 'Cancelled' }]} />
      <Button size="sm" icon={Plus} onClick={() => setAdd(true)}>Add item</Button></>}>
      <DataTable loading={loading} rows={data ?? []} pageSize={20} empty={<EmptyState title="No compliance items yet" text="Finalize a payroll to generate PF/ESI/PT/TDS estimates." />} columns={[
        { key: 'compliance_type', header: 'Type', render: (r) => <b>{r.compliance_type.replace('_', ' ')}</b> }, { key: 'period_month', header: 'Period', render: (r) => monthLabel(r.period_month) },
        { key: 'due_date', header: 'Due date', sortable: true, render: (r) => <span className={r.is_overdue ? 'font-semibold text-tomato-600' : ''}>{fdate(r.due_date)}</span> },
        { key: 'amount_estimated', header: 'Estimated', align: 'right', render: (r) => inr(r.amount_estimated) }, { key: 'amount_paid', header: 'Paid', align: 'right', render: (r) => (r.amount_paid ? inr(r.amount_paid) : '—') },
        { key: 'challan_number', header: 'Challan / Ack.', render: (r) => r.challan_number ?? '—' },
        { key: 'status', header: 'Status', render: (r) => <Badge status={r.is_overdue ? 'overdue' : r.status} /> },
        { key: 'a', header: '', render: (r) => r.status === 'pending' && <Button size="sm" variant="secondary" onClick={() => setRec(r)}>Record payment</Button> },
      ]} />
      <Modal open={!!rec} onClose={() => setRec(null)} title={`Record ${rec?.compliance_type ?? ''} payment`} footer={<><Button variant="secondary" onClick={() => setRec(null)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { if (await f.submit(() => post(`/compliance/${rec.id}/record-payment`, f.values), 'Compliance record updated')) { setRec(null); reload(); } }}>Save</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Status" value={f.values.status} onChange={f.set('status')} options={[{ value: 'paid', label: 'Paid (challan deposited)' }, { value: 'filed', label: 'Return filed' }, { value: 'cancelled', label: 'Not applicable / cancelled' }]} />
          <Input label="Challan / acknowledgement no." value={f.values.challan_number} onChange={f.set('challan_number')} />
          <Input label="Amount paid (₹)" type="number" value={f.values.amount_paid} onChange={f.set('amount_paid')} />
          <Input label="Paid on" type="date" value={f.values.paid_on} onChange={f.set('paid_on')} />
          <Input label="Remarks" className="sm:col-span-2" value={f.values.remarks} onChange={f.set('remarks')} />
          {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
        </div>
      </Modal>
      <Modal open={add} onClose={() => setAdd(false)} title="Add compliance item" footer={<><Button variant="secondary" onClick={() => setAdd(false)}>Cancel</Button>
        <Button loading={a.busy} onClick={async () => { if (await a.submit(() => post('/compliance', a.values), 'Item added')) { setAdd(false); reload(); } }}>Add</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Type" value={a.values.compliance_type} onChange={a.set('compliance_type')} options={['PF', 'ESI', 'PT', 'TDS', 'LWF', 'OTHER'].map((t) => ({ value: t, label: t }))} />
          <Input label="Period" type="month" value={a.values.period_month} onChange={a.set('period_month')} />
          <Input label="Due date" type="date" required value={a.values.due_date} onChange={a.set('due_date')} error={a.errors.due_date} />
          <Input label="Estimated amount (₹)" type="number" required value={a.values.amount_estimated} onChange={a.set('amount_estimated')} error={a.errors.amount_estimated} />
          <Input label="Remarks" className="sm:col-span-2" value={a.values.remarks} onChange={a.set('remarks')} />
          {a.formError && <div className="sm:col-span-2"><Alert tone="danger">{a.formError}</Alert></div>}
        </div>
      </Modal>
    </Card>
  );
}

function Register() {
  const [month, setMonth] = useState(todayIST().slice(0, 7));
  const { data, loading } = useApi<any[]>(`/compliance/register?month=${month}`);
  const money = ['gross_earnings', 'basic', 'employee_pf', 'employer_pf', 'employee_esi', 'employer_esi', 'professional_tax', 'tds'];
  return (
    <Card padded={false} title="PF / ESI / PT / TDS register" subtitle="Finalized payroll only" actions={<Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" />}>
      <DataTable loading={loading} rows={(data ?? []).map((r, i) => ({ ...r, __i: i }))} rowKey="__i" empty={<EmptyState title="No finalized payroll for this month" />} columns={[
        { key: 'employee_name', header: 'Employee', render: (r) => `${r.employee_name} (${r.employee_code})` }, { key: 'uan', header: 'UAN' }, { key: 'esi_number', header: 'ESI no.' },
        ...money.map((k) => ({ key: k, header: titleCase(k), align: 'right' as const, render: (r: any) => inr(r[k]) })),
      ]} />
    </Card>
  );
}
