import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, CalendarCheck, FileText, LogIn, Receipt, UserPlus, Users, Wallet, CalendarDays } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { fdate, titleCase } from '../../lib/format';
import { Card, EmptyState, PageHeader, Spinner, StatCard } from '../../components/ui';
import { useRange } from '../shared';

export default function Usage() {
  const { qs, control } = useRange('30d');
  const { data, loading } = useApi<any>(`/owner/usage?${qs}`);
  return (
    <div className="space-y-4">
      <PageHeader title="Product Usage" subtitle="How your company uses PayOre. Counters only — no employee or payroll content is collected." />
      {control}
      {loading && !data ? <Spinner /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Daily active users (today)" value={data.dau} icon={Activity} tone="tomato" />
            <StatCard label="Monthly active users (30 days)" value={data.mau} icon={Users} />
            <StatCard label="Sign-ins" value={data.totals.logins} icon={LogIn} tone="ink" />
            <StatCard label="Employees added" value={data.totals.employees_added} icon={UserPlus} tone="ink" />
            <StatCard label="Payroll runs completed" value={data.totals.payroll_runs} icon={Wallet} tone="ink" />
            <StatCard label="Payslips generated" value={data.totals.payslips} icon={FileText} tone="ink" />
            <StatCard label="Attendance records" value={data.totals.attendance} icon={CalendarCheck} tone="ink" />
            <StatCard label="Leave requests / reimbursements" value={`${data.totals.leave_requests} / ${data.totals.reimbursements}`} icon={Receipt} tone="ink" />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Daily active users" className="lg:col-span-2">
              {data.daily.length ? <div className="h-64"><ResponsiveContainer width="100%" height="100%"><AreaChart data={data.daily.map((x: any) => ({ ...x, label: fdate(x.date).slice(0, 5) }))}>
                <CartesianGrid stroke="#E3E0D5" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={30} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ borderRadius: 10, fontSize: 12 }} />
                <Area dataKey="users" name="Users" stroke="#566A42" fill="#9CAF88" fillOpacity={0.35} />
              </AreaChart></ResponsiveContainer></div> : <EmptyState icon={CalendarDays} title="No activity in this period" />}
            </Card>
            <Card title="Most-used modules">
              {data.modules.length ? <div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.modules.slice(0, 10).map((m: any) => ({ ...m, module: titleCase(m.module) }))} layout="vertical" margin={{ left: 10 }}>
                <XAxis type="number" hide /><YAxis type="category" dataKey="module" width={90} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ borderRadius: 10, fontSize: 12 }} /><Bar dataKey="hits" fill="#9CAF88" radius={[0, 6, 6, 0]} barSize={14} />
              </BarChart></ResponsiveContainer></div> : <EmptyState title="No module usage yet" />}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
