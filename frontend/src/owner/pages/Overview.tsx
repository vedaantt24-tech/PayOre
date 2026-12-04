import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Building2, CreditCard, Gift, HandCoins, IndianRupee, Plus, Receipt, TrendingUp, UserCheck, Users, Wallet, AlertTriangle, Undo2, BadgePercent } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { compactInr, fdate, fdatetime, inr, monthLabel, titleCase } from '../../lib/format';
import { Button, Card, EmptyState, ErrorState, PageHeader, Spinner, StatCard } from '../../components/ui';
import { GrantFreeAccessDialog, RecordPaymentDialog, SubBadge, useRange } from '../shared';

const COLORS = ['#9CAF88', '#566A42', '#E8412C', '#B4C3A4', '#3F4E30', '#EE6A58'];
const tip = { contentStyle: { borderRadius: 10, fontSize: 12, borderColor: '#E3E0D5' } };

function Stat({ label, value, sub }: { label: string; value: any; sub?: string }) {
  return <div className="rounded-lg bg-cream p-3"><p className="text-[11px] font-medium text-muted">{label}</p><p className="text-lg font-semibold tabular-nums">{value}</p>{sub && <p className="text-[11px] text-muted">{sub}</p>}</div>;
}

export default function Overview() {
  const { qs, control } = useRange('30d');
  const { data: d, loading, error, reload } = useApi<any>(`/owner/overview?${qs}`);
  const nav = useNavigate();
  const [dlg, setDlg] = useState<'grant' | 'pay' | null>(null);
  if (loading && !d) return <Spinner />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const r = d.revenue; const c = d.companies; const u = d.users; const e = d.employees;
  return (
    <div className="space-y-5">
      <PageHeader title="Owner Control Center" subtitle={`Your PayOre business · ${d.range.label}`} actions={<>
        <Button variant="secondary" icon={Plus} onClick={() => setDlg('pay')}>Record payment</Button>
        <Button icon={Gift} onClick={() => setDlg('grant')}>+ Grant free access</Button></>} />
      {control}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Net collected revenue (all time)" value={inr(r.netCollectedAllTime, { decimals: false })} icon={IndianRupee} tone="tomato" hint={`${inr(r.netCollected, { decimals: false })} in ${d.range.label.toLowerCase()}`} onClick={() => nav('/owner/finance')} />
        <StatCard label="MRR · ARR" value={inr(r.mrr, { decimals: false })} icon={TrendingUp} hint={`ARR ${inr(r.arr, { decimals: false })}`} />
        <StatCard label="Registered companies" value={c.total} icon={Building2} hint={`${c.newInRange} new · ${c.active} active`} onClick={() => nav('/owner/companies')} />
        <StatCard label="Employees managed" value={e.active} icon={Users} tone="ink" hint={`${e.newInRange} added · ${u.total} user accounts`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Revenue (last 12 months)" subtitle="Collected and refunded. Unpaid invoices are not revenue." className="lg:col-span-2">
          <div className="h-64" role="img" aria-label="Monthly revenue chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={d.breakdown.monthly}>
                <CartesianGrid stroke="#E3E0D5" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6B7262' }} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={(v) => compactInr(v)} tick={{ fontSize: 11, fill: '#6B7262' }} tickLine={false} axisLine={false} width={60} />
                <Tooltip {...tip} formatter={(v: any, n: any) => [inr(v), n === 'net' ? 'Net collected' : n === 'invoiced' ? 'Invoiced' : titleCase(n)]} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="net" name="Net collected" fill="#9CAF88" radius={[4, 4, 0, 0]} />
                <Bar dataKey="invoiced" name="Invoiced" fill="#E8412C" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Money overview" subtitle={d.range.label}>
          <div className="space-y-2 text-sm">
            {[[Wallet, 'Money collected', r.collected, 'text-ink'], [Undo2, 'Refunds', r.refunds, 'text-tomato-600'], [IndianRupee, 'Net collected revenue', r.netCollected, 'font-semibold'],
              [Receipt, 'Pending (unpaid invoices)', r.pending, 'text-ink'], [AlertTriangle, `Overdue (${r.overdueCount})`, r.overdue, 'text-tomato-600'], [BadgePercent, 'Discounts given', r.discounts, 'text-ink'],
              [Gift, 'Complimentary access value', r.complimentaryValue, 'text-sage-700']].map(([Icon, l, v, cls]: any) => (
              <div key={l} className="flex items-center justify-between rounded-lg bg-cream px-3 py-2"><span className="flex items-center gap-2 text-muted"><Icon className="size-4" />{l}</span><span className={`tabular-nums ${cls}`}>{inr(v)}</span></div>
            ))}
            <p className="text-[11px] text-muted">This month {inr(r.revenueThisMonth)} · This year {inr(r.revenueThisYear)}. Sponsored access is never counted as earnings.</p>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Companies">
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Paying" value={c.paying} /><Stat label="Free plan" value={c.freePlan} /><Stat label="Sponsored" value={c.sponsored} />
            <Stat label="Trial" value={c.trial} /><Stat label="Inactive" value={c.inactive} /><Stat label="Suspended" value={c.suspended} />
            <Stat label="New" value={c.newInRange} sub={d.range.label} /><Stat label="Active (30d)" value={c.activeLast30Days} sub="used the app" /><Stat label="Lapsed" value={c.lapsed} sub="expired/cancelled" />
          </div>
        </Card>
        <Card title="Users">
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Total" value={u.total} /><Stat label="Active" value={u.active} /><Stat label="Inactive" value={u.inactive} />
            <Stat label="Company admins" value={u.admins} /><Stat label="HR users" value={u.hr} /><Stat label="Finance users" value={u.finance} />
            <Stat label="Managers" value={u.managers} /><Stat label="Employee logins" value={u.employees} /><Stat label="Pending invites" value={u.pendingInvitations} sub={`${u.suspended} suspended`} />
          </div>
        </Card>
        <Card title="Companies by plan">
          {d.plans.some((p: any) => Number(p.companies) > 0) ? (
            <div className="h-56"><ResponsiveContainer width="100%" height="100%"><PieChart>
              <Pie data={d.plans.filter((p: any) => Number(p.companies) > 0).map((p: any) => ({ ...p, companies: Number(p.companies) }))} dataKey="companies" nameKey="name" innerRadius={45} outerRadius={80} paddingAngle={2}>
                {d.plans.map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Pie><Tooltip {...tip} /><Legend wrapperStyle={{ fontSize: 12 }} /></PieChart></ResponsiveContainer></div>
          ) : <EmptyState icon={CreditCard} title="No subscriptions yet" />}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Employees by company" padded={false}>
          {d.employees.byCompany.length ? <ul className="divide-y divide-line">{d.employees.byCompany.slice(0, 8).map((x: any) => (
            <li key={x.id}><button onClick={() => nav(`/owner/companies/${x.id}`)} className="flex w-full items-center justify-between px-4 py-2 text-sm hover:bg-cream"><span>{x.name}</span><span className="tabular-nums text-muted">{x.employees}</span></button></li>
          ))}</ul> : <EmptyState title="No companies yet" />}
        </Card>
        <Card title="Expiring in 30 days" padded={false}>
          {d.expiring.length ? <ul className="divide-y divide-line">{d.expiring.map((x: any) => (
            <li key={x.id}><button onClick={() => nav(`/owner/companies/${x.id}`)} className="flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm hover:bg-cream"><span>{x.name}<span className="block text-xs text-muted">{x.plan}</span></span><span className="text-right text-xs"><SubBadge status={x.status} /><span className="block text-muted">{fdate(x.expiry_date)}</span></span></button></li>
          ))}</ul> : <EmptyState icon={UserCheck} title="Nothing expiring soon" />}
        </Card>
        <Card title="Recent customer activity" padded={false}>
          {d.recent.length ? <ul className="divide-y divide-line">{d.recent.map((x: any) => (
            <li key={x.id}><button onClick={() => nav(`/owner/companies/${x.company_id}`)} className="block w-full px-4 py-2 text-left text-sm hover:bg-cream"><span className="font-medium">{x.company}</span> · {titleCase(x.action)}{x.plan ? ` (${x.plan})` : ''}<span className="block text-[11px] text-muted">{fdatetime(x.created_at)}</span></button></li>
          ))}</ul> : <EmptyState icon={HandCoins} title="No activity yet" />}
        </Card>
      </div>

      <Card title="Newest companies" padded={false}>
        {d.newest.length ? <div className="grid divide-y divide-line sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-3">{d.newest.map((x: any) => (
          <button key={x.id} onClick={() => nav(`/owner/companies/${x.id}`)} className="px-4 py-3 text-left text-sm hover:bg-cream"><p className="font-medium">{x.name}</p><p className="text-xs text-muted">{x.company_code} · {fdate(x.created_at)} · {x.registration_source === 'self' ? 'Self-registered' : x.registration_source === 'owner' ? 'Created by you' : 'Migrated'}</p></button>
        ))}</div> : <EmptyState title="No companies yet" />}
      </Card>
      <p className="text-center text-[11px] text-muted">Customer growth: {d.growth.map((g: any) => `${monthLabel(g.month, true)} +${g.companies}`).join(' · ') || 'no registrations in the last 12 months'}</p>
      <GrantFreeAccessDialog open={dlg === 'grant'} onClose={() => setDlg(null)} onDone={reload} />
      <RecordPaymentDialog open={dlg === 'pay'} onClose={() => setDlg(null)} onDone={reload} />
    </div>
  );
}
