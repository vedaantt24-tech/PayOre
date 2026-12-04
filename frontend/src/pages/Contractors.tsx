import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, HandCoins, Pencil, Plus } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { post, put, qs } from '../lib/api';
import { fdate, inr, titleCase, todayIST } from '../lib/format';
import { useAction, useForm } from '../components/common';
import { Alert, Badge, Button, Card, DataTable, EmptyState, ErrorState, Input, KeyValue, Modal, PageHeader, SearchInput, Select, Spinner, StatCard, Tabs, Textarea } from '../components/ui';

export default function Contractors() {
  const { id } = useParams();
  return id ? <ContractorDetail id={Number(id)} /> : <ContractorList />;
}

const EMPTY = { contractor_code: '', name: '', business_name: '', email: '', phone: '', pan: '', gstin: '', address: '', bank_name: '', account_number: '', ifsc: '', contract_start: '', contract_end: '', rate_type: 'fixed', rate: '0', tds_section: '194J', tds_rate: '10', status: 'active', notes: '' };

function ContractorForm({ open, initial, onClose, onDone }: { open: boolean; initial: any; onClose: () => void; onDone: (id?: number) => void }) {
  const f = useForm<any>(EMPTY);
  useEffect(() => {
    if (open) f.setValues(initial ? { ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, initial[k] ?? ''])), pan: '', account_number: '', rate: String(Number(initial.rate)), tds_rate: String(Number(initial.tds_rate)) } : EMPTY);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const v = f.values; const E = f.errors;
  const save = async () => { const r = await f.submit(() => (initial ? put(`/contractors/${initial.id}`, v) : post('/contractors', v)), 'Contractor saved'); if (r) { onClose(); onDone(r.id); } };
  return (
    <Modal open={open} onClose={onClose} size="lg" title={initial ? 'Edit contractor' : 'Add contractor'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={f.busy} onClick={save}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input label="Name" required value={v.name} onChange={f.set('name')} error={E.name} />
        <Input label="Business name" value={v.business_name} onChange={f.set('business_name')} />
        <Input label="Contractor ID" hint="Blank = auto" value={v.contractor_code} onChange={f.set('contractor_code')} />
        <Input label="Email" value={v.email} onChange={f.set('email')} error={E.email} />
        <Input label="Phone" value={v.phone} onChange={f.set('phone')} />
        <Input label="PAN" placeholder={initial?.pan_masked ? `${initial.pan_masked} (blank = keep)` : ''} value={v.pan} onChange={f.set('pan')} error={E.pan} />
        <Input label="GSTIN" value={v.gstin} onChange={f.set('gstin')} error={E.gstin} />
        <Input label="Contract start" type="date" value={v.contract_start} onChange={f.set('contract_start')} />
        <Input label="Contract end" type="date" value={v.contract_end} onChange={f.set('contract_end')} />
        <Select label="Rate type" value={v.rate_type} onChange={f.set('rate_type')} options={['fixed', 'hourly', 'daily', 'milestone'].map((x) => ({ value: x, label: titleCase(x) }))} />
        <Input label="Rate (₹)" type="number" value={v.rate} onChange={f.set('rate')} error={E.rate} />
        <Select label="Status" value={v.status} onChange={f.set('status')} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
        <Select label="TDS section" value={v.tds_section} onChange={f.set('tds_section')} options={[{ value: '194J', label: '194J · Professional/technical' }, { value: '194C', label: '194C · Contracts' }, { value: '194H', label: '194H · Commission' }, { value: '194I', label: '194I · Rent' }, { value: 'NONE', label: 'No TDS' }]} />
        <Input label="TDS rate (%)" type="number" value={v.tds_rate} onChange={f.set('tds_rate')} hint="Verify the applicable rate" />
        <Input label="Bank name" value={v.bank_name} onChange={f.set('bank_name')} />
        <Input label="Account number" placeholder={initial?.account_masked ? `${initial.account_masked} (blank = keep)` : ''} value={v.account_number} onChange={f.set('account_number')} error={E.account_number} />
        <Input label="IFSC" value={v.ifsc} onChange={f.set('ifsc')} error={E.ifsc} />
        <Textarea label="Address" className="sm:col-span-3" value={v.address} onChange={f.set('address')} />
        <Input label="Notes" className="sm:col-span-3" value={v.notes} onChange={f.set('notes')} />
        {f.formError && <div className="sm:col-span-3"><Alert tone="danger">{f.formError}</Alert></div>}
      </div>
    </Modal>
  );
}

function ContractorList() {
  const nav = useNavigate();
  const [tab, setTab] = useState('contractors');
  const [q, setQ] = useState('');
  const { data, loading, reload } = useApi<any[]>(`/contractors${qs({ q })}`);
  const pays = useApi<any[]>(tab === 'payments' ? '/contractors/payments/all' : null);
  const [open, setOpen] = useState(false);
  return (
    <div>
      <PageHeader title="Contractors" subtitle="Freelancers and vendors paid against invoices, with TDS tracking" actions={<Button icon={Plus} onClick={() => setOpen(true)}>Add contractor</Button>} />
      <Tabs tabs={[{ key: 'contractors', label: 'Contractors' }, { key: 'payments', label: 'All payments' }]} value={tab} onChange={setTab} />
      {tab === 'contractors' ? (
        <Card padded={false} actions={<SearchInput value={q} onChange={setQ} placeholder="Search contractors" />}>
          <DataTable loading={loading} rows={data ?? []} onRowClick={(r) => nav(`/contractors/${r.id}`)} empty={<EmptyState icon={HandCoins} title="No contractors" action={<Button icon={Plus} onClick={() => setOpen(true)}>Add contractor</Button>} />} columns={[
            { key: 'name', header: 'Contractor', sortable: true, render: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted">{r.contractor_code} · {r.business_name ?? '—'}</p></div> },
            { key: 'rate', header: 'Rate', render: (r) => `${inr(r.rate)} / ${r.rate_type}` }, { key: 'tds_section', header: 'TDS', render: (r) => `${r.tds_section} @ ${Number(r.tds_rate)}%` },
            { key: 'contract_end', header: 'Contract', render: (r) => `${fdate(r.contract_start)} → ${fdate(r.contract_end)}` }, { key: 'total_paid', header: 'Total paid', align: 'right', render: (r) => inr(r.total_paid) },
            { key: 'pending_payments', header: 'Pending', align: 'right' }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> },
          ]} />
        </Card>
      ) : (
        <Card padded={false}><DataTable loading={pays.loading} rows={pays.data ?? []} onRowClick={(r) => nav(`/contractors/${r.contractor_id}`)} empty={<EmptyState title="No payments" />} columns={[
          { key: 'name', header: 'Contractor', render: (r) => `${r.name} (${r.contractor_code})` }, { key: 'invoice_number', header: 'Invoice' }, { key: 'invoice_date', header: 'Date', render: (r) => fdate(r.invoice_date) },
          { key: 'gross_amount', header: 'Gross', align: 'right', render: (r) => inr(r.gross_amount) }, { key: 'tds_amount', header: 'TDS', align: 'right', render: (r) => inr(r.tds_amount) },
          { key: 'net_amount', header: 'Net', align: 'right', render: (r) => <b>{inr(r.net_amount)}</b> }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status} /> }]} /></Card>
      )}
      <ContractorForm open={open} initial={null} onClose={() => setOpen(false)} onDone={(id) => (id ? nav(`/contractors/${id}`) : reload())} />
    </div>
  );
}

function ContractorDetail({ id }: { id: number }) {
  const nav = useNavigate();
  const { data: c, loading, error, reload } = useApi<any>(`/contractors/${id}`);
  const [edit, setEdit] = useState(false);
  const [add, setAdd] = useState(false);
  const [pay, setPay] = useState<any>(null);
  const { run } = useAction();
  const f = useForm({ invoice_number: '', invoice_date: todayIST(), description: '', gross_amount: '' });
  const p = useForm({ payment_reference: '', payment_date: todayIST() });
  if (loading && !c) return <Spinner />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const paid = c.payments.filter((x: any) => x.status === 'paid');
  const tdsPreview = Math.round((Number(f.values.gross_amount || 0) * Number(c.tds_rate)) / 100);
  return (
    <div>
      <button onClick={() => nav('/contractors')} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />All contractors</button>
      <PageHeader title={c.name} subtitle={<span className="flex items-center gap-2">{c.contractor_code} · {c.business_name ?? 'Individual'} <Badge status={c.status} /></span>}
        actions={<><Button variant="secondary" icon={Pencil} onClick={() => setEdit(true)}>Edit</Button><Button icon={Plus} onClick={() => setAdd(true)} disabled={c.status !== 'active'}>Add invoice</Button></>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total paid (net)" value={inr(paid.reduce((a: number, x: any) => a + Number(x.net_amount), 0))} icon={HandCoins} />
        <StatCard label="TDS deducted" value={inr(paid.reduce((a: number, x: any) => a + Number(x.tds_amount), 0))} icon={HandCoins} tone="ink" />
        <StatCard label="Pending invoices" value={c.payments.filter((x: any) => ['pending', 'approved'].includes(x.status)).length} icon={HandCoins} tone="tomato" />
        <StatCard label="Rate" value={inr(c.rate, { decimals: false })} hint={titleCase(c.rate_type)} icon={HandCoins} tone="ink" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Profile"><KeyValue items={[['Email', c.email ?? '—'], ['Phone', c.phone ?? '—'], ['PAN', c.pan_masked ?? '—'], ['GSTIN', c.gstin ?? '—'], ['Contract', `${fdate(c.contract_start)} → ${fdate(c.contract_end)}`], ['TDS', `${c.tds_section} @ ${Number(c.tds_rate)}%`], ['Bank', c.bank_name ?? '—'], ['Account', c.account_masked ?? '—'], ['IFSC', c.ifsc ?? '—'], ['Address', c.address ?? '—']]} /></Card>
        <Card title="Payment history" className="lg:col-span-2" padded={false}>
          <DataTable rows={c.payments} empty={<EmptyState title="No invoices yet" />} columns={[
            { key: 'invoice_number', header: 'Invoice', render: (r) => r.invoice_number ?? '—' }, { key: 'invoice_date', header: 'Date', render: (r) => fdate(r.invoice_date) }, { key: 'description', header: 'Description', className: 'max-w-[160px] truncate' },
            { key: 'gross_amount', header: 'Gross', align: 'right', render: (r) => inr(r.gross_amount) }, { key: 'tds_amount', header: 'TDS', align: 'right', render: (r) => inr(r.tds_amount) },
            { key: 'net_amount', header: 'Net', align: 'right', render: (r) => <b>{inr(r.net_amount)}</b> }, { key: 'status', header: 'Status', render: (r) => <div><Badge status={r.status} />{r.payment_reference && <p className="text-[11px] text-muted">{r.payment_reference}</p>}</div> },
            { key: 'a', header: '', render: (r) => <div className="flex gap-1">
              {r.status === 'pending' && <Button size="sm" variant="sage" onClick={() => run('ap', () => post(`/contractors/payments/${r.id}/status`, { status: 'approved' }), 'Approved').then(reload)}>Approve</Button>}
              {r.status === 'approved' && <Button size="sm" onClick={() => setPay(r)}>Mark paid</Button>}
              {['pending', 'approved'].includes(r.status) && <Button size="sm" variant="ghost" onClick={() => run('cn', () => post(`/contractors/payments/${r.id}/status`, { status: 'cancelled' }), 'Cancelled').then(reload)}>Cancel</Button>}</div> },
          ]} />
        </Card>
      </div>
      <ContractorForm open={edit} initial={c} onClose={() => setEdit(false)} onDone={reload} />
      <Modal open={add} onClose={() => setAdd(false)} title="Add invoice / payment" footer={<><Button variant="secondary" onClick={() => setAdd(false)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { if (await f.submit(() => post(`/contractors/${id}/payments`, f.values), 'Invoice added')) { setAdd(false); reload(); } }}>Add</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Invoice number" value={f.values.invoice_number} onChange={f.set('invoice_number')} />
          <Input label="Invoice date" type="date" required value={f.values.invoice_date} onChange={f.set('invoice_date')} />
          <Input label="Description" className="sm:col-span-2" required value={f.values.description} onChange={f.set('description')} error={f.errors.description} />
          <Input label="Gross amount (₹)" type="number" required value={f.values.gross_amount} onChange={f.set('gross_amount')} error={f.errors.gross_amount} />
          <div className="rounded-lg bg-cream p-3 text-sm"><p className="text-xs text-muted">TDS @ {Number(c.tds_rate)}%</p><p>{inr(tdsPreview)} · Net {inr(Number(f.values.gross_amount || 0) - tdsPreview)}</p></div>
          {f.formError && <div className="sm:col-span-2"><Alert tone="danger">{f.formError}</Alert></div>}
        </div>
      </Modal>
      <Modal open={!!pay} onClose={() => setPay(null)} title="Record payment" footer={<><Button variant="secondary" onClick={() => setPay(null)}>Cancel</Button>
        <Button loading={p.busy} onClick={async () => { if (await p.submit(() => post(`/contractors/payments/${pay.id}/status`, { status: 'paid', ...p.values }), 'Payment recorded')) { setPay(null); reload(); } }}>Save</Button></>}>
        <div className="space-y-3"><p className="text-sm text-muted">Record after paying {inr(pay?.net_amount)} through your bank. TDS of {inr(pay?.tds_amount)} is added to the compliance tracker.</p>
          <Input label="Payment reference (UTR)" required value={p.values.payment_reference} onChange={p.set('payment_reference')} />
          <Input label="Payment date" type="date" required value={p.values.payment_date} onChange={p.set('payment_date')} />
          {p.formError && <Alert tone="danger">{p.formError}</Alert>}</div>
      </Modal>
    </div>
  );
}
