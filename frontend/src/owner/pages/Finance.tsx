import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FileDown, FileSpreadsheet, FileText, Plus, Receipt, Undo2, Wallet } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { download, post, qs } from '../../lib/api';
import { compactInr, fdate, inr, titleCase, todayIST } from '../../lib/format';
import { useAction, useForm } from '../../components/common';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, Input, Modal, PageHeader, Select, Spinner, Tabs, cx } from '../../components/ui';
import { CompanyPicker, RecordPaymentDialog, useRange } from '../shared';

export default function Finance() {
  const [tab, setTab] = useState('revenue');
  return (
    <div>
      <PageHeader title="Payments & Revenue" subtitle="Collected money, pending invoices, refunds and complimentary value — kept strictly separate" />
      <Tabs tabs={[{ key: 'revenue', label: 'Revenue' }, { key: 'payments', label: 'Payment register' }, { key: 'invoices', label: 'Invoices' }, { key: 'refunds', label: 'Refunds' }, { key: 'reports', label: 'Financial reports' }]} value={tab} onChange={setTab} />
      {tab === 'revenue' && <Revenue />}
      {tab === 'payments' && <Payments />}
      {tab === 'invoices' && <Invoices />}
      {tab === 'refunds' && <Refunds />}
      {tab === 'reports' && <Reports />}
    </div>
  );
}

function Revenue() {
  const { qs: rq, control } = useRange('year');
  const { data, loading } = useApi<any>(`/owner/revenue?${rq}`);
  const nav = useNavigate();
  if (loading && !data) return <Spinner />;
  const s = data.summary;
  const box = (l: string, v: string, cls = '', hint?: string) => <div className={cx('card p-4', cls)}><p className="text-xs text-muted">{l}</p><p className="text-xl font-semibold tabular-nums">{inr(v)}</p>{hint && <p className="text-[11px] text-muted">{hint}</p>}</div>;
  return (
    <div className="space-y-4">
      {control}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {box('1. Money collected', s.collected, '', 'successful payments only')}
        {box('2. Money pending', s.pending, '', `${inr(s.overdue)} overdue (${s.overdueCount})`)}
        {box('3. Refunds', s.refunds)}
        {box('4. Complimentary access value', s.complimentaryValue, 'bg-sage-50', 'not revenue')}
        {box('5. Net collected revenue', s.netCollected, 'border-tomato-200 bg-tomato-50', 'collected − refunds')}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {box('Revenue this month', s.revenueThisMonth)}{box('Revenue this year', s.revenueThisYear)}{box('MRR', s.mrr)}{box('ARR', s.arr)}{box('Discounts given', s.discounts)}
      </div>
      <Card title="Monthly revenue (12 months)">
        <div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.monthly}>
          <CartesianGrid stroke="#E3E0D5" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} /><YAxis tickFormatter={(v) => compactInr(v)} tick={{ fontSize: 11 }} width={60} tickLine={false} axisLine={false} />
          <Tooltip formatter={(v: any) => inr(v)} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
          <Bar dataKey="collected" name="Collected" fill="#9CAF88" radius={[4, 4, 0, 0]} /><Bar dataKey="refunds" name="Refunds" fill="#E8412C" radius={[4, 4, 0, 0]} />
        </BarChart></ResponsiveContainer></div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Revenue by plan" padded={false}><DataTable rows={data.byPlan.map((x: any, i: number) => ({ ...x, i }))} rowKey="i" empty={<EmptyState title="No payments in this period" />} columns={[
          { key: 'plan', header: 'Plan' }, { key: 'payments', header: 'Payments', align: 'right' }, { key: 'collected', header: 'Collected', align: 'right', render: (r) => inr(r.collected) }]} /></Card>
        <Card title="Revenue by company" padded={false}><DataTable rows={data.byCompany} onRowClick={(r) => nav(`/owner/companies/${r.id}`)} empty={<EmptyState title="No payments in this period" />} columns={[
          { key: 'name', header: 'Company' }, { key: 'collected', header: 'Collected', align: 'right', render: (r) => inr(r.collected) }, { key: 'refunds', header: 'Refunds', align: 'right', render: (r) => inr(r.refunds) }]} /></Card>
      </div>
    </div>
  );
}

function Payments() {
  const [status, setStatus] = useState(''); const [method, setMethod] = useState('');
  const { data, loading, reload } = useApi<any[]>(`/owner/payments${qs({ status, method })}`);
  const [rec, setRec] = useState(false); const [refund, setRefund] = useState<any>(null); const [mark, setMark] = useState<any>(null);
  return (
    <Card padded={false} title="Payment register" actions={<>
      <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={[{ value: 'success', label: 'Success' }, { value: 'pending', label: 'Pending' }, { value: 'failed', label: 'Failed' }]} />
      <Select value={method} onChange={(e) => setMethod(e.target.value)} placeholder="All methods" options={['bank_transfer', 'upi', 'cash', 'other', 'gateway'].map((m) => ({ value: m, label: titleCase(m) }))} />
      <Button icon={Plus} onClick={() => setRec(true)}>Record payment</Button></>}>
      <DataTable loading={loading} rows={data ?? []} pageSize={25} empty={<EmptyState icon={Wallet} title="No payments recorded" />} columns={[
        { key: 'transaction_code', header: 'Transaction ID', render: (r) => <span className="font-mono text-xs">{r.transaction_code}</span> }, { key: 'company', header: 'Company', sortable: true },
        { key: 'invoice_number', header: 'Subscription invoice', render: (r) => r.invoice_number ?? '—' }, { key: 'amount', header: 'Amount', align: 'right', sortable: true, render: (r) => <b>{inr(r.amount)}</b> },
        { key: 'payment_date', header: 'Date', sortable: true, render: (r) => fdate(r.payment_date) }, { key: 'method', header: 'Method', render: (r) => titleCase(r.method) },
        { key: 'reference', header: 'Reference', render: (r) => r.reference ?? '—' }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status === 'success' ? 'paid' : r.status}>{titleCase(r.status)}</Badge> },
        { key: 'refunded', header: 'Refunded', align: 'right', render: (r) => (Number(r.refunded) ? inr(r.refunded) : '—') }, { key: 'notes', header: 'Notes', className: 'max-w-[160px] truncate', render: (r) => r.notes ?? '—' },
        { key: 'a', header: '', render: (r) => <div className="flex gap-1">
          {r.status === 'success' && Number(r.refunded) < Number(r.amount) && <Button size="sm" variant="ghost" icon={Undo2} onClick={() => setRefund(r)}>Refund</Button>}
          {r.status === 'pending' && <><Button size="sm" variant="sage" onClick={() => setMark({ r, status: 'success' })}>Received</Button><Button size="sm" variant="danger" onClick={() => setMark({ r, status: 'failed' })}>Failed</Button></>}
        </div> },
      ]} />
      <RecordPaymentDialog open={rec} onClose={() => setRec(false)} onDone={reload} />
      {refund && <RefundDialog payment={refund} onClose={() => setRefund(null)} onDone={reload} />}
      <ConfirmDialog open={!!mark} onClose={() => setMark(null)} title={`Mark payment ${mark?.status === 'success' ? 'received' : 'failed'}`} danger={mark?.status === 'failed'} confirmLabel="Confirm"
        message={`${mark?.r.transaction_code} · ${inr(mark?.r.amount)}`} onConfirm={async () => { await post(`/owner/payments/${mark.r.id}/status`, { status: mark.status }); reload(); }} />
    </Card>
  );
}

function RefundDialog({ payment, onClose, onDone }: { payment: any; onClose: () => void; onDone: () => void }) {
  const max = Number(payment.amount) - Number(payment.refunded);
  const f = useForm({ amount: max.toFixed(2), refund_date: todayIST(), reason: '', reference: '' });
  return (
    <Modal open onClose={onClose} title={`Record refund · ${payment.transaction_code}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={f.busy} onClick={async () => { if (await f.submit(() => post(`/owner/payments/${payment.id}/refund`, f.values), 'Refund recorded')) { onClose(); onDone(); } }}>Save refund</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-muted">Up to {inr(max)} can be refunded. Record it after returning the money through your bank.</p>
        <Input label="Refund amount (₹)" type="number" value={f.values.amount} onChange={f.set('amount')} error={f.errors.amount} />
        <Input label="Refund date" type="date" value={f.values.refund_date} onChange={f.set('refund_date')} />
        <Input label="Reason" required value={f.values.reason} onChange={f.set('reason')} error={f.errors.reason} />
        <Input label="Reference" value={f.values.reference} onChange={f.set('reference')} />
        {f.formError && <Alert tone="danger">{f.formError}</Alert>}
      </div>
    </Modal>
  );
}

function Invoices() {
  const [status, setStatus] = useState('');
  const { data, loading, reload } = useApi<any[]>(`/owner/invoices${qs({ status })}`);
  const [pay, setPay] = useState<any>(null); const [cancel, setCancel] = useState<any>(null); const [create, setCreate] = useState(false);
  const f = useForm<any>({ description: '', amount: '', discount_amount: '0', due_date: '', notes: '' });
  const [company, setCompany] = useState('');
  return (
    <Card padded={false} title="Subscription invoices" subtitle="Pending invoices are money owed — not revenue until paid" actions={<>
      <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={[{ value: 'pending', label: 'Pending' }, { value: 'partially_paid', label: 'Partially paid' }, { value: 'overdue', label: 'Overdue' }, { value: 'paid', label: 'Paid' }, { value: 'cancelled', label: 'Cancelled' }]} />
      <Button size="sm" icon={Plus} onClick={() => setCreate(true)}>New invoice</Button></>}>
      <DataTable loading={loading} rows={data ?? []} pageSize={25} empty={<EmptyState icon={Receipt} title="No invoices" />} columns={[
        { key: 'invoice_number', header: 'Invoice', render: (r) => <span className="font-mono text-xs">{r.invoice_number}</span> }, { key: 'company', header: 'Company', sortable: true }, { key: 'description', header: 'Description', className: 'max-w-[200px] truncate' },
        { key: 'issue_date', header: 'Issued', render: (r) => fdate(r.issue_date) }, { key: 'due_date', header: 'Due', sortable: true, render: (r) => <span className={r.is_overdue ? 'font-semibold text-tomato-600' : ''}>{fdate(r.due_date)}</span> },
        { key: 'net_amount', header: 'Net', align: 'right', render: (r) => inr(r.net_amount) }, { key: 'paid_amount', header: 'Paid', align: 'right', render: (r) => inr(r.paid_amount) },
        { key: 'status', header: 'Status', render: (r) => <Badge status={r.is_overdue ? 'overdue' : r.status === 'partially_paid' ? 'pending' : r.status}>{r.is_overdue ? 'Overdue' : titleCase(r.status)}</Badge> },
        { key: 'a', header: '', render: (r) => ['pending', 'partially_paid'].includes(r.status) && <div className="flex gap-1"><Button size="sm" variant="sage" onClick={() => setPay(r)}>Record payment</Button>{Number(r.paid_amount) === 0 && <Button size="sm" variant="ghost" onClick={() => setCancel(r)}>Cancel</Button>}</div> }]} />
      {pay && <RecordPaymentDialog open onClose={() => setPay(null)} companyId={pay.company_id} invoice={pay} onDone={reload} />}
      <ConfirmDialog open={!!cancel} onClose={() => setCancel(null)} title="Cancel invoice" danger confirmLabel="Cancel invoice" message={`Cancel ${cancel?.invoice_number}?`} onConfirm={async () => { await post(`/owner/invoices/${cancel.id}/cancel`); reload(); }} />
      <Modal open={create} onClose={() => setCreate(false)} title="New invoice" footer={<><Button variant="secondary" onClick={() => setCreate(false)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { if (await f.submit(() => post('/owner/invoices', { ...f.values, company_id: Number(company), due_date: f.values.due_date || undefined, notes: f.values.notes || null }), 'Invoice created')) { setCreate(false); reload(); } }}>Create</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><CompanyPicker value={company} onChange={setCompany} /></div>
          <Input label="Description" className="sm:col-span-2" required value={f.values.description} onChange={f.set('description')} error={f.errors.description} />
          <Input label="Amount (₹)" type="number" required value={f.values.amount} onChange={f.set('amount')} error={f.errors.amount} />
          <Input label="Discount (₹)" type="number" value={f.values.discount_amount} onChange={f.set('discount_amount')} />
          <Input label="Due date" type="date" value={f.values.due_date} onChange={f.set('due_date')} hint="Default: payment terms in settings" />
          <Input label="Notes" value={f.values.notes} onChange={f.set('notes')} />
          {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
        </div>
      </Modal>
    </Card>
  );
}

function Refunds() {
  const { data, loading } = useApi<any[]>('/owner/refunds');
  return <Card padded={false} title="Refunds"><DataTable loading={loading} rows={data ?? []} empty={<EmptyState icon={Undo2} title="No refunds" />} columns={[
    { key: 'refund_date', header: 'Date', render: (r) => fdate(r.refund_date) }, { key: 'company', header: 'Company' }, { key: 'transaction_code', header: 'Payment' },
    { key: 'amount', header: 'Amount', align: 'right', render: (r) => inr(r.amount) }, { key: 'reason', header: 'Reason' }, { key: 'reference', header: 'Reference', render: (r) => r.reference ?? '—' }]} /></Card>;
}

function Reports() {
  const { qs: rq, control } = useRange('year');
  const { run, busy } = useAction();
  const reports = [['revenue_summary', 'Revenue summary', 'Collected, refunds, net, pending, overdue, discounts, complimentary value, MRR/ARR'], ['payments', 'Payment register', 'Every transaction in the period'],
    ['invoices', 'Invoices', 'Invoices issued in the period'], ['revenue_by_company', 'Revenue by company', 'Collected and refunded per company'], ['subscriptions', 'Subscriptions', 'Current subscription of every company'], ['sponsored', 'Sponsored companies', 'All free-access grants and their value']];
  return (
    <div className="space-y-4">{control}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{reports.map(([k, l, d]) => (
        <Card key={k} title={l} subtitle={d}><div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={FileText} loading={busy === `${k}pdf`} onClick={() => run(`${k}pdf`, () => download(`/owner/reports/${k}?${rq}&format=pdf`))}>PDF</Button>
          <Button size="sm" variant="secondary" icon={FileSpreadsheet} loading={busy === `${k}xlsx`} onClick={() => run(`${k}xlsx`, () => download(`/owner/reports/${k}?${rq}&format=xlsx`))}>Excel</Button>
          <Button size="sm" variant="secondary" icon={FileDown} loading={busy === `${k}csv`} onClick={() => run(`${k}csv`, () => download(`/owner/reports/${k}?${rq}&format=csv`))}>CSV</Button>
        </div></Card>
      ))}</div>
    </div>
  );
}
