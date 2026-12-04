import { Building2, LogIn, Users } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { fdate, fdatetime, titleCase } from '../../lib/format';
import { Badge, Card, DataTable, EmptyState, ErrorState, PageHeader, Spinner, StatCard } from '../../components/ui';
import CompanySetup from './CompanySetup';

export default function CompanyProfile() {
  const { data: c, loading, error, reload } = useApi<any>('/owner/company');
  if (loading && !c) return <Spinner />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (c.setupRequired) return <div className="space-y-5"><PageHeader title="Company" /><CompanySetup onDone={reload} /></div>;
  const addr = [c.address_line1, c.address_line2, c.city, c.state, c.pincode].filter(Boolean).join(', ');
  const row = (label: string, value: any) => <div className="flex justify-between gap-4 border-b border-line py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value || '—'}</span></div>;
  return (
    <div className="space-y-5">
      <PageHeader title={c.name} subtitle={`Company ID ${c.company_code} · set up ${fdate(c.created_at?.slice(0, 10))}`} actions={<Badge tone={c.status === 'active' ? 'green' : 'red'}>{titleCase(c.status)}</Badge>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active employees" value={c.totals.employees_active} icon={Users} tone="tomato" hint={`${c.totals.employees_all} on record`} />
        <StatCard label="User accounts" value={c.totals.users} icon={Building2} hint={`${c.activeUsers30} active in 30 days`} />
        <StatCard label="Sign-ins (30 days)" value={c.usage30.logins} icon={LogIn} tone="ink" />
        <StatCard label="Payslips (30 days)" value={c.usage30.payslips} icon={Building2} tone="ink" hint={`${c.usage30.payroll_runs} payroll runs`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Company profile" subtitle="Edited by the company administrator in Settings → Company">
          {row('Legal name', c.legal_name)}{row('Address', addr)}{row('Email', c.email)}{row('Phone', c.phone)}
          {row('GSTIN', c.gstin)}{row('PAN', c.pan)}{row('TAN', c.tan)}{row('PF registration', c.pf_registration)}{row('ESI registration', c.esi_registration)}
        </Card>
        <Card title="Super administrators" padded={false}>
          <DataTable rows={c.admins} empty={<EmptyState title="No administrators" />} columns={[
            { key: 'full_name', header: 'Name' }, { key: 'email', header: 'Email' },
            { key: 'last_login_at', header: 'Last sign-in', render: (r) => (r.last_login_at ? fdatetime(r.last_login_at) : 'Never') },
            { key: 'is_active', header: 'Status', render: (r) => <Badge tone={r.is_active ? 'green' : 'gray'}>{r.is_active ? 'Active' : 'Inactive'}</Badge> }]} />
        </Card>
      </div>
    </div>
  );
}
