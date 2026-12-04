import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, ExternalLink, XCircle } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { get, post, qs } from '../lib/api';
import { fdatetime, titleCase } from '../lib/format';
import { useAction } from '../components/common';
import { Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, Modal, PageHeader, Select, Tabs, useToast } from '../components/ui';

const LINKS: Record<string, (r: any) => string> = {
  leave: () => '/leave?tab=requests', attendance_correction: () => '/attendance?tab=corrections', reimbursement: () => '/reimbursements?tab=all',
  payroll: (r) => `/payroll/runs/${r.reference_id}`, salary_revision: () => '/payroll/salaries', employee_exit: (r) => `/employees/${r.reference_id}`,
};

export default function Approvals() {
  const { can } = useAuth();
  const [tab, setTab] = useState('mine');
  const [type, setType] = useState('');
  const { data, loading, reload } = useApi<any[]>(`/approvals${qs({ scope: tab, type })}`);
  const { run, busy } = useAction();
  const [rej, setRej] = useState<any>(null);
  const [hist, setHist] = useState<any>(null);
  const nav = useNavigate();
  const { toast } = useToast();
  const tabs = [{ key: 'mine', label: 'Waiting for me' }, ...(can('approvals.view_all') ? [{ key: 'all', label: 'All pending' }] : []), { key: 'submitted', label: 'My requests' }, { key: 'history', label: 'History' }];
  return (
    <div>
      <PageHeader title="Approvals" subtitle="Every decision is recorded with the approver and timestamp" />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      <Card padded={false} actions={<Select value={type} onChange={(e) => setType(e.target.value)} placeholder="All request types" options={['leave', 'attendance_correction', 'reimbursement', 'payroll', 'salary_revision', 'employee_exit'].map((t) => ({ value: t, label: titleCase(t) }))} />}>
        <DataTable loading={loading} rows={data ?? []} pageSize={20} empty={<EmptyState icon={ClipboardCheck} title={tab === 'mine' ? 'Nothing waiting for you' : 'No requests'} text={tab === 'mine' ? 'Requests you can approve will appear here.' : undefined} />} columns={[
          { key: 'request_type', header: 'Type', render: (r) => <Badge tone="gray">{titleCase(r.request_type)}</Badge> },
          { key: 'title', header: 'Request', render: (r) => <span className="block max-w-md whitespace-normal">{r.title}</span> },
          { key: 'requested_by_name', header: 'Requested by' }, { key: 'created_at', header: 'Submitted', render: (r) => fdatetime(r.created_at) },
          { key: 'status', header: 'Status', render: (r) => <div><Badge status={r.status} />{r.status === 'pending' && <p className="text-[11px] text-muted">Step: {r.step_label}</p>}</div> },
          { key: 'a', header: '', render: (r) => <div className="flex gap-1">
            {r.actionable && <><Button size="sm" variant="sage" icon={CheckCircle2} loading={busy === `a${r.id}`} onClick={() => run(`a${r.id}`, () => post(`/approvals/${r.id}/decide`, { action: 'approve' }), 'Approved').then(reload)}>Approve</Button>
              <Button size="sm" variant="danger" icon={XCircle} onClick={() => setRej(r)}>Reject</Button></>}
            <Button size="sm" variant="ghost" onClick={async () => setHist({ r, items: await get(`/approvals/${r.id}/history`) })}>History</Button>
            {LINKS[r.request_type] && <Button size="sm" variant="ghost" icon={ExternalLink} onClick={() => nav(LINKS[r.request_type](r))} aria-label="Open" />}
          </div> },
        ]} />
      </Card>
      <ConfirmDialog open={!!rej} onClose={() => setRej(null)} title="Reject request" danger requireReason confirmLabel="Reject" message={rej?.title}
        onConfirm={async (reason) => { await post(`/approvals/${rej.id}/decide`, { action: 'reject', comment: reason }); toast('Rejected'); reload(); }} />
      <Modal open={!!hist} onClose={() => setHist(null)} title="Approval history">
        <p className="mb-3 text-sm">{hist?.r.title}</p>
        <ol className="relative space-y-3 border-l border-line pl-5 text-sm">{hist?.items.map((h: any) => <li key={h.id}><span className="absolute -left-1.5 mt-1 size-3 rounded-full border-2 border-white bg-sage-400" /><b>{titleCase(h.action)}</b>{h.step ? ` (${titleCase(h.step)})` : ''} by {h.full_name ?? 'system'}<p className="text-xs text-muted">{fdatetime(h.created_at)}{h.comment ? ` — "${h.comment}"` : ''}</p></li>)}</ol>
      </Modal>
    </div>
  );
}
