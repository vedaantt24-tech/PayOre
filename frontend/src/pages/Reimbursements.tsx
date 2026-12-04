import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Eye, Plus, Receipt } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { get, post, qs, upload } from '../lib/api';
import { fdate, fdatetime, inr, titleCase, todayIST } from '../lib/format';
import { useAction, useForm } from '../components/common';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, Input, KeyValue, Modal, PageHeader, Select, Tabs, Textarea, useToast } from '../components/ui';

export default function Reimbursements() {
  const { can, user } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tabs = [...(user?.employeeId ? [{ key: 'mine', label: 'My claims' }] : []), ...(can('reimbursements.view_all') ? [{ key: 'all', label: 'All claims' }] : user?.hasReports ? [{ key: 'team', label: 'Team claims' }] : [])];
  const tab = sp.get('tab') ?? tabs[0]?.key ?? 'mine';
  return (
    <div>
      <PageHeader title="Reimbursements" subtitle="Submit expenses with receipts. Claims go to your manager, then Finance." />
      <Tabs tabs={tabs} value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} />
      <ClaimList scope={tab} />
    </div>
  );
}

function ClaimList({ scope }: { scope: string }) {
  const { can } = useAuth();
  const [status, setStatus] = useState('');
  const { data, loading, reload } = useApi<any[]>(`/reimbursements${qs({ scope, status })}`);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<any>(null);
  const [rej, setRej] = useState<any>(null);
  const [pay, setPay] = useState<any>(null);
  const { run, busy } = useAction();
  const { toast } = useToast();
  const total = (data ?? []).reduce((a, r) => a + Number(r.amount), 0);
  return (
    <Card padded={false} title={scope === 'mine' ? 'My claims' : 'Claims'} subtitle={data ? `${data.length} claim(s) · ${inr(total)}` : undefined} actions={<>
      <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={['pending_manager', 'pending_finance', 'approved', 'paid', 'rejected', 'cancelled'].map((s) => ({ value: s, label: titleCase(s) }))} />
      {scope === 'mine' && <Button icon={Plus} onClick={() => setOpen(true)}>New claim</Button>}</>}>
      <DataTable loading={loading} rows={data ?? []} pageSize={20} empty={<EmptyState icon={Receipt} title="No claims" text={scope === 'mine' ? 'Submit your first expense claim with a receipt.' : undefined} />} columns={[
        ...(scope !== 'mine' ? [{ key: 'name', header: 'Employee', sortable: true, render: (r: any) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted">{r.employee_code}</p></div> }] : []),
        { key: 'expense_date', header: 'Date', sortable: true, render: (r) => fdate(r.expense_date) }, { key: 'category', header: 'Category', sortable: true },
        { key: 'description', header: 'Description', className: 'max-w-[220px] truncate' }, { key: 'amount', header: 'Amount', align: 'right', sortable: true, render: (r) => <b>{inr(r.amount)}</b> },
        { key: 'status', header: 'Status', render: (r) => <div><Badge status={r.status} />{r.status === 'approved' && r.payroll_month && <p className="text-[11px] text-muted">In payroll {r.payroll_month.slice(0, 7)}</p>}</div> },
        { key: 'a', header: '', render: (r) => <div className="flex gap-1">
          <Button size="sm" variant="ghost" icon={Eye} onClick={async () => setView(await get(`/reimbursements/${r.id}`))} aria-label="View" />
          {scope === 'mine' && ['pending_manager', 'pending_finance'].includes(r.status) && <Button size="sm" variant="ghost" onClick={() => run('c', () => post(`/reimbursements/${r.id}/cancel`), 'Claim withdrawn').then(reload)}>Withdraw</Button>}
          {scope !== 'mine' && r.approval_id && <><Button size="sm" variant="sage" loading={busy === `a${r.id}`} onClick={() => run(`a${r.id}`, () => post(`/approvals/${r.approval_id}/decide`, { action: 'approve' }), 'Claim approved').then(reload)}>Approve</Button><Button size="sm" variant="danger" onClick={() => setRej(r)}>Reject</Button></>}
          {can('reimbursements.approve_finance') && r.status === 'approved' && !r.payroll_run_id && <Button size="sm" variant="secondary" onClick={() => setPay(r)}>Mark paid</Button>}
        </div> },
      ]} />
      <NewClaim open={open} onClose={() => setOpen(false)} onDone={reload} />
      <Modal open={!!view} onClose={() => setView(null)} title={`Claim #${view?.id ?? ''}`} size="lg">
        {view && <div className="space-y-4">
          <KeyValue items={[['Employee', `${view.name} (${view.employee_code})`], ['Status', <Badge status={view.status} />], ['Category', view.category], ['Amount', inr(view.amount)], ['Expense date', fdate(view.expense_date)], ['Payout', titleCase(view.payout_mode)], ['Description', view.description], ['Rejection reason', view.rejection_reason ?? '—'], ['Payment reference', view.paid_reference ?? '—']]} />
          <div><p className="label">Receipts</p><div className="flex flex-wrap gap-2">{view.receipts.map((f: any) => <a key={f.id} href={`/api/reimbursements/receipts/${f.id}/download`} target="_blank" rel="noreferrer" className="rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-cream">{f.file_name}</a>)}</div></div>
          {view.history.length > 0 && <div><p className="label">Approval history</p><ul className="space-y-1 text-sm">{view.history.map((h: any) => <li key={h.id}>{titleCase(h.action)} by {h.full_name ?? '—'} · {fdatetime(h.created_at)}{h.comment ? ` — ${h.comment}` : ''}</li>)}</ul></div>}
        </div>}
      </Modal>
      <ConfirmDialog open={!!rej} onClose={() => setRej(null)} title="Reject claim" danger requireReason confirmLabel="Reject" message={`Reject ${rej?.name}'s claim of ${inr(rej?.amount)}?`}
        onConfirm={async (reason) => { await post(`/approvals/${rej.approval_id}/decide`, { action: 'reject', comment: reason }); toast('Claim rejected'); reload(); }} />
      <MarkPaid claim={pay} onClose={() => setPay(null)} onDone={reload} />
    </Card>
  );
}

function NewClaim({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const cats = useApi<string[]>('/reimbursements/categories');
  const f = useForm({ category: 'Travel', amount: '', expense_date: '', description: '' });
  const [files, setFiles] = useState<FileList | null>(null);
  const submit = async () => {
    const fd = new FormData(); Object.entries(f.values).forEach(([k, v]) => fd.append(k, v as string));
    Array.from(files ?? []).forEach((x) => fd.append('receipts', x));
    if (await f.submit(() => upload('/reimbursements', fd), 'Claim submitted')) { onClose(); onDone(); }
  };
  return (
    <Modal open={open} onClose={onClose} title="New expense claim" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={f.busy} onClick={submit}>Submit claim</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Category" value={f.values.category} onChange={f.set('category')} options={(cats.data ?? []).map((c) => ({ value: c, label: c }))} />
        <Input label="Amount (₹)" type="number" min="0" step="0.01" required value={f.values.amount} onChange={f.set('amount')} error={f.errors.amount} />
        <Input label="Expense date" type="date" max={todayIST()} required value={f.values.expense_date} onChange={f.set('expense_date')} error={f.errors.expense_date} />
        <Input label="Receipts (PDF/JPG/PNG, up to 5)" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={(e) => setFiles(e.target.files)} />
        <Textarea label="Description" className="sm:col-span-2" required value={f.values.description} onChange={f.set('description')} error={f.errors.description} />
        {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
      </div>
    </Modal>
  );
}

function MarkPaid({ claim, onClose, onDone }: { claim: any; onClose: () => void; onDone: () => void }) {
  const f = useForm({ reference: '', date: todayIST() });
  return (
    <Modal open={!!claim} onClose={onClose} title="Record separate payout" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={f.busy} onClick={async () => { if (await f.submit(() => post(`/reimbursements/${claim.id}/mark-paid`, f.values), 'Payout recorded')) { onClose(); onDone(); } }}>Save</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-muted">Use this only if the claim was paid outside payroll. Otherwise it is paid with the next payroll.</p>
        <Input label="Payment reference" required value={f.values.reference} onChange={f.set('reference')} error={f.errors.reference} />
        <Input label="Paid on" type="date" value={f.values.date} onChange={f.set('date')} />
        {f.formError && <Alert tone="danger">{f.formError}</Alert>}
      </div>
    </Modal>
  );
}
