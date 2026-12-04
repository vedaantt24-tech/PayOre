import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { post, qs } from '../lib/api';
import { addMonths, currentMonth, fdate, monthLabel, titleCase, todayIST } from '../lib/format';
import { DepartmentSelect, EmployeeSelect, useAction, useForm } from '../components/common';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, Input, Modal, PageHeader, Select, Spinner, Tabs, Textarea, cx, useToast } from '../components/ui';

export default function Leave() {
  const { can, user } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tabs = [
    ...(user?.employeeId ? [{ key: 'mine', label: 'My leave' }] : []),
    ...(can('leave.view_all') || user?.hasReports ? [{ key: 'requests', label: 'Leave requests' }] : []),
    { key: 'calendar', label: 'Leave calendar' },
    ...(can('leave.manage') ? [{ key: 'balances', label: 'Balances' }] : []),
  ];
  const tab = sp.get('tab') ?? tabs[0].key;
  return (
    <div>
      <PageHeader title="Leave Management" subtitle="Apply, approve and track leave. Policies are configured in Settings → Leave policies." />
      <Tabs tabs={tabs} value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} />
      {tab === 'mine' && <MyLeave />}
      {tab === 'requests' && <Requests />}
      {tab === 'calendar' && <LeaveCalendar />}
      {tab === 'balances' && <Balances />}
    </div>
  );
}

function ApplyDialog({ open, onClose, onDone, forOthers }: { open: boolean; onClose: () => void; onDone: () => void; forOthers?: boolean }) {
  const types = useApi<any[]>('/leave/types');
  const f = useForm({ employee_id: '', leave_type_id: '', from_date: '', to_date: '', half_day: 'none', reason: '' });
  const v = f.values;
  return (
    <Modal open={open} onClose={onClose} title={forOthers ? 'Apply leave for an employee' : 'Apply for leave'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={f.busy} onClick={async () => { const r = await f.submit(() => post('/leave/requests', { ...v, employee_id: v.employee_id ? Number(v.employee_id) : undefined, leave_type_id: Number(v.leave_type_id), to_date: v.half_day !== 'none' ? v.from_date : v.to_date }), 'Leave request submitted'); if (r) { onClose(); onDone(); } }}>Submit</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {forOthers && <EmployeeSelect className="sm:col-span-2" value={v.employee_id} onChange={(x) => f.setValues({ ...v, employee_id: x })} required />}
        <Select label="Leave type" className="sm:col-span-2" required value={v.leave_type_id} onChange={f.set('leave_type_id')} placeholder="Select" options={(types.data ?? []).map((t) => ({ value: t.id, label: `${t.name}${t.is_paid ? '' : ' (unpaid)'}` }))} error={f.errors.leave_type_id} />
        <Input label="From" type="date" required value={v.from_date} onChange={f.set('from_date')} error={f.errors.from_date} />
        <Input label="To" type="date" required disabled={v.half_day !== 'none'} value={v.half_day !== 'none' ? v.from_date : v.to_date} onChange={f.set('to_date')} error={f.errors.to_date} />
        <Select label="Half day" className="sm:col-span-2" value={v.half_day} onChange={f.set('half_day')} options={[{ value: 'none', label: 'Full day(s)' }, { value: 'first_half', label: 'First half' }, { value: 'second_half', label: 'Second half' }]} />
        <Textarea label="Reason" className="sm:col-span-2" required value={v.reason} onChange={f.set('reason')} error={f.errors.reason} />
        <p className="text-xs text-muted sm:col-span-2">Weekly offs and holidays inside the range are not counted. Unpaid leave reduces salary for those days.</p>
        {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
      </div>
    </Modal>
  );
}

function MyLeave() {
  const bal = useApi<any[]>('/leave/balances');
  const reqs = useApi<any[]>('/leave/requests?scope=mine');
  const [open, setOpen] = useState(false);
  const [cancel, setCancel] = useState<any>(null);
  const reload = () => { bal.reload(); reqs.reload(); };
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button icon={Plus} onClick={() => setOpen(true)}>Apply leave</Button></div>
      {bal.loading ? <Spinner /> : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {(bal.data ?? []).map((b) => (
            <div key={b.id} className={cx('card p-4', !b.is_paid && 'bg-cream')}>
              <p className="text-xs font-medium text-muted">{b.name}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{b.is_paid ? Number(b.available) : '—'}</p>
              <p className="text-[11px] text-muted">{b.is_paid ? `of ${Number(b.opening) + Number(b.accrued) + Number(b.adjusted)} · used ${Number(b.used)}${Number(b.pending) ? ` · ${Number(b.pending)} pending` : ''}` : `Used ${Number(b.used)} day(s)`}</p>
            </div>
          ))}
        </div>
      )}
      <Card title="My requests" padded={false}>
        <DataTable loading={reqs.loading} rows={reqs.data ?? []} empty={<EmptyState title="No leave requests yet" />} columns={[
          { key: 'leave_type', header: 'Type' }, { key: 'from_date', header: 'Dates', render: (r) => `${fdate(r.from_date)}${r.to_date !== r.from_date ? ` → ${fdate(r.to_date)}` : ''}${r.half_day !== 'none' ? ` (${titleCase(r.half_day)})` : ''}` },
          { key: 'days', header: 'Days', align: 'right', render: (r) => Number(r.days) }, { key: 'reason', header: 'Reason', className: 'max-w-xs truncate' },
          { key: 'status', header: 'Status', render: (r) => <div><Badge status={r.status} />{r.rejection_reason && <p className="mt-0.5 max-w-xs truncate text-xs text-tomato-600">{r.rejection_reason}</p>}</div> },
          { key: 'a', header: '', render: (r) => (['pending_manager', 'pending_hr'].includes(r.status) || (r.status === 'approved' && r.from_date > todayIST())) && <Button size="sm" variant="ghost" onClick={() => setCancel(r)}>Cancel</Button> },
        ]} />
      </Card>
      <ApplyDialog open={open} onClose={() => setOpen(false)} onDone={reload} />
      <ConfirmDialog open={!!cancel} onClose={() => setCancel(null)} title="Cancel leave" danger confirmLabel="Cancel leave" message="Cancel this leave request? Approved leave days will be returned to your balance."
        onConfirm={async () => { await post(`/leave/requests/${cancel.id}/cancel`); reload(); }} />
    </div>
  );
}

function Requests() {
  const { can } = useAuth();
  const [status, setStatus] = useState('');
  const [dept, setDept] = useState('');
  const scope = can('leave.view_all') ? 'all' : 'team';
  const { data, loading, reload } = useApi<any[]>(`/leave/requests${qs({ scope, status, department_id: dept })}`);
  const { run, busy } = useAction();
  const [rej, setRej] = useState<any>(null);
  const [cancel, setCancel] = useState<any>(null);
  const [apply, setApply] = useState(false);
  const { toast } = useToast();
  return (
    <Card padded={false} title="Leave requests" actions={<>
      <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={['pending_manager', 'pending_hr', 'approved', 'rejected', 'cancelled'].map((s) => ({ value: s, label: titleCase(s) }))} />
      {scope === 'all' && <DepartmentSelect value={dept} onChange={setDept} label="" />}
      {can('leave.manage') && <Button size="sm" icon={Plus} onClick={() => setApply(true)}>Apply on behalf</Button>}</>}>
      <DataTable loading={loading} rows={data ?? []} pageSize={20} empty={<EmptyState title="No leave requests" />} columns={[
        { key: 'name', header: 'Employee', sortable: true, render: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted">{r.employee_code} · {r.department_name ?? '—'}</p></div> },
        { key: 'leave_type', header: 'Type', sortable: true }, { key: 'from_date', header: 'Dates', sortable: true, render: (r) => `${fdate(r.from_date)}${r.to_date !== r.from_date ? ` → ${fdate(r.to_date)}` : ''}` },
        { key: 'days', header: 'Days', align: 'right', render: (r) => Number(r.days) }, { key: 'reason', header: 'Reason', className: 'max-w-[220px] truncate' },
        { key: 'status', header: 'Status', sortable: true, render: (r) => <Badge status={r.status} /> },
        { key: 'a', header: '', render: (r) => <div className="flex gap-1">
          {r.approval_id && <><Button size="sm" variant="sage" loading={busy === `a${r.id}`} onClick={() => run(`a${r.id}`, () => post(`/approvals/${r.approval_id}/decide`, { action: 'approve' }), 'Leave approved').then(reload)}>Approve</Button>
            <Button size="sm" variant="danger" onClick={() => setRej(r)}>Reject</Button></>}
          {can('leave.manage') && r.status === 'approved' && <Button size="sm" variant="ghost" onClick={() => setCancel(r)}>Cancel</Button>}</div> },
      ]} />
      <ConfirmDialog open={!!rej} onClose={() => setRej(null)} title="Reject leave" requireReason danger confirmLabel="Reject" message={`Reject ${rej?.name}'s ${rej?.leave_type}?`}
        onConfirm={async (reason) => { await post(`/approvals/${rej.approval_id}/decide`, { action: 'reject', comment: reason }); toast('Leave rejected'); reload(); }} />
      <ConfirmDialog open={!!cancel} onClose={() => setCancel(null)} title="Cancel approved leave" danger confirmLabel="Cancel leave" message="The days will be returned to the employee's balance."
        onConfirm={async () => { await post(`/leave/requests/${cancel.id}/cancel`); reload(); }} />
      <ApplyDialog open={apply} onClose={() => setApply(false)} onDone={reload} forOthers />
    </Card>
  );
}

function LeaveCalendar() {
  const [month, setMonth] = useState(currentMonth());
  const [dept, setDept] = useState('');
  const { data, loading } = useApi<any>(`/leave/calendar${qs({ month, department_id: dept })}`);
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return (
    <Card title={monthLabel(month)} actions={<>
      <DepartmentSelect value={dept} onChange={setDept} label="" />
      <Button size="sm" variant="secondary" icon={ChevronLeft} onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous" />
      <Button size="sm" variant="secondary" icon={ChevronRight} onClick={() => setMonth(addMonths(month, 1))} aria-label="Next" /></>}>
      {loading && !data ? <Spinner /> : (
        <>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d}>{d}</div>)}</div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {Array.from({ length: first }).map((_, i) => <div key={i} />)}
            {Array.from({ length: days }, (_, i) => {
              const date = `${month}-${String(i + 1).padStart(2, '0')}`;
              const hol = data?.holidays.find((h: any) => h.holiday_date === date);
              const ls = (data?.leaves ?? []).filter((l: any) => date >= l.from_date && date <= l.to_date);
              return (
                <div key={date} className={cx('min-h-20 rounded-lg p-1.5 text-[11px] ring-1 ring-inset ring-line', hol ? 'bg-cream-200' : 'bg-white')}>
                  <p className="font-semibold">{i + 1}</p>
                  {hol && <p className="truncate text-muted">{hol.name}</p>}
                  {ls.slice(0, 3).map((l: any) => <p key={l.id} title={`${l.name} · ${l.leave_type} · ${titleCase(l.status)}`} className={cx('mt-0.5 truncate rounded px-1', l.status === 'approved' ? 'bg-sage-200 text-sage-900' : 'bg-tomato-50 text-tomato-700')}>{l.name.split(' ')[0]} · {l.leave_code}</p>)}
                  {ls.length > 3 && <p className="text-muted">+{ls.length - 3} more</p>}
                </div>
              );
            })}
          </div>
          <p className="mt-3 flex gap-4 text-[11px] text-muted"><span className="flex items-center gap-1"><span className="size-3 rounded bg-sage-200" />Approved</span><span className="flex items-center gap-1"><span className="size-3 rounded bg-tomato-50 ring-1 ring-tomato-100" />Pending</span></p>
        </>
      )}
    </Card>
  );
}

function Balances() {
  const [emp, setEmp] = useState('');
  const bal = useApi<any[]>(emp ? `/leave/balances?employeeId=${emp}` : null);
  const types = useApi<any[]>('/leave/types');
  const [adj, setAdj] = useState(false);
  const f = useForm({ leave_type_id: '', days: '', reason: '' });
  const { run, busy } = useAction();
  return (
    <div className="space-y-4">
      <Card title="Leave balances" actions={<Button size="sm" variant="secondary" icon={RefreshCw} loading={busy === 'r'} onClick={() => run('r', () => post('/leave/balances/recalculate'), 'Balances recalculated for all employees').then(() => bal.reload())}>Recalculate accruals</Button>}>
        <div className="max-w-md"><EmployeeSelect value={emp} onChange={setEmp} /></div>
        {emp && (bal.loading ? <Spinner /> : (
          <div className="mt-4">
            <DataTable rows={bal.data ?? []} columns={[
              { key: 'name', header: 'Leave type' }, { key: 'opening', header: 'Carried forward', align: 'right', render: (r) => Number(r.opening) }, { key: 'accrued', header: 'Accrued', align: 'right', render: (r) => Number(r.accrued) },
              { key: 'adjusted', header: 'Adjusted', align: 'right', render: (r) => Number(r.adjusted) }, { key: 'used', header: 'Used', align: 'right', render: (r) => Number(r.used) },
              { key: 'pending', header: 'Pending', align: 'right', render: (r) => Number(r.pending) }, { key: 'available', header: 'Available', align: 'right', render: (r) => <b>{Number(r.available)}</b> }]} />
            <Button className="mt-3" size="sm" variant="secondary" icon={SlidersHorizontal} onClick={() => setAdj(true)}>Adjust balance</Button>
          </div>
        ))}
      </Card>
      <Modal open={adj} onClose={() => setAdj(false)} title="Adjust leave balance" footer={<><Button variant="secondary" onClick={() => setAdj(false)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { if (await f.submit(() => post('/leave/balances/adjust', { employee_id: Number(emp), leave_type_id: Number(f.values.leave_type_id), days: Number(f.values.days), reason: f.values.reason }), 'Balance adjusted')) { setAdj(false); bal.reload(); } }}>Save</Button></>}>
        <div className="space-y-3">
          <Select label="Leave type" required value={f.values.leave_type_id} onChange={f.set('leave_type_id')} placeholder="Select" options={(types.data ?? []).map((t) => ({ value: t.id, label: t.name }))} />
          <Input label="Days (+ to add, − to deduct)" type="number" step="0.5" required value={f.values.days} onChange={f.set('days')} error={f.errors.days} />
          <Input label="Reason" required value={f.values.reason} onChange={f.set('reason')} error={f.errors.reason} />
          {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        </div>
      </Modal>
    </div>
  );
}
