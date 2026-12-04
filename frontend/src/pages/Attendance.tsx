import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarPlus, Download, FileUp, LogIn, LogOut, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { del, download, post, put, qs, upload } from '../lib/api';
import { currentMonth, fdate, ftime, hours, todayIST, titleCase } from '../lib/format';
import { DepartmentSelect, useAction, useForm } from '../components/common';
import AttendanceCalendar from '../components/AttendanceCalendar';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, Input, Modal, PageHeader, Select, Spinner, Tabs, Textarea, useToast } from '../components/ui';

const STATUSES = ['present', 'absent', 'half_day', 'on_leave', 'holiday', 'weekly_off'];

export default function Attendance() {
  const { can, user } = useAuth();
  const [sp, setSp] = useSearchParams();
  const admin = can('attendance.view_all') || user?.hasReports;
  const tabs = [
    ...(user?.employeeId ? [{ key: 'mine', label: 'My attendance' }] : []),
    ...(admin ? [{ key: 'daily', label: 'Daily register' }, { key: 'summary', label: 'Monthly summary' }] : []),
    ...(can('attendance.manage') ? [{ key: 'bulk', label: 'Bulk entry' }, { key: 'import', label: 'CSV import' }] : []),
    { key: 'corrections', label: 'Corrections' },
    { key: 'holidays', label: 'Holidays' },
  ];
  const tab = sp.get('tab') ?? tabs[0].key;
  return (
    <div>
      <PageHeader title="Attendance" subtitle="Check-in, daily records, corrections and holiday calendar" />
      <Tabs tabs={tabs} value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} />
      {tab === 'mine' && <MyAttendance />}
      {tab === 'daily' && <DailyRegister />}
      {tab === 'summary' && <MonthlySummary />}
      {tab === 'bulk' && <BulkEntry />}
      {tab === 'import' && <CsvImport />}
      {tab === 'corrections' && <Corrections />}
      {tab === 'holidays' && <Holidays />}
    </div>
  );
}

function MyAttendance() {
  const today = useApi<any>('/attendance/today');
  const [month, setMonth] = useState(currentMonth());
  const [key, setKey] = useState(0);
  const { run, busy } = useAction();
  const [corr, setCorr] = useState(false);
  const rec = today.data?.record;
  const refresh = () => { today.reload(); setKey((k) => k + 1); };
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4">
        <Card title="Today">
          {today.loading ? <Spinner /> : (
            <div className="space-y-3">
              <p className="text-sm text-muted">{fdate(today.data.date)} · {today.data.schedule?.name} ({today.data.schedule?.start_time?.slice(0, 5)}–{today.data.schedule?.end_time?.slice(0, 5)})</p>
              {today.data.isNonWorking && <Alert tone="info">Today is a weekly off or holiday.</Alert>}
              <div className="grid grid-cols-2 gap-2 text-center">
                <div className="rounded-lg bg-cream p-3"><p className="text-xs text-muted">Check-in</p><p className="text-lg font-semibold">{ftime(rec?.check_in)}</p></div>
                <div className="rounded-lg bg-cream p-3"><p className="text-xs text-muted">Check-out</p><p className="text-lg font-semibold">{ftime(rec?.check_out)}</p></div>
              </div>
              {rec?.work_minutes > 0 && <p className="text-sm">Worked {hours(rec.work_minutes)} · <Badge status={rec.status} /> {rec.is_late ? <Badge status="warning">Late</Badge> : null}</p>}
              {!rec?.check_in ? <Button className="w-full" icon={LogIn} loading={busy === 'in'} onClick={() => run('in', () => post('/attendance/check-in'), 'Checked in').then(refresh)}>Check in</Button>
                : !rec?.check_out ? <Button className="w-full" variant="sage" icon={LogOut} loading={busy === 'out'} onClick={() => run('out', () => post('/attendance/check-out'), 'Checked out').then(refresh)}>Check out</Button>
                : <Alert tone="success">You have completed today's attendance.</Alert>}
            </div>
          )}
        </Card>
        <Card title="Missed a punch?"><p className="mb-3 text-sm text-muted">Request a correction (regularization). Your manager will review it.</p><Button variant="secondary" icon={Pencil} onClick={() => setCorr(true)}>Request correction</Button></Card>
      </div>
      <Card className="lg:col-span-2"><AttendanceCalendar key={key} month={month} onMonth={setMonth} /></Card>
      <CorrectionDialog open={corr} onClose={() => setCorr(false)} onDone={refresh} />
    </div>
  );
}

function CorrectionDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const f = useForm({ att_date: '', requested_check_in: '', requested_check_out: '', requested_status: 'present', reason: '' });
  return (
    <Modal open={open} onClose={onClose} title="Attendance correction request" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={f.busy} onClick={async () => { if (await f.submit(() => post('/attendance/corrections', f.values), 'Correction request submitted')) { onClose(); onDone(); } }}>Submit</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Date" type="date" max={todayIST()} required value={f.values.att_date} onChange={f.set('att_date')} error={f.errors.att_date} />
        <Select label="Mark as" value={f.values.requested_status} onChange={f.set('requested_status')} options={[{ value: 'present', label: 'Present' }, { value: 'half_day', label: 'Half day' }]} />
        <Input label="Check-in time" type="time" value={f.values.requested_check_in} onChange={f.set('requested_check_in')} />
        <Input label="Check-out time" type="time" value={f.values.requested_check_out} onChange={f.set('requested_check_out')} />
        <Textarea label="Reason" className="sm:col-span-2" required value={f.values.reason} onChange={f.set('reason')} error={f.errors.reason} />
        {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
      </div>
    </Modal>
  );
}

function DailyRegister() {
  const { can } = useAuth();
  const [date, setDate] = useState(todayIST());
  const [dept, setDept] = useState('');
  const { data, loading, reload } = useApi<any>(`/attendance/daily${qs({ date, department_id: dept })}`);
  const [edit, setEdit] = useState<any>(null);
  return (
    <Card padded={false} title={`Daily register · ${fdate(date)}`} subtitle={data?.holiday ? `Holiday: ${data.holiday.name}` : undefined}
      actions={<><Input type="date" max={todayIST()} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" /><DepartmentSelect value={dept} onChange={setDept} label="" /></>}>
      <DataTable loading={loading} rows={data?.rows ?? []} rowKey="employee_id" empty={<EmptyState title="No employees" />} pageSize={25} columns={[
        { key: 'name', header: 'Employee', sortable: true, render: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted">{r.employee_code} · {r.department_name ?? '—'}</p></div> },
        { key: 'status', header: 'Status', sortable: true, render: (r) => r.status ? <Badge status={r.status} /> : r.leave_type ? <Badge status="on_leave">{r.leave_type}</Badge> : <Badge tone="gray">Not marked</Badge> },
        { key: 'check_in', header: 'In', render: (r) => ftime(r.check_in) }, { key: 'check_out', header: 'Out', render: (r) => ftime(r.check_out) },
        { key: 'work_minutes', header: 'Hours', render: (r) => hours(r.work_minutes) },
        { key: 'flags', header: 'Flags', render: (r) => <div className="flex gap-1">{r.is_late ? <Badge status="warning">Late</Badge> : null}{r.is_early_exit ? <Badge status="warning">Early exit</Badge> : null}{r.source && r.source !== 'self' ? <Badge tone="gray">{titleCase(r.source)}</Badge> : null}</div> },
        ...(can('attendance.manage') ? [{ key: 'e', header: '', render: (r: any) => <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEdit(r)}>Edit</Button> }] : []),
      ]} />
      <EditRecord row={edit} date={date} onClose={() => setEdit(null)} onDone={reload} />
    </Card>
  );
}

function EditRecord({ row, date, onClose, onDone }: { row: any; date: string; onClose: () => void; onDone: () => void }) {
  const f = useForm({ status: '', check_in: '', check_out: '', remarks: '' });
  useEffect(() => { if (row) f.setValues({ status: row.status ?? '', check_in: row.check_in?.slice(11, 16) ?? '', check_out: row.check_out?.slice(11, 16) ?? '', remarks: row.remarks ?? '' }); /* eslint-disable-next-line */ }, [row]);
  return (
    <Modal open={!!row} onClose={onClose} title={`Edit attendance · ${row?.name ?? ''}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button icon={Save} loading={f.busy} onClick={async () => { if (await f.submit(() => put('/attendance/records', { employee_id: row.employee_id, att_date: date, status: f.values.status || undefined, check_in: f.values.check_in, check_out: f.values.check_out, remarks: f.values.remarks }), 'Attendance saved')) { onClose(); onDone(); } }}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Check-in" type="time" value={f.values.check_in} onChange={f.set('check_in')} />
        <Input label="Check-out" type="time" value={f.values.check_out} onChange={f.set('check_out')} />
        <Select label="Status" className="sm:col-span-2" hint="Leave blank to calculate from times and schedule" value={f.values.status} onChange={f.set('status')} placeholder="Auto from times" options={STATUSES.map((s) => ({ value: s, label: titleCase(s) }))} />
        <Input label="Remarks" className="sm:col-span-2" value={f.values.remarks} onChange={f.set('remarks')} />
        {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
      </div>
    </Modal>
  );
}

function MonthlySummary() {
  const [month, setMonth] = useState(currentMonth());
  const [dept, setDept] = useState('');
  const { data, loading } = useApi<any>(`/attendance/summary${qs({ month, department_id: dept })}`);
  const { can } = useAuth();
  const { run, busy } = useAction();
  return (
    <Card padded={false} title="Monthly attendance summary" actions={<>
      <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" /><DepartmentSelect value={dept} onChange={setDept} label="" />
      {can('reports.view') && <Button size="sm" variant="secondary" icon={Download} loading={busy === 'x'} onClick={() => run('x', () => download(`/reports/attendance${qs({ month, department_id: dept, format: 'xlsx' })}`))}>Excel</Button>}</>}>
      <DataTable loading={loading} rows={data?.rows ?? []} pageSize={25} empty={<EmptyState title="No data for this month" />} columns={[
        { key: 'name', header: 'Employee', sortable: true, render: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted">{r.employee_code}</p></div> },
        { key: 'department_name', header: 'Department', sortable: true },
        ...['present', 'half_day', 'absent', 'on_leave', 'late', 'early_exit', 'hours'].map((k) => ({ key: k, header: titleCase(k), align: 'right' as const, sortable: true, render: (r: any) => Number(r[k] ?? 0) })),
      ]} />
    </Card>
  );
}

function BulkEntry() {
  const [date, setDate] = useState(todayIST());
  const [dept, setDept] = useState('');
  const { data, loading, reload } = useApi<any>(`/attendance/daily${qs({ date, department_id: dept })}`);
  const [marks, setMarks] = useState<Record<number, string>>({});
  const { run, busy } = useAction();
  useEffect(() => { setMarks(Object.fromEntries((data?.rows ?? []).map((r: any) => [r.employee_id, r.status ?? (r.leave_type ? 'on_leave' : 'present')]))); }, [data]);
  const save = () => run('save', () => post('/attendance/bulk', { att_date: date, entries: Object.entries(marks).map(([id, status]) => ({ employee_id: Number(id), status })) }), 'Attendance saved').then(reload);
  return (
    <Card padded={false} title="Bulk attendance entry" subtitle="Set the status for many employees at once" actions={<>
      <Input type="date" max={todayIST()} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" /><DepartmentSelect value={dept} onChange={setDept} label="" />
      <Select value="" onChange={(e) => e.target.value && setMarks(Object.fromEntries(Object.keys(marks).map((k) => [k, e.target.value])))} placeholder="Mark all as…" options={STATUSES.map((s) => ({ value: s, label: titleCase(s) }))} />
      <Button icon={Save} loading={busy === 'save'} onClick={save} disabled={!Object.keys(marks).length}>Save all</Button></>}>
      {loading ? <Spinner /> : !data?.rows.length ? <EmptyState title="No employees" /> : (
        <div className="divide-y divide-line">
          {data.rows.map((r: any) => (
            <div key={r.employee_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
              <div><p className="text-sm font-medium">{r.name}</p><p className="text-xs text-muted">{r.employee_code}{r.check_in ? ` · in ${ftime(r.check_in)}` : ''}</p></div>
              <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={`Status for ${r.name}`}>
                {STATUSES.map((s) => (
                  <button key={s} role="radio" aria-checked={marks[r.employee_id] === s} onClick={() => setMarks({ ...marks, [r.employee_id]: s })}
                    className={`rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset ${marks[r.employee_id] === s ? (s === 'absent' ? 'bg-tomato-500 text-white ring-tomato-500' : 'bg-sage-400 text-sage-900 ring-sage-400') : 'bg-white text-muted ring-line hover:bg-cream'}`}>{titleCase(s)}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function CsvImport() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<any>(null);
  const { run, busy } = useAction();
  const sample = 'employee_code,date,check_in,check_out,status\nEMP0001,01-12-2026,09:30,18:35,\nEMP0002,01-12-2026,,,absent\n';
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Import attendance from CSV">
        <div className="space-y-3 text-sm">
          <p className="text-muted">Columns: <code>employee_code, date, check_in, check_out, status</code>. Dates as DD-MM-YYYY or YYYY-MM-DD; times as HH:MM. Status is optional (calculated from times when blank).</p>
          <Button size="sm" variant="ghost" icon={Download} onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([sample], { type: 'text/csv' })); a.download = 'attendance-template.csv'; a.click(); }}>Download template</Button>
          <Input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="CSV file" />
          <Button icon={FileUp} disabled={!file} loading={busy === 'imp'} onClick={() => run('imp', async () => { const fd = new FormData(); fd.append('file', file!); setResult(await upload('/attendance/import', fd)); })}>Import</Button>
        </div>
      </Card>
      <Card title="Result">
        {!result ? <EmptyState title="No import yet" /> : (
          <div className="space-y-3">
            <Alert tone={result.errors.length ? 'warning' : 'success'}>{result.imported} row(s) imported{result.errors.length ? `, ${result.errors.length} skipped` : ''}.</Alert>
            {result.errors.length > 0 && <ul className="max-h-64 space-y-1 overflow-y-auto text-xs">{result.errors.map((e: any, i: number) => <li key={i} className="rounded bg-tomato-50 px-2 py-1 text-tomato-700">{e.row ? `Row ${e.row}: ` : ''}{e.error}</li>)}</ul>}
          </div>
        )}
      </Card>
    </div>
  );
}

function Corrections() {
  const { can, user } = useAuth();
  const reviewer = can('attendance.view_all', 'attendance.manage') || user?.hasReports;
  const [scope, setScope] = useState(user?.employeeId ? 'mine' : 'review');
  const { data, loading, reload } = useApi<any[]>(`/attendance/corrections${qs({ scope: scope === 'mine' ? 'mine' : 'review' })}`);
  const { run } = useAction();
  const [rej, setRej] = useState<any>(null);
  const { toast } = useToast();
  return (
    <Card padded={false} title="Correction requests" actions={reviewer && user?.employeeId && <Select value={scope} onChange={(e) => setScope(e.target.value)} options={[{ value: 'mine', label: 'My requests' }, { value: 'review', label: 'To review' }]} />}>
      <DataTable loading={loading} rows={data ?? []} empty={<EmptyState title="No correction requests" />} columns={[
        ...(scope !== 'mine' ? [{ key: 'name', header: 'Employee', render: (r: any) => `${r.name} (${r.employee_code})` }] : []),
        { key: 'att_date', header: 'Date', render: (r) => fdate(r.att_date) }, { key: 'times', header: 'Requested', render: (r) => `${r.requested_check_in?.slice(0, 5) ?? '—'} – ${r.requested_check_out?.slice(0, 5) ?? '—'} · ${titleCase(r.requested_status)}` },
        { key: 'reason', header: 'Reason', className: 'max-w-xs truncate' }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> },
        { key: 'review_comment', header: 'Review', render: (r) => r.review_comment ?? (r.reviewed_by_name ? `by ${r.reviewed_by_name}` : '—') },
        { key: 'a', header: '', render: (r) => r.status !== 'pending' ? null : scope === 'mine' ? <Button size="sm" variant="ghost" onClick={() => run('c', () => post(`/attendance/corrections/${r.id}/cancel`), 'Request withdrawn').then(reload)}>Withdraw</Button>
          : r.approval_id && <div className="flex gap-1"><Button size="sm" variant="sage" onClick={() => run('a', () => post(`/approvals/${r.approval_id}/decide`, { action: 'approve' }), 'Approved').then(reload)}>Approve</Button><Button size="sm" variant="danger" onClick={() => setRej(r)}>Reject</Button></div> },
      ]} />
      <ConfirmDialog open={!!rej} onClose={() => setRej(null)} title="Reject correction" requireReason danger confirmLabel="Reject" message="The employee will see your reason."
        onConfirm={async (reason) => { await post(`/approvals/${rej.approval_id}/decide`, { action: 'reject', comment: reason }); toast('Rejected'); reload(); }} />
    </Card>
  );
}

function Holidays() {
  const { can } = useAuth();
  const [year, setYear] = useState(Number(todayIST().slice(0, 4)));
  const { data, loading, reload } = useApi<any[]>(`/attendance/holidays?year=${year}`);
  const [edit, setEdit] = useState<any>(null);
  const [delRow, setDelRow] = useState<any>(null);
  const f = useForm({ holiday_date: '', name: '', type: 'public' });
  useEffect(() => { if (edit) f.setValues({ holiday_date: edit.holiday_date ?? '', name: edit.name ?? '', type: edit.type ?? 'public' }); /* eslint-disable-next-line */ }, [edit]);
  return (
    <Card padded={false} title={`Holiday calendar ${year}`} actions={<>
      <Select value={year} onChange={(e) => setYear(Number(e.target.value))} options={[year - 1, year, year + 1].map((y) => ({ value: y, label: String(y) }))} />
      {can('attendance.manage') && <Button size="sm" icon={Plus} onClick={() => setEdit({})}>Add holiday</Button>}</>}>
      <DataTable loading={loading} rows={data ?? []} empty={<EmptyState icon={CalendarPlus} title="No holidays added" text="Add public and company holidays so they are excluded from working days." />} columns={[
        { key: 'holiday_date', header: 'Date', render: (r) => `${fdate(r.holiday_date)} · ${new Date(r.holiday_date).toLocaleDateString('en-IN', { weekday: 'short' })}` },
        { key: 'name', header: 'Holiday' }, { key: 'type', header: 'Type', render: (r) => <Badge tone={r.type === 'optional' ? 'gray' : 'green'}>{titleCase(r.type)}</Badge> },
        ...(can('attendance.manage') ? [{ key: 'a', header: '', render: (r: any) => <div className="flex gap-1"><Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEdit(r)} aria-label="Edit" /><Button size="sm" variant="danger" icon={Trash2} onClick={() => setDelRow(r)} aria-label="Delete" /></div> }] : []),
      ]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit holiday' : 'Add holiday'} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { if (await f.submit(() => (edit.id ? put(`/attendance/holidays/${edit.id}`, f.values) : post('/attendance/holidays', f.values)), 'Holiday saved')) { setEdit(null); reload(); } }}>Save</Button></>}>
        <div className="space-y-3">
          <Input label="Date" type="date" required value={f.values.holiday_date} onChange={f.set('holiday_date')} error={f.errors.holiday_date} />
          <Input label="Name" required value={f.values.name} onChange={f.set('name')} error={f.errors.name} />
          <Select label="Type" value={f.values.type} onChange={f.set('type')} options={[{ value: 'public', label: 'Public holiday' }, { value: 'company', label: 'Company holiday' }, { value: 'optional', label: 'Optional (not excluded from working days)' }]} />
          {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        </div>
      </Modal>
      <ConfirmDialog open={!!delRow} onClose={() => setDelRow(null)} title="Delete holiday" danger confirmLabel="Delete" message={`Delete ${delRow?.name}?`} onConfirm={async () => { await del(`/attendance/holidays/${delRow.id}`); reload(); }} />
    </Card>
  );
}
