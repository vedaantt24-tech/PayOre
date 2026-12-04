import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CreditCard, Pencil } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { qs } from '../../lib/api';
import { fdate, inr, titleCase } from '../../lib/format';
import { Button, Card, DataTable, EmptyState, PageHeader, SearchInput, Select } from '../../components/ui';
import { AssignSubscriptionDialog, SubBadge } from '../shared';

export default function Subscriptions() {
  const nav = useNavigate();
  const [status, setStatus] = useState(''); const [plan, setPlan] = useState(''); const [q, setQ] = useState('');
  const plans = useApi<any[]>('/owner/plans');
  const { data, loading, reload } = useApi<any[]>(`/owner/subscriptions${qs({ status, plan, q })}`);
  const [edit, setEdit] = useState<any>(null);
  return (
    <div>
      <PageHeader title="Subscriptions" subtitle="Assign, upgrade, downgrade, extend or cancel. Agreed prices stay locked per company." />
      <Card padded={false} actions={<>
        <SearchInput value={q} onChange={setQ} placeholder="Company" />
        <Select value={plan} onChange={(e) => setPlan(e.target.value)} placeholder="All plans" options={(plans.data ?? []).map((p) => ({ value: p.code, label: p.name }))} />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={['free', 'trial', 'active', 'past_due', 'expired', 'cancelled', 'suspended', 'owner_sponsored'].map((s) => ({ value: s, label: s === 'owner_sponsored' ? 'Owner sponsored' : titleCase(s) }))} /></>}>
        <DataTable loading={loading} rows={data ?? []} pageSize={25} onRowClick={(r) => nav(`/owner/companies/${r.company_id}`)} empty={<EmptyState icon={CreditCard} title="No subscriptions match" />} columns={[
          { key: 'company', header: 'Company', sortable: true, render: (r) => <div><p className="font-medium">{r.company}</p><p className="text-xs text-muted">{r.company_code}</p></div> },
          { key: 'plan_name', header: 'Plan', sortable: true }, { key: 'agreed_price', header: 'Price', align: 'right', sortable: true, render: (r) => (Number(r.agreed_price) ? inr(r.agreed_price) : '—') },
          { key: 'billing_cycle', header: 'Type', render: (r) => titleCase(r.billing_cycle) }, { key: 'start_date', header: 'Start', render: (r) => fdate(r.start_date) },
          { key: 'expiry_date', header: 'Expiry', sortable: true, render: (r) => fdate(r.expiry_date) }, { key: 'renewal_date', header: 'Renewal', render: (r) => fdate(r.renewal_date) },
          { key: 'status', header: 'Status', render: (r) => <SubBadge status={r.status} sponsored={!!r.sponsorship_id} /> },
          { key: 'balance_due', header: 'Payment', render: (r) => (Number(r.balance_due) > 0 ? <span className="text-tomato-600">{inr(r.balance_due)} due{r.next_due ? ` ${fdate(r.next_due)}` : ''}</span> : <span className="text-sage-700">Up to date</span>) },
          { key: 'employees', header: 'Employees', align: 'right' }, { key: 'users', header: 'Users', align: 'right' },
          { key: 'a', header: '', render: (r) => <Button size="sm" variant="secondary" icon={Pencil} onClick={(e) => { e.stopPropagation(); setEdit(r); }}>Change</Button> },
        ]} />
      </Card>
      {edit && <AssignSubscriptionDialog open onClose={() => setEdit(null)} companyId={edit.company_id} companyName={edit.company} current={edit} onDone={reload} />}
    </div>
  );
}
