import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Plus } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { post, qs } from '../../lib/api';
import { fdate, inr } from '../../lib/format';
import { useForm } from '../../components/common';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Input, Modal, PageHeader, Pagination, SearchInput, Select, Spinner } from '../../components/ui';
import { SubBadge } from '../shared';

export default function Companies() {
  const nav = useNavigate();
  const [q, setQ] = useState(''); const [dq, setDq] = useState('');
  const [status, setStatus] = useState(''); const [plan, setPlan] = useState(''); const [sub, setSub] = useState(''); const [page, setPage] = useState(1);
  useEffect(() => { const t = setTimeout(() => { setDq(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const plans = useApi<any[]>('/owner/plans');
  const { data, loading, error, reload } = useApi<any>(`/owner/companies${qs({ q: dq, status, plan, sub_status: sub, page })}`);
  const [create, setCreate] = useState(false);
  const [created, setCreated] = useState<any>(null);
  const f = useForm({ companyName: '', adminName: '', adminEmail: '', phone: '' });
  return (
    <div>
      <PageHeader title="Companies" subtitle="Every registered customer company" actions={<Button icon={Plus} onClick={() => setCreate(true)}>Create company</Button>} />
      <Card padded={false}>
        <div className="grid gap-3 border-b border-line p-4 md:grid-cols-4">
          <SearchInput value={q} onChange={setQ} placeholder="Name, company ID or email" />
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} placeholder="All account statuses" options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'suspended', label: 'Suspended' }]} />
          <Select value={plan} onChange={(e) => { setPlan(e.target.value); setPage(1); }} placeholder="All plans" options={(plans.data ?? []).map((p) => ({ value: p.code, label: p.name }))} />
          <Select value={sub} onChange={(e) => { setSub(e.target.value); setPage(1); }} placeholder="All subscription statuses" options={['free', 'trial', 'active', 'past_due', 'expired', 'cancelled', 'suspended', 'owner_sponsored'].map((s) => ({ value: s, label: s === 'owner_sponsored' ? 'Owner sponsored' : s.replace('_', ' ') }))} />
        </div>
        {loading && !data ? <Spinner /> : error ? <ErrorState message={error} onRetry={reload} /> : !data.data.length ? <EmptyState icon={Building2} title="No companies found" /> : (
          <>
            <div className="overflow-x-auto"><table className="min-w-full">
              <thead className="border-b border-line bg-cream/70"><tr>{['Company', 'Registered', 'Plan', 'Subscription', 'Employees', 'Users', 'Collected', 'Account'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">{data.data.map((c: any) => (
                <tr key={c.id} className="cursor-pointer hover:bg-sage-50" onClick={() => nav(`/owner/companies/${c.id}`)}>
                  <td className="td"><p className="font-medium">{c.name}</p><p className="text-xs text-muted">{c.company_code} · {c.email ?? '—'}</p></td>
                  <td className="td">{fdate(c.created_at)}</td>
                  <td className="td">{c.plan}{Number(c.agreed_price) > 0 && <span className="block text-xs text-muted">{inr(c.agreed_price, { decimals: false })} / {c.billing_cycle}</span>}</td>
                  <td className="td"><SubBadge status={c.sub_status} sponsored={!!c.sponsorship_id} />{(c.sponsor_expiry || c.expiry_date) && <span className="block text-[11px] text-muted">until {fdate(c.sponsorship_id ? c.sponsor_expiry : c.expiry_date)}</span>}</td>
                  <td className="td num">{c.employees}</td><td className="td num">{c.users}</td><td className="td num">{inr(c.collected, { decimals: false })}</td>
                  <td className="td"><Badge status={c.status} /></td>
                </tr>
              ))}</tbody>
            </table></div>
            <Pagination page={data.page} pages={Math.max(1, Math.ceil(data.total / data.pageSize))} total={data.total} onChange={setPage} />
          </>
        )}
      </Card>
      <Modal open={create} onClose={() => setCreate(false)} title="Create a customer company" footer={<><Button variant="secondary" onClick={() => setCreate(false)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { const r = await f.submit(() => post('/owner/companies', { ...f.values, phone: f.values.phone || null }), 'Company created'); if (r) { setCreate(false); setCreated(r); reload(); } }}>Create</Button></>}>
        <div className="space-y-3">
          <Input label="Company name" required value={f.values.companyName} onChange={f.set('companyName')} error={f.errors.companyName} />
          <Input label="Administrator name" required value={f.values.adminName} onChange={f.set('adminName')} error={f.errors.adminName} />
          <Input label="Administrator email" type="email" required value={f.values.adminEmail} onChange={f.set('adminEmail')} error={f.errors.adminEmail} />
          <Input label="Phone" value={f.values.phone} onChange={f.set('phone')} />
          <p className="text-xs text-muted">The company starts on the default registration plan. You can change its plan or grant free access afterwards.</p>
          {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        </div>
      </Modal>
      <Modal open={!!created} onClose={() => setCreated(null)} title="Company created" footer={<Button onClick={() => nav(`/owner/companies/${created.companyId}`)}>Open company</Button>}>
        <div className="space-y-3 text-sm"><p>Company <b>{created?.companyCode}</b> was created.</p>
          <Alert tone="warning" title="Administrator temporary password (shown once)"><code className="mt-1 block rounded bg-white px-2 py-1 font-mono text-base text-ink">{created?.tempPassword}</code></Alert>
          <p className="text-muted">Share it privately. The administrator must change it at first sign-in.</p></div>
      </Modal>
    </div>
  );
}
