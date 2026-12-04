import { useNavigate } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, BadgeIndianRupee, Cake, CalendarCheck, CalendarDays, ClipboardCheck, Clock, FileText, Info, LogIn, LogOut, PartyPopper, Receipt, UserPlus, Users, Wallet } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { post } from '../lib/api';
import { compactInr, fdate, fdatetime, ftime, inr, monthLabel, titleCase } from '../lib/format';
import { useAction } from '../components/common';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, PageHeader, Spinner, StatCard, cx } from '../components/ui';

const CHART = { sage: '#9CAF88', sageDark: '#566A42', tomato: '#E8412C', grid: '#E3E0D5', ink: '#6B7262' };
const DEPT_COLORS = ['#9CAF88', '#566A42', '#E8412C', '#B4C3A4', '#3F4E30', '#EE6A58', '#CBD7C0', '#8A9E76'];

function MyDay({ me, reload }: { me: any; reload: () => void }) {
  const { busy, run } = useAction();
  const nav = useNavigate();
  const att = me.attendance;
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Card title="My attendance today" className="md:col-span-1">
        <div className="flex items-center justify-between gap-3">
          <div className="text-sm">
            <p className="text-muted">Check-in <span className="ml-1 font-semibold text-ink">{ftime(att?.check_in)}</span></p>
            <p className="text-muted">Check-out <span className="ml-1 font-semibold text-ink">{ftime(att?.check_out)}</span></p>
            {att?.is_late ? <Badge status="warning">Late</Badge> : null}
          </div>
          {!att?.check_in ? <Button icon={LogIn} loading={busy === 'in'} onClick={() => run('in', () => post('/attendance/check-in'), 'Checked in').then(reload)}>Check in</Button>
            : !att?.check_out ? <Button variant="sage" icon={LogOut} loading={busy === 'out'} onClick={() => run('out', () => post('/attendance/check-out'), 'Checked out').then(reload)}>Check out</Button>
            : <Badge status="present">Day complete</Badge>}
        </div>
      </Card>
      <Card title="My leave balance" actions={<Button size="sm" variant="ghost" onClick={() => nav('/leave')}>Apply</Button>}>
        <div className="grid grid-cols-3 gap-2">
          {me.leaveBalances.filter((b: any) => b.is_paid).slice(0, 3).map((b: any) => (
            <div key={b.code} className="rounded-lg bg-cream p-2 text-center"><p className="text-lg font-semibold tabular-nums">{Number(b.available)}</p><p className="truncate text-[11px] text-muted">{b.name}</p></div>
          ))}
        </div>
      </Card>
      <Card title="Latest payslip" actions={<Button size="sm" variant="ghost" onClick={() => nav('/payslips')}>View all</Button>}>
        {me.latestPayslip ? (
          <div><p className="text-xs text-muted">{monthLabel(me.latestPayslip.period_month)}</p><p className="text-2xl font-semibold tabular-nums">{inr(me.latestPayslip.net_pay)}</p><p className="text-xs text-muted">Net pay · Gross {inr(me.latestPayslip.gross_earnings)}</p></div>
        ) : <p className="text-sm text-muted">No payslips yet.</p>}
      </Card>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi<any>('/dashboard');
  const nav = useNavigate();
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const c = data.company;
  const hello = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="space-y-5">
      <PageHeader title={`${hello}, ${user?.fullName.split(' ')[0]}`} subtitle={`Today is ${fdate(data.today)}`}
        actions={data.approvalsForMe > 0 && <Button icon={ClipboardCheck} onClick={() => nav('/approvals')}>{data.approvalsForMe} pending approval{data.approvalsForMe > 1 ? 's' : ''}</Button>} />

      {data.me && <MyDay me={data.me} reload={reload} />}

      {!c && !data.me && <Card><EmptyState title="Welcome to PayOre" text="Your account is not linked to an employee profile yet. Ask an administrator to link it in Settings → Users." /></Card>}

      {c && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Total employees" value={c.employees.total} icon={Users} hint={`${c.employees.active} active · ${c.employees.onboarding} onboarding`} onClick={() => nav('/employees')} />
            <StatCard label="On leave today" value={c.employees.onLeaveToday} icon={CalendarDays} tone="ink" hint={`${c.pendingLeave} leave request(s) pending`} onClick={() => nav('/leave')} />
            <StatCard label="New joiners this month" value={c.employees.newJoiners} icon={UserPlus} hint={`${c.employees.onNotice} on notice`} onClick={() => nav('/employees?status=onboarding')} />
            {c.payroll ? (
              <StatCard label={c.payroll.current ? `Payroll · ${monthLabel(c.payroll.current.month, true)}` : 'Payroll'} value={c.payroll.current ? inr(c.payroll.current.net, { decimals: false }) : 'Not run'} icon={BadgeIndianRupee} tone="tomato"
                hint={c.payroll.current ? `${titleCase(c.payroll.current.status)} · ${c.payroll.pendingRuns} pending run(s)` : 'Start a payroll run'} onClick={() => nav(c.payroll.current ? `/payroll/runs/${c.payroll.current.id}` : '/payroll')} />
            ) : <StatCard label="Pending reimbursements" value={c.pendingReimbursements.count} icon={Receipt} tone="tomato" hint={inr(c.pendingReimbursements.amount)} onClick={() => nav('/reimbursements')} />}
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Monthly salary trend" subtitle="Gross and net pay of payroll runs (last 12 months)" className="lg:col-span-2">
              {c.payroll?.trend?.length ? (
                <div className="h-64" role="img" aria-label="Salary trend chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={c.payroll.trend} margin={{ left: 0, right: 8, top: 8 }}>
                      <defs>
                        <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={CHART.sage} stopOpacity={0.45} /><stop offset="100%" stopColor={CHART.sage} stopOpacity={0.02} /></linearGradient>
                      </defs>
                      <CartesianGrid stroke={CHART.grid} vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: CHART.ink }} tickLine={false} axisLine={false} />
                      <YAxis tickFormatter={(v) => compactInr(v)} tick={{ fontSize: 11, fill: CHART.ink }} tickLine={false} axisLine={false} width={64} />
                      <Tooltip formatter={(v: any, n: any) => [inr(v), n === 'gross' ? 'Gross' : 'Net']} contentStyle={{ borderRadius: 10, borderColor: CHART.grid, fontSize: 12 }} />
                      <Area type="monotone" dataKey="gross" stroke={CHART.sageDark} strokeWidth={2} fill="url(#g1)" />
                      <Area type="monotone" dataKey="net" stroke={CHART.tomato} strokeWidth={2} fill="transparent" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : c.payroll ? <EmptyState icon={Wallet} title="No payroll runs yet" text="Run your first payroll to see salary trends." action={<Button onClick={() => nav('/payroll')}>Go to payroll</Button>} />
                : <EmptyState icon={Wallet} title="Payroll figures are restricted" text="You do not have access to payroll data." />}
            </Card>

            <Card title="Attendance today">
              <div className="grid grid-cols-2 gap-2">
                {[['Present', c.attendanceToday.present, 'bg-sage-100 text-sage-800'], ['Half day', c.attendanceToday.halfDay, 'bg-cream-200 text-ink'], ['Absent', c.attendanceToday.absent, 'bg-tomato-50 text-tomato-700'], ['Not marked', c.attendanceToday.notMarked, 'bg-cream-200 text-muted']].map(([l, v, cls]) => (
                  <div key={l as string} className={cx('rounded-lg p-3', cls as string)}><p className="text-2xl font-semibold tabular-nums">{v as number}</p><p className="text-xs">{l as string}</p></div>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-muted"><span className="flex items-center gap-1"><Clock className="size-3.5" />{c.attendanceToday.late} late arrival(s)</span>
                <button className="font-medium text-tomato-600 hover:underline" onClick={() => nav('/attendance?tab=daily')}>Daily register</button></div>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Employees by department">
              {c.departments.length ? (
                <div className="h-56" role="img" aria-label="Department distribution chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={c.departments} layout="vertical" margin={{ left: 8, right: 16 }}>
                      <XAxis type="number" hide allowDecimals={false} />
                      <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 11, fill: CHART.ink }} tickLine={false} axisLine={false} />
                      <Tooltip cursor={{ fill: '#F2F5EF' }} contentStyle={{ borderRadius: 10, fontSize: 12 }} formatter={(v: any) => [v, 'Employees']} />
                      <Bar dataKey="value" radius={[0, 6, 6, 0]} barSize={16}>{c.departments.map((_: any, i: number) => <Cell key={i} fill={DEPT_COLORS[i % DEPT_COLORS.length]} />)}</Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState icon={Users} title="No employees yet" action={<Button onClick={() => nav('/employees/new')}>Add employee</Button>} />}
            </Card>

            <Card title="Reminders">
              {c.reminders.length ? (
                <ul className="space-y-2">
                  {c.reminders.map((r: any, i: number) => (
                    <li key={i}><button onClick={() => nav(r.link)} className={cx('flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm transition hover:brightness-95', r.level === 'danger' ? 'bg-tomato-50 text-tomato-700' : r.level === 'warning' ? 'bg-tomato-50/60 text-ink' : 'bg-cream text-ink')}>
                      {r.level === 'info' ? <Info className="mt-0.5 size-4 shrink-0 text-sage-700" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-tomato-500" />}{r.text}</button></li>
                  ))}
                </ul>
              ) : <EmptyState icon={CalendarCheck} title="Nothing needs attention" text="You're all caught up." />}
            </Card>

            <Card title="Upcoming celebrations" subtitle="Next 30 days">
              {c.celebrations.length ? (
                <ul className="divide-y divide-line">
                  {c.celebrations.map((x: any, i: number) => (
                    <li key={i} className="flex items-center gap-3 py-2">
                      <span className={cx('grid size-8 place-items-center rounded-full', x.type === 'birthday' ? 'bg-tomato-50 text-tomato-600' : 'bg-sage-100 text-sage-700')}>{x.type === 'birthday' ? <Cake className="size-4" /> : <PartyPopper className="size-4" />}</span>
                      <div className="min-w-0 flex-1"><button onClick={() => nav(`/employees/${x.id}`)} className="truncate text-sm font-medium hover:underline">{x.name}</button>
                        <p className="text-xs text-muted">{x.type === 'birthday' ? 'Birthday' : `${x.years} year work anniversary`}</p></div>
                      <span className="text-xs text-muted">{x.offset === 0 ? 'Today' : x.day.split('-').reverse().join('-')}</span>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState icon={Cake} title="No birthdays or anniversaries soon" />}
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Pending requests">
              <div className="space-y-2 text-sm">
                <button onClick={() => nav('/leave?tab=requests')} className="flex w-full items-center justify-between rounded-lg bg-cream px-3 py-2.5 hover:bg-cream-200"><span className="flex items-center gap-2"><CalendarDays className="size-4 text-sage-700" />Leave approvals</span><span className="font-semibold">{c.pendingLeave}</span></button>
                <button onClick={() => nav('/reimbursements')} className="flex w-full items-center justify-between rounded-lg bg-cream px-3 py-2.5 hover:bg-cream-200"><span className="flex items-center gap-2"><Receipt className="size-4 text-sage-700" />Reimbursements</span><span className="font-semibold">{c.pendingReimbursements.count} · {inr(c.pendingReimbursements.amount, { decimals: false })}</span></button>
                {c.payroll && <button onClick={() => nav('/payroll')} className="flex w-full items-center justify-between rounded-lg bg-cream px-3 py-2.5 hover:bg-cream-200"><span className="flex items-center gap-2"><FileText className="size-4 text-sage-700" />Salaries not yet paid</span><span className="font-semibold">{c.payroll.unpaid}</span></button>}
              </div>
            </Card>
            <Card title="Recent activity" className="lg:col-span-2">
              {c.activity.length ? (
                <ul className="divide-y divide-line">
                  {c.activity.map((a: any) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0 truncate"><span className="font-medium">{a.user_email ?? 'System'}</span> <span className="text-muted">{titleCase(a.action)} ·</span> {titleCase(a.module)}{a.record_id ? ` #${a.record_id}` : ''}</span>
                      <span className="shrink-0 text-xs text-muted">{fdatetime(a.created_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState title="No activity yet" />}
            </Card>
          </div>
          {c.employees.total === 0 && <Alert tone="info" title="Getting started">1) Add departments and company details in Settings. 2) Add employees. 3) Assign salaries in Payroll → Salaries. 4) Run payroll for a month.</Alert>}
        </>
      )}
    </div>
  );
}
