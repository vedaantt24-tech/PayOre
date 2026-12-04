import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarPlus, CreditCard, Gift, Lock, Plus, Unlock, XCircle } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { post } from '../../lib/api';
import { fdate, fdatetime, inr, titleCase } from '../../lib/format';
import { useForm } from '../../components/common';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, EmptyState, ErrorState, Input, KeyValue, Modal, PageHeader, Spinner, StatCard, Tabs } from '../../components/ui';
import { AssignSubscriptionDialog, GrantFreeAccessDialog, RecordPaymentDialog, SubBadge } from '../shared';
import { Users, Building2, Activity, Wallet } from 'lucide-react';

export default function CompanyProfile() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: c, loading, error, reload } = useApi<any>(`/owner/companies/${id}`);
  const [tab, setTab] = useState('overview');
  const [dlg, setDlg] = useState<'assign' | 'grant' | 'pay' | 'extend' | 'cancel' | 'suspend' | 'reactivate' | null>(null);
  const ext = useForm({ periods: '1', until: '', create_invoice: true });
  if (loading && !c) return <Spinner />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const ent = c.entitlements; const sub = c.subscription;
  const openSp = c.sponsorships.find((s: any) => ['active', 'suspended'].includes(s.status));
  const collected = c.payments.filter((p: any) => p.status === 'success').reduce((a: number, p: any) => a + Number(p.amount) - Number(p.refunded), 0);
  return (
    <div>
      <button onClick={() => nav('/owner/companies')} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />All companies</button>
      <PageHeader title={c.name} subtitle={<span className="flex flex-wrap items-center gap-2">{c.company_code} · registered {fdate(c.created_at)} <Badge status={c.status} /> <SubBadge status={ent.status} /></span>}
        actions={<>
          <Button variant="secondary" icon={CreditCard} onClick={() => setDlg('assign')}>Change subscription</Button>
          {sub && !['free'].includes(sub.status) && <Button variant="secondary" icon={CalendarPlus} onClick={() => setDlg('extend')}>Extend</Button>}
          {!openSp && <Button icon={Gift} onClick={() => setDlg('grant')}>Grant free access</Button>}
          <Button variant="secondary" icon={Plus} onClick={() => setDlg('pay')}>Record payment</Button>
          {c.status === 'suspended' ? <Button variant="sage" icon={Unlock} onClick={() => setDlg('reactivate')}>Reactivate</Button> : <Button variant="danger" icon={Lock} onClick={() => setDlg('suspend')}>Suspend</Button>}
        </>} />
      {c.status === 'suspended' && <div className="mb-4"><Alert tone="danger">Suspended: {c.suspended_reason}. All users of this company are blocked.</Alert></div>}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Employees" value={`${c.counts.employees}${ent.employeeLimit ? ` / ${ent.employeeLimit}` : ''}`} icon={Users} hint={`${c.totals.employees_all} total records`} />
        <StatCard label="Users" value={c.totals.users} icon={Building2} hint={`${c.counts.adminUsers} admin-type${ent.userLimit ? ` / ${ent.userLimit}` : ''}`} tone="ink" />
        <StatCard label="Active users (30d)" value={c.activeUsers30} icon={Activity} hint={`last activity ${c.last_activity_at ? fdatetime(c.last_activity_at) : 'never'}`} tone="ink" />
        <StatCard label="Net collected" value={inr(collected, { decimals: false })} icon={Wallet} tone="tomato" />
      </div>
      <Tabs tabs={[{ key: 'overview', label: 'Overview' }, { key: 'history', label: 'Subscription history' }, { key: 'payments', label: 'Payments & invoices' }, { key: 'sponsored', label: 'Sponsored access' }]} value={tab} onChange={setTab} />
      {tab === 'overview' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title="Company details"><KeyValue items={[['Company ID', c.company_code], ['Contact', c.contact_name ?? '—'], ['Email', c.email ?? '—'], ['Phone', c.phone ?? '—'], ['City', [c.city, c.state].filter(Boolean).join(', ') || '—'], ['GSTIN', c.gstin ?? '—'], ['Source', titleCase(c.registration_source)]]} /></Card>
          <Card title="Subscription">
            {sub ? <KeyValue items={[['Plan', sub.plan_name], ['Status', <SubBadge status={ent.status} />], ['Price', `${inr(sub.agreed_price)} / ${sub.billing_cycle}`], ['List price', inr(sub.list_price)], ['Discount', inr(sub.discount_amount)],
              ['Start', fdate(sub.start_date)], ['Expiry', fdate(sub.expiry_date)], ['Renewal', fdate(sub.renewal_date)], ['Employee limit', String(ent.employeeLimit ?? 'Unlimited')], ['Admin user limit', String(ent.userLimit ?? 'Unlimited')]]} /> : <EmptyState title="No subscription" />}
            {ent.fallback && <div className="mt-3"><Alert tone="warning">Subscription {ent.status}: the company is on Free-plan limits.</Alert></div>}
            {sub && !['cancelled', 'free'].includes(sub.status) && <Button className="mt-3" size="sm" variant="ghost" icon={XCircle} onClick={() => setDlg('cancel')}>Cancel subscription</Button>}
          </Card>
          <Card title="Administrators & usage (30 days)">
            <ul className="mb-3 space-y-1 text-sm">{c.admins.map((a: any) => <li key={a.id}>{a.full_name} <span className="text-muted">· {a.email}</span><span className="block text-[11px] text-muted">last sign-in {a.last_login_at ? fdatetime(a.last_login_at) : 'never'}</span></li>)}</ul>
            <KeyValue items={[['Sign-ins', c.usage30.logins], ['Payroll runs', c.usage30.payroll_runs], ['Payslips', c.usage30.payslips], ['Attendance records', c.usage30.attendance], ['Leave requests', c.usage30.leave_requests], ['Employees added', c.usage30.employees_added]]} />
            <p className="mt-3 text-[11px] text-muted">For privacy, the Owner Control Center shows counts only — never employee or payroll details.</p>
          </Card>
          <Card title="Enabled features" className="lg:col-span-3"><div className="flex flex-wrap gap-1.5">{ent.features.map((x: string) => <Badge key={x} tone="green">{titleCase(x)}</Badge>)}</div></Card>
        </div>
      )}
      {tab === 'history' && (
        <Card padded={false}><DataTable rows={c.history} pageSize={20} empty={<EmptyState title="No history" />} columns={[
          { key: 'created_at', header: 'When', render: (r) => fdatetime(r.created_at) }, { key: 'action', header: 'Action', render: (r) => <b>{titleCase(r.action)}</b> },
          { key: 'plans', header: 'Plan', render: (r) => (r.from_plan && r.from_plan !== r.to_plan ? `${r.from_plan} → ${r.to_plan}` : r.to_plan ?? '—') },
          { key: 'status', header: 'Status', render: (r) => `${r.from_status ? titleCase(r.from_status) + ' → ' : ''}${titleCase(r.to_status) || '—'}` },
          { key: 'agreed_price', header: 'Price', render: (r) => (r.agreed_price ? `${inr(r.agreed_price)} / ${r.billing_cycle}` : '—') }, { key: 'expiry_date', header: 'Expiry', render: (r) => fdate(r.expiry_date) },
          { key: 'owner_name', header: 'By', render: (r) => r.owner_name ?? 'System' }]} /></Card>
      )}
      {tab === 'payments' && (
        <div className="space-y-4">
          <Card title="Invoices" padded={false}><DataTable rows={c.invoices} empty={<EmptyState title="No invoices" />} columns={[
            { key: 'invoice_number', header: 'Invoice' }, { key: 'description', header: 'Description' }, { key: 'issue_date', header: 'Issued', render: (r) => fdate(r.issue_date) }, { key: 'due_date', header: 'Due', render: (r) => fdate(r.due_date) },
            { key: 'net_amount', header: 'Net', align: 'right', render: (r) => inr(r.net_amount) }, { key: 'paid_amount', header: 'Paid', align: 'right', render: (r) => inr(r.paid_amount) }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status === 'partially_paid' ? 'pending' : r.status}>{titleCase(r.status)}</Badge> }]} /></Card>
          <Card title="Payments" padded={false}><DataTable rows={c.payments} empty={<EmptyState title="No payments" />} columns={[
            { key: 'transaction_code', header: 'Transaction' }, { key: 'payment_date', header: 'Date', render: (r) => fdate(r.payment_date) }, { key: 'invoice_number', header: 'Invoice', render: (r) => r.invoice_number ?? '—' },
            { key: 'amount', header: 'Amount', align: 'right', render: (r) => inr(r.amount) }, { key: 'refunded', header: 'Refunded', align: 'right', render: (r) => (Number(r.refunded) ? inr(r.refunded) : '—') },
            { key: 'method', header: 'Method', render: (r) => titleCase(r.method) }, { key: 'reference', header: 'Reference', render: (r) => r.reference ?? '—' }, { key: 'status', header: 'Status', render: (r) => <Badge status={r.status === 'success' ? 'paid' : r.status} /> }]} /></Card>
        </div>
      )}
      {tab === 'sponsored' && (
        <Card padded={false} actions={<Button size="sm" variant="ghost" onClick={() => nav('/owner/sponsored')}>Manage in My Sponsored Companies</Button>}>
          <DataTable rows={c.sponsorships} empty={<EmptyState icon={Gift} title="Never sponsored" action={<Button icon={Gift} onClick={() => setDlg('grant')}>Grant free access</Button>} />} columns={[
            { key: 'plan_name', header: 'Plan' }, { key: 'status', header: 'Status', render: (r) => (r.status === 'active' ? <SubBadge status="owner_sponsored" /> : <Badge status={r.status} />) },
            { key: 'start_date', header: 'Start', render: (r) => fdate(r.start_date) }, { key: 'expiry_date', header: 'Expiry', render: (r) => (r.expiry_date ? fdate(r.expiry_date) : 'Lifetime') },
            { key: 'monthly_value', header: 'Value / month', align: 'right', render: (r) => inr(r.monthly_value) }, { key: 'note', header: 'Note', className: 'max-w-xs truncate' }]} />
        </Card>
      )}
      <AssignSubscriptionDialog open={dlg === 'assign'} onClose={() => setDlg(null)} companyId={c.id} companyName={c.name} current={sub} onDone={reload} />
      <GrantFreeAccessDialog open={dlg === 'grant'} onClose={() => setDlg(null)} presetCompany={{ id: c.id, name: c.name }} onDone={reload} />
      <RecordPaymentDialog open={dlg === 'pay'} onClose={() => setDlg(null)} companyId={c.id} onDone={reload} />
      <Modal open={dlg === 'extend'} onClose={() => setDlg(null)} title="Extend subscription" footer={<><Button variant="secondary" onClick={() => setDlg(null)}>Cancel</Button>
        <Button loading={ext.busy} onClick={async () => { if (await ext.submit(() => post(`/owner/companies/${c.id}/subscription/extend`, { periods: Number(ext.values.periods) || 1, until: ext.values.until || null, create_invoice: ext.values.create_invoice }), 'Subscription extended')) { setDlg(null); reload(); } }}>Extend</Button></>}>
        <div className="space-y-3">
          <p className="text-sm text-muted">Current expiry: {fdate(sub?.expiry_date)}. Extension starts the day after (or today if already expired).</p>
          <Input label={`Billing periods to add (${sub?.billing_cycle})`} type="number" min="1" value={ext.values.periods} onChange={ext.set('periods')} />
          <Input label="…or extend until a specific date" type="date" value={ext.values.until} onChange={ext.set('until')} />
          <Checkbox label="Create a renewal invoice (pending until paid)" checked={ext.values.create_invoice} onChange={(v) => ext.setValues({ ...ext.values, create_invoice: v })} />
          {ext.formError && <Alert tone="danger">{ext.formError}</Alert>}
        </div>
      </Modal>
      <ConfirmDialog open={dlg === 'cancel'} onClose={() => setDlg(null)} title="Cancel subscription" danger requireReason confirmLabel="Cancel subscription" message="The company falls back to Free-plan limits. Unpaid invoices are cancelled. Data is kept."
        onConfirm={async (reason) => { await post(`/owner/companies/${c.id}/subscription/cancel`, { reason }); reload(); }} />
      <ConfirmDialog open={dlg === 'suspend'} onClose={() => setDlg(null)} title={`Suspend ${c.name}`} danger requireReason confirmLabel="Suspend company" message="All users of this company are signed out and blocked until you reactivate it. No data is deleted."
        onConfirm={async (reason) => { await post(`/owner/companies/${c.id}/suspend`, { reason }); reload(); }} />
      <ConfirmDialog open={dlg === 'reactivate'} onClose={() => setDlg(null)} title={`Reactivate ${c.name}`} confirmLabel="Reactivate" message="Users can sign in again and the previous subscription status is restored."
        onConfirm={async () => { await post(`/owner/companies/${c.id}/reactivate`); reload(); }} />
    </div>
  );
}
