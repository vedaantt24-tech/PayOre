import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Circle, Download, Eye, FileUp, Landmark, LogOut, Pencil, Power, Trash2, UserCheck } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { del, download, get, post, put, upload } from '../../lib/api';
import { currentMonth, fdate, fdatetime, fileSize, inr, initials, monthLabel, titleCase } from '../../lib/format';
import { useAction, useForm } from '../../components/common';
import AttendanceCalendar from '../../components/AttendanceCalendar';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, Input, KeyValue, Modal, PageHeader, Select, Spinner, Tabs } from '../../components/ui';

const TABS = ['overview', 'personal', 'employment', 'salary', 'attendance', 'leave', 'payslips', 'tax', 'documents', 'activity'];

export default function EmployeeProfile() {
  const { id } = useParams();
  const empId = Number(id);
  const { can, user } = useAuth();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') ?? 'overview';
  const { data: e, loading, error, reload } = useApi<any>(`/employees/${id}`);
  const [sensitive, setSensitive] = useState<any>(null);
  const [dialog, setDialog] = useState<'exit' | 'deactivate' | 'bank' | null>(null);
  const { run, busy } = useAction();
  if (loading && !e) return <Spinner />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const isSelf = user?.employeeId === empId;
  const manage = can('employees.manage');
  const showSalary = can('salary.view') || isSelf;
  const tabs = TABS.filter((t) => (t === 'salary' ? showSalary : t === 'activity' ? can('employees.view') : true));

  return (
    <div>
      <PageHeader title={e.full_name} subtitle={<span className="flex flex-wrap items-center gap-2">{e.employee_code} · {e.designation_name ?? 'No designation'} · {e.department_name ?? 'No department'} <Badge status={e.status} /></span>}
        actions={<>
          {manage && e.status === 'onboarding' && <Button variant="sage" icon={UserCheck} loading={busy === 'act'} onClick={() => run('act', () => post(`/employees/${id}/activate`), 'Employee activated').then(reload)}>Activate</Button>}
          {manage && e.status === 'inactive' && <Button variant="sage" icon={UserCheck} onClick={() => run('act', () => post(`/employees/${id}/activate`), 'Employee re-activated').then(reload)}>Re-activate</Button>}
          {manage && <Button variant="secondary" icon={Pencil} onClick={() => nav(`/employees/${id}/edit`)}>Edit</Button>}
          {(manage || can('employees.exit')) && !['exited', 'inactive'].includes(e.status) && !e.pendingExit && <Button variant="danger" icon={LogOut} onClick={() => setDialog('exit')}>Initiate exit</Button>}
          {manage && !['exited', 'inactive'].includes(e.status) && <Button variant="ghost" icon={Power} onClick={() => setDialog('deactivate')}>Deactivate</Button>}
        </>} />
      {e.pendingExit && <div className="mb-4"><Alert tone="warning">An exit request for this employee is awaiting approval.</Alert></div>}
      <Tabs tabs={tabs.map((t) => ({ key: t, label: titleCase(t) }))} value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} />

      {tab === 'overview' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <div className="flex flex-wrap items-center gap-4">
              <span className="grid size-16 place-items-center rounded-2xl bg-sage-400 text-xl font-bold text-sage-900">{initials(e.full_name)}</span>
              <div className="flex-1"><p className="text-lg font-semibold">{e.full_name}</p><p className="text-sm text-muted">{e.email} · {e.phone ?? 'No phone'}</p></div>
            </div>
            <div className="mt-5"><KeyValue cols={3} items={[['Employee ID', e.employee_code], ['Joined', fdate(e.date_of_joining)], ['Employment type', titleCase(e.employment_type)], ['Reporting manager', e.manager_name?.trim() || '—'], ['Work schedule', e.work_schedule_name ?? 'Default'], ['Location', e.work_location ?? '—'],
              ...(e.exit_date ? [['Exit date', fdate(e.exit_date)], ['Exit reason', e.exit_reason]] as [string, string][] : [])]} /></div>
            {e.reports?.length > 0 && <div className="mt-5"><p className="label">Direct reports</p><div className="flex flex-wrap gap-2">{e.reports.map((r: any) => <button key={r.id} onClick={() => nav(`/employees/${r.id}`)} className="rounded-full bg-cream px-3 py-1 text-xs hover:bg-cream-200">{r.name}</button>)}</div></div>}
          </Card>
          <Card title="Onboarding checklist">
            <ul className="space-y-2 text-sm">
              {[['personal', 'Personal details & address'], ['identity', 'PAN recorded'], ['bank', 'Bank account added'], ['salary', 'Salary assigned'], ['documents', 'Documents uploaded'], ['login', 'Login account created']].map(([k, l]) => (
                <li key={k} className="flex items-center gap-2">{e.onboarding[k] ? <CheckCircle2 className="size-4 text-sage-600" /> : <Circle className="size-4 text-cream-300" />}<span className={e.onboarding[k] ? '' : 'text-muted'}>{l}</span></li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      {tab === 'personal' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Personal information"><KeyValue items={[['Date of birth', fdate(e.date_of_birth)], ['Gender', titleCase(e.gender) || '—'], ['Marital status', titleCase(e.marital_status) || '—'], ['Blood group', e.blood_group ?? '—'],
            ['Current address', e.current_address ?? '—'], ['Permanent address', e.permanent_address ?? '—'], ['City / State', [e.city, e.state].filter(Boolean).join(', ') || '—'], ['PIN code', e.pincode ?? '—']]} /></Card>
          <Card title="Emergency contact"><KeyValue items={[['Name', e.emergency_name ?? '—'], ['Relation', e.emergency_relation ?? '—'], ['Phone', e.emergency_phone ?? '—']]} /></Card>
          <Card title="Identity & bank" actions={<>
            {can('employees.sensitive') && <Button size="sm" variant="secondary" icon={Eye} onClick={() => run('s', async () => setSensitive(await get(`/employees/${id}/sensitive`)))}>{sensitive ? 'Revealed' : 'Reveal'}</Button>}
            {manage && <Button size="sm" variant="secondary" icon={Landmark} onClick={() => setDialog('bank')}>{e.bank ? 'Update bank' : 'Add bank'}</Button>}</>}>
            <KeyValue items={[['PAN', sensitive?.pan ?? e.pan_masked ?? '—'], ['Aadhaar', sensitive?.aadhaar ?? e.aadhaar_masked ?? '—'], ['Bank', e.bank?.bank_name ?? 'Not added'], ['Account number', sensitive?.account_number ?? e.bank?.account_masked ?? '—'], ['IFSC', e.bank?.ifsc ?? '—'], ['Account holder', e.bank?.account_holder ?? '—']]} />
            {sensitive && <p className="mt-3 text-xs text-muted">Viewing unmasked data is recorded in the audit log.</p>}
          </Card>
        </div>
      )}

      {tab === 'employment' && (
        <Card title="Employment details"><KeyValue cols={3} items={[['Department', e.department_name ?? '—'], ['Designation', e.designation_name ?? '—'], ['Employment type', titleCase(e.employment_type)], ['Status', titleCase(e.status)],
          ['Date of joining', fdate(e.date_of_joining)], ['Confirmation date', fdate(e.confirmation_date)], ['Reporting manager', e.manager_name?.trim() || '—'], ['Work schedule', e.work_schedule_name ?? 'Default'], ['Work location', e.work_location ?? '—'],
          ['UAN', e.uan ?? '—'], ['ESI number', e.esi_number ?? '—'], ['PF / ESI / PT', [e.pf_applicable && 'PF', e.esi_applicable && 'ESI', e.pt_applicable && 'PT'].filter(Boolean).join(' · ') || 'None'], ['Exit date', fdate(e.exit_date)], ['Exit reason', e.exit_reason ?? '—']]} /></Card>
      )}

      {tab === 'salary' && <SalaryTab empId={empId} />}
      {tab === 'attendance' && <AttendanceTab empId={empId} />}
      {tab === 'leave' && <LeaveTab empId={empId} />}
      {tab === 'payslips' && <PayslipsTab empId={empId} />}
      {tab === 'tax' && <TaxTab empId={empId} regime={e.tax_regime} />}
      {tab === 'documents' && <DocumentsTab empId={empId} canUpload={isSelf || can('documents.manage')} canDelete={can('documents.manage')} />}
      {tab === 'activity' && <ActivityTab empId={empId} />}

      <ExitDialog open={dialog === 'exit'} onClose={() => setDialog(null)} empId={empId} onDone={reload} />
      <BankDialog open={dialog === 'bank'} onClose={() => setDialog(null)} empId={empId} bank={e.bank} onDone={reload} />
      <ConfirmDialog open={dialog === 'deactivate'} onClose={() => setDialog(null)} title="Deactivate employee" danger confirmLabel="Deactivate"
        message="The employee will be excluded from payroll and their login will be disabled. Use 'Initiate exit' for resignations so the exit date is recorded."
        onConfirm={async () => { await post(`/employees/${id}/deactivate`); reload(); }} />
    </div>
  );
}

function ExitDialog({ open, onClose, empId, onDone }: { open: boolean; onClose: () => void; empId: number; onDone: () => void }) {
  const f = useForm({ exit_date: '', exit_reason: '' });
  return (
    <Modal open={open} onClose={onClose} title="Initiate employee exit" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={f.busy} onClick={async () => { if (await f.submit(() => post(`/employees/${empId}/exit`, f.values), 'Exit request sent for approval')) { onClose(); onDone(); } }}>Submit for approval</Button></>}>
      <div className="space-y-3">
        <Input label="Last working day" type="date" required value={f.values.exit_date} onChange={f.set('exit_date')} error={f.errors.exit_date} />
        <Input label="Reason" required value={f.values.exit_reason} onChange={f.set('exit_reason')} error={f.errors.exit_reason} placeholder="Resignation, end of contract…" />
        <p className="text-xs text-muted">After approval the employee is paid up to this date and their login is disabled the day after.</p>
        {f.formError && <Alert tone="danger">{f.formError}</Alert>}
      </div>
    </Modal>
  );
}

function BankDialog({ open, onClose, empId, bank, onDone }: { open: boolean; onClose: () => void; empId: number; bank: any; onDone: () => void }) {
  const f = useForm({ account_holder: bank?.account_holder ?? '', bank_name: bank?.bank_name ?? '', account_number: '', ifsc: bank?.ifsc ?? '', branch: bank?.branch ?? '' });
  return (
    <Modal open={open} onClose={onClose} title="Bank account" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={f.busy} onClick={async () => { if (await f.submit(() => put(`/employees/${empId}/bank`, f.values), 'Bank details saved')) { onClose(); onDone(); } }}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Account holder name" required value={f.values.account_holder} onChange={f.set('account_holder')} error={f.errors.account_holder} />
        <Input label="Bank name" required value={f.values.bank_name} onChange={f.set('bank_name')} error={f.errors.bank_name} />
        <Input label="Account number" required value={f.values.account_number} onChange={f.set('account_number')} error={f.errors.account_number} placeholder={bank ? `${bank.account_masked} — re-enter to change` : ''} />
        <Input label="IFSC" required value={f.values.ifsc} onChange={f.set('ifsc')} error={f.errors.ifsc} />
        <Input label="Branch" className="sm:col-span-2" value={f.values.branch} onChange={f.set('branch')} />
        {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
      </div>
    </Modal>
  );
}

function SalaryTab({ empId }: { empId: number }) {
  const { data, loading } = useApi<any>(`/salary/employees/${empId}`);
  const current = data?.assignments.find((a: any) => a.status === 'active' && !a.effective_to);
  const { can } = useAuth();
  const [breakup, setBreakup] = useState<any>(null);
  const nav = useNavigate();
  if (loading) return <Spinner />;
  const loadBreakup = async () => { if (current && can('salary.view')) setBreakup(await post('/salary/preview', { annual_ctc: current.annual_ctc, structure_id: current.structure_id })); };
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="Current salary" actions={can('salary.manage') && <Button size="sm" variant="secondary" onClick={() => nav('/payroll/salaries')}>Revise</Button>}>
        {current ? <div><p className="text-2xl font-semibold tabular-nums">{inr(current.annual_ctc, { decimals: false })}<span className="text-sm font-normal text-muted"> /year CTC</span></p>
          <p className="text-sm text-muted">{inr(Number(current.annual_ctc) / 12)} per month · {current.structure_name}</p><p className="mt-1 text-xs text-muted">Effective {fdate(current.effective_from)}</p>
          {can('salary.view') && !breakup && <Button size="sm" variant="ghost" className="mt-2 -ml-2" onClick={loadBreakup}>Show monthly breakup</Button>}</div>
          : <EmptyState title="No salary assigned" text="Assign a salary structure in Payroll → Salaries." />}
        {breakup && <div className="mt-3 space-y-1 border-t border-line pt-3 text-sm">{breakup.earnings.map((x: any) => <div key={x.code} className="flex justify-between"><span className="text-muted">{x.name}</span><span className="tabular-nums">{inr(x.monthly)}</span></div>)}
          <div className="flex justify-between border-t border-line pt-1 font-semibold"><span>Gross / month</span><span>{inr(breakup.gross)}</span></div><div className="flex justify-between text-xs text-muted"><span>Employer PF</span><span>{inr(breakup.employerPf)}</span></div></div>}
      </Card>
      <Card title="Salary history" className="lg:col-span-2" padded={false}>
        <DataTable rows={data?.assignments ?? []} empty={<EmptyState title="No salary history" />} columns={[
          { key: 'effective_from', header: 'Effective', render: (r) => fdate(r.effective_from) }, { key: 'effective_to', header: 'Until', render: (r) => (r.effective_to ? fdate(r.effective_to) : 'Current') },
          { key: 'annual_ctc', header: 'Annual CTC', align: 'right', render: (r) => inr(r.annual_ctc, { decimals: false }) }, { key: 'structure_name', header: 'Structure' },
          { key: 'revision_reason', header: 'Reason' }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> }]} />
      </Card>
      {data?.advances?.length > 0 && <Card title="Salary advances" className="lg:col-span-3" padded={false}><DataTable rows={data.advances} columns={[
        { key: 'issued_on', header: 'Issued', render: (r) => fdate(r.issued_on) }, { key: 'amount', header: 'Amount', align: 'right', render: (r) => inr(r.amount) },
        { key: 'monthly_recovery', header: 'Monthly recovery', align: 'right', render: (r) => inr(r.monthly_recovery) }, { key: 'recovered_amount', header: 'Recovered', align: 'right', render: (r) => inr(r.recovered_amount) }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> }]} /></Card>}
    </div>
  );
}

function AttendanceTab({ empId }: { empId: number }) {
  const [month, setMonth] = useState(currentMonth());
  return <Card><AttendanceCalendar employeeId={empId} month={month} onMonth={setMonth} /></Card>;
}

function LeaveTab({ empId }: { empId: number }) {
  const bal = useApi<any[]>(`/leave/balances?employeeId=${empId}`);
  const { can, user } = useAuth();
  const scope = user?.employeeId === empId ? 'mine' : can('leave.view_all') ? 'all' : 'team';
  const reqs = useApi<any[]>(`/leave/requests?scope=${scope}&employee_id=${empId}`);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{(bal.data ?? []).map((b) => <div key={b.id} className="card p-3"><p className="text-xs text-muted">{b.name}</p><p className="text-xl font-semibold tabular-nums">{Number(b.available)}</p><p className="text-[11px] text-muted">Used {Number(b.used)} · Pending {Number(b.pending)}</p></div>)}</div>
      <Card title="Leave history" padded={false}><DataTable loading={reqs.loading} rows={reqs.data ?? []} empty={<EmptyState title="No leave requests" />} columns={[
        { key: 'leave_type', header: 'Type' }, { key: 'from_date', header: 'From', render: (r) => fdate(r.from_date) }, { key: 'to_date', header: 'To', render: (r) => fdate(r.to_date) },
        { key: 'days', header: 'Days', align: 'right', render: (r) => Number(r.days) }, { key: 'reason', header: 'Reason', className: 'max-w-xs truncate' }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> }]} /></Card>
    </div>
  );
}

function PayslipsTab({ empId }: { empId: number }) {
  const { data, loading } = useApi<any[]>(`/payslips?employeeId=${empId}`);
  const { run, busy } = useAction();
  return (
    <Card padded={false}><DataTable loading={loading} rows={data ?? []} empty={<EmptyState title="No payslips yet" text="Payslips appear after payroll is finalized." />} columns={[
      { key: 'period_month', header: 'Month', render: (r) => monthLabel(r.period_month) }, { key: 'paid_days', header: 'Paid days', align: 'right', render: (r) => Number(r.paid_days) },
      { key: 'gross_earnings', header: 'Gross', align: 'right', render: (r) => inr(r.gross_earnings) }, { key: 'total_deductions', header: 'Deductions', align: 'right', render: (r) => inr(r.total_deductions) },
      { key: 'net_pay', header: 'Net pay', align: 'right', render: (r) => <b>{inr(r.net_pay)}</b> }, { key: 'payment_status', header: 'Payment', render: (r) => <Badge status={r.payment_status} /> },
      { key: 'dl', header: '', render: (r) => <Button size="sm" variant="secondary" icon={Download} loading={busy === `d${r.id}`} onClick={() => run(`d${r.id}`, () => download(`/payslips/${r.id}/download`))}>PDF</Button> }]} /></Card>
  );
}

function TaxTab({ empId, regime }: { empId: number; regime: string }) {
  const { data, loading } = useApi<any>(`/tax/estimate/${empId}`);
  if (loading) return <Spinner />;
  if (!data?.available) return <Card><EmptyState title="No tax estimate" text={data?.reason ?? 'Assign a salary to see TDS estimates.'} /></Card>;
  const t = data.current;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={`Estimated tax · ${titleCase(t.regime)} regime`} subtitle={data.rulesLabel}>
        <KeyValue items={[['Projected annual income', inr(t.grossIncome)], ['Exemptions', inr(t.exemptions)], ['Deductions', inr(t.deductions)], ['Taxable income', inr(t.taxableIncome)], ['Tax after rebate + cess', inr(t.annualTax)], ['Monthly TDS (estimate)', inr(t.monthlyTds)]]} />
        <p className="mt-3 text-xs text-muted">Default regime on profile: {titleCase(regime)}. {data.disclaimer}</p>
      </Card>
      <Card title={`Comparison · ${titleCase(data.alternative.regime)} regime`}>
        <KeyValue items={[['Taxable income', inr(data.alternative.taxableIncome)], ['Annual tax', inr(data.alternative.annualTax)], ['Monthly TDS', inr(data.alternative.monthlyTds)]]} />
        <Alert tone={Number(data.alternative.annualTax) < Number(t.annualTax) ? 'warning' : 'success'}>{Number(data.alternative.annualTax) < Number(t.annualTax) ? `The ${data.alternative.regime} regime may save ${inr(Number(t.annualTax) - Number(data.alternative.annualTax))} based on current declarations.` : 'The selected regime appears to be the better option based on current declarations.'}</Alert>
      </Card>
    </div>
  );
}

function DocumentsTab({ empId, canUpload, canDelete }: { empId: number; canUpload: boolean; canDelete: boolean }) {
  const { data, loading, reload } = useApi<any[]>(`/employees/${empId}/documents`);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const f = useForm({ doc_type: 'Identity Proof', title: '' });
  const { run, busy } = useAction();
  const [confirm, setConfirm] = useState<any>(null);
  const submit = async () => {
    const fd = new FormData(); fd.append('doc_type', f.values.doc_type); fd.append('title', f.values.title); if (file) fd.append('file', file);
    if (await f.submit(() => upload(`/employees/${empId}/documents`, fd), 'Document uploaded')) { setOpen(false); setFile(null); reload(); }
  };
  return (
    <Card title="Documents" padded={false} actions={canUpload && <Button size="sm" icon={FileUp} onClick={() => setOpen(true)}>Upload</Button>}>
      <DataTable loading={loading} rows={data ?? []} empty={<EmptyState title="No documents" text="Upload offer letters, ID proofs, certificates (PDF or images, max 5 MB)." />} columns={[
        { key: 'title', header: 'Title' }, { key: 'doc_type', header: 'Type' }, { key: 'file_name', header: 'File' }, { key: 'size_bytes', header: 'Size', render: (r) => fileSize(r.size_bytes) },
        { key: 'created_at', header: 'Uploaded', render: (r) => `${fdatetime(r.created_at)} · ${r.uploaded_by_name ?? ''}` },
        { key: 'a', header: '', render: (r) => <div className="flex gap-1"><Button size="sm" variant="secondary" icon={Download} loading={busy === `d${r.id}`} onClick={() => run(`d${r.id}`, () => download(`/employees/documents/${r.id}/download`))} aria-label="Download" />
          {canDelete && <Button size="sm" variant="danger" icon={Trash2} onClick={() => setConfirm(r)} aria-label="Delete" />}</div> }]} />
      <Modal open={open} onClose={() => setOpen(false)} title="Upload document" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={f.busy} onClick={submit}>Upload</Button></>}>
        <div className="space-y-3">
          <Select label="Document type" value={f.values.doc_type} onChange={f.set('doc_type')} options={['Identity Proof', 'Address Proof', 'PAN Card', 'Educational Certificate', 'Experience Letter', 'Offer Letter', 'Bank Proof', 'Other'].map((x) => ({ value: x, label: x }))} />
          <Input label="Title" required value={f.values.title} onChange={f.set('title')} error={f.errors.title} />
          <Input label="File (PDF, PNG, JPG, WEBP · max 5 MB)" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        </div>
      </Modal>
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} title="Delete document" danger confirmLabel="Delete" message={`Permanently delete "${confirm?.title}"? This cannot be undone.`}
        onConfirm={async () => { await del(`/employees/documents/${confirm.id}`); reload(); }} />
    </Card>
  );
}

function ActivityTab({ empId }: { empId: number }) {
  const { data, loading } = useApi<any>(`/employees/${empId}/activity`);
  if (loading) return <Spinner />;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Change history">
        {!data.audit.length ? <EmptyState title="No changes recorded" /> : (
          <ol className="relative space-y-4 border-l border-line pl-5">
            {data.audit.map((a: any) => {
              const nv = a.new_value ? JSON.parse(a.new_value) : null;
              return (
                <li key={a.id}><span className="absolute -left-1.5 mt-1.5 size-3 rounded-full border-2 border-white bg-sage-400" />
                  <p className="text-sm font-medium">{titleCase(a.action)}</p><p className="text-xs text-muted">{a.user_email ?? 'system'} · {fdatetime(a.created_at)}</p>
                  {nv && a.action === 'update' && <p className="mt-1 text-xs text-muted">Changed: {Object.keys(nv).map(titleCase).join(', ') || '—'}</p>}
                </li>
              );
            })}
          </ol>
        )}
      </Card>
      <Card title="Requests & approvals" padded={false}><DataTable rows={data.approvals} empty={<EmptyState title="No requests" />} columns={[
        { key: 'title', header: 'Request', className: 'max-w-xs truncate' }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> }, { key: 'created_at', header: 'Date', render: (r) => fdate(r.created_at) }]} /></Card>
    </div>
  );
}
