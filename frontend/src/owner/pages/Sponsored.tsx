import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpCircle, CalendarPlus, Gift, History, Pause, Pencil, Play, Ban } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { get, post, put, qs } from '../../lib/api';
import { fdate, fdatetime, inr, titleCase, todayIST } from '../../lib/format';
import { useForm } from '../../components/common';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, EmptyState, Input, Modal, PageHeader, Select, StatCard, cx } from '../../components/ui';
import { AssignSubscriptionDialog, GrantFreeAccessDialog, SubBadge } from '../shared';

const DUR = [['7d', '7 days'], ['30d', '30 days'], ['3m', '3 months'], ['6m', '6 months'], ['1y', '1 year'], ['lifetime', 'Lifetime'], ['custom', 'Custom date']];

export default function Sponsored() {
  const nav = useNavigate();
  const [status, setStatus] = useState('');
  const { data, loading, reload } = useApi<any[]>(`/owner/sponsorships${qs({ status })}`);
  const [grant, setGrant] = useState(false);
  const [act, setAct] = useState<{ kind: 'extend' | 'change' | 'history' | 'suspend' | 'resume' | 'revoke' | 'convert'; sp: any } | null>(null);
  const active = (data ?? []).filter((s) => s.status === 'active');
  const monthly = active.reduce((a, s) => a + Number(s.monthly_value), 0);
  return (
    <div>
      <PageHeader title="My Sponsored Companies" subtitle="Companies you personally give free access to. Never charged, never counted as revenue." actions={<Button icon={Gift} onClick={() => setGrant(true)}>+ Grant free access</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active sponsored companies" value={active.length} icon={Gift} tone="tomato" />
        <StatCard label="Complimentary value / month" value={inr(monthly, { decimals: false })} icon={Gift} hint="tracked separately from revenue" />
        <StatCard label="Lifetime grants" value={active.filter((s) => !s.expiry_date).length} icon={Gift} tone="ink" />
        <StatCard label="Ending in 30 days" value={active.filter((s) => s.expiry_date && s.expiry_date <= new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)).length} icon={Gift} tone="ink" />
      </div>
      <Card padded={false} actions={<Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={['active', 'suspended', 'expired', 'revoked', 'converted'].map((s) => ({ value: s, label: titleCase(s) }))} />}>
        <DataTable loading={loading} rows={data ?? []} pageSize={20} empty={<EmptyState icon={Gift} title="You have not sponsored any company yet" action={<Button icon={Gift} onClick={() => setGrant(true)}>+ Grant free access</Button>} />} columns={[
          { key: 'company', header: 'Company', render: (r) => <button className="text-left" onClick={() => nav(`/owner/companies/${r.company_id}`)}><p className="font-medium hover:underline">{r.company}</p><p className="text-xs text-muted">{r.company_code} · {r.employees} employees</p></button> },
          { key: 'status', header: 'Status', render: (r) => (r.status === 'active' ? <SubBadge status="owner_sponsored" /> : <Badge status={r.status} />) },
          { key: 'plan_name', header: 'Equivalent plan' }, { key: 'features', header: 'Features', render: (r) => `${JSON.parse(r.features).length} enabled` },
          { key: 'limits', header: 'Limits', render: (r) => `${r.employee_limit ?? '∞'} emp · ${r.user_limit ?? '∞'} admins` },
          { key: 'expiry_date', header: 'Access', render: (r) => <span>{fdate(r.start_date)} → <b>{r.expiry_date ? fdate(r.expiry_date) : 'Lifetime'}</b></span> },
          { key: 'monthly_value', header: 'Value / month', align: 'right', render: (r) => inr(r.monthly_value) },
          { key: 'note', header: 'Note', className: 'max-w-[180px] truncate', render: (r) => r.note ?? '—' },
          { key: 'a', header: '', render: (r) => <div className="flex flex-wrap gap-1">
            {['active', 'suspended', 'expired'].includes(r.status) && <Button size="sm" variant="secondary" icon={CalendarPlus} onClick={() => setAct({ kind: 'extend', sp: r })} aria-label="Extend">Extend</Button>}
            {['active', 'suspended'].includes(r.status) && <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setAct({ kind: 'change', sp: r })} aria-label="Change" />}
            {r.status === 'active' && <Button size="sm" variant="ghost" icon={Pause} onClick={() => setAct({ kind: 'suspend', sp: r })} aria-label="Suspend" />}
            {r.status === 'suspended' && <Button size="sm" variant="ghost" icon={Play} onClick={() => setAct({ kind: 'resume', sp: r })} aria-label="Resume" />}
            {['active', 'suspended', 'expired'].includes(r.status) && <Button size="sm" variant="ghost" icon={ArrowUpCircle} onClick={() => setAct({ kind: 'convert', sp: r })} aria-label="Convert to paid" title="Convert to paid" />}
            {['active', 'suspended'].includes(r.status) && <Button size="sm" variant="ghost" icon={Ban} onClick={() => setAct({ kind: 'revoke', sp: r })} aria-label="Revoke" />}
            <Button size="sm" variant="ghost" icon={History} onClick={() => setAct({ kind: 'history', sp: r })} aria-label="History" />
          </div> },
        ]} />
      </Card>
      <GrantFreeAccessDialog open={grant} onClose={() => setGrant(false)} onDone={reload} />
      {act?.kind === 'extend' && <ExtendDialog sp={act.sp} onClose={() => setAct(null)} onDone={reload} />}
      {act?.kind === 'change' && <ChangeDialog sp={act.sp} onClose={() => setAct(null)} onDone={reload} />}
      {act?.kind === 'history' && <HistoryDialog sp={act.sp} onClose={() => setAct(null)} />}
      {act?.kind === 'convert' && <AssignSubscriptionDialog open onClose={() => setAct(null)} companyId={act.sp.company_id} companyName={act.sp.company} convertSponsorshipId={act.sp.id} onDone={reload} />}
      {(act?.kind === 'suspend' || act?.kind === 'resume' || act?.kind === 'revoke') && (
        <ConfirmDialog open onClose={() => setAct(null)} title={`${titleCase(act.kind)} free access · ${act.sp.company}`} danger={act.kind !== 'resume'} requireReason={act.kind === 'revoke'} confirmLabel={titleCase(act.kind)}
          message={act.kind === 'suspend' ? 'The company falls back to its own subscription until you resume.' : act.kind === 'resume' ? 'Free access is restored.' : 'Free access ends permanently. You can grant it again later.'}
          onConfirm={async (reason) => { await post(`/owner/sponsorships/${act.sp.id}/${act.kind}`, { reason: reason || null }); reload(); }} />
      )}
    </div>
  );
}

function ExtendDialog({ sp, onClose, onDone }: { sp: any; onClose: () => void; onDone: () => void }) {
  const f = useForm({ duration: '3m', custom_expiry: '' });
  return (
    <Modal open onClose={onClose} title={`Extend free access · ${sp.company}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={f.busy} onClick={async () => { if (await f.submit(() => post(`/owner/sponsorships/${sp.id}/extend`, { duration: f.values.duration, custom_expiry: f.values.duration === 'custom' ? f.values.custom_expiry : null }), 'Free access extended')) { onClose(); onDone(); } }}>Extend</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-muted">Current expiry: <b>{sp.expiry_date ? fdate(sp.expiry_date) : 'Lifetime'}</b>. The extension is added after it.</p>
        <div className="grid grid-cols-2 gap-2">{DUR.map(([k, l]) => <button key={k} onClick={() => f.setValues({ ...f.values, duration: k })} className={cx('rounded-lg border px-3 py-2 text-sm', f.values.duration === k ? 'border-tomato-500 bg-tomato-50 font-medium text-tomato-700' : 'border-line hover:bg-cream')}>{l}</button>)}</div>
        {f.values.duration === 'custom' && <Input label="New expiry date" type="date" min={todayIST()} value={f.values.custom_expiry} onChange={f.set('custom_expiry')} />}
        {f.formError && <Alert tone="danger">{f.formError}</Alert>}
      </div>
    </Modal>
  );
}

function ChangeDialog({ sp, onClose, onDone }: { sp: any; onClose: () => void; onDone: () => void }) {
  const plans = useApi<any[]>('/owner/plans'); const features = useApi<any[]>('/owner/features');
  const f = useForm<any>({ plan_id: String(sp.plan_id), features: JSON.parse(sp.features), employee_limit: sp.employee_limit ?? '', user_limit: sp.user_limit ?? '', monthly_value: sp.monthly_value, note: sp.note ?? '' });
  const v = f.values;
  return (
    <Modal open onClose={onClose} size="lg" title={`Upgrade / change free access · ${sp.company}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={f.busy} onClick={async () => { if (await f.submit(() => put(`/owner/sponsorships/${sp.id}`, { plan_id: Number(v.plan_id), features: v.features, employee_limit: v.employee_limit === '' ? null : Number(v.employee_limit), user_limit: v.user_limit === '' ? null : Number(v.user_limit), monthly_value: String(v.monthly_value), note: v.note || null }), 'Sponsored access updated')) { onClose(); onDone(); } }}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Equivalent plan" value={v.plan_id} onChange={f.set('plan_id')} options={(plans.data ?? []).map((p) => ({ value: p.id, label: p.name }))} />
        <Input label="Value per month (₹)" type="number" value={v.monthly_value} onChange={f.set('monthly_value')} />
        <Input label="Employee limit (blank = unlimited)" type="number" value={v.employee_limit} onChange={f.set('employee_limit')} />
        <Input label="Admin user limit (blank = unlimited)" type="number" value={v.user_limit} onChange={f.set('user_limit')} />
        <div className="sm:col-span-2"><p className="label">Features</p><div className="grid gap-1.5 sm:grid-cols-3">{(features.data ?? []).map((x) => <Checkbox key={x.key} label={x.label} checked={v.features.includes(x.key)} onChange={(on) => f.setValues({ ...v, features: on ? [...v.features, x.key] : v.features.filter((k: string) => k !== x.key) })} />)}</div></div>
        <Input label="Note" className="sm:col-span-2" value={v.note} onChange={f.set('note')} />
        {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
      </div>
    </Modal>
  );
}

function HistoryDialog({ sp, onClose }: { sp: any; onClose: () => void }) {
  const [items, setItems] = useState<any[] | null>(null);
  useEffect(() => { get(`/owner/sponsorships/${sp.id}/history`).then(setItems); }, [sp.id]);
  return (
    <Modal open onClose={onClose} title={`Sponsored access history · ${sp.company}`}>
      {!items ? <p className="text-sm text-muted">Loading…</p> : (
        <ol className="relative space-y-3 border-l border-line pl-5 text-sm">{items.map((h) => {
          const d = h.details ? JSON.parse(h.details) : {};
          return <li key={h.id}><span className="absolute -left-1.5 mt-1 size-3 rounded-full border-2 border-white bg-tomato-500" /><b>{titleCase(h.action)}</b> · {h.owner_name ?? 'System'}<p className="text-xs text-muted">{fdatetime(h.created_at)}</p>
            <p className="text-xs text-muted">{Object.entries(d).filter(([k]) => !['before', 'after'].includes(k)).map(([k, val]) => `${titleCase(k)}: ${Array.isArray(val) ? val.join(', ') : val}`).join(' · ')}</p></li>;
        })}</ol>
      )}
    </Modal>
  );
}
