import { useEffect, useState } from 'react';
import { BadgePercent, Check, Pencil, Plus } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { post, put } from '../../lib/api';
import { fdate, inr, titleCase } from '../../lib/format';
import { useForm } from '../../components/common';
import { Alert, Badge, Button, Card, Checkbox, DataTable, EmptyState, Input, Modal, PageHeader, Select, Spinner, Tabs, Textarea, cx } from '../../components/ui';

export default function Plans() {
  const [tab, setTab] = useState('plans');
  return (
    <div>
      <PageHeader title="Plans & Discounts" subtitle="Every price, limit and feature is editable. Existing customers keep their agreed price." />
      <Tabs tabs={[{ key: 'plans', label: 'Subscription plans' }, { key: 'discounts', label: 'Promotional discounts' }]} value={tab} onChange={setTab} />
      {tab === 'plans' ? <PlanList /> : <Discounts />}
    </div>
  );
}

function PlanList() {
  const { data, loading, reload } = useApi<any[]>('/owner/plans');
  const features = useApi<any[]>('/owner/features');
  const [edit, setEdit] = useState<any>(null);
  if (loading) return <Spinner />;
  return (
    <>
      <div className="mb-4 flex justify-end"><Button icon={Plus} onClick={() => setEdit({ code: '', name: '', description: '', is_custom_pricing: false, monthly_price: '', annual_price: '', employee_limit: '', user_limit: '', trial_days: 14, is_active: true, is_public: true, sort_order: 100, features: ['employees', 'attendance', 'leave', 'payroll', 'payslips'] })}>New plan</Button></div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {(data ?? []).map((p) => (
          <div key={p.id} className={cx('card flex flex-col p-5', !p.is_active && 'opacity-60')}>
            <div className="flex items-start justify-between"><div><p className="text-lg font-semibold">{p.name}</p><p className="text-xs text-muted">{p.code}{!p.is_active && ' · disabled'}{!p.is_public && ' · hidden'}</p></div><Badge tone="gray">{p.companies} companies</Badge></div>
            <p className="mt-3 text-3xl font-bold tabular-nums">{p.is_custom_pricing ? 'Custom' : inr(p.monthly_price, { decimals: false })}<span className="text-sm font-normal text-muted">{p.is_custom_pricing ? '' : '/month'}</span></p>
            {!p.is_custom_pricing && p.annual_price != null && <p className="text-xs text-muted">{inr(p.annual_price, { decimals: false })}/year{Number(p.monthly_price) > 0 && ` (save ${Math.round((1 - Number(p.annual_price) / (Number(p.monthly_price) * 12)) * 100)}%)`}</p>}
            <p className="mt-2 text-sm text-muted">{p.description}</p>
            <p className="mt-3 text-sm"><b>{p.employee_limit ?? 'Unlimited'}</b> employees · <b>{p.user_limit ?? 'Unlimited'}</b> admin users · {p.trial_days} trial days</p>
            <ul className="mt-3 flex-1 space-y-1 text-sm">{(features.data ?? []).filter((f) => p.features.includes(f.key)).map((f) => <li key={f.key} className="flex items-center gap-2"><Check className="size-3.5 text-sage-600" />{f.label}</li>)}</ul>
            <Button className="mt-4" variant="secondary" icon={Pencil} onClick={() => setEdit({ ...p, is_custom_pricing: !!p.is_custom_pricing, is_active: !!p.is_active, is_public: !!p.is_public, monthly_price: p.monthly_price ?? '', annual_price: p.annual_price ?? '', employee_limit: p.employee_limit ?? '', user_limit: p.user_limit ?? '' })}>Edit plan</Button>
          </div>
        ))}
      </div>
      {edit && <PlanEditor plan={edit} features={features.data ?? []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </>
  );
}

function PlanEditor({ plan, features, onClose, onSaved }: { plan: any; features: any[]; onClose: () => void; onSaved: () => void }) {
  const f = useForm<any>(plan);
  const v = f.values;
  const groups = [...new Set(features.map((x) => x.group))];
  const save = () => f.submit(() => {
    const body = { ...v, monthly_price: v.is_custom_pricing ? null : String(v.monthly_price), annual_price: v.is_custom_pricing || v.annual_price === '' ? null : String(v.annual_price),
      employee_limit: v.employee_limit === '' ? null : Number(v.employee_limit), user_limit: v.user_limit === '' ? null : Number(v.user_limit) };
    return plan.id ? put(`/owner/plans/${plan.id}`, body) : post('/owner/plans', body);
  }, 'Plan saved').then((ok) => ok && onSaved());
  return (
    <Modal open onClose={onClose} size="xl" title={plan.id ? `Edit ${plan.name}` : 'New plan'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={f.busy} onClick={save}>Save plan</Button></>}>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Plan code" required value={v.code} onChange={f.set('code')} error={f.errors.code} />
          <Input label="Plan name" required value={v.name} onChange={f.set('name')} error={f.errors.name} />
          <Textarea label="Description" className="sm:col-span-2" value={v.description ?? ''} onChange={f.set('description')} />
          <div className="sm:col-span-2"><Checkbox label="Custom pricing (Enterprise — price agreed per company)" checked={v.is_custom_pricing} onChange={(x) => f.setValues({ ...v, is_custom_pricing: x })} /></div>
          {!v.is_custom_pricing && <>
            <Input label="Monthly price (₹)" type="number" value={v.monthly_price} onChange={f.set('monthly_price')} error={f.errors.monthly_price} />
            <Input label="Annual price (₹)" type="number" hint={v.monthly_price ? `12 × monthly = ${inr(Number(v.monthly_price) * 12, { decimals: false })}` : undefined} value={v.annual_price} onChange={f.set('annual_price')} />
          </>}
          <Input label="Employee limit (blank = unlimited)" type="number" value={v.employee_limit} onChange={f.set('employee_limit')} />
          <Input label="Admin user limit (blank = unlimited)" type="number" value={v.user_limit} onChange={f.set('user_limit')} />
          <Input label="Trial period (days)" type="number" value={v.trial_days} onChange={f.set('trial_days')} />
          <Input label="Display order" type="number" value={v.sort_order} onChange={f.set('sort_order')} />
          <Checkbox label="Plan enabled" checked={v.is_active} onChange={(x) => f.setValues({ ...v, is_active: x })} />
          <Checkbox label="Publicly listed" checked={v.is_public} onChange={(x) => f.setValues({ ...v, is_public: x })} />
          {plan.id && <div className="sm:col-span-2"><Alert tone="info">Changing the price applies to new assignments only. {plan.companies} existing compan{plan.companies === 1 ? 'y keeps its' : 'ies keep their'} agreed price.</Alert></div>}
          {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
        </div>
        <div><p className="label">Features</p>
          <div className="space-y-3">{groups.map((g) => (
            <div key={g} className="rounded-lg border border-line p-3"><p className="mb-2 text-xs font-semibold uppercase text-muted">{g}</p>
              <div className="grid gap-1.5 sm:grid-cols-2">{features.filter((x) => x.group === g).map((x) => <Checkbox key={x.key} label={x.label} checked={v.features.includes(x.key)} onChange={(on) => f.setValues({ ...v, features: on ? [...v.features, x.key] : v.features.filter((k: string) => k !== x.key) })} />)}</div></div>
          ))}</div>
        </div>
      </div>
    </Modal>
  );
}

function Discounts() {
  const { data, loading, reload } = useApi<any[]>('/owner/discounts');
  const plans = useApi<any[]>('/owner/plans');
  const [edit, setEdit] = useState<any>(null);
  const f = useForm<any>({});
  useEffect(() => { if (edit) f.setValues({ code: edit.code ?? '', description: edit.description ?? '', discount_type: edit.discount_type ?? 'percent', value: edit.value ?? '', plan_id: edit.plan_id ? String(edit.plan_id) : '', valid_from: edit.valid_from ?? '', valid_to: edit.valid_to ?? '', max_redemptions: edit.max_redemptions ?? '', is_active: edit.is_active ?? true }); /* eslint-disable-next-line */ }, [edit]);
  const v = f.values;
  return (
    <Card padded={false} title="Promotional discounts" subtitle="Apply a code when assigning a subscription" actions={<Button size="sm" icon={Plus} onClick={() => setEdit({})}>New discount</Button>}>
      <DataTable loading={loading} rows={data ?? []} empty={<EmptyState icon={BadgePercent} title="No discounts yet" />} columns={[
        { key: 'code', header: 'Code', render: (r) => <b className="font-mono">{r.code}</b> }, { key: 'value', header: 'Discount', render: (r) => (r.discount_type === 'percent' ? `${Number(r.value)}%` : inr(r.value)) },
        { key: 'plan_name', header: 'Plan', render: (r) => r.plan_name ?? 'Any plan' }, { key: 'valid', header: 'Valid', render: (r) => `${fdate(r.valid_from)} → ${fdate(r.valid_to)}` },
        { key: 'times_redeemed', header: 'Used', render: (r) => `${r.times_redeemed}${r.max_redemptions ? ` / ${r.max_redemptions}` : ''}` }, { key: 'is_active', header: 'Status', render: (r) => <Badge status={r.is_active ? 'active' : 'inactive'} /> },
        { key: 'a', header: '', render: (r) => <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEdit({ ...r, is_active: !!r.is_active })}>Edit</Button> }]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit discount' : 'New discount'} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { const body = { ...v, plan_id: v.plan_id ? Number(v.plan_id) : null, valid_from: v.valid_from || null, valid_to: v.valid_to || null, max_redemptions: v.max_redemptions === '' ? null : Number(v.max_redemptions), value: String(v.value) };
          if (await f.submit(() => (edit.id ? put(`/owner/discounts/${edit.id}`, body) : post('/owner/discounts', body)), 'Discount saved')) { setEdit(null); reload(); } }}>Save</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Code" required value={v.code ?? ''} onChange={f.set('code')} error={f.errors.code} />
          <Select label="Type" value={v.discount_type ?? 'percent'} onChange={f.set('discount_type')} options={[{ value: 'percent', label: 'Percentage' }, { value: 'fixed', label: 'Fixed amount (₹)' }]} />
          <Input label={v.discount_type === 'fixed' ? 'Amount (₹)' : 'Percent'} type="number" required value={v.value ?? ''} onChange={f.set('value')} error={f.errors.value} />
          <Select label="Applies to plan" value={v.plan_id ?? ''} onChange={f.set('plan_id')} placeholder="Any plan" options={(plans.data ?? []).map((p) => ({ value: p.id, label: p.name }))} />
          <Input label="Valid from" type="date" value={v.valid_from ?? ''} onChange={f.set('valid_from')} />
          <Input label="Valid until" type="date" value={v.valid_to ?? ''} onChange={f.set('valid_to')} />
          <Input label="Max redemptions" type="number" value={v.max_redemptions ?? ''} onChange={f.set('max_redemptions')} />
          <div className="pt-6"><Checkbox label="Active" checked={!!v.is_active} onChange={(x) => f.setValues({ ...v, is_active: x })} /></div>
          <Input label="Description" className="sm:col-span-2" value={v.description ?? ''} onChange={f.set('description')} />
          {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
        </div>
      </Modal>
    </Card>
  );
}

export { titleCase };
