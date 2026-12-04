import { useNavigate } from 'react-router-dom';
import { Activity, Building2, CalendarCheck, FileText, LogIn, UserCog, Users, Wallet } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { fdatetime, monthLabel, titleCase } from '../../lib/format';
import { Badge, Card, EmptyState, ErrorState, PageHeader, Spinner, StatCard } from '../../components/ui';
import { useRange } from '../shared';
import CompanySetup from './CompanySetup';

function Stat({ label, value, sub }: { label: string; value: any; sub?: string }) {
  return <div className="rounded-lg bg-cream p-3"><p className="text-[11px] font-medium text-muted">{label}</p><p className="text-lg font-semibold tabular-nums">{value}</p>{sub && <p className="text-[11px] text-muted">{sub}</p>}</div>;
}

export default function Overview() {
  const { qs, control } = useRange('30d');
  const { data: d, loading, error, reload } = useApi<any>(`/owner/overview?${qs}`);
  const nav = useNavigate();
  if (loading && !d) return <Spinner />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (d.setupRequired) return (
    <div className="space-y-5">
      <PageHeader title="Owner Control Center" subtitle="Welcome. PayOre has not been set up for your company yet." />
      <CompanySetup onDone={reload} />
    </div>
  );
  const u = d.users; const e = d.employees; const t = d.usage.totals; const p = d.payroll;
  return (
    <div className="space-y-5">
      <PageHeader title="Owner Control Center" subtitle={`${d.company.name} · ${d.range.label}`} />
      {control}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active employees" value={e.active} icon={Users} tone="tomato" hint={`${e.newInRange} added · ${e.total} on record`} />
        <StatCard label="User accounts" value={u.total} icon={UserCog} hint={`${u.active} active · ${u.pendingInvitations} not yet signed in`} />
        <StatCard label="Payroll runs" value={p.total} icon={Wallet} tone="ink" hint={`${p.finalized} finalized · ${p.open} in progress`} />
        <StatCard label="Active users (30 days)" value={d.usage.mau} icon={Activity} tone="ink" hint={`${d.usage.dau} today`} onClick={() => nav('/owner/usage')} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Company" actions={<Badge tone={d.company.status === 'active' ? 'green' : 'red'}>{titleCase(d.company.status)}</Badge>}>
          <div className="space-y-1 text-sm">
            <p className="text-lg font-semibold">{d.company.name}</p>
            <p className="text-muted">Company ID {d.company.company_code}</p>
            <p className="text-muted">Last activity: {d.company.last_activity_at ? fdatetime(d.company.last_activity_at) : 'not yet'}</p>
            <button className="mt-2 inline-flex items-center gap-1 font-medium text-tomato-600 hover:underline" onClick={() => nav('/owner/company')}><Building2 className="size-4" />Company profile</button>
          </div>
        </Card>
        <Card title="Users by role">
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Super admins" value={u.admins} /><Stat label="HR" value={u.hr} /><Stat label="Finance" value={u.finance} />
            <Stat label="Managers" value={u.managers} /><Stat label="Employee logins" value={u.employees} /><Stat label="Inactive" value={u.inactive} />
          </div>
        </Card>
        <Card title={`Activity · ${d.range.label}`}>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Sign-ins" value={t.logins} /><Stat label="Payslips generated" value={t.payslips} />
            <Stat label="Attendance records" value={t.attendance} /><Stat label="Leave requests" value={t.leave_requests} />
          </div>
        </Card>
      </div>
      <Card title="Recent payroll runs" subtitle="Status and headcount only" padded={false}>
        {p.recent.length ? <ul className="divide-y divide-line">{p.recent.map((r: any) => (
          <li key={r.id} className="flex items-center justify-between px-4 py-2 text-sm"><span className="flex items-center gap-2"><CalendarCheck className="size-4 text-sage-600" />{monthLabel(r.period_month)}</span>
            <span className="flex items-center gap-3 text-muted"><span>{r.employees} employees</span><Badge status={r.status}>{titleCase(r.status)}</Badge></span></li>
        ))}</ul> : <EmptyState icon={FileText} title="No payroll runs yet" />}
      </Card>
      <p className="flex items-center justify-center gap-1 text-center text-[11px] text-muted"><LogIn className="size-3" />Figures are counts only. Salaries and personal data stay inside the company workspace.</p>
    </div>
  );
}
