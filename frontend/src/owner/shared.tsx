import { useEffect, useState } from 'react';
import { Gift } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { get, post } from '../lib/api';
import { inr, titleCase, todayIST } from '../lib/format';
import { useForm } from '../components/common';
import { Alert, Badge, Button, Checkbox, Input, Modal, Select, Textarea, cx } from '../components/ui';

export const SUB_STATUS_TONE: Record<string, any> = { free: 'gray', trial: 'amber', active: 'green', past_due: 'red', expired: 'gray', cancelled: 'gray', suspended: 'red', owner_sponsored: 'red' };
export function SubBadge({ status, sponsored }: { status: string; sponsored?: boolean }) {
  if (sponsored || status === 'owner_sponsored') return <span className="inline-flex items-center gap-1 rounded-full bg-tomato-500 px-2 py-0.5 text-[11px] font-bold text-white"><Gift className="size-3" />OWNER SPONSORED</span>;
  return <Badge tone={SUB_STATUS_TONE[status] ?? 'gray'}>{titleCase(status)}</Badge>;
}

export const RANGES = [['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom']] as const;
export function useRange(initial = '30d') {
  const [range, setRange] = useState(initial);
  const [from, setFrom] = useState(''); const [to, setTo] = useState(todayIST());
  const qs = range === 'custom' ? (from && to ? `range=custom&from=${from}&to=${to}` : 'range=30d') : `range=${range}`;
  const control = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-white p-1" role="radiogroup" aria-label="Date range">
        {RANGES.map(([k, l]) => <button key={k} role="radio" aria-checked={range === k} onClick={() => setRange(k)} className={cx('rounded-md px-2.5 py-1 text-xs font-medium', range === k ? 'bg-sage-400 text-sage-900' : 'text-muted hover:bg-cream')}>{l}</button>)}
      </div>
      {range === 'custom' && <><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" /><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" /></>}
    </div>
  );
  return { qs, control };
}

export function CompanyPicker({ value, onChange }: { value: string; onChange: (id: string, c?: any) => void }) {
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState<any[]>([]);
  useEffect(() => { const t = setTimeout(() => get(`/owner/companies/lookup?q=${encodeURIComponent(q)}`).then(setOpts).catch(() => undefined), 250); return () => clearTimeout(t); }, [q]);
  return (
    <div className="space-y-2">
      <Input label="Search company" placeholder="Name or company ID" value={q} onChange={(e) => setQ(e.target.value)} />
      <Select label="Company" required value={value} onChange={(e) => onChange(e.target.value, opts.find((o) => String(o.id) === e.target.value))} placeholder="Select a company"
        options={opts.map((o) => ({ value: o.id, label: `${o.name} (${o.company_code})${o.status !== 'active' ? ` · ${o.status}` : ''}` }))} />
    </div>
  );
}

export function AssignSubscriptionDialog({ open, onClose, companyId, companyName, current, onDone, convertSponsorshipId }:
  { open: boolean; onClose: () => void; companyId: number; companyName?: string; current?: any; onDone: () => void; convertSponsorshipId?: number }) {
  const plans = useApi<any[]>(open ? '/owner/plans' : null);
  const f = useForm<any>({});
  useEffect(() => {
    if (open) f.setValues({ plan_id: current?.plan_id ? String(current.plan_id) : '', status: convertSponsorshipId ? 'active' : 'active', billing_cycle: 'monthly', start_date: todayIST(), periods: 1, price: '', discount_code: '', employee_limit: '', user_limit: '', create_invoice: true, notes: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const v = f.values;
  const plan = plans.data?.find((p) => String(p.id) === String(v.plan_id));
  const base = !plan ? 0 : v.status === 'free' ? 0 : v.billing_cycle === 'annual' ? Number(plan.annual_price ?? Number(plan.monthly_price ?? 0) * 12) : Number(plan.monthly_price ?? 0);
  const price = v.price !== '' ? Number(v.price) : base;
  const save = async () => {
    const body = { ...v, plan_id: Number(v.plan_id), periods: Number(v.periods) || 1, price: v.price === '' ? null : v.price, discount_code: v.discount_code || null,
      employee_limit: v.employee_limit === '' ? null : Number(v.employee_limit), user_limit: v.user_limit === '' ? null : Number(v.user_limit), billing_cycle: v.status === 'free' ? 'none' : v.billing_cycle };
    const url = convertSponsorshipId ? `/owner/sponsorships/${convertSponsorshipId}/convert` : `/owner/companies/${companyId}/subscription`;
    const r = await f.submit(() => post(url, body), convertSponsorshipId ? 'Converted to paid subscription' : 'Subscription updated');
    if (r) { onClose(); onDone(); }
  };
  return (
    <Modal open={open} onClose={onClose} size="lg" title={`${convertSponsorshipId ? 'Convert to paid' : 'Assign / change subscription'}${companyName ? ` · ${companyName}` : ''}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={f.busy} onClick={save} disabled={!v.plan_id}>Save subscription</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {current && <div className="sm:col-span-2"><Alert tone="info">Current: {current.plan_name} · <SubBadge status={current.status} /> · {inr(current.agreed_price)} / {current.billing_cycle}{current.expiry_date ? ` · until ${current.expiry_date.split('-').reverse().join('-')}` : ''}</Alert></div>}
        <Select label="Plan" required value={v.plan_id ?? ''} onChange={f.set('plan_id')} placeholder="Select plan" options={(plans.data ?? []).filter((p) => p.is_active).map((p) => ({ value: p.id, label: `${p.name} · ${p.is_custom_pricing ? 'custom pricing' : `${inr(p.monthly_price, { decimals: false })}/month`}` }))} />
        {!convertSponsorshipId && <Select label="Status" value={v.status ?? 'active'} onChange={f.set('status')} options={[{ value: 'active', label: 'Active (paid)' }, { value: 'trial', label: 'Trial' }, { value: 'free', label: 'Free' }]} />}
        {v.status === 'active' && <>
          <Select label="Billing cycle" value={v.billing_cycle} onChange={f.set('billing_cycle')} options={[{ value: 'monthly', label: 'Monthly' }, { value: 'annual', label: 'Annual' }, { value: 'custom', label: 'Custom agreement' }]} />
          <Input label={v.billing_cycle === 'annual' ? 'Number of years' : 'Number of billing periods'} type="number" min="1" value={v.periods} onChange={f.set('periods')} />
          <Input label="Agreed price per cycle (₹)" type="number" hint={plan?.is_custom_pricing ? 'Required for custom pricing' : `Leave blank for list price ${inr(base)}`} value={v.price} onChange={f.set('price')} error={f.errors.price} />
          <Input label="Discount code (optional)" value={v.discount_code} onChange={f.set('discount_code')} />
        </>}
        <Input label="Start date" type="date" value={v.start_date} onChange={f.set('start_date')} />
        <Input label="Custom expiry (optional)" type="date" value={v.expiry_date ?? ''} onChange={f.set('expiry_date')} hint="Otherwise calculated from the cycle / trial days" />
        <Input label="Employee limit override" type="number" placeholder={plan ? String(plan.employee_limit ?? 'Unlimited') : ''} value={v.employee_limit} onChange={f.set('employee_limit')} />
        <Input label="Admin user limit override" type="number" placeholder={plan ? String(plan.user_limit ?? 'Unlimited') : ''} value={v.user_limit} onChange={f.set('user_limit')} />
        {v.status === 'active' && <div className="sm:col-span-2"><Checkbox label="Create an invoice for this term (recorded as pending until paid)" checked={!!v.create_invoice} onChange={(x) => f.setValues({ ...v, create_invoice: x })} /></div>}
        <Textarea label="Notes" className="sm:col-span-2" value={v.notes} onChange={f.set('notes')} />
        {plan && v.status === 'active' && <p className="text-sm sm:col-span-2">Estimated invoice: <b>{inr(price * (Number(v.periods) || 1))}</b> before any discount code. The agreed price is locked for this company even if plan prices change later.</p>}
        {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
      </div>
    </Modal>
  );
}

export function RecordPaymentDialog({ open, onClose, companyId, invoice, onDone }: { open: boolean; onClose: () => void; companyId?: number; invoice?: any; onDone: () => void }) {
  const f = useForm<any>({});
  const [company, setCompany] = useState('');
  const invoices = useApi<any[]>(open && (companyId || company) ? `/owner/invoices?company_id=${companyId ?? company}` : null);
  useEffect(() => {
    if (open) { setCompany(''); f.setValues({ invoice_id: invoice ? String(invoice.id) : '', amount: invoice ? (Number(invoice.net_amount) - Number(invoice.paid_amount)).toFixed(2) : '', payment_date: todayIST(), method: 'bank_transfer', reference: '', status: 'success', notes: '' }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const v = f.values;
  const open_invoices = (invoices.data ?? []).filter((i) => ['pending', 'partially_paid'].includes(i.status));
  return (
    <Modal open={open} onClose={onClose} title="Record payment" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={f.busy} onClick={async () => { const r = await f.submit(() => post('/owner/payments', { ...v, company_id: companyId ?? Number(company), invoice_id: v.invoice_id ? Number(v.invoice_id) : null }), 'Payment recorded'); if (r) { onClose(); onDone(); } }}>Save payment</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {!companyId && <div className="sm:col-span-2"><CompanyPicker value={company} onChange={setCompany} /></div>}
        <Select label="Invoice (optional)" className="sm:col-span-2" value={v.invoice_id ?? ''} onChange={(e) => { const i = open_invoices.find((x) => String(x.id) === e.target.value); f.setValues({ ...v, invoice_id: e.target.value, amount: i ? (Number(i.net_amount) - Number(i.paid_amount)).toFixed(2) : v.amount }); }}
          placeholder="Not linked to an invoice" options={open_invoices.map((i) => ({ value: i.id, label: `${i.invoice_number} · due ${inr(Number(i.net_amount) - Number(i.paid_amount))}` }))} />
        <Input label="Amount (₹)" type="number" required value={v.amount ?? ''} onChange={f.set('amount')} error={f.errors.amount} />
        <Input label="Payment date" type="date" max={todayIST()} value={v.payment_date ?? ''} onChange={f.set('payment_date')} />
        <Select label="Method" value={v.method ?? 'bank_transfer'} onChange={f.set('method')} options={[{ value: 'bank_transfer', label: 'Manual bank transfer' }, { value: 'upi', label: 'UPI' }, { value: 'cash', label: 'Cash' }, { value: 'other', label: 'Other' }, { value: 'gateway', label: 'Payment gateway (future)' }]} />
        <Select label="Status" value={v.status ?? 'success'} onChange={f.set('status')} options={[{ value: 'success', label: 'Received (success)' }, { value: 'pending', label: 'Pending confirmation' }, { value: 'failed', label: 'Failed' }]} />
        <Input label="Reference (UTR / UPI ref)" className="sm:col-span-2" value={v.reference ?? ''} onChange={f.set('reference')} />
        <Input label="Notes" className="sm:col-span-2" value={v.notes ?? ''} onChange={f.set('notes')} />
        <p className="text-xs text-muted sm:col-span-2">Only "Received" payments count as collected revenue.</p>
        {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
      </div>
    </Modal>
  );
}

const DURATIONS = [['7d', '7 days'], ['30d', '30 days'], ['3m', '3 months'], ['6m', '6 months'], ['1y', '1 year'], ['lifetime', 'Lifetime free access'], ['custom', 'Custom expiry date']];
export function GrantFreeAccessDialog({ open, onClose, presetCompany, onDone }: { open: boolean; onClose: () => void; presetCompany?: { id: number; name: string }; onDone: () => void }) {
  const plans = useApi<any[]>(open ? '/owner/plans' : null);
  const features = useApi<any[]>(open ? '/owner/features' : null);
  const [step, setStep] = useState(1);
  const [company, setCompany] = useState<string>('');
  const [detail, setDetail] = useState<any>(null);
  const f = useForm<any>({});
  useEffect(() => { if (open) { setStep(1); setCompany(presetCompany ? String(presetCompany.id) : ''); setDetail(null); f.setValues({ plan_id: '', features: [], employee_limit: '', user_limit: '', duration: '3m', custom_expiry: '', monthly_value: '', note: '' }); } /* eslint-disable-next-line */ }, [open]);
  useEffect(() => { if (company) get(`/owner/companies/${company}`).then(setDetail).catch(() => setDetail(null)); else setDetail(null); }, [company]);
  const v = f.values;
  const pickPlan = (id: string) => { const p = plans.data?.find((x) => String(x.id) === id); f.setValues({ ...v, plan_id: id, features: p?.features ?? [], employee_limit: p?.employee_limit ?? '', user_limit: p?.user_limit ?? '', monthly_value: p?.monthly_price ?? '' }); };
  const groups = [...new Set<string>((features.data ?? []).map((x) => x.group))];
  const confirm = async () => {
    const r = await f.submit(() => post('/owner/sponsorships', { company_id: Number(company), plan_id: Number(v.plan_id), features: v.features, employee_limit: v.employee_limit === '' ? null : Number(v.employee_limit),
      user_limit: v.user_limit === '' ? null : Number(v.user_limit), duration: v.duration, custom_expiry: v.duration === 'custom' ? v.custom_expiry : null, monthly_value: v.monthly_value === '' ? null : String(v.monthly_value), note: v.note || null }), 'Free access granted');
    if (r) { onClose(); onDone(); }
  };
  return (
    <Modal open={open} onClose={onClose} size="xl" title="+ Grant free access" footer={<>
      {step > 1 && <Button variant="secondary" onClick={() => setStep(step - 1)}>Back</Button>}
      {step < 3 ? <Button onClick={() => setStep(step + 1)} disabled={step === 1 ? !company || detail?.status === 'suspended' : !v.plan_id}>Continue</Button>
        : <Button icon={Gift} loading={f.busy} onClick={confirm}>Confirm free access</Button>}</>}>
      <div className="mb-4 flex gap-2 text-xs">{['Company', 'Plan & features', 'Duration & confirm'].map((s, i) => <span key={s} className={cx('rounded-full px-3 py-1 font-medium', step === i + 1 ? 'bg-tomato-500 text-white' : step > i + 1 ? 'bg-sage-200 text-sage-900' : 'bg-cream-200 text-muted')}>{i + 1}. {s}</span>)}</div>
      {step === 1 && (
        <div className="grid gap-4 md:grid-cols-2">
          {presetCompany ? <Alert tone="info">Company: <b>{presetCompany.name}</b></Alert> : <CompanyPicker value={company} onChange={setCompany} />}
          {detail && <div className="rounded-xl border border-line p-4 text-sm">
            <p className="font-semibold">{detail.name} <span className="text-muted">({detail.company_code})</span></p>
            <p className="text-muted">{detail.email} · registered {detail.created_at?.slice(0, 10).split('-').reverse().join('-')}</p>
            <p className="mt-2">Plan: {detail.subscription?.plan_name} <SubBadge status={detail.entitlements.status} /></p>
            <p>Employees: {detail.counts.employees} · Admin users: {detail.counts.adminUsers}</p>
            {detail.sponsorships.some((s: any) => ['active', 'suspended'].includes(s.status)) && <div className="mt-2"><Alert tone="warning">This company already has sponsored access. Use Extend or Change instead.</Alert></div>}
            {detail.status === 'suspended' && <div className="mt-2"><Alert tone="danger">Company is suspended. Reactivate it first.</Alert></div>}
          </div>}
        </div>
      )}
      {step === 2 && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Select label="Subscription-equivalent plan" value={v.plan_id} onChange={(e) => pickPlan(e.target.value)} placeholder="Select plan" options={(plans.data ?? []).map((p) => ({ value: p.id, label: p.name }))} />
            <Input label="Employee limit (blank = unlimited)" type="number" value={v.employee_limit ?? ''} onChange={f.set('employee_limit')} />
            <Input label="Admin user limit (blank = unlimited)" type="number" value={v.user_limit ?? ''} onChange={f.set('user_limit')} />
          </div>
          <div><p className="label">Features this company can use</p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{groups.map((g) => (
              <div key={g} className="rounded-lg border border-line p-3"><p className="mb-2 text-xs font-semibold uppercase text-muted">{g}</p>
                <div className="space-y-1.5">{features.data!.filter((x) => x.group === g).map((x) => <Checkbox key={x.key} label={x.label} checked={v.features?.includes(x.key)}
                  onChange={(on) => f.setValues({ ...v, features: on ? [...v.features, x.key] : v.features.filter((k: string) => k !== x.key) })} />)}</div></div>
            ))}</div>
          </div>
        </div>
      )}
      {step === 3 && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <p className="label">Access duration</p>
            <div className="grid grid-cols-2 gap-2">{DURATIONS.map(([k, l]) => <button key={k} onClick={() => f.setValues({ ...v, duration: k })} className={cx('rounded-lg border px-3 py-2 text-left text-sm', v.duration === k ? 'border-tomato-500 bg-tomato-50 font-medium text-tomato-700' : 'border-line hover:bg-cream')}>{l}</button>)}</div>
            {v.duration === 'custom' && <Input label="Expiry date" type="date" min={todayIST()} value={v.custom_expiry} onChange={f.set('custom_expiry')} />}
            <Input label="Commercial value per month (₹)" hint="Tracked as complimentary value — never counted as revenue" type="number" value={v.monthly_value ?? ''} onChange={f.set('monthly_value')} />
            <Textarea label="Personal note / reason" value={v.note} onChange={f.set('note')} placeholder="e.g. Supporting a friend's startup" />
          </div>
          <div className="rounded-xl bg-cream p-4 text-sm">
            <p className="mb-2 font-semibold">Summary</p>
            <p>Company: <b>{detail?.name}</b></p>
            <p>Plan: <b>{plans.data?.find((p) => String(p.id) === String(v.plan_id))?.name}</b> · {v.features?.length} features</p>
            <p>Limits: {v.employee_limit || 'unlimited'} employees · {v.user_limit || 'unlimited'} admin users</p>
            <p>Duration: <b>{DURATIONS.find(([k]) => k === v.duration)?.[1]}</b></p>
            <p className="mt-3"><SubBadge status="owner_sponsored" /></p>
            <p className="mt-3 text-xs text-muted">No payment or invoice is created. The company is not charged.</p>
          </div>
          {f.formError && <div className="md:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
        </div>
      )}
    </Modal>
  );
}
