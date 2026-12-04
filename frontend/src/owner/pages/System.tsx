import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, DatabaseBackup, Download, KeyRound, Save } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { download, post, put, qs, setCsrf } from '../../lib/api';
import { fdatetime, fileSize, titleCase } from '../../lib/format';
import { useAction, useForm } from '../../components/common';
import { Alert, Button, Card, Checkbox, DataTable, EmptyState, Input, Modal, PageHeader, Pagination, Select, Spinner, Tabs, cx } from '../../components/ui';

export default function System() {
  const [tab, setTab] = useState('notifications');
  return (
    <div>
      <PageHeader title="Notifications & System" subtitle="Owner alerts, audit trail, registration and billing settings, database backups" />
      <Tabs tabs={[{ key: 'notifications', label: 'Notifications' }, { key: 'audit', label: 'Owner audit log' }, { key: 'settings', label: 'Platform settings' }, { key: 'backups', label: 'Backups' }, { key: 'account', label: 'My owner account' }]} value={tab} onChange={setTab} />
      {tab === 'notifications' && <Notifications />}
      {tab === 'audit' && <Audit />}
      {tab === 'settings' && <PlatformSettings />}
      {tab === 'backups' && <Backups />}
      {tab === 'account' && <Account />}
    </div>
  );
}

function Notifications() {
  const { data, loading, reload } = useApi<any>('/owner/notifications');
  const [type, setType] = useState('');
  const nav = useNavigate();
  if (loading && !data) return <Spinner />;
  const types = [...new Set<string>(data.items.map((i: any) => i.type))];
  const items = data.items.filter((i: any) => !type || i.type === type);
  return (
    <Card padded={false} title={`${data.unread} unread`} actions={<><Select value={type} onChange={(e) => setType(e.target.value)} placeholder="All types" options={types.map((t) => ({ value: t, label: titleCase(t) }))} />
      <Button size="sm" variant="secondary" onClick={async () => { await post('/owner/notifications/read-all'); reload(); }}>Mark all read</Button></>}>
      {!items.length ? <EmptyState icon={Bell} title="No notifications" /> : <ul className="divide-y divide-line">{items.map((n: any) => (
        <li key={n.id}><button onClick={async () => { if (!n.is_read) await post(`/owner/notifications/${n.id}/read`); if (n.link) nav(n.link); else reload(); }} className={cx('flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-cream', !n.is_read && 'bg-tomato-50/40')}>
          <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', n.is_read ? 'bg-cream-300' : 'bg-tomato-500')} />
          <span className="flex-1"><span className="block text-sm font-medium">{n.title}</span>{n.message && <span className="block text-xs text-muted">{n.message}</span>}<span className="text-[11px] text-muted">{titleCase(n.type)} · {fdatetime(n.created_at)}</span></span>
        </button></li>
      ))}</ul>}
    </Card>
  );
}

function Audit() {
  const [entity, setEntity] = useState(''); const [page, setPage] = useState(1);
  const { data, loading } = useApi<any>(`/owner/audit${qs({ entity, page })}`);
  const [view, setView] = useState<any>(null);
  return (
    <Card padded={false} title="Owner audit log" subtitle="Append-only record of every owner action" actions={<Select value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }} placeholder="All" options={['company', 'subscription', 'sponsorship', 'payment', 'invoice', 'plan', 'discount', 'settings', 'report', 'database', 'owner'].map((x) => ({ value: x, label: titleCase(x) }))} />}>
      {loading && !data ? <Spinner /> : <>
        <DataTable rows={data.data} pageSize={100} onRowClick={setView} empty={<EmptyState title="No entries" />} columns={[
          { key: 'created_at', header: 'When', render: (r) => fdatetime(r.created_at) }, { key: 'owner_email', header: 'Owner' }, { key: 'action', header: 'Action', render: (r) => titleCase(r.action) },
          { key: 'entity', header: 'Entity', render: (r) => `${titleCase(r.entity)}${r.entity_id ? ` #${r.entity_id}` : ''}` }, { key: 'company_id', header: 'Company', render: (r) => r.company_id ?? '—' }, { key: 'ip_address', header: 'IP' }]} />
        <Pagination page={data.page} pages={Math.max(1, Math.ceil(data.total / data.pageSize))} total={data.total} onChange={setPage} />
      </>}
      <Modal open={!!view} onClose={() => setView(null)} size="lg" title={titleCase(view?.action)}>
        {view && <pre className="max-h-[60vh] overflow-auto rounded-lg bg-cream p-3 text-xs">{JSON.stringify({ ...view, old_value: view.old_value ? JSON.parse(view.old_value) : null, new_value: view.new_value ? JSON.parse(view.new_value) : null }, null, 2)}</pre>}
      </Modal>
    </Card>
  );
}

function PlatformSettings() {
  const { data, loading, reload } = useApi<any>('/owner/platform-settings');
  const plans = useApi<any[]>('/owner/plans');
  const [s, setS] = useState<any>(null);
  const { run, busy } = useAction();
  useEffect(() => { if (data) setS(structuredClone(data)); }, [data]);
  if (loading || !s) return <Spinner />;
  const set = (g: string, k: string, v: any) => setS({ ...s, [g]: { ...s[g], [k]: v } });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Customer registration">
        <div className="space-y-3">
          <Checkbox label="Allow companies to register themselves" hint="When off, only you can create companies" checked={s.registration.allowSelfRegistration} onChange={(v) => set('registration', 'allowSelfRegistration', v)} />
          <Select label="Plan for new registrations" value={s.registration.defaultPlanCode} onChange={(e) => set('registration', 'defaultPlanCode', e.target.value)} options={(plans.data ?? []).filter((p) => p.is_active).map((p) => ({ value: p.code, label: p.name }))} />
          <Checkbox label="Start new companies on a trial of that plan" checked={s.registration.startTrial} onChange={(v) => set('registration', 'startTrial', v)} />
        </div>
      </Card>
      <Card title="Billing">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Invoice prefix" value={s.billing.invoicePrefix} onChange={(e) => set('billing', 'invoicePrefix', e.target.value.toUpperCase())} />
          <Input label="Payment terms (days)" type="number" value={s.billing.paymentTermsDays} onChange={(e) => set('billing', 'paymentTermsDays', e.target.value)} />
          <Input label="Tax / GST note for invoices" className="sm:col-span-2" value={s.billing.gstNote} onChange={(e) => set('billing', 'gstNote', e.target.value)} />
        </div>
      </Card>
      <div className="lg:col-span-2"><Button icon={Save} loading={busy === 's'} onClick={() => run('s', () => put('/owner/platform-settings', s), 'Platform settings saved').then(reload)}>Save settings</Button></div>
    </div>
  );
}

function Backups() {
  const { data, loading, reload } = useApi<any[]>('/owner/backups');
  const { run, busy } = useAction();
  return (
    <Card padded={false} title="Database backups" subtitle="A full backup contains every customer's data — only you can create or download it" actions={<Button icon={DatabaseBackup} loading={busy === 'b'} onClick={() => run('b', () => post('/owner/backups'), 'Backup created').then(reload)}>Create backup now</Button>}>
      <div className="p-4 pb-0"><Alert tone="warning">Store backups securely (encrypted drive or folder). Also back up the <code>storage</code> folder and <code>backend/.env</code> (DATA_ENCRYPTION_KEY).</Alert></div>
      <DataTable loading={loading} rowKey="name" rows={data ?? []} empty={<EmptyState icon={DatabaseBackup} title="No backups yet" />} columns={[
        { key: 'name', header: 'File' }, { key: 'size', header: 'Size', render: (r) => fileSize(r.size) }, { key: 'created_at', header: 'Created', render: (r) => fdatetime(r.created_at.replace('T', ' ')) },
        { key: 'a', header: '', render: (r) => <Button size="sm" variant="secondary" icon={Download} loading={busy === r.name} onClick={() => run(r.name, () => download(`/owner/backups/${encodeURIComponent(r.name)}`))}>Download</Button> }]} />
    </Card>
  );
}

function Account() {
  const f = useForm({ currentPassword: '', newPassword: '', confirm: '' });
  return (
    <Card title="Change owner password" className="max-w-lg">
      <div className="space-y-3">
        <Input label="Current password" type="password" value={f.values.currentPassword} onChange={f.set('currentPassword')} />
        <Input label="New password" type="password" hint="12+ characters with upper and lower case letters, a number and a symbol" value={f.values.newPassword} onChange={f.set('newPassword')} error={f.errors.newPassword} />
        <Input label="Confirm new password" type="password" value={f.values.confirm} onChange={f.set('confirm')} />
        {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        <Button icon={KeyRound} loading={f.busy} onClick={() => { if (f.values.newPassword !== f.values.confirm) { f.setFormError('Passwords do not match'); return; } f.submit(() => post('/owner/auth/change-password', { currentPassword: f.values.currentPassword, newPassword: f.values.newPassword }), 'Owner password changed').then((r: any) => { if (r) { if (r.csrfToken) setCsrf(r.csrfToken); f.setValues({ currentPassword: '', newPassword: '', confirm: '' }); } }); }}>Update password</Button>
      </div>
    </Card>
  );
}
