import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Banknote, CheckCircle2, Download, FileSpreadsheet, FileText, Lock, RefreshCw, Send, ShieldCheck, Trash2, Undo2, Upload } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { del, download, get, post, upload } from '../../lib/api';
import { fdate, fdatetime, inr, monthLabel, titleCase, todayIST } from '../../lib/format';
import { useAction, useForm } from '../../components/common';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, Input, Modal, PageHeader, SearchInput, Select, Spinner, StatCard, cx } from '../../components/ui';

const STEPS = [
  { key: 'calculated', label: 'Calculated' }, { key: 'pending_approval', label: 'Approval' }, { key: 'approved', label: 'Approved' }, { key: 'finalized', label: 'Finalized' },
];

export default function PayrollRun() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const { data: run, loading, error, reload } = useApi<any>(`/payroll/runs/${id}`);
  const { run: act, busy } = useAction();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('');
  const [detail, setDetail] = useState<any>(null);
  const [dialog, setDialog] = useState<'reverse' | 'delete' | 'pay' | 'reconcile' | 'approve' | 'reject' | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  if (loading && !run) return <Spinner />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const records = run.records.filter((r: any) => !r.is_void || run.status === 'reversed');
  const rows = records.filter((r: any) => (!q || `${r.employee_name} ${r.employee_code}`.toLowerCase().includes(q.toLowerCase())) && (!filter || r.validation_status === filter || r.payment_status === filter));
  const errors = records.filter((r: any) => r.validation_status === 'error').length;
  const warnings = records.filter((r: any) => r.validation_status === 'warning').length;
  const stepIdx = STEPS.findIndex((s) => s.key === run.status);
  const finalized = run.status === 'finalized';
  const pendingApproval = run.approval?.status === 'pending' ? run.approval : null;

  return (
    <div>
      <button onClick={() => nav('/payroll/runs')} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />All payroll runs</button>
      <PageHeader title={`Payroll · ${monthLabel(run.period_month)}`} subtitle={<span className="flex flex-wrap items-center gap-2"><Badge status={run.status} />Working days {Number(run.working_days)} · Calculated {fdatetime(run.calculated_at)}</span>}
        actions={<>
          {['draft', 'calculated'].includes(run.status) && can('payroll.process') && <>
            <Button variant="secondary" icon={RefreshCw} loading={busy === 'calc'} onClick={() => act('calc', () => post(`/payroll/runs/${id}/calculate`), 'Payroll recalculated').then(reload)}>Recalculate</Button>
            <Button variant="ghost" icon={Trash2} onClick={() => setDialog('delete')}>Delete</Button>
            <Button icon={Send} disabled={!!errors || !records.length} loading={busy === 'sub'} onClick={() => act('sub', () => post(`/payroll/runs/${id}/submit`), 'Submitted for approval').then(reload)}>Submit for approval</Button></>}
          {pendingApproval && can('payroll.approve') && <>
            <Button variant="danger" onClick={() => setDialog('reject')}>Reject</Button>
            <Button variant="sage" icon={CheckCircle2} onClick={() => setDialog('approve')}>Approve</Button></>}
          {run.status === 'approved' && can('payroll.finalize') && <Button icon={Lock} loading={busy === 'fin'} onClick={() => act('fin', async () => { const r = await post(`/payroll/runs/${id}/finalize`); return r; }, 'Payroll finalized and payslips generated').then(reload)}>Finalize & generate payslips</Button>}
          {finalized && can('payroll.finalize') && <Button variant="ghost" icon={Undo2} onClick={() => setDialog('reverse')}>Reverse</Button>}
        </>} />

      {/* progress */}
      {run.status !== 'reversed' && (
        <div className="card mb-4 flex flex-wrap items-center gap-2 px-4 py-3">
          {STEPS.map((s, i) => (
            <div key={s.key} className="flex items-center gap-2">
              <span className={cx('grid size-6 place-items-center rounded-full text-xs font-bold', i <= stepIdx ? 'bg-sage-400 text-sage-900' : 'bg-cream-200 text-muted')}>{i + 1}</span>
              <span className={cx('text-sm', i <= stepIdx ? 'font-medium text-ink' : 'text-muted')}>{s.label}</span>
              {i < STEPS.length - 1 && <span className={cx('mx-1 h-px w-8', i < stepIdx ? 'bg-sage-400' : 'bg-line')} />}
            </div>
          ))}
          <span className="ml-auto text-xs text-muted">{run.approved_by_name && `Approved by ${run.approved_by_name} · `}{run.finalized_by_name && `Finalized by ${run.finalized_by_name}`}</span>
        </div>
      )}
      {run.status === 'reversed' && <div className="mb-4"><Alert tone="danger" title="This payroll was reversed">{run.reversal_reason} — by {run.reversed_by_name} on {fdatetime(run.reversed_at)}. Records are kept for audit; run a fresh payroll for this month.</Alert></div>}
      {!!errors && <div className="mb-4"><Alert tone="danger">{errors} record(s) have errors and must be fixed before submitting. Correct the data (salary, dates, deductions) and recalculate.</Alert></div>}
      {run.skipped?.length > 0 && <div className="mb-4"><Alert tone="warning" title={`${run.skipped.length} employee(s) not included`}>{run.skipped.map((s: any) => `${s.name} (${s.employee_code}): ${s.reason}`).join(' · ')}</Alert></div>}
      {finalized && <div className="mb-4"><Alert tone="info">Finalizing payroll does not transfer money. Download the bank file, make the transfer through your bank, then record payment references here.</Alert></div>}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Employees" value={run.employee_count} icon={ShieldCheck} hint={`${warnings} warning(s)`} />
        <StatCard label="Gross pay" value={inr(run.total_gross, { decimals: false })} icon={Banknote} tone="ink" />
        <StatCard label="Deductions" value={inr(run.total_deductions, { decimals: false })} icon={AlertTriangle} tone="ink" />
        <StatCard label="Net payable" value={inr(run.total_net, { decimals: false })} icon={CheckCircle2} tone="tomato" hint={`Employer cost ${inr(run.total_employer_cost, { decimals: false })}`} />
      </div>

      {finalized && (
        <Card className="mb-4" title="Payments & exports" actions={<>
          <Button size="sm" variant="secondary" icon={FileSpreadsheet} loading={busy === 'reg'} onClick={() => act('reg', () => download(`/payroll/runs/${id}/register.xlsx`))}>Salary register</Button>
          {can('payroll.payments') && <>
            <Button size="sm" variant="secondary" icon={Download} loading={busy === 'bank'} onClick={() => act('bank', () => download(`/payroll/runs/${id}/bank-file`))}>Bank transfer CSV</Button>
            <Button size="sm" variant="secondary" icon={Upload} onClick={() => setDialog('reconcile')}>Reconcile</Button>
            <Button size="sm" icon={Banknote} disabled={!selected.size} onClick={() => setDialog('pay')}>Record payment ({selected.size})</Button></>}
          {can('payslips.regenerate') && <Button size="sm" variant="ghost" icon={FileText} loading={busy === 'ps'} onClick={() => act('ps', () => post(`/payroll/runs/${id}/regenerate-payslips`), 'Payslips regenerated (new versions)').then(reload)}>Regenerate payslips</Button>}
        </>}>
          <p className="text-sm text-muted">{records.filter((r: any) => r.payment_status === 'paid').length} of {records.length} salaries marked paid. Select rows below to record payment references.</p>
        </Card>
      )}

      <Card padded={false} title="Employee-wise payroll" actions={<><SearchInput value={q} onChange={setQ} placeholder="Search" />
        <Select value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="All records" options={[{ value: 'error', label: 'Errors' }, { value: 'warning', label: 'Warnings' }, ...(finalized ? [{ value: 'pending', label: 'Unpaid' }, { value: 'paid', label: 'Paid' }, { value: 'failed', label: 'Failed' }] : [])]} /></>}>
        <DataTable rows={rows} pageSize={25} onRowClick={async (r) => setDetail(await get(`/payroll/records/${r.id}`))} empty={<EmptyState title="No records" />}
          selectable={finalized && can('payroll.payments') ? (r) => r.payment_status !== 'paid' : undefined} selected={selected} onSelect={setSelected as any}
          columns={[
            { key: 'employee_name', header: 'Employee', sortable: true, render: (r) => <div><p className="font-medium">{r.employee_name}</p><p className="text-xs text-muted">{r.employee_code} · {r.department_name ?? '—'}</p></div> },
            { key: 'paid_days', header: 'Paid days', align: 'right', render: (r) => <span>{Number(r.paid_days)}{Number(r.lop_days) > 0 && <span className="ml-1 text-xs text-tomato-600">(−{Number(r.lop_days)} LOP)</span>}</span> },
            { key: 'gross_earnings', header: 'Gross', align: 'right', sortable: true, render: (r) => inr(r.gross_earnings) },
            { key: 'total_deductions', header: 'Deductions', align: 'right', render: (r) => inr(r.total_deductions) },
            { key: 'tds', header: 'TDS', align: 'right', render: (r) => inr(r.tds) },
            { key: 'net_pay', header: 'Net pay', align: 'right', sortable: true, render: (r) => <b>{inr(r.net_pay)}</b> },
            { key: 'validation_status', header: 'Checks', render: (r) => <span title={r.validation_messages ?? ''}><Badge status={r.validation_status}>{r.validation_status === 'ok' ? 'OK' : titleCase(r.validation_status)}</Badge></span> },
            ...(finalized ? [{ key: 'payment_status', header: 'Payment', render: (r: any) => <div><Badge status={r.payment_status} />{r.payment_reference && <p className="text-[11px] text-muted">{r.payment_reference}</p>}</div> },
              { key: 'ps', header: '', render: (r: any) => r.payslip_id && <Button size="sm" variant="ghost" icon={FileText} onClick={(e) => { e.stopPropagation(); act(`p${r.id}`, () => download(`/payslips/${r.payslip_id}/download`)); }} aria-label="Payslip" /> }] : []),
          ]} />
      </Card>

      {run.history?.length > 0 && <Card className="mt-4" title="Approval history"><ul className="space-y-1 text-sm">{run.history.map((h: any) => <li key={h.id}><b>{titleCase(h.action)}</b> by {h.full_name ?? 'system'} · {fdatetime(h.created_at)}{h.comment ? ` — "${h.comment}"` : ''}</li>)}</ul></Card>}

      <RecordDetail rec={detail} onClose={() => setDetail(null)} />
      <ConfirmDialog open={dialog === 'delete'} onClose={() => setDialog(null)} title="Delete payroll run" danger confirmLabel="Delete" message="Delete this unfinalized payroll calculation? You can run it again later."
        onConfirm={async () => { await del(`/payroll/runs/${id}`); nav('/payroll/runs'); }} />
      <ConfirmDialog open={dialog === 'approve'} onClose={() => setDialog(null)} title="Approve payroll" confirmLabel="Approve" message={`Approve net payroll of ${inr(run.total_net)} for ${run.employee_count} employees?`}
        onConfirm={async () => { await post(`/approvals/${pendingApproval.id}/decide`, { action: 'approve' }); reload(); }} />
      <ConfirmDialog open={dialog === 'reject'} onClose={() => setDialog(null)} title="Reject payroll" danger requireReason confirmLabel="Reject" message="The payroll goes back to 'calculated' so it can be corrected."
        onConfirm={async (reason) => { await post(`/approvals/${pendingApproval.id}/decide`, { action: 'reject', comment: reason }); reload(); }} />
      <ConfirmDialog open={dialog === 'reverse'} onClose={() => setDialog(null)} title="Reverse finalized payroll" danger requireReason reasonLabel="Reason for reversal (recorded in audit log)" confirmLabel="Reverse payroll"
        message="Reversal voids all records and payslips of this run, returns one-time items and reimbursements to pending, undoes advance recoveries and cancels compliance estimates. Not allowed once salaries are marked paid."
        onConfirm={async (reason) => { await post(`/payroll/runs/${id}/reverse`, { reason }); reload(); }} />
      <PaymentDialog open={dialog === 'pay'} onClose={() => setDialog(null)} runId={Number(id)} ids={[...selected]} onDone={() => { setSelected(new Set()); reload(); }} />
      <ReconcileDialog open={dialog === 'reconcile'} onClose={() => setDialog(null)} runId={Number(id)} onDone={reload} />
    </div>
  );
}

function RecordDetail({ rec, onClose }: { rec: any; onClose: () => void }) {
  if (!rec) return null;
  const tax = rec.calculation?.tax;
  return (
    <Modal open onClose={onClose} size="lg" title={`${rec.employee_name} · ${monthLabel(rec.period_month)}`}>
      <div className="space-y-4 text-sm">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[['Calendar days', rec.calendar_days], ['Employed days', Number(rec.eligible_days)], ['LOP days', Number(rec.lop_days)], ['Paid days', Number(rec.paid_days)]].map(([k, v]) => <div key={k as string} className="rounded-lg bg-cream p-2"><p className="text-[11px] text-muted">{k}</p><p className="font-semibold">{v}</p></div>)}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><p className="mb-1 text-xs font-semibold uppercase text-muted">Earnings</p>{rec.earnings.map((e: any) => <div key={e.id} className="flex justify-between py-0.5"><span>{e.component_name}{e.source !== 'structure' && <span className="text-[11px] text-muted"> · {e.source}</span>}</span><span className="tabular-nums">{inr(e.amount)}</span></div>)}
            <div className="mt-1 flex justify-between border-t border-line pt-1 font-semibold"><span>Gross</span><span>{inr(rec.gross_earnings)}</span></div></div>
          <div><p className="mb-1 text-xs font-semibold uppercase text-muted">Deductions</p>{rec.deductions.length ? rec.deductions.map((e: any) => <div key={e.id} className="flex justify-between py-0.5"><span>{e.component_name}</span><span className="tabular-nums">{inr(e.amount)}</span></div>) : <p className="text-muted">None</p>}
            <div className="mt-1 flex justify-between border-t border-line pt-1 font-semibold"><span>Total</span><span>{inr(rec.total_deductions)}</span></div></div>
        </div>
        <div className="flex items-center justify-between rounded-lg bg-tomato-500 px-4 py-3 text-white"><span>Net pay</span><span className="text-lg font-semibold">{inr(rec.net_pay)}</span></div>
        <p className="text-xs text-muted">Employer PF {inr(rec.employer_pf)} · Employer ESI {inr(rec.employer_esi)} · LOP deduction {inr(rec.lop_amount)}</p>
        {tax && <div className="rounded-lg border border-line p-3 text-xs"><p className="mb-1 font-semibold text-ink">TDS estimate ({titleCase(tax.regime)} regime)</p>
          <p className="text-muted">Projected income {inr(tax.grossIncome)} · Deductions {inr(tax.deductions)} · Taxable {inr(tax.taxableIncome)} · Annual tax {inr(tax.annualTax)} · This month {inr(tax.monthlyTds)}</p></div>}
        {Object.keys(rec.calculation?.lopDays ?? {}).length > 0 && <p className="text-xs text-muted">LOP dates: {Object.entries(rec.calculation.lopDays).map(([d, f]) => `${fdate(d)}${f === 0.5 ? ' (½)' : ''}`).join(', ')}</p>}
        {rec.validation_messages && <Alert tone={rec.validation_status === 'error' ? 'danger' : 'warning'}>{rec.validation_messages.split('\n').map((m: string) => <p key={m}>{m}</p>)}</Alert>}
      </div>
    </Modal>
  );
}

function PaymentDialog({ open, onClose, runId, ids, onDone }: { open: boolean; onClose: () => void; runId: number; ids: number[]; onDone: () => void }) {
  const f = useForm({ status: 'paid', reference: '', date: todayIST(), mode: 'bank_transfer' });
  return (
    <Modal open={open} onClose={onClose} title={`Record payment for ${ids.length} employee(s)`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={f.busy} onClick={async () => { if (await f.submit(() => post(`/payroll/runs/${runId}/payments/bulk`, { ...f.values, record_ids: ids }), 'Payment status saved')) { onClose(); onDone(); } }}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Status" value={f.values.status} onChange={f.set('status')} options={[{ value: 'paid', label: 'Paid' }, { value: 'failed', label: 'Failed' }, { value: 'on_hold', label: 'On hold' }, { value: 'pending', label: 'Pending' }]} />
        <Select label="Mode" value={f.values.mode} onChange={f.set('mode')} options={[{ value: 'bank_transfer', label: 'Bank transfer (NEFT/RTGS/IMPS)' }, { value: 'cheque', label: 'Cheque' }, { value: 'cash', label: 'Cash' }]} />
        <Input label="Payment / batch reference (UTR)" required={f.values.status === 'paid'} value={f.values.reference} onChange={f.set('reference')} error={f.errors.reference} />
        <Input label="Payment date" type="date" value={f.values.date} onChange={f.set('date')} />
        <p className="text-xs text-muted sm:col-span-2">Only confirm "Paid" after the bank has actually processed the transfer.</p>
        {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
      </div>
    </Modal>
  );
}

function ReconcileDialog({ open, onClose, runId, onDone }: { open: boolean; onClose: () => void; runId: number; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<any>(null);
  const { run, busy } = useAction();
  return (
    <Modal open={open} onClose={() => { setResult(null); onClose(); }} title="Reconcile with bank statement" footer={<Button icon={Upload} disabled={!file} loading={busy === 'r'} onClick={() => run('r', async () => { const fd = new FormData(); fd.append('file', file!); setResult(await upload(`/payroll/runs/${runId}/reconcile`, fd)); onDone(); })}>Upload & reconcile</Button>}>
      <div className="space-y-3 text-sm">
        <p className="text-muted">Upload a CSV with columns <code>employee_code, reference, status, date</code>. Status values: paid / success / failed / rejected.</p>
        <Input type="file" accept=".csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="CSV file" />
        {result && <><Alert tone="success">{result.updated} payment(s) updated.</Alert>
          <ul className="max-h-48 overflow-y-auto text-xs">{result.results.map((r: any, i: number) => <li key={i} className="py-0.5">Row {r.row} · {r.employee_code}: {r.result}</li>)}</ul></>}
      </div>
    </Modal>
  );
}
